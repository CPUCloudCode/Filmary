import type { PublishedListHomeReason, PublishedListProgress } from '@taleshelf/contracts';
import { themesOf } from '../for-you/scoring.js';

export interface ListSignal {
  id: string;
  saved: boolean;
  count: number;
  progress: PublishedListProgress;
  /** −1…1: how well the genres on the list match the own taste. */
  taste: number;
  /** Votes on the list. */
  score: number;
}
/** From here on a list counts as started; a single known film on a long list does not. */
const STARTED = 0.1;
const TASTE = 0.25;

/** How well a list matches: films and series by genre, books by whether one reads at all. */
export function listTaste(
  themes: ReadonlyMap<string, number>,
  genres: { genreId: string; titles: number }[],
  { media, books, reads }: { media: number; books: number; reads: boolean },
) {
  let sum = 0;
  let weight = 0;
  for (const { genreId, titles } of genres) {
    const own = themesOf(genreId).map((theme) => themes.get(theme) ?? 0);
    sum += titles * (own.reduce((total, value) => total + value, 0) / own.length);
    weight += titles;
  }
  const total = media + books;
  if (!total) return 0;
  return ((weight ? sum / weight : 0) * media + (reads ? 0.35 : -0.2) * books) / total;
}

/**
 * Lists for the home page: saved ones first, then what is under way, then taste; votes decide
 * between similar ones. Finished lists have nothing left to offer and drop out.
 */
export function rankLists(lists: ListSignal[], limit: number) {
  return lists
    .filter(({ count, progress }) => count > 0 && progress.done < count)
    .map((list) => {
      const share = (list.progress.done + list.progress.started / 2) / list.count;
      const started = share >= STARTED;
      const reason: PublishedListHomeReason = list.saved
        ? 'SAVED'
        : started
          ? 'STARTED'
          : list.taste >= TASTE
            ? 'TASTE'
            : 'POPULAR';
      const value =
        (list.saved ? 3 : 0) +
        (started ? 0.6 + share : 0) +
        Math.max(-0.5, list.taste) +
        0.15 * Math.log10(1 + Math.max(0, list.score));
      return { id: list.id, reason, value };
    })
    .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map(({ id, reason }) => ({ id, reason }));
}
