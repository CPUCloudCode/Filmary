import type { EpisodeMark } from '@filmary/contracts';

/** One regular episode of a series from the viewer's point of view, in viewing order. */
export type SeenEpisode = { season: number; episode: number; watched: boolean };

/** Furthest episode seen without a gap before it; skipped episodes count as unseen. */
export function furthestSeen(episodes: SeenEpisode[]): EpisodeMark | null {
  let last: EpisodeMark | null = null;
  for (const item of episodes) {
    if (!item.watched) break;
    last = { season: item.season, episode: item.episode };
  }
  return last;
}

/**
 * Whether the viewer may see content that presupposes `mark`. Completed series clear
 * everything. Otherwise the episode must be known and it and every regular episode before it
 * watched; a season up to the mark without imported episodes keeps the content hidden, so
 * missing metadata never counts as "seen".
 */
export function clearsMark(
  episodes: SeenEpisode[],
  unimportedSeasons: number[],
  mark: EpisodeMark,
  completed: boolean,
): boolean {
  if (completed) return true;
  if (unimportedSeasons.some((season) => season <= mark.season)) return false;
  const index = episodes.findIndex(
    (item) => item.season === mark.season && item.episode === mark.episode,
  );
  if (index < 0) return false;
  return episodes.slice(0, index + 1).every((item) => item.watched);
}
