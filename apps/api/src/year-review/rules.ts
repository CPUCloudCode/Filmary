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

/**
 * The year in review opens in December only. `day` is today (YYYY-MM-DD) in the account time
 * zone; `alwaysOpen` is the test switch YEAR_REVIEW_ALWAYS_OPEN.
 */
export function yearReviewWindow(day: string, alwaysOpen = false) {
  const year = Number(day.slice(0, 4));
  const december = day.slice(5, 7) === '12';
  return {
    open: alwaysOpen || december,
    year,
    opensOn: december ? day : year + '-12-01',
  };
}
