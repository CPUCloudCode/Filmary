/**
 * Pure milestone arithmetic. Every helper returns, per threshold, the moment it was first
 * reached (or null), so unlock dates come from real events instead of the time of the request.
 */
export type Crossings = (Date | null)[];

/** `times` ascending: the n-th item reaches threshold n. */
export function countCrossings(times: Date[], thresholds: readonly number[]): Crossings {
  return thresholds.map((threshold) => times[threshold - 1] ?? null);
}

/** First occurrence of every key, in order; input must be sorted ascending by time. */
export function firstTimes<T>(items: T[], key: (item: T) => string | null, at: (item: T) => Date) {
  const seen = new Set<string>();
  const result: Date[] = [];
  for (const item of items) {
    const id = key(item);
    if (id === null || seen.has(id)) continue;
    seen.add(id);
    result.push(at(item));
  }
  return result;
}

/** Running total of `amount` (sorted ascending by time) against thresholds in the same unit. */
export function sumCrossings(
  items: { at: Date; amount: number }[],
  thresholds: readonly number[],
): Crossings {
  const result: Crossings = thresholds.map(() => null);
  let total = 0;
  for (const item of items) {
    total += Math.max(0, item.amount);
    thresholds.forEach((threshold, index) => {
      if (!result[index] && total >= threshold) result[index] = item.at;
    });
  }
  return result;
}

const DAY = 86_400_000;
function dayNumber(day: string) {
  return Math.round(Date.parse(day + 'T00:00:00Z') / DAY);
}
/**
 * Longest run of consecutive local days with at least one viewing, and when the run first
 * reached each threshold. `days` holds the local day and time of viewings, ascending.
 */
export function streakCrossings(days: { day: string; at: Date }[], thresholds: readonly number[]) {
  const result: Crossings = thresholds.map(() => null);
  let longest = 0;
  let current = 0;
  let previous: number | null = null;
  for (const { day, at } of days) {
    const number = dayNumber(day);
    if (number === previous) continue;
    current = previous !== null && number - previous === 1 ? current + 1 : 1;
    previous = number;
    longest = Math.max(longest, current);
    thresholds.forEach((threshold, index) => {
      if (!result[index] && current >= threshold) result[index] = at;
    });
  }
  return { longest, crossings: result };
}
