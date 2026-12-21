import type { SeasonProgress } from '@taleshelf/contracts';

/** "Watched up to season X, episode Y"; episode 0 means the season has not been started. */
export interface EpisodePosition {
  season: number;
  episode: number;
}

/**
 * Converts a watched-episode count into the last watched season/episode. A count on a season
 * boundary fits two positions (finale of one season, start of the next); `preferred` picks the
 * season the user just chose so the choice does not jump back.
 */
export function positionFromCount(
  seasons: SeasonProgress[],
  count: number,
  preferred?: number | null,
): EpisodePosition {
  if (preferred != null) {
    const start = countFromPosition(seasons, { season: preferred, episode: 0 });
    const season = seasons.find((item) => item.season === preferred);
    if (season && count >= start && count <= start + season.episodes)
      return { season: preferred, episode: count - start };
  }
  if (seasons.length === 0 || count <= 0) return { season: seasons[0]?.season ?? 1, episode: 0 };
  let before = 0;
  for (const [index, season] of seasons.entries()) {
    // A count that ends exactly on a season boundary stays on that season's finale.
    if (count <= before + season.episodes || index === seasons.length - 1)
      return { season: season.season, episode: count - before };
    before += season.episodes;
  }
  return { season: seasons[0]!.season, episode: 0 };
}

/** Converts a season/episode position into the number of watched episodes. */
export function countFromPosition(seasons: SeasonProgress[], position: EpisodePosition) {
  let count = 0;
  for (const season of seasons) {
    if (season.season === position.season)
      return count + Math.max(0, Math.min(position.episode, season.episodes));
    count += season.episodes;
  }
  return Math.max(0, position.episode);
}
