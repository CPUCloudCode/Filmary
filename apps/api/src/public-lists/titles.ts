import {
  publishedListEntryKey,
  type PublishedListCard,
  type PublishedListEntryInput,
  type PublishedListProgress,
  type PublishedListTitle,
  type PublishedListTitleState,
} from '@taleshelf/contracts';
import { Prisma } from '@taleshelf/database';
import { cardSelect, mediaCard } from '@taleshelf/metadata';
import { bookSelect, mediaSelect, toReference } from '../community/references.js';
import type { PrismaClient } from '../platform.js';

type Db = Pick<PrismaClient, 'media' | 'bookWork'>;
const bare = {
  position: 0,
  spoilerSeason: null,
  spoilerEpisode: null,
  mediaId: null,
  personTmdbId: null,
  personName: null,
  personImage: null,
};

/** Titles by entry key, in the reader's language. Titles gone from the catalog are missing. */
export async function loadTitles(
  db: Db,
  entries: PublishedListEntryInput[],
  language: string,
): Promise<Map<string, PublishedListTitle>> {
  const ids = (kind: string) => [
    ...new Set(entries.filter((entry) => entry.kind === kind).map((entry) => entry.id)),
  ];
  const [media, books] = [ids('media'), ids('book')];
  const [mediaRows, bookRows] = await Promise.all([
    media.length
      ? db.media.findMany({ where: { id: { in: media } }, select: mediaSelect(language) })
      : [],
    books.length ? db.bookWork.findMany({ where: { id: { in: books } }, select: bookSelect }) : [],
  ]);
  const found = [
    ...mediaRows.map((row) => toReference({ ...bare, media: row, book: null }, language)),
    ...bookRows.map((row) => toReference({ ...bare, media: null, book: row }, language)),
  ];
  return new Map(
    found.flatMap((item): [string, PublishedListTitle][] =>
      item?.kind === 'media'
        ? [['media:' + item.media.id, { kind: 'media', media: item.media }]]
        : item?.kind === 'book'
          ? [['book:' + item.book.id, { kind: 'book', book: item.book }]]
          : [],
    ),
  );
}
/** Like `loadTitles`, with the full card of every film and series. */
export async function loadCards(
  db: Db,
  entries: PublishedListEntryInput[],
  language: string,
  genreNames: Map<string, string>,
): Promise<Map<string, PublishedListCard>> {
  const media = entries.filter((entry) => entry.kind === 'media').map((entry) => entry.id);
  const [rows, books] = await Promise.all([
    media.length
      ? db.media.findMany({ where: { id: { in: media } }, select: cardSelect(language) })
      : [],
    loadTitles(
      db,
      entries.filter((entry) => entry.kind === 'book'),
      language,
    ),
  ]);
  const cards = new Map<string, PublishedListCard>();
  for (const row of rows)
    cards.set('media:' + row.id, { kind: 'media', media: mediaCard(row, genreNames) });
  for (const [key, title] of books) if (title.kind === 'book') cards.set(key, title);
  return cards;
}
export const pickTitles = (
  entries: PublishedListEntryInput[],
  titles: Map<string, PublishedListTitle>,
) => entries.flatMap((entry) => titles.get(publishedListEntryKey(entry)) ?? []);

/**
 * Own state of every title on the given lists. A film counts as seen once it is completed or
 * has a viewing, a series or book once it is completed (or being repeated).
 */
const stateSql = (userId: string | null) => Prisma.sql`
  CASE
    WHEN e."status" IN ('COMPLETED', 'REWATCHING') OR b."status" IN ('COMPLETED', 'REREADING')
      OR (m."type" = 'MOVIE' AND EXISTS (
        SELECT 1 FROM "WatchEvent" w WHERE w."userId" = ${userId}::uuid AND w."mediaId" = i."mediaId"))
      THEN 'DONE'
    WHEN e."status" IS NULL AND b."status" IS NULL THEN NULL
    WHEN e."status" = 'PLANNING' OR b."status" = 'PLANNING' THEN 'PLANNED'
    ELSE 'STARTED'
  END`;
const from = (userId: string | null) => Prisma.sql`
  FROM "PublicListItem" i
  LEFT JOIN "Media" m ON m."id" = i."mediaId"
  LEFT JOIN "UserMediaEntry" e ON e."userId" = ${userId}::uuid AND e."mediaId" = i."mediaId"
  LEFT JOIN "BookEntry" b ON b."userId" = ${userId}::uuid AND b."workId" = i."workId"`;

export interface ListNumbers {
  movies: number;
  shows: number;
  books: number;
  progress: PublishedListProgress | null;
}
/** Counts and own progress of several lists with one query. */
export async function listNumbers(db: PrismaClient, listIds: string[], userId: string | null) {
  if (!listIds.length) return new Map<string, ListNumbers>();
  const rows = await db.$queryRaw<
    ({ listId: string } & Record<
      'movies' | 'shows' | 'books' | 'done' | 'started' | 'planned',
      number
    >)[]
  >`
    SELECT s."listId",
      count(*) FILTER (WHERE s."type" = 'MOVIE')::int AS "movies",
      count(*) FILTER (WHERE s."type" = 'TV')::int AS "shows",
      count(*) FILTER (WHERE s."type" IS NULL)::int AS "books",
      count(*) FILTER (WHERE s."state" = 'DONE')::int AS "done",
      count(*) FILTER (WHERE s."state" = 'STARTED')::int AS "started",
      count(*) FILTER (WHERE s."state" = 'PLANNED')::int AS "planned"
    FROM (SELECT i."listId", m."type", ${stateSql(userId)} AS "state" ${from(userId)}
      WHERE i."listId" = ANY (${listIds}::uuid[])) s
    GROUP BY s."listId"`;
  return new Map(
    rows.map((row): [string, ListNumbers] => [
      row.listId,
      {
        movies: row.movies,
        shows: row.shows,
        books: row.books,
        progress: userId ? { done: row.done, started: row.started, planned: row.planned } : null,
      },
    ]),
  );
}
/** Titles of one list in order, with the own state. */
export async function listEntries(db: PrismaClient, listId: string, userId: string | null) {
  const rows = await db.$queryRaw<
    { mediaId: string | null; workId: string | null; state: PublishedListTitleState }[]
  >`
    SELECT i."mediaId", i."workId", ${stateSql(userId)} AS "state" ${from(userId)}
    WHERE i."listId" = ${listId}::uuid ORDER BY i."position", i."id"`;
  return rows.map((row) => ({
    entry: (row.mediaId
      ? { kind: 'media', id: row.mediaId }
      : { kind: 'book', id: row.workId! }) as PublishedListEntryInput,
    state: row.state,
  }));
}
