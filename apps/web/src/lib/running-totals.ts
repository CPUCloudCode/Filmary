/**
 * Running total at the end of each period, reconstructed backwards from today's total: the
 * value of a period is what was added in it. Never drops below zero, even when older periods
 * were counted differently than the overall total (e.g. imported history without dates).
 */
export function runningTotals(values: number[], current: number) {
  const totals = new Array<number>(values.length);
  let running = Math.max(0, current);
  for (let index = values.length - 1; index >= 0; index--) {
    totals[index] = running;
    running = Math.max(0, running - Math.max(0, values[index]!));
  }
  return totals;
}
