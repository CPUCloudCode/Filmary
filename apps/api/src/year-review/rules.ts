const DAY = 86_400_000;

/** ISO weekday (1 = Monday … 7 = Sunday) of a calendar day YYYY-MM-DD. */
export function isoWeekday(day: string) {
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/** Longest run of consecutive calendar days (YYYY-MM-DD, any order, duplicates allowed). */
export function longestStreak(days: string[]) {
  const sorted = [...new Set(days)]
    .map((day) => Date.parse(day + 'T00:00:00Z'))
    .sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let previous = Number.NaN;
  for (const time of sorted) {
    run = time - previous === DAY ? run + 1 : 1;
    best = Math.max(best, run);
    previous = time;
  }
  return best;
}
