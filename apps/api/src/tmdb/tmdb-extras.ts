import { TmdbError, type TmdbAccountClient, type TmdbListClient } from '@taleshelf/metadata';
import { tmdbEpisodeRatings } from '../sync/episode-ratings.js';
import { SyncRefused, type ExtrasAdapter } from '../sync/extras.js';

const MAX_LISTS = 100;
const MAX_PAGES = 500;
type ListItem = { media_type: 'movie' | 'tv'; media_id: number };
const itemOf = (key: string): ListItem => {
  const [type, id] = key.split(':');
  return { media_type: type === 'MOVIE' ? 'movie' : 'tv', media_id: Number(id) };
};
const keyOf = (item: { media_type: string; media_id: number }) =>
  (item.media_type === 'movie' ? 'MOVIE' : 'TV') + ':' + item.media_id;
const refused = async <T>(write: () => Promise<T>) => {
  try {
    return await write();
  } catch (error) {
    if (error instanceof TmdbError && [400, 404, 422].includes(error.status))
      throw new SyncRefused('TMDB hat eine Listenänderung abgelehnt.');
    throw error;
  }
};

/**
 * TMDB side of the list and episode rating sync. Episode ratings use the v3 session (half
 * points); lists need the v4 user approval and are created as private lists.
 */
export function tmdbExtras(options: {
  client: TmdbAccountClient;
  accountId: number;
  session: string;
  lists: { client: TmdbListClient; token: string; account: string; language: string } | null;
  active: () => Promise<void>;
}): ExtrasAdapter {
  const { client, session } = options;
  const v4 = () => {
    if (!options.lists) throw new SyncRefused('Für Listen fehlt die TMDB-Listenfreigabe.');
    return options.lists;
  };
  return {
    provider: 'tmdb',
    precision: 5,
    async episodeRatings() {
      return (await tmdbEpisodeRatings(client, options.accountId, session, options.active)).map(
        (row) => ({ show: row.title, season: row.season, episode: row.episode, value: row.rating }),
      );
    },
    async writeEpisodeRatings(rows) {
      const rejected = new Set<string>();
      for (const row of rows) {
        await options.active();
        const series = Number(row.show);
        try {
          if (row.value === null)
            await client.deleteEpisodeRating(session, series, row.season, row.episode);
          else
            await client.writeEpisodeRating(
              session,
              series,
              row.season,
              row.episode,
              row.value / 10,
            );
        } catch (error) {
          if (!(error instanceof TmdbError) || ![400, 404].includes(error.status)) throw error;
          rejected.add(row.show + ':' + row.season + ':' + row.episode);
        }
      }
      return rejected;
    },
    async lists() {
      const { client: lists, token, account } = v4();
      const own: { id: string; name: string; description: string; items: string[] }[] = [];
      for (let page = 1, pages = 1; page <= pages && own.length < MAX_LISTS; page++) {
        await options.active();
        const data = await lists.lists(account, token, page);
        pages = Math.min(data.total_pages, 10);
        for (const list of data.results)
          own.push({
            id: String(list.id),
            name: list.name,
            description: list.description ?? '',
            items: [],
          });
      }
      for (const list of own.slice(0, MAX_LISTS)) {
        const items = new Set<string>();
        for (let page = 1, pages = 1; page <= pages && page <= MAX_PAGES; page++) {
          await options.active();
          const data = await lists.items(list.id, token, page);
          pages = data.total_pages;
          for (const item of data.results)
            if (item.media_type === 'movie' || item.media_type === 'tv')
              items.add(keyOf({ media_type: item.media_type, media_id: item.id }));
        }
        list.items = [...items];
      }
      return own.slice(0, MAX_LISTS);
    },
    createList(name, description) {
      const { client: lists, token, language } = v4();
      return refused(() => lists.create(token, name, description, language));
    },
    updateList(id, name, description) {
      const { client: lists, token } = v4();
      return refused(() => lists.update(token, id, name, description));
    },
    async addItems(id, keys) {
      const { client: lists, token } = v4();
      const failed = await refused(() => lists.addItems(token, id, keys.map(itemOf)));
      return new Set(failed.map(keyOf));
    },
    async removeItems(id, keys) {
      const { client: lists, token } = v4();
      await refused(() => lists.removeItems(token, id, keys.map(itemOf)));
    },
  };
}
