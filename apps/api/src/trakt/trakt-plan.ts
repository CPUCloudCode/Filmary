import type { TraktSettings } from '@taleshelf/contracts';
import { emptyState, type AccountState, type MergeRules } from '../tmdb/merge.js';

/**
 * Pure planning for the Trakt sync. Ratings, watchlist and favourites use the merge rules of the
 * TMDB sync (state of the last sync as baseline). History is compared per title (or episode) and
 * day: what one side has more often on a day is missing on the other. History never removes.
 */

type Direction = 'OFF' | 'IMPORT' | 'EXPORT' | 'TWO_WAY';

/** Trakt rates in whole points 1–10; TaleShelf in 1–100. */
export const traktScale = (value: number | null) =>
  value === null ? null : Math.max(1, Math.min(10, Math.round(value / 10)));

/** Trakt settings in the shape of the shared merge rules (`TMDB` stands for the remote side). */
export function traktRules(settings: TraktSettings): MergeRules {
  const remote = <T extends string>(value: T) => (value === 'TRAKT' ? 'TMDB' : value);
  return {
    mode: settings.mode,
    syncRatings: settings.syncRatings,
    syncFavorites: settings.syncFavorites,
    syncWatchlist: settings.syncWatchlist,
    ratingsDirection: settings.ratingsDirection,
    favoritesDirection: settings.favoritesDirection,
    watchlistDirection: settings.watchlistDirection,
    initialPolicy: remote(settings.initialPolicy) as MergeRules['initialPolicy'],
    conflictPolicy: remote(settings.conflictPolicy) as MergeRules['conflictPolicy'],
    syncRemovals: settings.syncRemovals,
  };
}

export function historyDirection(settings: TraktSettings): Direction {
  if (settings.mode === 'OFF' || !settings.syncHistory) return 'OFF';
  return settings.historyDirection === 'INHERIT' ? settings.mode : settings.historyDirection;
}
export const pulls = (direction: Direction) => direction === 'IMPORT' || direction === 'TWO_WAY';
export const pushes = (direction: Direction) => direction === 'EXPORT' || direction === 'TWO_WAY';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const tmdbOf = (item: unknown) => {
  const ids = isObject(item) && isObject(item.ids) ? item.ids : {};
  return typeof ids.tmdb === 'number' && Number.isInteger(ids.tmdb) && ids.tmdb > 0
    ? String(ids.tmdb)
    : null;
};

export interface RemoteTitle {
  type: 'MOVIE' | 'TV';
  tmdb: string;
  state: AccountState;
}
/**
 * Ratings, watchlist and favourites rows (movies and shows) as one state per title. Items Trakt
 * knows without a TMDB id cannot be matched and are counted.
 */
export function remoteStates(rows: { ratings?: Json[]; watchlist?: Json[]; favorites?: Json[] }) {
  const titles = new Map<string, RemoteTitle>();
  let unmatched = 0;
  const each = (list: Json[] | undefined, apply: (state: AccountState, row: Json) => void) => {
    const seen = new Set<string>();
    for (const row of list ?? []) {
      const type = row.movie ? 'MOVIE' : row.show && !row.season && !row.episode ? 'TV' : null;
      if (!type) continue;
      const tmdb = tmdbOf(type === 'MOVIE' ? row.movie : row.show);
      if (!tmdb) {
        unmatched++;
        continue;
      }
      const key = type + ':' + tmdb;
      if (seen.has(key)) throw new Error('Doppelter Titel in einer Trakt-Kontoliste.');
      seen.add(key);
      const title = titles.get(key) ?? { type, tmdb, state: emptyState() };
      apply(title.state, row);
      titles.set(key, title);
    }
  };
  each(rows.ratings, (state, row) => {
    if (
      typeof row.rating !== 'number' ||
      !Number.isInteger(row.rating) ||
      row.rating < 1 ||
      row.rating > 10
    )
      throw new Error('Ungültige Bewertung in einer Trakt-Kontoliste.');
    state.rating = row.rating * 10;
  });
  each(rows.watchlist, (state) => (state.watchlist = true));
  each(rows.favorites, (state) => (state.favorite = true));
  return { titles, unmatched };
}

/** A TaleShelf viewing with what Trakt needs to address it. */
export interface LocalViewing {
  id: string;
  type: 'MOVIE' | 'TV';
  tmdb: string | null;
  season: number | null;
  number: number | null;
  watchedAt: Date;
  precision: string;
  backfill: boolean;
  /** Already sent to Trakt, found there or unknown to Trakt. */
  known: boolean;
}
const day = (value: Date | string) => new Date(value).toISOString().slice(0, 10);
/**
 * Trakt stores plays of unknown date at the Unix epoch; TaleShelf keeps them undated (backfill).
 * Both meet under the day "undated", so such a play is imported once and never sent back.
 */
