import type { BookStats, Visibility } from '@taleshelf/contracts';
import { readingStatus } from '@taleshelf/contracts';
import type { PrismaClient } from '../platform.js';
import { displayCover } from './serialization.js';

const mean = (values: number[]) =>
  values.length
    ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
    : null;
function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

/**
 * Reading statistics of a shelf for one audience: only entries the viewer may see count. A shelf
 * holds at most a few thousand rows, so they are read once (indexed by owner) and summed here.
 */
export async function bookStats(
  db: PrismaClient,
  ownerId: string,
  audience: Visibility[],
  now = new Date(),
): Promise<BookStats> {
  const entries = await db.bookEntry.findMany({
    where: { userId: ownerId, visibility: { in: audience } },
    select: {
      status: true,
      rating: true,
      pagesRead: true,
      totalPages: true,
      rereadCount: true,
      favorite: true,
      completedAt: true,
      work: { select: { id: true, title: true, authors: true, coverId: true, coverUrl: true } },
      edition: { select: { title: true, coverId: true, coverUrl: true } },
    },
  });
  // Pure favourites (no status) are not on the shelf: they only count as favourites.
  const rows = entries.flatMap((row) => (row.status ? [{ ...row, status: row.status }] : []));
  const statuses = new Map<string, number>();
  for (const row of rows) statuses.set(row.status, (statuses.get(row.status) ?? 0) + 1);
  const completed = rows.filter((row) => row.status === 'COMPLETED');
  const ratings = rows.flatMap((row) => (row.rating ? [row.rating] : []));
  const buckets = new Map<number, number>();
  for (const rating of ratings) {
    const bucket = Math.min(100, Math.ceil(rating / 10) * 10);
    buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1);
  }
  const months: string[] = [];
  for (let offset = 11; offset >= 0; offset--)
    months.push(
      new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 15))
        .toISOString()
        .slice(0, 7),
    );
  const monthly = new Map(months.map((month) => [month, { books: 0, pages: 0 }]));
  const year = now.getUTCFullYear();
  const yearly = new Map([year, year - 1].map((year) => [year, { year, books: 0, pages: 0 }]));
  let pages = 0;
  for (const row of rows) {
    const total = row.totalPages ?? 0;
    // Finished books count with their page count, rereads once more each.
    pages +=
      (row.status === 'COMPLETED' ? total || row.pagesRead : row.pagesRead) +
      row.rereadCount * total;
    if (row.status !== 'COMPLETED' || !row.completedAt) continue;
    const day = row.completedAt.toISOString().slice(0, 10);
    const annual = yearly.get(row.completedAt.getUTCFullYear());
    if (annual) {
      annual.books += 1;
      annual.pages += total || row.pagesRead;
    }
    const month = monthly.get(day.slice(0, 7));
    if (month) {
      month.books += 1;
      month.pages += total || row.pagesRead;
    }
  }
  const authors = new Map<string, { count: number; ratings: number[] }>();
  for (const row of rows)
    for (const name of new Set(row.work.authors)) {
      const current = authors.get(name) ?? { count: 0, ratings: [] };
      current.count += 1;
      if (row.rating) current.ratings.push(row.rating);
      authors.set(name, current);
    }
  const withPages = completed.filter((row) => row.totalPages);
  const longest = withPages.reduce<(typeof withPages)[number] | null>(
    (top, row) => (!top || row.totalPages! > top.totalPages! ? row : top),
    null,
  );
  return {
    total: rows.length,
    favorites: entries.filter((row) => row.favorite).length,
    statuses: readingStatus.options
      .filter((status) => statuses.has(status))
      .map((status) => ({ status, count: statuses.get(status)! })),
    completed: completed.length,
    reading: rows.filter((row) => row.status === 'READING' || row.status === 'REREADING').length,
    pages,
    thisYear: yearly.get(year)!.books,
    yearly: [...yearly.values()],
    rereads: rows.reduce((sum, row) => sum + row.rereadCount, 0),
    averagePages: withPages.length
      ? Math.round(withPages.reduce((sum, row) => sum + row.totalPages!, 0) / withPages.length)
      : null,
    rated: ratings.length,
    meanScore: mean(ratings),
    medianScore: median(ratings),
    scores: Array.from({ length: 10 }, (_, index) => (index + 1) * 10).map((bucket) => ({
      bucket,
      count: buckets.get(bucket) ?? 0,
    })),
    monthly: months.map((month) => ({ month, ...monthly.get(month)! })),
    authors: [...authors.entries()]
      .map(([name, value]) => ({
        name,
        count: value.count,
        meanScore: value.ratings.length ? Math.round(mean(value.ratings)!) : null,
      }))
      .sort((a, b) => b.count - a.count || (b.meanScore ?? 0) - (a.meanScore ?? 0))
      .slice(0, 8),
    longest: longest
      ? {
          id: longest.work.id,
          title: longest.edition?.title || longest.work.title,
          coverUrl:
            displayCover(longest.edition?.coverId ?? null, longest.edition?.coverUrl ?? null) ??
            displayCover(longest.work.coverId, longest.work.coverUrl),
          pages: longest.totalPages!,
        }
      : null,
  };
}
