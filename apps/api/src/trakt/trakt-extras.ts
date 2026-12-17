import {
  SyncRefused,
  type EpisodeRatingWrite,
  type ExtrasAdapter,
  type RemoteEpisodeRating,
} from '../sync/extras.js';
import { traktEpisodeRatings } from '../sync/episode-ratings.js';
import { TraktLimitError, type TraktUserClient } from './trakt-client.js';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const tmdbOf = (value: unknown) => {
  const ids = isObject(value) && isObject(value.ids) ? value.ids : {};
  return typeof ids.tmdb === 'number' && Number.isSafeInteger(ids.tmdb) && ids.tmdb > 0
    ? String(ids.tmdb)
    : null;
};
/** "show:season:episode" keys Trakt reported as unknown in a ratings write. */
function unknownEpisodes(result: Json, rows: EpisodeRatingWrite[]) {
  const missing = isObject(result.not_found) ? result.not_found : {};
  const shows = new Set(
    (Array.isArray(missing.shows) ? missing.shows : []).flatMap((show) => {
      const id = tmdbOf(show);
      return id ? [id] : [];
    }),
  );
  const episodes = Array.isArray(missing.episodes) ? missing.episodes.length : 0;
  // Trakt only lists unknown shows by id; unknown episodes of a known show leave the whole batch
  // unconfirmed, so its baseline stays and the next run compares again.
  return new Set(
    rows
      .filter((row) => shows.has(row.show) || episodes > 0)
      .map((row) => row.show + ':' + row.season + ':' + row.episode),
  );
}
function ratingBody(rows: EpisodeRatingWrite[], withRating: boolean) {
  const shows = new Map<string, Map<number, { number: number; rating?: number }[]>>();
  for (const row of rows) {
    const seasons = shows.get(row.show) ?? new Map();
    const episodes = seasons.get(row.season) ?? [];
    episodes.push({
      number: row.episode,
      ...(withRating && row.value !== null ? { rating: Math.round(row.value / 10) } : {}),
    });
    seasons.set(row.season, episodes);
    shows.set(row.show, seasons);
  }
  return {
    shows: [...shows].map(([show, seasons]) => ({
      ids: { tmdb: Number(show) },
      seasons: [...seasons].map(([number, episodes]) => ({ number, episodes })),
    })),
  };
}
const itemBody = (keys: string[]) => {
  const movies: Json[] = [];
  const shows: Json[] = [];
  for (const key of keys) {
    const [type, id] = key.split(':');
    (type === 'MOVIE' ? movies : shows).push({ ids: { tmdb: Number(id) } });
  }
  return { movies, shows };
};
const refused = async <T>(write: () => Promise<T>) => {
  try {
    return await write();
  } catch (error) {
    if (error instanceof TraktLimitError) throw new SyncRefused(error.message);
    throw error;
  }
};

/** Trakt side of the list and episode rating sync (whole points, private new lists). */
export function traktExtras(client: TraktUserClient): ExtrasAdapter {
  return {
    provider: 'trakt',
    precision: 10,
    async episodeRatings(): Promise<RemoteEpisodeRating[]> {
      return traktEpisodeRatings(await client.episodeRatings()).map((row) => ({
        show: row.title,
        season: row.season,
        episode: row.episode,
        value: row.rating,
      }));
    },
    async writeEpisodeRatings(rows) {
      const rejected = new Set<string>();
      const set = rows.filter((row) => row.value !== null);
      const removed = rows.filter((row) => row.value === null);
      if (set.length)
        for (const key of unknownEpisodes(
          await refused(() => client.write('/sync/ratings', ratingBody(set, true))),
          set,
        ))
          rejected.add(key);
      if (removed.length)
        for (const key of unknownEpisodes(
          await refused(() => client.write('/sync/ratings/remove', ratingBody(removed, false))),
          removed,
        ))
          rejected.add(key);
      return rejected;
    },
    async lists() {
      const lists = await client.ownLists();
      const result = [];
      for (const list of lists) {
        const items = (await client.listItems(list.id)).flatMap((row) => {
          const type = row.type === 'movie' ? 'MOVIE' : row.type === 'show' ? 'TV' : null;
          const id = type ? tmdbOf(type === 'MOVIE' ? row.movie : row.show) : null;
          return type && id ? [type + ':' + id] : [];
        });
        result.push({ ...list, items: [...new Set(items)] });
      }
      return result;
    },
    createList: (name, description) => refused(() => client.createList(name, description)),
    updateList: (id, name, description) => refused(() => client.updateList(id, name, description)),
    async addItems(id, keys) {
      const result = await refused(() => client.listWrite(id, 'add', itemBody(keys)));
      const missing = isObject(result.not_found) ? result.not_found : {};
      const unknown = new Set<string>();
      for (const [field, type] of [
        ['movies', 'MOVIE'],
        ['shows', 'TV'],
      ] as const)
        for (const item of Array.isArray(missing[field]) ? missing[field] : []) {
          const tmdb = tmdbOf(item);
          if (tmdb) unknown.add(type + ':' + tmdb);
        }
      return unknown;
    },
    async removeItems(id, keys) {
      await refused(() => client.listWrite(id, 'remove', itemBody(keys)));
    },
  };
}
