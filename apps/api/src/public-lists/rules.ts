import { z } from 'zod';
import {
  publishedListEntryInput,
  publishedListEntryKey,
  type PublishedListEntryInput,
} from '@taleshelf/contracts';

const stored = z.array(publishedListEntryInput);

/** Titles of a stored proposal. Merged books may leave a title twice; the first one counts. */
export function entriesOf(value: unknown): PublishedListEntryInput[] {
  const seen = new Set<string>();
  return stored.parse(value).filter((entry) => {
    const key = publishedListEntryKey(entry);
    return !seen.has(key) && !!seen.add(key);
  });
}

const FILLER = new Set(['the', 'and', 'der', 'die', 'das', 'und', 'les', 'des', 'von', 'all']);
const words = (value: string) =>
  new Set(
    value
      .toLocaleLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length >= 3 && !FILLER.has(word)),
  );

function closeness(a: Set<string>, b: Set<string>) {
  const shared = [...a].filter((word) => b.has(word)).length;
  // Half of the shorter title: "MCU" finds "Marvel Cinematic Universe (MCU)".
  return a.size && b.size ? shared / Math.min(a.size, b.size) : 0;
}
/** Lists that share words with one of `titles` in any of their languages, the closest first. */
export function similarTitles<T extends { titles: string[] }>(
  titles: string[],
  lists: T[],
  limit = 5,
) {
  const wanted = titles.map(words);
  return lists
    .map((list) => {
      const own = list.titles.map(words);
      const score = Math.max(0, ...wanted.flatMap((a) => own.map((b) => closeness(a, b))));
      return { list, score };
    })
    .filter(({ score }) => score >= 0.5)
    .sort((a, b) => b.score - a.score || a.list.titles[0]!.localeCompare(b.list.titles[0]!))
    .slice(0, limit)
    .map(({ list }) => list);
}
