import type { YearReviewBook, YearReviewBooks } from '@taleshelf/contracts';
import type { PrismaClient } from '../platform.js';
import { displayCover } from '../books/serialization.js';

export type FinishedBook = {
  id: string;
  title: string;
  authors: string[];
  coverUrl: string | null;
  rating: number | null;
  pages: number | null;
  completedAt: string;
};

/** Sums finished books of one year; `rows` hold the year and the year before. */
export function summarizeBooks(year: number, rows: FinishedBook[]): YearReviewBooks {
  const inYear = rows.filter((row) => row.completedAt.startsWith(String(year)));
  const previous = rows.filter((row) => row.completedAt.startsWith(String(year - 1)));
  const ratings = inYear.flatMap((row) => (row.rating ? [row.rating] : []));
  const months = Array.from({ length: 12 }, (_, index) => ({ month: index + 1, books: 0 }));
  const authors = new Map<string, number>();
  for (const row of inYear) {
    months[Number(row.completedAt.slice(5, 7)) - 1]!.books += 1;
    for (const name of new Set(row.authors)) authors.set(name, (authors.get(name) ?? 0) + 1);
  }
  const withPages = inYear.filter((row) => row.pages);
  const book = (row: FinishedBook): YearReviewBook => ({ ...row });
  return {
    finished: inYear.length,
    pages: inYear.reduce((sum, row) => sum + (row.pages ?? 0), 0),
    rated: ratings.length,
    meanScore: ratings.length
      ? Math.round(ratings.reduce((sum, value) => sum + value, 0) / ratings.length)
      : null,
    months,
    previous: previous.length,
    previousPages: previous.reduce((sum, row) => sum + (row.pages ?? 0), 0),
    longest: withPages.length
      ? book(withPages.reduce((top, row) => (row.pages! > top.pages! ? row : top)))
      : null,
    top: [...inYear]
      .filter((row) => row.rating)
      .sort(
        (a, b) =>
          b.rating! - a.rating! ||
          (b.pages ?? 0) - (a.pages ?? 0) ||
          a.completedAt.localeCompare(b.completedAt),
      )
      .slice(0, 5)
      .map(book),
    authors: [...authors.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 5),
  };
}

/** Finished books of the year and the year before; completion days are plain dates. */
export async function finishedBooks(
  db: PrismaClient,
  userId: string,
  year: number,
): Promise<FinishedBook[]> {
  const rows = await db.bookEntry.findMany({
    where: {
      userId,
      status: 'COMPLETED',
      completedAt: {
        gte: new Date(Date.UTC(year - 1, 0, 1)),
        lt: new Date(Date.UTC(year + 1, 0, 1)),
      },
    },
    select: {
      rating: true,
      pagesRead: true,
      totalPages: true,
      completedAt: true,
      work: { select: { id: true, title: true, authors: true, coverId: true, coverUrl: true } },
      edition: { select: { title: true, coverId: true, coverUrl: true } },
    },
    orderBy: { completedAt: 'asc' },
  });
  return rows.map((row) => ({
    id: row.work.id,
    title: row.edition?.title || row.work.title,
    authors: row.work.authors,
    coverUrl:
      displayCover(row.edition?.coverId ?? null, row.edition?.coverUrl ?? null) ??
      displayCover(row.work.coverId, row.work.coverUrl),
    rating: row.rating,
    pages: row.totalPages || row.pagesRead || null,
    completedAt: row.completedAt!.toISOString().slice(0, 10),
  }));
}

/** Years with at least one finished book, for the year picker. */
export async function bookYears(db: PrismaClient, userId: string) {
  const rows = await db.$queryRaw<{ year: number }[]>`
    SELECT DISTINCT EXTRACT(YEAR FROM "completedAt")::int AS "year" FROM "BookEntry"
    WHERE "userId" = ${userId}::uuid AND "status" = 'COMPLETED' AND "completedAt" IS NOT NULL`;
  return rows.map((row) => row.year);
}
