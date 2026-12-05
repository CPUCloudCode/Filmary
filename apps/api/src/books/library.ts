import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import { BOOK_COVER_UPLOAD_PATH } from '@filmary/contracts';
import type {
  BookEntryInput,
  BookLibraryEntry,
  BookLibraryFacets,
  bookLibraryQuery,
} from '@filmary/contracts';
import type { Prisma } from '@filmary/database';
import { DB, type PrismaClient } from '../platform.js';
import { assertCanPublish } from '../users/sanctions.js';
import { canView, entryAudience, privacyOf, restrictVisibility } from '../users/access.js';
import { bookConflict, bookId } from './catalog.js';
import { entryCard, entryInclude } from './serialization.js';

@Injectable()
export class BookLibraryService {
  constructor(@Inject(DB) private readonly db: PrismaClient) {}
  async own(userId: string, id: string) {
    const row = await this.db.bookEntry.findUnique({
      where: { userId_workId: { userId, workId: bookId(id) } },
      include: entryInclude,
    });
    if (!row) throw new NotFoundException('Bibliothekseintrag nicht gefunden.');
    return entryCard(row, true);
  }
  /** Visible shelf rows of a library: the same rules for the owner, friends and visitors. */
  private async shelfWhere(
    userId: string,
    viewerId: string | null,
    query: Partial<z.infer<typeof bookLibraryQuery>>,
  ): Promise<Prisma.BookEntryWhereInput> {
    const audience = await entryAudience(this.db, viewerId, userId);
    const q = query.q?.trim();
    return {
      userId,
      visibility: { in: audience },
      ...(query.status ? { status: query.status } : {}),
      ...(query.favorite ? { favorite: true } : {}),
      ...(query.maxPages ? { totalPages: { lte: query.maxPages } } : {}),
      ...(q
        ? {
            OR: [
              { work: { title: { contains: q, mode: 'insensitive' as const } } },
              { work: { seriesName: { contains: q, mode: 'insensitive' as const } } },
              { work: { authors: { has: q } } },
              { edition: { title: { contains: q, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };
  }
  async list(
    userId: string,
    query: z.infer<typeof bookLibraryQuery>,
    viewerId: string | null = userId,
  ) {
    const where = await this.shelfWhere(userId, viewerId, query);
    const order: Record<string, Prisma.BookEntryOrderByWithRelationInput[]> = {
      updated: [{ updatedAt: 'desc' }],
      title: [{ work: { title: 'asc' } }],
      rating: [{ rating: { sort: 'desc', nulls: 'last' } }, { updatedAt: 'desc' }],
      progress: [{ pagesRead: 'desc' }, { updatedAt: 'desc' }],
      started: [{ startedAt: { sort: 'desc', nulls: 'last' } }],
      completed: [{ completedAt: { sort: 'desc', nulls: 'last' } }],
      added: [{ createdAt: 'desc' }],
      // Own favourites order first; books never sorted follow by rating, like films.
      favorite: [
        { favoritePosition: { sort: 'asc', nulls: 'last' } },
        { rating: { sort: 'desc', nulls: 'last' } },
        { updatedAt: 'desc' },
      ],
    };
    const size = query.pageSize;
    const rows = await this.db.bookEntry.findMany({
      where,
      include: entryInclude,
      orderBy: [...order[query.sort]!, { workId: 'asc' }],
      skip: (query.page - 1) * size,
      take: size + 1,
    });
    return {
      items: rows.slice(0, size).map((row) => entryCard(row, viewerId === userId)),
      nextPage: rows.length > size ? query.page + 1 : null,
    };
  }
  /** Counts for the shelf sidebar (all statuses, favourites), respecting visibility. */
  async facets(userId: string, viewerId: string | null = userId): Promise<BookLibraryFacets> {
    const where = await this.shelfWhere(userId, viewerId, {});
    const [statuses, favorites] = await this.db.$transaction([
      this.db.bookEntry.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
        orderBy: { status: 'asc' },
      }),
      this.db.bookEntry.count({ where: { ...where, favorite: true } }),
    ]);
    const counted = statuses.map((row) => ({
      status: row.status as BookLibraryEntry['status'],
      count: (row._count as { _all: number })._all,
    }));
    return {
      total: counted.reduce((sum, row) => sum + row.count, 0),
      favorites,
      statuses: counted,
    };
  }
  private async owner(handle: string, viewerId: string | null) {
    const owner = await this.db.user.findUnique({
      where: { username: handle.toLowerCase() },
      select: { id: true, visibility: true, privacy: true },
    });
    if (
      !owner ||
      !(await canView(this.db, viewerId, {
        id: owner.id,
        visibility: restrictVisibility(owner.visibility, privacyOf(owner.privacy).library),
      }))
    )
      throw new NotFoundException();
    return owner;
  }
  async publicFacets(handle: string, viewerId: string | null) {
    return this.facets((await this.owner(handle, viewerId)).id, viewerId);
  }
  async publicLibrary(
    handle: string,
    viewerId: string | null,
    query: z.infer<typeof bookLibraryQuery>,
  ) {
    return this.list((await this.owner(handle, viewerId)).id, query, viewerId);
  }
  async save(userId: string, id: string, input: BookEntryInput) {
    bookId(id);
    if (input.visibility !== 'PRIVATE') {
      try {
        await assertCanPublish(this.db, userId);
      } catch (error) {
        // A restricted account may still track books: new entries fall back to private.
        if (input.revision !== null) throw error;
        input = { ...input, visibility: 'PRIVATE' };
      }
    }
    const work = await this.db.bookWork.findUnique({ where: { id }, select: { id: true } });
    if (!work) throw new NotFoundException('Buch nicht gefunden.');
    const edition = input.editionId
      ? await this.db.bookEdition.findFirst({ where: { id: input.editionId, workId: id } })
      : null;
    if (input.editionId && !edition)
      throw new BadRequestException('Die Ausgabe gehört nicht zu diesem Werk.');
    const totalPages = input.totalPages ?? edition?.pageCount ?? null;
    if (totalPages !== null && input.pagesRead > totalPages)
      throw new BadRequestException('Fortschritt überschreitet die Seitenzahl.');
    const { revision, ...fields } = input;
    const data = {
      ...fields,
      totalPages,
      pagesRead: input.status === 'COMPLETED' && totalPages !== null ? totalPages : input.pagesRead,
      startedAt: input.startedAt ? new Date(input.startedAt + 'T00:00:00Z') : null,
      completedAt: input.completedAt ? new Date(input.completedAt + 'T00:00:00Z') : null,
      // Removing a favourite forgets its place; adding one puts it after the sorted ones.
      ...(input.favorite ? {} : { favoritePosition: null }),
    };
    try {
      if (revision === null)
        await this.db.bookEntry.create({ data: { userId, workId: id, ...data } });
      else {
        const changed = await this.db.bookEntry.updateMany({
          where: { userId, workId: id, revision },
          data: { ...data, revision: { increment: 1 } },
        });
        if (!changed.count)
          throw new ConflictException('Der Eintrag wurde inzwischen geändert. Bitte neu laden.');
      }
    } catch (error) {
      bookConflict(error);
    }
    return this.own(userId, id);
  }
  /** Stores the own order of favourite books; only the owner's favourites are touched. */
  async orderFavorites(userId: string, workIds: string[]) {
    // Raw update so sorting does not touch updatedAt ("recently changed" stays meaningful).
    await this.db.$executeRaw`
      UPDATE "BookEntry" AS entry
      SET "favoritePosition" = ordered.position
      FROM unnest(${workIds}::uuid[]) WITH ORDINALITY AS ordered("workId", position)
      WHERE entry."userId" = ${userId}::uuid
        AND entry."workId" = ordered."workId"
        AND entry."favorite" = true`;
  }
  async remove(userId: string, id: string, revision: number) {
    const changed = await this.db.$transaction(async (tx) => {
      const removed = await tx.bookEntry.deleteMany({
        where: { userId, workId: bookId(id), revision },
      });
      if (removed.count)
        await tx.bookReview.updateMany({
          where: { authorId: userId, workId: id },
          data: { visibility: 'PRIVATE', revision: { increment: 1 } },
        });
      return removed.count;
    });
    if (!changed) throw new ConflictException('Eintrag fehlt oder wurde inzwischen geändert.');
  }
  async export(userId: string) {
    const [entries, reviews, contributions, reports, covers] = await this.db.$transaction([
      this.db.bookEntry.findMany({
        where: { userId },
        include: entryInclude,
        orderBy: { workId: 'asc' },
      }),
      this.db.bookReview.findMany({ where: { authorId: userId }, orderBy: { id: 'asc' } }),
      this.db.bookContribution.findMany({ where: { authorId: userId }, orderBy: { id: 'asc' } }),
      this.db.bookReviewReport.findMany({ where: { reporterId: userId }, orderBy: { id: 'asc' } }),
      this.db.bookCoverUpload.findMany({
        where: { uploaderId: userId },
        select: {
          id: true,
          mime: true,
          width: true,
          height: true,
          published: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    return {
      version: 1,
      entries: entries.map((row) => entryCard(row, true)),
      reviews,
      contributions,
      reports,
      // Uploaded covers (metadata; the image itself is at the URL).
      covers: covers.map((cover) => ({ ...cover, url: BOOK_COVER_UPLOAD_PATH + cover.id })),
    };
  }
}
