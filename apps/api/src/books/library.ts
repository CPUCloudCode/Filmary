import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import { BOOK_COVER_UPLOAD_PATH } from '@taleshelf/contracts';
import { preferredEdition } from '@taleshelf/contracts';
import type {
  BookBulkInput,
  BookBulkResult,
  BookEntryInput,
  BookIndexItem,
  BookLibraryFacets,
  BookShelfBulkInput,
  BookShelfBulkResult,
  bookLibraryQuery,
  readingStatus,
} from '@taleshelf/contracts';
import { Prisma } from '@taleshelf/database';
import { DB, type PrismaClient } from '../platform.js';
import { assertCanPublish } from '../users/sanctions.js';
import { canView, entryAudience, privacyOf, restrictVisibility } from '../users/access.js';
import { bookConflict, bookId, referenceEdition } from './catalog.js';
import { BookListsService } from './lists.js';
import { entryCard, entryInclude } from './serialization.js';
import { assertCriteriaFit } from '../library/criteria-settings.js';
import { extrasOwnerSelect, sharedExtras } from '../library/shared-extras.js';

@Injectable()
export class BookLibraryService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(BookListsService) private readonly lists: BookListsService,
  ) {}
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
      // Pure favourites (no status) only appear among the favourites, never on the shelf.
      ...(query.status
        ? { status: query.status }
        : query.favorite
          ? {}
          : { status: { not: null } }),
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
    const own = viewerId === userId;
    // Other people only see criteria and notes the owner shares with them.
    const [owner, audience] = own
      ? [null, null]
      : await Promise.all([
          this.db.user.findUnique({ where: { id: userId }, select: extrasOwnerSelect }),
          entryAudience(this.db, viewerId, userId),
        ]);
    return {
      items: rows.slice(0, size).map((row) => {
        const card = entryCard(row, own);
        const shared = owner && audience ? sharedExtras('BOOK', owner, row, audience) : undefined;
        return shared ? { ...card, shared } : card;
      }),
      nextPage: rows.length > size ? query.page + 1 : null,
    };
  }
  /** Counts for the shelf sidebar (all statuses, favourites), respecting visibility. */
  async facets(userId: string, viewerId: string | null = userId): Promise<BookLibraryFacets> {
    const where = await this.shelfWhere(userId, viewerId, {});
    const favorites = await this.shelfWhere(userId, viewerId, { favorite: '1' });
    const [statuses, favoriteCount] = await this.db.$transaction([
      this.db.bookEntry.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
        orderBy: { status: 'asc' },
      }),
      this.db.bookEntry.count({ where: favorites }),
    ]);
    const counted = statuses.flatMap((row) =>
      row.status
        ? [
            {
              status: row.status as z.infer<typeof readingStatus>,
              count: (row._count as { _all: number })._all,
            },
          ]
        : [],
    );
    return {
      total: counted.reduce((sum, row) => sum + row.count, 0),
      favorites: favoriteCount,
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
    if (input.criteria)
      await assertCriteriaFit(
        this.db,
        userId,
        'BOOK',
        input.criteria,
        'Diese Kriterien passen nicht zu Büchern.',
      );
    const edition = input.editionId
      ? await this.db.bookEdition.findFirst({ where: { id: input.editionId, workId: id } })
      : null;
    if (input.editionId && !edition)
      throw new BadRequestException('Die Ausgabe gehört nicht zu diesem Werk.');
    const totalPages = input.totalPages ?? edition?.pageCount ?? null;
    if (totalPages !== null && input.pagesRead > totalPages)
      throw new BadRequestException('Fortschritt überschreitet die Seitenzahl.');
    const { revision, ...fields } = input;
    // A pure favourite is not being read: no progress or reading dates.
    const shelved = input.status !== null;
    const data = {
      ...fields,
      totalPages,
      pagesRead: !shelved
        ? 0
        : input.status === 'COMPLETED' && totalPages !== null
          ? totalPages
          : input.pagesRead,
      startedAt: shelved && input.startedAt ? new Date(input.startedAt + 'T00:00:00Z') : null,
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
  /**
   * The heart on its own, independent of the shelf: a book that is not in the library becomes a
   * pure favourite (no status, not on the shelf); removing the heart from a pure favourite
   * removes the entry; any other entry only changes its favourite flag.
   */
  async setFavorite(userId: string, id: string, favorite: boolean): Promise<BookIndexItem | null> {
    const work = await this.db.bookWork.findUnique({
      where: { id: bookId(id) },
      select: { id: true },
    });
    if (!work) throw new NotFoundException('Buch nicht gefunden.');
    const key = { userId_workId: { userId, workId: id } };
    const entry = await this.db.bookEntry.findUnique({ where: key });
    if (!entry) {
      if (!favorite) return null;
      let visibility: 'PUBLIC' | 'PRIVATE' = 'PUBLIC';
      try {
        await assertCanPublish(this.db, userId);
      } catch {
        visibility = 'PRIVATE';
      }
      try {
        const row = await this.db.bookEntry.create({
          data: { userId, workId: id, status: null, favorite: true, visibility },
        });
        return { bookId: id, status: null, favorite: true, revision: row.revision };
      } catch (error) {
        bookConflict(error);
      }
    }
    if (entry.favorite === favorite)
      return {
        bookId: id,
        status: entry.status as BookIndexItem['status'],
        favorite,
        revision: entry.revision,
      };
    if (!favorite && entry.status === null) {
      await this.db.bookEntry.deleteMany({ where: { userId, workId: id, status: null } });
      return null;
    }
    const row = await this.db.bookEntry.update({
      where: key,
      data: {
        favorite,
        revision: { increment: 1 },
        // Removing a favourite forgets its place; adding one puts it after the sorted ones.
        ...(favorite ? {} : { favoritePosition: null }),
      },
    });
    return {
      bookId: id,
      status: row.status as BookIndexItem['status'],
      favorite,
      revision: row.revision,
    };
  }
  /** The own entries in brief (status marks and quick actions on covers). */
  async index(userId: string): Promise<{ items: BookIndexItem[] }> {
    const rows = await this.db.bookEntry.findMany({
      where: { userId },
      select: { workId: true, status: true, favorite: true, revision: true },
      take: 20000,
    });
    return {
      items: rows.map((row) => ({
        bookId: row.workId,
        status: row.status as BookIndexItem['status'],
        favorite: row.favorite,
        revision: row.revision,
      })),
    };
  }
  /**
   * One status for several books (a whole series, a quick action on a cover). New entries take
   * the default edition for the reader's language and its page count; existing entries keep
   * their edition, rating, notes and visibility. Finished books count their pages as read and
   * get an end date only when asked (`dated`): marking old reads must not fill this year's goals.
   */
  async bulk(userId: string, input: BookBulkInput): Promise<BookBulkResult> {
    let visibility: 'PUBLIC' | 'PRIVATE' = 'PUBLIC';
    try {
      await assertCanPublish(this.db, userId);
    } catch {
      visibility = 'PRIVATE';
    }
    const day = new Date(input.date + 'T00:00:00Z');
    const works = await this.db.bookWork.findMany({
      where: { id: { in: input.bookIds } },
      select: {
        id: true,
        originalLanguage: true,
        sources: { select: { provider: true, externalId: true, payload: true } },
        editions: { select: { id: true, language: true, pageCount: true, format: true } },
        entries: { where: { userId } },
      },
    });
    const result: BookBulkResult = {
      created: 0,
      updated: 0,
      unchanged: input.bookIds.length - works.length,
    };
    for (const work of works) {
      const entry = work.entries[0];
      if (entry?.status === input.status) {
        result.unchanged += 1;
        continue;
      }
      const finished = input.status === 'COMPLETED';
      const reading = input.status === 'READING' || input.status === 'REREADING';
      try {
        if (entry) {
          const total = entry.totalPages;
          const changed = await this.db.bookEntry.updateMany({
            where: { userId, workId: work.id, revision: entry.revision },
            data: {
              status: input.status,
              revision: { increment: 1 },
              ...(finished
                ? {
                    ...(total !== null ? { pagesRead: total } : {}),
                    ...(input.dated && !entry.completedAt
                      ? {
                          completedAt:
                            entry.startedAt && entry.startedAt > day ? entry.startedAt : day,
                        }
                      : {}),
                  }
                : { completedAt: null }),
              ...(reading && !entry.startedAt ? { startedAt: day } : {}),
              // A new reread starts at page zero; the finished read stays in the counter.
              ...(input.status === 'REREADING' && entry.status === 'COMPLETED'
                ? { pagesRead: 0, rereadCount: { increment: 1 } }
                : {}),
            },
          });
          if (changed.count) result.updated += 1;
          else result.unchanged += 1;
        } else {
          const edition = preferredEdition(work.editions, {
            locale: input.language,
            referenceId: await referenceEdition(this.db, work.id, work.sources),
            originalLanguage: work.originalLanguage,
          });
          const total = edition?.pageCount ?? null;
          await this.db.bookEntry.create({
            data: {
              userId,
              workId: work.id,
              editionId: edition?.id ?? null,
              status: input.status,
              totalPages: total,
              pagesRead: finished && total !== null ? total : 0,
              visibility,
              startedAt: reading ? day : null,
              completedAt: finished && input.dated ? day : null,
            },
          });
          result.created += 1;
        }
      } catch (error) {
        // Another tab created or changed the entry meanwhile: leave it as it is.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
          result.unchanged += 1;
        else throw error;
      }
    }
    return result;
  }
  /**
   * One action for many own entries, with the same rules as the single updates. Books without
   * an own entry are skipped. A restricted account cannot publish, only make entries private.
   */
  async bulkEdit(userId: string, input: BookShelfBulkInput): Promise<BookShelfBulkResult> {
    const { action } = input;
    const entries = await this.db.bookEntry.findMany({
      where: { userId, workId: { in: input.bookIds } },
      select: { workId: true, revision: true },
    });
    const own = new Map(entries.map((entry) => [entry.workId, entry.revision]));
    const bookIds = input.bookIds.filter((id) => own.has(id));
    let updated = 0;
    if (bookIds.length)
      switch (action.kind) {
        case 'status':
          updated = (
            await this.bulk(userId, {
              bookIds,
              status: action.status,
              date: action.date,
              dated: false,
              language: 'de',
            })
          ).updated;
          break;
        case 'visibility':
          if (action.visibility !== 'PRIVATE') await assertCanPublish(this.db, userId);
          updated = (
            await this.db.bookEntry.updateMany({
              where: {
                userId,
                workId: { in: bookIds },
                visibility: { not: action.visibility },
              },
              data: { visibility: action.visibility, revision: { increment: 1 } },
            })
          ).count;
          break;
        case 'list':
          updated = await this.lists.addMany(userId, action.listId, bookIds);
          break;
        case 'remove':
          for (const id of bookIds)
            if (await this.removeEntry(userId, id, own.get(id)!)) updated += 1;
          break;
      }
    return { updated, skipped: input.bookIds.length - updated };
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
  /** Removes an entry in the given revision and takes its review back to private. */
  private removeEntry(userId: string, id: string, revision: number) {
    return this.db.$transaction(async (tx) => {
      const removed = await tx.bookEntry.deleteMany({ where: { userId, workId: id, revision } });
      if (removed.count)
        await tx.bookReview.updateMany({
          where: { authorId: userId, workId: id },
          data: { visibility: 'PRIVATE', revision: { increment: 1 } },
        });
      return removed.count;
    });
  }
  async remove(userId: string, id: string, revision: number) {
    if (!(await this.removeEntry(userId, bookId(id), revision)))
      throw new ConflictException('Eintrag fehlt oder wurde inzwischen geändert.');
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