const UNDATED = 'undated';
const unknownTraktDate = (value: string) => {
  const time = Date.parse(value);
  return time >= 0 && time < 86_400_000;
};
const localKey = (viewing: LocalViewing) => {
  const when = viewing.backfill ? UNDATED : day(viewing.watchedAt);
  return viewing.type === 'MOVIE'
    ? 'MOVIE:' + viewing.tmdb + ':' + when
    : 'TV:' + viewing.tmdb + ':' + viewing.season + 'x' + viewing.number + ':' + when;
};
function remoteKey(row: Json): string | null {
  if (typeof row.watched_at !== 'string' || Number.isNaN(Date.parse(row.watched_at))) return null;
  const when = unknownTraktDate(row.watched_at) ? UNDATED : day(row.watched_at);
  if (row.movie) {
    const tmdb = tmdbOf(row.movie);
    return tmdb ? 'MOVIE:' + tmdb + ':' + when : null;
  }
  const tmdb = tmdbOf(row.show);
  const episode = isObject(row.episode) ? row.episode : null;
  if (!tmdb || !episode || typeof episode.season !== 'number' || typeof episode.number !== 'number')
    return null;
  return 'TV:' + tmdb + ':' + episode.season + 'x' + episode.number + ':' + when;
}
/** Exact viewings can go to Trakt; month/year-only and undated ones cannot. */
export const exportable = (viewing: LocalViewing) =>
  viewing.precision === 'DAY' && !viewing.backfill && !!viewing.tmdb;

/**
 * Compares Trakt plays with TaleShelf viewings per title/episode and day.
 * - import: Trakt plays (since `since`, all when null) that TaleShelf lacks on that day.
 * - export: unsent exact TaleShelf viewings Trakt lacks; `present` ones Trakt already has.
 */
export function planHistory(
  remote: Json[],
  local: LocalViewing[],
  options: { pull: boolean; push: boolean; since: Date | null },
) {
  const remoteCount = new Map<string, number>();
  const remoteRows = new Map<string, Json[]>();
  const seen = new Set<unknown>();
  for (const row of remote) {
    if (row.id !== undefined) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
    }
    const key = remoteKey(row);
    if (!key) continue;
    remoteCount.set(key, (remoteCount.get(key) ?? 0) + 1);
    remoteRows.set(key, [...(remoteRows.get(key) ?? []), row]);
  }
  const localCount = new Map<string, number>();
  const candidates = new Map<string, LocalViewing[]>();
  let inexact = 0;
  for (const viewing of local) {
    if (!viewing.tmdb) continue;
    const key = localKey(viewing);
    localCount.set(key, (localCount.get(key) ?? 0) + 1);
    if (viewing.known) continue;
    if (!exportable(viewing)) {
      inexact++;
      continue;
    }
    candidates.set(key, [...(candidates.get(key) ?? []), viewing]);
  }
  const imports: Json[] = [];
  if (options.pull)
    for (const [key, rows] of remoteRows) {
      const missing = rows.length - (localCount.get(key) ?? 0);
      if (missing <= 0) continue;
      const recent = rows.filter(
        (row) => !options.since || Date.parse(String(row.watched_at)) >= options.since.getTime(),
      );
      imports.push(...recent.slice(0, missing));
    }
  const exports: string[] = [];
  const present: string[] = [];
  if (options.push)
    for (const [key, viewings] of candidates) {
      const missing = (localCount.get(key) ?? 0) - (remoteCount.get(key) ?? 0);
      const sorted = [...viewings].sort((a, b) => a.watchedAt.getTime() - b.watchedAt.getTime());
      const send = Math.max(0, Math.min(missing, sorted.length));
      exports.push(...sorted.slice(sorted.length - send).map((viewing) => viewing.id));
      present.push(...sorted.slice(0, sorted.length - send).map((viewing) => viewing.id));
    }
  return { imports, exports, present, inexact: options.push ? inexact : 0 };
}

/** History write body for Trakt: movies and episodes grouped by show and season. */
export function historyBody(viewings: LocalViewing[]) {
  const movies: Json[] = [];
  const shows = new Map<string, Map<number, Json[]>>();
  for (const viewing of viewings) {
    if (!viewing.tmdb) continue;
    const watched_at = viewing.watchedAt.toISOString();
    if (viewing.type === 'MOVIE') {
      movies.push({ ids: { tmdb: Number(viewing.tmdb) }, watched_at });
      continue;
    }
    if (viewing.season === null || viewing.number === null) continue;
    const seasons = shows.get(viewing.tmdb) ?? new Map<number, Json[]>();
    seasons.set(viewing.season, [
      ...(seasons.get(viewing.season) ?? []),
      { number: viewing.number, watched_at },
    ]);
    shows.set(viewing.tmdb, seasons);
  }
  return {
    movies,
    shows: [...shows].map(([tmdb, seasons]) => ({
      ids: { tmdb: Number(tmdb) },
      seasons: [...seasons].map(([number, episodes]) => ({ number, episodes })),
    })),
  };
}

/** TMDB ids Trakt did not know in a write answer (movies and shows). */
export function notFound(answer: Json) {
  const missing = isObject(answer.not_found) ? answer.not_found : {};
  const ids = (list: unknown) =>
    new Set(
      (Array.isArray(list) ? list : []).map((item) => tmdbOf(item)).filter(Boolean) as string[],
    );
  return { movies: ids(missing.movies), shows: ids(missing.shows) };
}
