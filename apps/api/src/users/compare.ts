import { COMPARE_MINIMUM } from '@taleshelf/contracts';

export type ComparedEntry = { mediaId: string; type: 'MOVIE' | 'TV'; rating: number | null };
export type Pair = { mediaId: string; mine: number; theirs: number };

/** Pearson correlation; null without variation on either side. */
export function correlation(pairs: Pair[]) {
  if (pairs.length < 2) return null;
  const meanA = pairs.reduce((sum, pair) => sum + pair.mine, 0) / pairs.length;
  const meanB = pairs.reduce((sum, pair) => sum + pair.theirs, 0) / pairs.length;
  let covariance = 0;
  let varianceA = 0;
  let varianceB = 0;
  for (const pair of pairs) {
    covariance += (pair.mine - meanA) * (pair.theirs - meanB);
    varianceA += (pair.mine - meanA) ** 2;
    varianceB += (pair.theirs - meanB) ** 2;
  }
  if (varianceA === 0 || varianceB === 0) return null;
  return covariance / Math.sqrt(varianceA * varianceB);
}

/**
 * Compares two rating sets. Correlation ignores how strictly someone scores in general, so a
 * generous and a strict person who like the same things still match; the average offset is
 * reported separately and used to judge agreement and disagreement of single titles.
 */
export function compareRatings(
  mine: ComparedEntry[],
  theirs: ComparedEntry[],
  /** Further own titles (e.g. favourite-only) that suggestions must skip. */
  known: ReadonlySet<string> = new Set(),
) {
  const own = new Map(mine.map((entry) => [entry.mediaId, entry]));
  const shared = theirs.filter((entry) => own.has(entry.mediaId));
  const pairs: Pair[] = shared.flatMap((entry) => {
    const mineRating = own.get(entry.mediaId)!.rating;
    return entry.rating !== null && mineRating !== null
      ? [{ mediaId: entry.mediaId, mine: mineRating, theirs: entry.rating }]
      : [];
  });
  const byType = { MOVIE: 0, TV: 0 };
  for (const pair of pairs) byType[own.get(pair.mediaId)!.type]++;
  const offset = pairs.length
    ? pairs.reduce((sum, pair) => sum + (pair.theirs - pair.mine), 0) / pairs.length
    : null;
  const r = pairs.length >= COMPARE_MINIMUM ? correlation(pairs) : null;
  const gap = (pair: Pair) => Math.abs(pair.theirs - (offset ?? 0) - pair.mine);
  const agree = [...pairs]
    .sort(
      (a, b) =>
        gap(a) - gap(b) ||
        b.mine + b.theirs - (a.mine + a.theirs) ||
        a.mediaId.localeCompare(b.mediaId),
    )
    .filter((pair) => gap(pair) <= 10)
    .slice(0, 6);
  const disagree = [...pairs]
    .sort((a, b) => gap(b) - gap(a) || a.mediaId.localeCompare(b.mediaId))
    .filter((pair) => gap(pair) >= 20)
    .slice(0, 6);
  // Titles they love (top quarter of their own scores, at least 70) missing from the library.
  const theirRatings = theirs
    .map((entry) => entry.rating)
    .filter((rating): rating is number => rating !== null)
    .sort((a, b) => a - b);
  const threshold = Math.max(70, theirRatings[Math.floor(theirRatings.length * 0.75)] ?? 70);
  const forYou = theirs
    .filter(
      (entry) =>
        entry.rating !== null &&
        entry.rating >= threshold &&
        !own.has(entry.mediaId) &&
        !known.has(entry.mediaId),
    )
    .sort((a, b) => b.rating! - a.rating! || a.mediaId.localeCompare(b.mediaId))
    .slice(0, 12)
    .map((entry) => ({ mediaId: entry.mediaId, theirs: entry.rating! }));
  return {
    sharedTitles: shared.length,
    sharedRated: pairs.length,
    byType,
    match: r === null ? null : Math.round(((r + 1) / 2) * 100),
    offset: offset === null ? null : Math.round(offset * 10) / 10,
    agree,
    disagree,
    forYou,
  };
}

/** Most frequent genres of a set of titles, by count. */
export function topGenres(genres: Map<string, string[]>, mediaIds: string[], limit = 6) {
  const counts = new Map<string, number>();
  for (const id of mediaIds)
    for (const genre of genres.get(id) ?? []) counts.set(genre, (counts.get(genre) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([genre]) => genre);
}
