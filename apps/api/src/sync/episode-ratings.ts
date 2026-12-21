import { z } from 'zod';
import type { TmdbAccountClient } from '@taleshelf/metadata';

/** Episode ratings as the providers list them (show TMDB id, Taleshelf scale 1–100). */
type Rating = { title: string; season: number; episode: number; rating: number };

export async function tmdbEpisodeRatings(
  client: TmdbAccountClient,
  account: number,
  session: string,
  active: () => Promise<void>,
) {
  const rows: Rating[] = [];
  for (let page = 1, pages = 1; page <= pages && page <= 100; page++) {
    await active();
    const data = await client.ratedEpisodes(account, session, page);
    pages = data.total_pages;
    for (const row of data.results)
      if (row.season_number > 0 && row.episode_number > 0)
        rows.push({
          title: String(row.show_id),
          season: row.season_number,
          episode: row.episode_number,
          rating: Math.round(row.rating * 10),
        });
  }
  return rows;
}

const traktEpisode = z.object({
  rating: z.number().int().min(1).max(10),
  show: z.object({ ids: z.object({ tmdb: z.number().int().positive() }) }),
  episode: z.object({ season: z.number().int().positive(), number: z.number().int().positive() }),
});
export function traktEpisodeRatings(rows: unknown[]): Rating[] {
  return rows.flatMap((row) => {
    const result = traktEpisode.safeParse(row);
    if (!result.success) return [];
    const item = result.data;
    return [
      {
        title: String(item.show.ids.tmdb),
        season: item.episode.season,
        episode: item.episode.number,
        rating: item.rating * 10,
      },
    ];
  });
}
