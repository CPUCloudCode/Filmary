import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import type {
  BookListDetail,
  BookListSummary,
  bookListInput,
  bookListItemInput,
} from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import { DB, type PrismaClient } from '../platform.js';
import { assertCanPublish } from '../users/sanctions.js';
import {
  canView,
  entryAudience,
  privacyOf,
  refSelect,
  restrictVisibility,
  toRef,
} from '../users/access.js';
import { bookId } from './catalog.js';
import { workCard } from './serialization.js';

/** Upper bounds that keep a single list page and Hardcover syncs cheap. */
export const BOOK_LIST_LIMITS = { lists: 100, items: 1000 };
const summaryInclude = {
  _count: { select: { items: true } },
  items: { orderBy: [{ position: 'asc' }, { addedAt: 'asc' }], take: 4, include: { work: true } },
} as const satisfies Prisma.BookListInclude;
type SummaryRow = Prisma.BookListGetPayload<{ include: typeof summaryInclude }>;
function summary(row: SummaryRow): BookListSummary {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    ranked: row.ranked,
    count: row._count.items,
    covers: row.items.flatMap((item) => {
      const cover = workCard(item.work).coverUrl;
      return cover ? [cover] : [];
    }),
    updatedAt: row.updatedAt.toISOString(),
    hardcoverLinked: row.hardcoverListId !== null,
  };
}

/**
 * Book lists, a separate context from film/TV lists. The most restrictive of profile visibility,
 * the profile's "lists" section and the list's own visibility applies; lists start private.
 */
