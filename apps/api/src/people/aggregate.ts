import {
  personCriteria,
  personCriteriaSets,
  type PersonCriteriaSet,
  type PersonCriterion,
} from '@taleshelf/contracts';

export function criteriaOf(value: unknown): Partial<Record<PersonCriterion, number>> {
  const result: Partial<Record<PersonCriterion, number>> = {};
  if (!value || typeof value !== 'object') return result;
  for (const key of personCriteria) {
    const score = (value as Record<string, unknown>)[key];
    if (typeof score === 'number' && Number.isInteger(score) && score >= 1 && score <= 100)
      result[key] = score;
  }
  return result;
}
/** Median of whole scores, rounded; the mean of the two middle values for even counts. */
export function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}
export const mean = (values: number[]) =>
  values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;

/**
 * Community numbers of one person from all own ratings. Below `threshold` ratings nothing but
 * the "few" flag is revealed; criteria need `threshold` values each.
 */
export function aggregate(
  rows: { rating: number; criteria: unknown }[],
  set: PersonCriteriaSet,
  threshold: number,
) {
  const count = rows.length;
  const open = count >= threshold;
  const scores = rows.map((row) => row.rating);
  const buckets = new Map<number, number>();
  for (const score of scores) {
    const bucket = Math.min(100, Math.max(10, Math.ceil(score / 10) * 10));
    buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1);
  }
  const criteria = open
    ? personCriteriaSets[set].flatMap((key) => {
        const values = rows.flatMap((row) => {
          const value = criteriaOf(row.criteria)[key];
          return value === undefined ? [] : [value];
        });
        return values.length >= threshold
          ? [{ key, mean: mean(values)!, count: values.length }]
          : [];
      })
    : [];
  return {
    count: open ? count : 0,
    few: count > 0 && !open,
    mean: open ? mean(scores) : null,
    median: open ? median(scores) : null,
    distribution: open
      ? Array.from({ length: 10 }, (_, index) => (index + 1) * 10).map((bucket) => ({
          bucket,
          count: buckets.get(bucket) ?? 0,
        }))
      : [],
    criteria,
  };
}
