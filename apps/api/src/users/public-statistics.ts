import type { Prisma } from '@taleshelf/database';

export const MIN_STATISTICS_MEMBERS = 5;

export const publicStatisticsUser = {
  visibility: 'PUBLIC',
  AND: [
    { privacy: { path: ['library'], equals: 'PUBLIC' } },
    { privacy: { path: ['stats'], equals: 'PUBLIC' } },
  ],
} satisfies Prisma.UserWhereInput;

/** Rate populations and bucket counts are only disclosed above the minimum sample size. */
export function ratingDistribution(ratings: { rating: number | null; _count: { _all: number } }[]) {
  const scored = ratings.reduce((sum, row) => sum + row._count._all, 0);
  if (scored < MIN_STATISTICS_MEMBERS) return { scored: 0, mean: null, scores: [] };
  let total = 0;
  const buckets = Array.from({ length: 10 }, (_, index) => ({
    bucket: (index + 1) * 10,
    count: 0,
  }));
  for (const { rating, _count } of ratings) {
    if (rating === null) continue;
    total += rating * _count._all;
    const bucket = buckets[Math.max(0, Math.min(9, Math.ceil(rating / 10) - 1))]!;
    bucket.count += _count._all;
  }
  return { scored, mean: total / scored, scores: buckets };
}
