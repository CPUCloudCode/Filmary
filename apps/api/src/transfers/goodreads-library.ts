import { ForbiddenException } from '@nestjs/common';
import type { BookImportPayload, TransferOptions } from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import { BOOK_LIST_LIMITS } from '../books/lists.js';
import { assertCanPublish } from '../users/sanctions.js';

type Tx = Prisma.TransactionClient;
type Entry = Prisma.BookEntryGetPayload<object>;
const fieldsOf = (entry: Entry) => ({
  status: entry.status,
  rating: entry.rating,
  editionId: entry.editionId,
  pagesRead: entry.pagesRead,
  totalPages: entry.totalPages,
  rereadCount: entry.rereadCount,
  startedAt: entry.startedAt,
  completedAt: entry.completedAt,
  notes: entry.notes,
  notesVisibility: entry.notesVisibility,
});
type Stamp = { updatedAt: string; revision: number };
interface Changes {
  workId: string;
  entry?: Stamp & { before: ReturnType<typeof fieldsOf> | null; createdAt: string };
  review?: Stamp & { id: string };
  lists: { id: string; addedAt: string; position: number; createdAt?: string }[];
}
const stamp = (row: { updatedAt: Date; revision: number }) => ({
  updatedAt: row.updatedAt.toISOString(),
  revision: row.revision,
});
const date = (value: string | null) => (value ? new Date(value + 'T00:00:00Z') : null);

