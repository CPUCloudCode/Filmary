import { z } from 'zod';
import type { PrismaClient } from '../platform.js';
import type { TmdbAccountClient } from '@filmary/metadata';

type Rating = { title: string; season: number; episode: number; rating: number };
const key = (title: string, season: number, episode: number) => [title, season, episode].join(':');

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

/** Add scores only to existing own episode progress entries with no local rating. */
export async function fillEpisodeRatings(
  db: PrismaClient,
  userId: string,
  rows: Rating[],
  active: () => Promise<void>,
) {
  if (!rows.length) return;
  const ratings = new Map<string, number>();
  const conflicts = new Set<string>();
  for (const row of rows) {
    const id = key(row.title, row.season, row.episode);
    const old = ratings.get(id);
    if (old !== undefined && old !== row.rating) conflicts.add(id);
    ratings.set(id, row.rating);
  }
  const titles = [...new Set(rows.map(({ title }) => title))];
  for (let start = 0; start < titles.length; start += 100) {
    await active();
    const titlesPage = titles.slice(start, start + 100);
    const filter = { provider: 'tmdb', type: 'TV' as const, externalId: { in: titlesPage } };
    const candidates = await db.episodeProgress.findMany({
      where: { userId, rating: null, episode: { media: { references: { some: filter } } } },
      select: {
        episodeId: true,
        episode: {
          select: {
            number: true,
            season: { select: { number: true } },
            media: { select: { references: { where: filter, select: { externalId: true } } } },
          },
        },
      },
    });
    const byRating = new Map<number, string[]>();
    for (const { episodeId, episode } of candidates) {
      const refs = episode.media.references;
      if (refs.length !== 1) continue;
      const id = key(refs[0]!.externalId, episode.season.number, episode.number);
      const rating = ratings.get(id);
      if (rating === undefined || conflicts.has(id)) continue;
      const ids = byRating.get(rating) ?? [];
      ids.push(episodeId);
      byRating.set(rating, ids);
    }
    if (!byRating.size) continue;
    await active();
    await db.$transaction(
      [...byRating].map(([rating, ids]) =>
        db.episodeProgress.updateMany({
          where: { userId, episodeId: { in: ids }, rating: null },
          data: { rating },
        }),
      ),
    );
  }
}
