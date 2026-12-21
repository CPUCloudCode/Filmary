import type { LibraryStats, VersusRound } from '@taleshelf/contracts';

export type VersusEntry = {
  mediaId: string;
  status: string | null;
  rating: number | null;
  favorite: boolean;
};
/** A watched title counts as a tip from this score on (1–100). */
export const LOVED = 75;
const SEEN = new Set(['COMPLETED', 'REWATCHING']);
const LIMIT = 12;

/**
 * Library overlap of the duel: both sides' lists, what both plan, mutual tips (one watched and
 * loved it, the other plans it) and shared favourites. `theirs` holds only released entries.
 */
export function versusLibrary(mine: VersusEntry[], theirs: VersusEntry[], theirFavorites: boolean) {
  const listed = (rows: VersusEntry[]) => rows.filter((row) => row.status !== null);
  const own = new Map(mine.map((row) => [row.mediaId, row]));
  const other = new Map(theirs.map((row) => [row.mediaId, row]));
  const mineListed = listed(mine);
  const theirsListed = listed(theirs);
  const shared = theirsListed.filter((row) => own.get(row.mediaId)?.status != null).length;
  const both = (
    a: VersusEntry | undefined,
    b: VersusEntry | undefined,
    test: (e: VersusEntry) => boolean,
  ) => !!a && !!b && test(a) && test(b);
  const planned = (row: VersusEntry) => row.status === 'PLANNING';
  const loved = (row: VersusEntry) => SEEN.has(row.status ?? '') && (row.rating ?? 0) >= LOVED;
  const tips = (from: VersusEntry[], to: Map<string, VersusEntry>) =>
    from
      .filter((row) => loved(row) && to.get(row.mediaId)?.status === 'PLANNING')
      .sort((a, b) => b.rating! - a.rating! || a.mediaId.localeCompare(b.mediaId))
      .slice(0, LIMIT)
      .map((row) => ({ mediaId: row.mediaId, score: row.rating! }));
  return {
    mine: mineListed.length,
    theirs: theirsListed.length,
    shared,
    bothPlanned: theirsListed
      .filter((row) => both(row, own.get(row.mediaId), planned))
      .map((row) => row.mediaId)
      .sort()
      .slice(0, LIMIT),
    tipsForMe: tips(theirs, own),
    tipsForThem: tips(mine, other),
    bothFavorites: theirFavorites
      ? theirs
          .filter((row) => row.favorite && own.get(row.mediaId)?.favorite)
          .map((row) => row.mediaId)
          .sort()
          .slice(0, LIMIT)
      : [],
  };
}

/** Head-to-head numbers; `theirs` is null without the stats release. */
export function versusRounds(
  mine: LibraryStats,
  theirs: LibraryStats | null,
  theirFavorites: boolean,
): VersusRound[] {
  const pick = (stats: LibraryStats | null, read: (s: LibraryStats) => number | null) =>
    stats ? read(stats) : null;
  const round = (
    key: VersusRound['key'],
    read: (s: LibraryStats) => number | null,
    unit: VersusRound['unit'] = 'count',
    lowerWins = false,
  ): VersusRound => ({ key, mine: read(mine), theirs: pick(theirs, read), unit, lowerWins });
  return [
    round('watchTime', (s) => s.watchMinutes, 'minutes'),
    round('movies', (s) => s.byType.MOVIE.completed),
    round('shows', (s) => s.byType.TV.completed),
    round('episodes', (s) => s.uniqueEpisodes),
    round('rated', (s) => s.rated),
    {
      ...round('favorites', (s) => s.favorites),
      theirs: theirFavorites ? pick(theirs, (s) => s.favorites) : null,
    },
    round('critic', (s) => s.meanScore, 'score', true),
  ];
}

export { versusWinner as roundWinner } from '@taleshelf/contracts';

type Entity = { kind: string; externalId: string };
/** Favourite people, companies and networks: shared ones and a few of theirs to discover. */
export function versusPeople<T extends Entity>(mine: T[], theirs: T[]) {
  const key = (row: Entity) => row.kind + ':' + row.externalId;
  const own = new Set(mine.map(key));
  const other = new Set(theirs.map(key));
  const shared = theirs.filter((row) => own.has(key(row)));
  return {
    shared: shared.slice(0, LIMIT),
    mineOnly: mine.filter((row) => !other.has(key(row))).length,
    theirsOnly: theirs.length - shared.length,
    discover: theirs.filter((row) => !own.has(key(row))).slice(0, 8),
  };
}
