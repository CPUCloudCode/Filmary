import type { WatchEntry, WatchEpisode, WatchPrecision } from '@taleshelf/contracts';
import { localDay } from './progress.js';

export type EventRow = {
  id: string;
  mediaId: string;
  watchedAt: Date;
  runtimeMinutes: number;
  batchId: string | null;
  backfill: boolean;
  datePrecision?: string;
  viewingContext?: string | null;
  episode: {
    id: string;
    number: number;
    title: string;
    season: { number: number };
    translations: { title: string }[];
  } | null;
};
function toEpisode(row: NonNullable<EventRow['episode']>): WatchEpisode {
  return {
    id: row.id,
    season: row.season.number,
    number: row.number,
    title: row.translations[0]?.title || row.title,
  };
}
const order = (episode: WatchEpisode) => episode.season * 100000 + episode.number;
/**
 * Merges viewings into diary entries: episodes logged together (same batch) or watched on the
 * same day for the same series become one entry such as "S1 · E5–E7".
 */
export function groupEvents(events: EventRow[], timezone: string): WatchEntry[] {
  const groups: { events: EventRow[]; day: string }[] = [];
  for (const event of events) {
    const day = localDay(timezone, event.watchedAt);
    const last = groups.at(-1);
    const head = last?.events[0];
    const joins =
      !!last &&
      !!head &&
      !!event.episode &&
      !!head.episode &&
      head.mediaId === event.mediaId &&
      head.viewingContext === event.viewingContext &&
      (head.datePrecision ?? 'DAY') === (event.datePrecision ?? 'DAY') &&
      (head.batchId ? head.batchId === event.batchId : !event.batchId && last.day === day);
    if (joins) last!.events.push(event);
    else groups.push({ events: [event], day });
  }
  return groups.map(({ events: items }) => {
    const head = items[0]!;
    const episodes = items.flatMap((item) => (item.episode ? [toEpisode(item.episode)] : []));
    const sorted = [...episodes].sort((a, b) => order(a) - order(b));
    return {
      id: head.id,
      ids: items.map((item) => item.id),
      watchedAt: head.watchedAt.toISOString(),
      runtimeMinutes: items.reduce((sum, item) => sum + item.runtimeMinutes, 0),
      episode: episodes.length === 1 ? episodes[0]! : null,
      range:
        episodes.length > 1
          ? { count: episodes.length, first: sorted[0]!, last: sorted.at(-1)! }
          : null,
      backfill: items.every((item) => item.backfill),
      datePrecision: (head.datePrecision ?? 'DAY') as WatchPrecision,
    };
  });
}
