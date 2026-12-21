import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import {
  criteriaOf,
  criteriaSettingsOf,
  reviewCriteria,
  type BookReviewItem,
  type bookReviewInput,
  type bookReviewModerationInput,
} from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import { DB, type PrismaClient } from '../platform.js';
import { refSelect, toRef, visibleTo } from '../users/access.js';
import { assertCanPublish } from '../users/sanctions.js';
import { bookConflict, bookId } from './catalog.js';
import { bookReviewVisibility, publishedBookReviews } from './visibility.js';
import { hardcoverReviewSnapshot } from './hardcover-state.js';

const include = { author: { select: refSelect } } as const;
type Review = Prisma.BookReviewGetPayload<{ include: typeof include }>;
@Injectable()
export class BookReviewsService {
  constructor(@Inject(DB) private readonly db: PrismaClient) {}
  private async items(rows: Review[], viewerId: string | null): Promise<BookReviewItem[]> {
    const entries = await this.db.bookEntry.findMany({
      where: { OR: rows.map((row) => ({ userId: row.authorId, workId: row.workId })) },
      select: { userId: true, workId: true, visibility: true, rating: true, criteria: true },
    });
    // Own criteria names live on the author's account; only fetched for reviews that show them.
    const showing = [...new Set(rows.filter((row) => row.showCriteria).map((row) => row.authorId))];
    const settings = new Map(
      (showing.length
        ? await this.db.user.findMany({
            where: { id: { in: showing } },
            select: { id: true, criteriaSettings: true },
          })
        : []
      ).map((user) => [user.id, criteriaSettingsOf(user.criteriaSettings)]),
    );
    const entryFor = (row: Review) =>
      entries.find((entry) => entry.userId === row.authorId && entry.workId === row.workId);
    const candidates = rows
      .filter((row) => row.authorId === viewerId || (row.published && !row.hiddenAt))
      .map((row) => ({
        id: row.authorId,
        reviewId: row.id,
        visibility: bookReviewVisibility(row.author, row.visibility, entryFor(row)?.visibility),
      }));
    const allowed = new Set(
      (await visibleTo(this.db, viewerId, candidates)).map((row) => row.reviewId),
    );
    return rows
      .filter((row) => allowed.has(row.id))
      .map((row) => ({
        id: row.id,
        bookId: row.workId,
        author: toRef(row.author),
        title: row.title,
        body: row.body,
        spoiler: row.spoiler,
        published: row.published,
        hidden: row.hiddenAt !== null,
        visibility: row.visibility,
        revision: row.revision,
        rating: entryFor(row)?.rating ?? null,
        showCriteria: row.showCriteria,
        criteria: row.showCriteria
          ? reviewCriteria(
              'BOOK',
              criteriaOf(entryFor(row)?.criteria),
              settings.get(row.authorId) ?? criteriaSettingsOf({}),
            )
          : [],
        publishedAt: row.publishedAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
      }));
  }
  async list(workId: string, viewerId: string | null, page: number) {
    if (
      !(await this.db.bookWork.findUnique({ where: { id: bookId(workId) }, select: { id: true } }))
    )
      throw new NotFoundException();
    const rows = await this.db.bookReview.findMany({
      where: publishedBookReviews(workId, viewerId),
      include,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * 20,
      take: 21,
    });
    return {
      items: await this.items(rows.slice(0, 20), viewerId),
      nextPage: rows.length > 20 ? page + 1 : null,
    };
  }
  async detail(id: string, viewerId: string | null) {
    const row = await this.db.bookReview.findUnique({ where: { id: bookId(id) }, include });
    const result = row ? (await this.items([row], viewerId))[0] : null;
    if (!result) throw new NotFoundException('Rezension nicht gefunden.');
    return result;
  }
  async own(userId: string, workId: string) {
    const row = await this.db.bookReview.findUnique({
      where: { authorId_workId: { authorId: userId, workId: bookId(workId) } },
      include,
    });
    if (!row) throw new NotFoundException('Rezension nicht gefunden.');
    const entry = await this.db.bookEntry.findUnique({
      where: { userId_workId: { userId, workId } },
      select: { hardcoverReviewSnapshot: true },
    });
    const snapshot = hardcoverReviewSnapshot.safeParse(entry?.hardcoverReviewSnapshot);
    return {
      ...(await this.items([row], userId))[0]!,
      hardcoverSync: row.hardcoverSync as BookReviewItem['hardcoverSync'],
      hardcoverConflict: snapshot.success ? snapshot.data.conflict : undefined,
    };
  }
  async save(userId: string, workId: string, input: z.infer<typeof bookReviewInput>) {
    bookId(workId);
    if (input.published || input.visibility !== 'PRIVATE') await assertCanPublish(this.db, userId);
    const entry = await this.db.bookEntry.findUnique({
      where: { userId_workId: { userId, workId } },
      select: { hardcoverReviewSnapshot: true, visibility: true },
    });
    if (!entry)
      throw new BadRequestException('Bitte das Buch zuerst zur eigenen Bibliothek hinzufügen.');
    const { revision, hardcoverReplaceVersion, ...fields } = input;
    const snapshot = hardcoverReviewSnapshot.safeParse(entry.hardcoverReviewSnapshot);
    if (
      hardcoverReplaceVersion &&
      (!snapshot.success || snapshot.data.conflict?.version !== hardcoverReplaceVersion)
    )
      throw new ConflictException(
        'Die Hardcover-Rezension wurde inzwischen geändert. Bitte neu laden.',
      );
    const payload = { ...fields, hardcoverReplaceVersion: hardcoverReplaceVersion ?? null };
    try {
      if (revision === null)
        await this.db.bookReview.create({
          data: {
            workId,
            authorId: userId,
            ...payload,
            publishedAt: input.published ? new Date() : null,
          },
        });
      else {
        const previous = await this.db.bookReview.findUnique({
          where: { authorId_workId: { authorId: userId, workId } },
        });
        const changed = await this.db.bookReview.updateMany({
          where: { authorId: userId, workId, revision },
          data: {
            ...payload,
            publishedAt: input.published ? (previous?.publishedAt ?? new Date()) : null,
            revision: { increment: 1 },
          },
        });
        if (!changed.count)
          throw new ConflictException('Die Rezension wurde inzwischen geändert. Bitte neu laden.');
      }
    } catch (error) {
      bookConflict(error);
    }
    return this.own(userId, workId);
  }
  async remove(userId: string, workId: string, revision: number) {
    await this.db.$transaction(async (tx) => {
      const where = { authorId: userId, workId: bookId(workId), revision };
      const review = await tx.bookReview.findFirst({
        where,
        select: { id: true, hardcoverSync: true },
      });
      if (!review || !(await tx.bookReview.deleteMany({ where })).count)
        throw new ConflictException('Rezension fehlt oder wurde inzwischen geändert.');
      const tombstone = {
        localId: review.id,
        localVersion: null,
        remoteVersion: null,
        exported: false,
        manualExport: false,
      };
      await tx.$executeRaw`
        UPDATE "BookEntry" SET "hardcoverReviewSnapshot" = CASE
          WHEN "hardcoverReviewSnapshot"->>'localId' = ${review.id} AND ${review.hardcoverSync} <> 'OFF'
            THEN "hardcoverReviewSnapshot" - 'conflict'
          ELSE ${JSON.stringify(tombstone)}::jsonb
        END
        WHERE "userId" = ${userId}::uuid AND "workId" = ${workId}::uuid
          AND EXISTS (SELECT 1 FROM "HardcoverConnection" WHERE "userId" = ${userId}::uuid)`;
    });
  }
  async report(userId: string, id: string, reason: string) {
    await assertCanPublish(this.db, userId);
    const review = await this.detail(id, userId);
    if (
      review.author.username ===
      (await this.db.user.findUnique({ where: { id: userId }, select: { username: true } }))
        ?.username
    )
      throw new BadRequestException('Eigene Rezensionen können nicht gemeldet werden.');
    await this.db.bookReviewReport.createMany({
      data: [{ reviewId: id, reporterId: userId, reason }],
      skipDuplicates: true,
    });
  }
  async reports(page: number) {
    const rows = await this.db.bookReviewReport.findMany({
      where: { status: 'OPEN' },
      include: { review: { include } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * 20,
      take: 21,
    });
    return {
      items: rows.slice(0, 20).map((row) => ({
        id: row.id,
        reviewId: row.reviewId,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
        review: {
          title: row.review.title,
          body: row.review.body,
          spoiler: row.review.spoiler,
          author: toRef(row.review.author),
        },
      })),
      nextPage: rows.length > 20 ? page + 1 : null,
    };
  }
  async moderate(userId: string, id: string, input: z.infer<typeof bookReviewModerationInput>) {
    await this.db.$transaction(async (tx) => {
      const report = await tx.bookReviewReport.findUnique({ where: { id: bookId(id) } });
      if (!report || report.status !== 'OPEN')
        throw new ConflictException('Meldung wurde bereits bearbeitet.');
      const claimed = await tx.bookReviewReport.updateMany({
        where: { id, status: 'OPEN' },
        data: {
          status: input.action === 'HIDE' ? 'ACTIONED' : 'DISMISSED',
          reviewerId: userId,
          decisionReason: input.reason,
          resolvedAt: new Date(),
        },
      });
      if (!claimed.count) throw new ConflictException('Meldung wurde bereits bearbeitet.');
      if (input.action === 'HIDE') {
        await tx.bookReview.update({
          where: { id: report.reviewId },
          data: { hiddenAt: new Date(), revision: { increment: 1 } },
        });
        await tx.bookReviewReport.updateMany({
          where: { reviewId: report.reviewId, status: 'OPEN' },
          data: {
            status: 'ACTIONED',
            reviewerId: userId,
            decisionReason: input.reason,
            resolvedAt: new Date(),
          },
        });
      }
      await tx.auditEvent.create({
        data: {
          userId,
          action: 'books.review.' + input.action.toLowerCase() + ':' + report.reviewId,
        },
      });
    });
  }
}