/** Each confirmed row and its undo information commit together in the transfer transaction. */
export async function applyGoodreadsBook(
  tx: Tx,
  userId: string,
  payload: BookImportPayload,
  options: TransferOptions,
) {
  const workId = payload.workId!;
  const changes: Changes = { workId, lists: [] };
  const messages: string[] = [];
  const key = { userId_workId: { userId, workId } };
  const work = await tx.bookWork.findUnique({ where: { id: workId }, select: { id: true } });
  if (!work) return { changes: null, message: 'Das zugeordnete Buch ist nicht mehr im Katalog.' };
  let visibility = options.visibility;
  if (visibility !== 'PRIVATE') {
    try {
      await assertCanPublish(tx, userId);
    } catch (error) {
      if (!(error instanceof ForbiddenException)) throw error;
      visibility = 'PRIVATE';
    }
  }
  const edition = payload.editionId
    ? await tx.bookEdition.findFirst({ where: { id: payload.editionId, workId } })
    : null;
  const before = await tx.bookEntry.findUnique({ where: key });
  const overwrite = options.mergePolicy === 'OVERWRITE';
  const status = !before || overwrite || !before.status ? payload.status : before.status;
  let totalPages =
    (!before || overwrite || before.totalPages === null
      ? (payload.totalPages ?? edition?.pageCount)
      : before.totalPages) ??
    before?.totalPages ??
    null;
  const editionId =
    (!before || overwrite ? edition?.id : before.editionId) ??
    before?.editionId ??
    edition?.id ??
    null;
  const startedAt = before?.startedAt ?? null;
  const incomingDate = date(payload.completedAt);
  let completedAt =
    status === 'COMPLETED'
      ? ((!before || overwrite || !before.completedAt ? incomingDate : before.completedAt) ??
        before?.completedAt ??
        null)
      : null;
  if (startedAt && completedAt && startedAt > completedAt) {
    completedAt = before?.completedAt ?? null;
    messages.push('Lesedatum liegt vor dem vorhandenen Lesebeginn und wurde übersprungen.');
  }
  if (!overwrite && before && totalPages !== null && before.pagesRead > totalPages) {
    totalPages = before.totalPages;
    messages.push('Seitenzahl unterschreitet den vorhandenen Fortschritt und wurde übersprungen.');
  }
  const notes =
    payload.notes && (!before?.notes || overwrite) ? payload.notes : (before?.notes ?? '');
  const next = {
    status,
    rating:
      (!before || overwrite || before.rating === null ? payload.rating : before.rating) ??
      before?.rating ??
      null,
    editionId,
    totalPages,
    pagesRead:
      status === 'COMPLETED' && totalPages !== null
        ? totalPages
        : Math.min(before?.pagesRead ?? 0, totalPages ?? 100000),
    rereadCount:
      overwrite && payload.rereadCount !== undefined
        ? payload.rereadCount
        : Math.max(before?.rereadCount ?? 0, payload.rereadCount ?? 0),
    startedAt,
    completedAt,
    notes,
    notesVisibility:
      payload.notes && (!before || notes !== before.notes)
        ? ('PRIVATE' as const)
        : (before?.notesVisibility ?? null),
  };
  if (!before) {
    const result = await tx.bookEntry.create({
      data: {
        userId,
        workId,
        ...next,
        visibility,
        ...(payload.addedAt ? { createdAt: date(payload.addedAt)! } : {}),
      },
    });
    changes.entry = { ...stamp(result), before: null, createdAt: result.createdAt.toISOString() };
  } else if (
    Object.entries(next).some(
      ([field, value]) => JSON.stringify(value) !== JSON.stringify(before[field as keyof Entry]),
    )
  ) {
    const result = await tx.bookEntry.update({
      where: { ...key, revision: before.revision, updatedAt: before.updatedAt },
      data: { ...next, revision: { increment: 1 } },
    });
    changes.entry = {
      ...stamp(result),
      before: fieldsOf(before),
      createdAt: result.createdAt.toISOString(),
    };
  }
  if (payload.review) {
    const review = await tx.bookReview.findUnique({
      where: { authorId_workId: { authorId: userId, workId } },
    });
    if (!review) {
      const created = await tx.bookReview.create({
        data: {
          authorId: userId,
          workId,
          title: 'Goodreads',
          body: payload.review,
          spoiler: payload.spoiler,
          published: false,
          visibility: 'PRIVATE',
        },
      });
      changes.review = { ...stamp(created), id: created.id };
    } else if (review.body !== payload.review)
      messages.push('Vorhandene Rezension wurde behalten.');
  }
  for (const name of payload.shelves) {
    let list = await tx.bookList.findFirst({
      where: { ownerId: userId, name: { equals: name, mode: 'insensitive' } },
      orderBy: { createdAt: 'asc' },
    });
    let createdAt: string | undefined;
    if (list && list.visibility !== visibility) {
      messages.push(`Regal ${name}: andere Sichtbarkeit.`);
      continue;
    }
    if (!list) {
      if ((await tx.bookList.count({ where: { ownerId: userId } })) >= BOOK_LIST_LIMITS.lists) {
        messages.push('Leselisten-Limit erreicht.');
        break;
      }
      list = await tx.bookList.create({ data: { ownerId: userId, name, visibility } });
      createdAt = list.updatedAt.toISOString();
    }
    await tx.$queryRaw`SELECT id FROM "BookList" WHERE id=${list.id}::uuid FOR UPDATE`;
    const existing = await tx.bookListItem.findUnique({
      where: { listId_workId: { listId: list.id, workId } },
    });
    if (existing) continue;
    const count = await tx.bookListItem.aggregate({
      where: { listId: list.id },
      _count: true,
      _max: { position: true },
    });
    if (count._count >= BOOK_LIST_LIMITS.items) {
      messages.push(`Regal ${name}: Liste ist voll.`);
      continue;
    }
    const item = await tx.bookListItem.create({
      data: { listId: list.id, workId, position: (count._max.position ?? -1) + 1 },
    });
    changes.lists.push({
      id: list.id,
      addedAt: item.addedAt.toISOString(),
      position: item.position,
      createdAt,
    });
  }
  const changed = !!(changes.entry || changes.review || changes.lists.length);
  return {
    changes: changed ? changes : null,
    message: messages.join(' ') || (changed ? null : 'Buch und Regale bereits vorhanden.'),
  };
}

export async function undoGoodreadsBook(tx: Tx, userId: string, changes: Changes) {
  let preserved = false;
  if (changes.review) {
    const { id, revision, updatedAt } = changes.review;
    const result = await tx.bookReview.deleteMany({
      where: { id, authorId: userId, revision, updatedAt },
    });
    preserved ||= !result.count;
  }
  for (const list of changes.lists) {
    const result = await tx.bookListItem.deleteMany({
      where: {
        listId: list.id,
        workId: changes.workId,
        addedAt: list.addedAt,
        position: list.position,
        note: '',
        list: { ownerId: userId },
      },
    });
    preserved ||= !result.count;
    if (list.createdAt)
      await tx.bookList.deleteMany({
        where: { id: list.id, ownerId: userId, updatedAt: list.createdAt, items: { none: {} } },
      });
  }
  if (changes.entry) {
    const { before, revision, updatedAt, createdAt } = changes.entry;
    const where = { userId, workId: changes.workId, revision, updatedAt, createdAt };
    const result = before
      ? await tx.bookEntry.updateMany({ where, data: { ...before, revision: { increment: 1 } } })
      : await tx.bookEntry.deleteMany({ where });
    preserved ||= !result.count;
  }
  return preserved ? 'Zwischenzeitlich geänderte Daten wurden behalten.' : null;
}
