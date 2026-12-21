import type { TmdbAccountClient } from '@taleshelf/metadata';

/** Upper bounds per request so a huge account cannot occupy the API for long. */
const MAX_PAGES = 100;
const MAX_LISTS = 100;

type Counted = { total_results: number };
const total = (page: Counted) => page.total_results;

/** First pages only: TMDB reports the totals there. */
export async function remoteCounts(client: TmdbAccountClient, accountId: number, session: string) {
  const count = (category: string, type: 'movies' | 'tv') =>
    client.page(accountId, session, category, type, 1).then(total);
  const [ratedMovies, ratedTv, favMovies, favTv, watchMovies, watchTv, lists, episodes] =
    await Promise.all([
      count('rated', 'movies'),
      count('rated', 'tv'),
      count('favorite', 'movies'),
      count('favorite', 'tv'),
      count('watchlist', 'movies'),
      count('watchlist', 'tv'),
      client.lists(accountId, session, 1).then(total),
      client.ratedEpisodes(accountId, session, 1).then(total),
    ]);
  return {
    ratings: ratedMovies + ratedTv,
    favorites: favMovies + favTv,
    watchlist: watchMovies + watchTv,
    lists,
    episodeRatings: episodes,
  };
}

const year = (value: string | null | undefined) =>
  value && /^\d{4}/.test(value) ? Number(value.slice(0, 4)) : null;

/**
 * Own lists and episode ratings in the shapes of the Trakt export, so they run through the
 * reviewable transfer pipeline (preview, conflicts, undo). TMDB rates in half points from 0.5.
 */
export async function extrasSnapshot(
  client: TmdbAccountClient,
  accountId: number,
  session: string,
  wanted: { lists: boolean; episodeRatings: boolean },
) {
  const snapshot: Record<string, unknown[]> = {};
  if (wanted.lists) {
    const lists: { id: number | string; name: string; description: string; count: number }[] = [];
    for (let page = 1, pages = 1; page <= pages && page <= MAX_PAGES; page++) {
      const data = await client.lists(accountId, session, page);
      pages = data.total_pages;
      for (const list of data.results)
        if (lists.length < MAX_LISTS)
          lists.push({
            id: list.id,
            name: list.name.trim().slice(0, 100) || 'TMDB ' + list.id,
            description: (list.description ?? '').slice(0, 500),
            count: list.item_count ?? 0,
          });
    }
    snapshot.lists = lists.map((list) => ({
      name: list.name,
      description: list.description,
      item_count: list.count,
      ids: { slug: 'tmdb-' + String(list.id).toLowerCase() },
    }));
    for (const list of lists) {
      const items: unknown[] = [];
      for (let page = 1, pages = 1; page <= pages && page <= MAX_PAGES; page++) {
        const data = await client.list(list.id, session, page);
        pages = data.total_pages ?? 1;
        for (const item of data.items) {
          const type =
            item.media_type === 'tv' ? 'show' : item.media_type === 'movie' ? 'movie' : null;
          if (!type) continue;
          items.push({
            rank: items.length + 1,
            type,
            [type]: {
              title: item.title ?? item.name ?? '',
              year: year(item.release_date ?? item.first_air_date),
              ids: { tmdb: item.id },
            },
          });
        }
      }
      snapshot['trakt-list-tmdb-' + String(list.id).toLowerCase()] = items;
    }
  }
  if (wanted.episodeRatings) {
    const ratings: unknown[] = [];
    for (let page = 1, pages = 1; page <= pages && page <= MAX_PAGES; page++) {
      const data = await client.ratedEpisodes(accountId, session, page);
      pages = data.total_pages;
      for (const row of data.results)
        if (row.season_number > 0 && row.episode_number > 0)
          ratings.push({
            rated_at: new Date().toISOString(),
            rating: Math.max(1, row.rating),
            type: 'episode',
            show: { title: '', year: null, ids: { tmdb: row.show_id } },
            episode: { season: row.season_number, number: row.episode_number },
          });
    }
    snapshot.ratings = ratings;
  }
  return snapshot;
}