@Injectable()
export class BookListsService {
  constructor(@Inject(DB) private readonly db: PrismaClient) {}
  /** Lists of a person as the viewer may see them. */
  async lists(ownerId: string, viewerId: string | null) {
    const owner = await this.db.user.findUnique({
      where: { id: ownerId },
      select: { id: true, visibility: true, privacy: true },
    });
    if (!owner) throw new NotFoundException();
    const self = ownerId === viewerId;
    if (
      !self &&
      !(await canView(this.db, viewerId, {
        id: owner.id,
        visibility: restrictVisibility(owner.visibility, privacyOf(owner.privacy).lists),
      }))
    )
      return { items: [] as BookListSummary[] };
    const rows = await this.db.bookList.findMany({
      where: {
        ownerId,
        visibility: { in: await entryAudience(this.db, viewerId, ownerId) },
      },
      include: summaryInclude,
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: BOOK_LIST_LIMITS.lists,
    });
    return { items: rows.map(summary) };
  }
  async publicLists(handle: string, viewerId: string | null) {
    const owner = await this.db.user.findUnique({
      where: { username: handle.toLowerCase() },
      select: { id: true },
    });
    if (!owner) throw new NotFoundException();
    return this.lists(owner.id, viewerId);
  }
  /** One list with its books; the owner's reading state shows as far as the viewer may see it. */
  async detail(id: string, viewerId: string | null): Promise<BookListDetail> {
    const row = await this.db.bookList.findUnique({
      where: { id: bookId(id) },
      include: {
        ...summaryInclude,
        owner: { select: refSelect },
      },
    });
    if (!row) throw new NotFoundException('Liste nicht gefunden.');
    const self = row.ownerId === viewerId;
    const visible =
      self ||
      (await canView(this.db, viewerId, {
        id: row.ownerId,
        visibility: restrictVisibility(
          row.owner.visibility,
          privacyOf(row.owner.privacy).lists,
          row.visibility,
        ),
      }));
    if (!visible) throw new NotFoundException('Liste nicht gefunden.');
    const items = await this.db.bookListItem.findMany({
      where: { listId: id },
      include: { work: true },
      orderBy: [{ position: 'asc' }, { addedAt: 'asc' }],
      take: BOOK_LIST_LIMITS.items,
    });
    const audience = await entryAudience(this.db, viewerId, row.ownerId);
    const libraryVisible =
      self ||
      (await canView(this.db, viewerId, {
        id: row.ownerId,
        visibility: restrictVisibility(row.owner.visibility, privacyOf(row.owner.privacy).library),
      }));
    const entries = libraryVisible
      ? await this.db.bookEntry.findMany({
          where: {
            userId: row.ownerId,
            workId: { in: items.map((item) => item.workId) },
            visibility: { in: audience },
          },
          select: { workId: true, status: true, rating: true },
        })
      : [];
    return {
      ...summary(row),
      owner: toRef(row.owner),
      isOwner: self,
      items: items.map((item) => {
        const entry = entries.find((value) => value.workId === item.workId);
        return {
          book: workCard(item.work),
          note: item.note,
          position: item.position,
          addedAt: item.addedAt.toISOString(),
          status: (entry?.status as BookListDetail['items'][number]['status']) ?? null,
          rating: entry?.rating ?? null,
        };
      }),
    };
  }
  private async own(userId: string, id: string) {
    const row = await this.db.bookList.findFirst({ where: { id: bookId(id), ownerId: userId } });
    if (!row) throw new NotFoundException('Liste nicht gefunden.');
    return row;
  }
  async create(userId: string, input: z.infer<typeof bookListInput>) {
    if (input.visibility !== 'PRIVATE') await assertCanPublish(this.db, userId);
    if ((await this.db.bookList.count({ where: { ownerId: userId } })) >= BOOK_LIST_LIMITS.lists)
      throw new HttpException('Maximal ' + BOOK_LIST_LIMITS.lists + ' Buchlisten.', 429);
    const row = await this.db.bookList.create({ data: { ownerId: userId, ...input } });
    return this.detail(row.id, userId);
  }
  async update(userId: string, id: string, input: z.infer<typeof bookListInput>) {
    await this.own(userId, id);
    if (input.visibility !== 'PRIVATE') await assertCanPublish(this.db, userId);
    await this.db.bookList.update({ where: { id }, data: input });
    return this.detail(id, userId);
  }
  async remove(userId: string, id: string) {
    await this.own(userId, id);
    await this.db.bookList.delete({ where: { id } });
  }
  /** Adding again only updates note/position, so the call is idempotent. */
  async put(userId: string, id: string, workId: string, input: z.infer<typeof bookListItemInput>) {
    await this.own(userId, id);
    if (!(await this.db.bookWork.count({ where: { id: bookId(workId) } })))
      throw new NotFoundException('Buch nicht gefunden.');
    const count = await this.db.bookListItem.count({ where: { listId: id } });
    const existing = await this.db.bookListItem.findUnique({
      where: { listId_workId: { listId: id, workId } },
    });
    if (!existing && count >= BOOK_LIST_LIMITS.items)
      throw new ConflictException('Die Liste ist voll (' + BOOK_LIST_LIMITS.items + ' Bücher).');
    await this.db.$transaction([
      this.db.bookListItem.upsert({
        where: { listId_workId: { listId: id, workId } },
        create: { listId: id, workId, note: input.note, position: input.position ?? count },
        update: {
          note: input.note,
          ...(input.position === undefined ? {} : { position: input.position }),
        },
      }),
      this.db.bookList.update({ where: { id }, data: { updatedAt: new Date() } }),
    ]);
    return this.detail(id, userId);
  }
  /** Appends several books in the given order; books already on the list keep place and note. */
  async addMany(userId: string, id: string, workIds: string[]) {
    await this.own(userId, id);
    return this.db.$transaction(async (tx) => {
      // The row lock serialises additions, so the limit and the positions hold.
      await tx.bookList.update({ where: { id }, data: { updatedAt: new Date() } });
      const present = await tx.bookListItem.findMany({
        where: { listId: id },
        select: { workId: true, position: true },
      });
      const known = new Set(present.map((item) => item.workId));
      const next = Math.max(-1, ...present.map((item) => item.position)) + 1;
      const added = workIds
        .filter((workId) => !known.has(workId))
        .slice(0, Math.max(0, BOOK_LIST_LIMITS.items - present.length));
      await tx.bookListItem.createMany({
        data: added.map((workId, index) => ({
          listId: id,
          workId,
          note: '',
          position: next + index,
        })),
      });
      return added.length;
    });
  }
  async pull(userId: string, id: string, workId: string) {
    await this.own(userId, id);
    await this.db.$transaction([
      this.db.bookListItem.deleteMany({ where: { listId: id, workId: bookId(workId) } }),
      this.db.bookList.update({ where: { id }, data: { updatedAt: new Date() } }),
    ]);
  }
  /** Own lists with a flag whether the book is on them, for the "add to list" menu. */
  async membership(userId: string, workId: string) {
    const rows = await this.db.bookList.findMany({
      where: { ownerId: userId },
      select: {
        id: true,
        name: true,
        visibility: true,
        items: { where: { workId: bookId(workId) }, select: { workId: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        visibility: row.visibility,
        contains: row.items.length > 0,
      })),
    };
  }
}
