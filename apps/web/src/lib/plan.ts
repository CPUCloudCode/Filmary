import type { LibraryEntry } from '@taleshelf/contracts';
import { todayIso } from './format';

type Planned = Pick<
  LibraryEntry,
  'status' | 'priority' | 'snoozedUntil' | 'bingeWait' | 'plannedAt'
>;
const addDays = (day: string, days: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);

/** "Back again": a snooze that ended within the last week. */
export function cameBack(entry: Pick<LibraryEntry, 'snoozedUntil'>) {
  if (!entry.snoozedUntil) return false;
  const today = todayIso();
  return entry.snoozedUntil <= today && entry.snoozedUntil > addDays(today, -7);
}
export function snoozed(entry: Pick<LibraryEntry, 'snoozedUntil'>) {
  return !!entry.snoozedUntil && entry.snoozedUntil > todayIso();
}
/**
 * What the library shows of a plan. A finished title has nothing left to plan, unless a date is
 * still ahead for another viewing: "Soon" on something already seen only confuses.
 */
export function shownPlan(entry: Planned, now = Date.now()) {
  const finished = entry.status === 'COMPLETED' || entry.status === 'DROPPED';
  const ahead = !!entry.plannedAt && Date.parse(entry.plannedAt) > now;
  if (finished && !ahead)
    return { priority: 0 as const, waiting: false, snooze: null, plannedAt: null };
  return {
    priority: entry.priority,
    waiting: entry.bingeWait,
    snooze: snoozed(entry) ? ('active' as const) : cameBack(entry) ? ('ended' as const) : null,
    plannedAt: entry.plannedAt,
  };
}
