import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { bookWorkFields, type BookMergePreview, type bookMergeInput } from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import type { z } from 'zod';
import { DB, type PrismaClient } from '../platform.js';
import { BookIngestService } from './ingest.js';

type Tx = Prisma.TransactionClient;
type Pair = { sourceId: string; targetId: string };

@Injectable()
export class BookDuplicateMerge {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(BookIngestService) private readonly ingest: BookIngestService,
  ) {}

  private async inspect(tx: Tx, { sourceId, targetId }: Pair) {
    if (sourceId === targetId) throw new BadRequestException('Wähle zwei verschiedene Bücher.');
    const [source, target] = await Promise.all([
      tx.bookWork.findUnique({
        where: { id: sourceId },
        include: {
          _count: { select: { editions: true, entries: true, reviews: true, listItems: true } },
        },
      }),
      tx.bookWork.findUnique({ where: { id: targetId } }),
    ]);
    if (!source || !target)
      throw new NotFoundException('Buch nicht gefunden oder bereits zusammengeführt.');
    const [collisions] = await tx.$queryRaw<
      {
        readings: boolean;
        reviews: boolean;
        lists: boolean;
        proposals: boolean;
      }[]
    >`
      SELECT
        EXISTS (SELECT 1 FROM "BookEntry" s JOIN "BookEntry" t USING ("userId")
          WHERE s."workId"=${sourceId}::uuid AND t."workId"=${targetId}::uuid) AS readings,
        EXISTS (SELECT 1 FROM "BookReview" s JOIN "BookReview" t USING ("authorId")
          WHERE s."workId"=${sourceId}::uuid AND t."workId"=${targetId}::uuid) AS reviews,
        EXISTS (SELECT 1 FROM "BookListItem" s JOIN "BookListItem" t USING ("listId")
          WHERE s."workId"=${sourceId}::uuid AND t."workId"=${targetId}::uuid) AS lists,
        EXISTS (SELECT 1 FROM "BookContribution"
          WHERE "workId"=${sourceId}::uuid AND kind <> 'CREATE') AS proposals`;
    const localSource = bookWorkFields.partial().parse(source.localFields);
    const localTarget = bookWorkFields.partial().parse(target.localFields);
    // The target's editorial values win; the duplicate's stay in the redirect snapshot.
    const replaced = Object.entries(localSource).flatMap(([field, value]) =>
      field in localTarget &&
      JSON.stringify(value) !== JSON.stringify(localTarget[field as keyof typeof localTarget])
        ? [field]
        : [],
    );
    const conflict = [
      [collisions?.readings, 'Dasselbe Konto hat beide Bücher im Regal.'],
      [collisions?.reviews, 'Dasselbe Konto hat Rezensionen für beide Bücher.'],
      [collisions?.lists, 'Mindestens eine Liste enthält beide Bücher.'],
      [
        collisions?.proposals,
        'Für die Dublette gibt es Bearbeitungsvorschläge oder einen Korrekturverlauf.',
      ],
      [
        source.openLibraryId &&
          target.openLibraryId &&
          source.openLibraryId !== target.openLibraryId,
        'Die Bücher haben unterschiedliche Open-Library-Werknummern.',
      ],
    ] as const;
    const preview: BookMergePreview = {
      source: { id: source.id, title: source.title, revision: source.revision },
      target: { id: target.id, title: target.title, revision: target.revision },
      conflicts: conflict.flatMap(([present, description]) => (present ? [description] : [])),
      replaced,
      editions: source._count.editions,
      readings: source._count.entries,
      reviews: source._count.reviews,
      lists: source._count.listItems,
    };
    return { source, target, localSource, localTarget, preview };
  }

  async preview(pair: Pair) {
    return (await this.inspect(this.db, pair)).preview;
  }

  /** Merges after the same checks as the preview; without a user for the automatic scan. */
  async apply(userId: string | null, input: z.infer<typeof bookMergeInput>) {
    const { sourceId, targetId } = input;
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "BookWork" WHERE id IN (${sourceId}::uuid, ${targetId}::uuid)
        ORDER BY id FOR UPDATE`;
      const { source, target, localSource, localTarget, preview } = await this.inspect(tx, input);
      if (source.revision !== input.sourceRevision || target.revision !== input.targetRevision)
        throw new ConflictException('Die Bücher wurden geändert. Bitte öffne eine neue Vorschau.');
      if (preview.conflicts.length) throw new ConflictException(preview.conflicts.join(' '));

      await tx.$executeRaw`INSERT INTO "BookWorkRedirect" (id, "targetId", title, snapshot, reason)
        SELECT id, ${targetId}::uuid, title, to_jsonb(w), ${input.reason} FROM "BookWork" w WHERE id=${sourceId}::uuid`;
      await tx.bookWorkRedirect.updateMany({ where: { targetId: sourceId }, data: { targetId } });
      if (source.openLibraryId && !target.openLibraryId)
        await tx.bookWork.update({ where: { id: sourceId }, data: { openLibraryId: null } });

      // Changing an edition's work cascades to its entry's composite foreign key.
      await tx.bookEdition.updateMany({ where: { workId: sourceId }, data: { workId: targetId } });
      await tx.bookEntry.updateMany({ where: { workId: sourceId }, data: { workId: targetId } });
      await tx.bookReview.updateMany({ where: { workId: sourceId }, data: { workId: targetId } });
      await tx.bookListItem.updateMany({ where: { workId: sourceId }, data: { workId: targetId } });
      await tx.$executeRaw`UPDATE "PublicListItem" i SET "workId" = ${targetId}::uuid
        WHERE "workId" = ${sourceId}::uuid AND NOT EXISTS (
          SELECT 1 FROM "PublicListItem" other
          WHERE other."listId" = i."listId" AND other."workId" = ${targetId}::uuid)`;
      // Whoever has both on the shelf keeps the target; the other place becomes free.
      await tx.$executeRaw`UPDATE "ShelfItem" s SET "workId" = ${targetId}::uuid
        WHERE "workId" = ${sourceId}::uuid AND NOT EXISTS (
          SELECT 1 FROM "ShelfItem" other
          WHERE other."userId" = s."userId" AND other."workId" = ${targetId}::uuid)`;
      // Open proposals name their titles in JSON; doubles drop out when they are published.
      await tx.$executeRaw`UPDATE "PublicListProposal"
        SET items = replace(items::text, ${sourceId}::text, ${targetId}::text)::jsonb
        WHERE items @> jsonb_build_array(jsonb_build_object('kind', 'book', 'id', ${sourceId}::text))`;
      await tx.bookSource.updateMany({ where: { workId: sourceId }, data: { workId: targetId } });
      await tx.bookContribution.updateMany({
        where: { workId: sourceId },
        data: { workId: targetId },
      });
      await tx.communityReference.updateMany({
        where: { bookId: sourceId },
        data: { bookId: targetId },
      });
      await tx.$executeRaw`INSERT INTO "MediaBookSource" ("mediaId", "workId", position, "createdAt")
        SELECT "mediaId", ${targetId}::uuid, position, "createdAt" FROM "MediaBookSource" WHERE "workId"=${sourceId}::uuid
        ON CONFLICT ("mediaId", "workId") DO NOTHING`;
      await tx.bookWork.delete({ where: { id: sourceId } });
      await tx.bookWork.update({
        where: { id: targetId },
        data: {
          openLibraryId: target.openLibraryId ?? source.openLibraryId,
          ...(source.openLibraryId && !target.openLibraryId
            ? { providerData: source.providerData as Prisma.InputJsonValue }
            : {}),
          localFields: { ...localSource, ...localTarget },
          lockedFields: [...new Set([...target.lockedFields, ...source.lockedFields])],
          revision: { increment: 1 },
        },
      });
      await this.ingest.rematerialize(tx, targetId);
      await tx.auditEvent.create({
        data: {
          userId,
          action: (userId ? 'books.merge:' : 'books.merge.auto:') + sourceId + ':' + targetId,
        },
      });
      return { id: targetId };
    });
  }
}
