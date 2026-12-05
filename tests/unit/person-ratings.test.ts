import { describe, expect, it } from 'vitest';
import { aggregate, criteriaOf, median } from '../../apps/api/src/people/aggregate.js';
import { criteriaSetFor, personRatingInput } from '../../packages/contracts/src/index.js';

const row = (rating: number, criteria: Record<string, unknown> = {}) => ({ rating, criteria });

describe('person ratings', () => {
  it('takes the median of whole scores, averaging the middle pair', () => {
    expect(median([])).toBeNull();
    expect(median([70])).toBe(70);
    expect(median([90, 10, 50])).toBe(50);
    expect(median([60, 80, 70, 90])).toBe(75);
    expect(median([61, 62])).toBe(62);
  });

  it('reveals nothing but "few" below the threshold', () => {
    const few = aggregate([row(90), row(20)], 'ACTING', 5);
    expect(few).toEqual({
      count: 0,
      few: true,
      mean: null,
      median: null,
      distribution: [],
      criteria: [],
    });
    expect(aggregate([], 'ACTING', 5).few).toBe(false);
  });

  it('computes mean, median, ten buckets and criteria from the threshold on', () => {
    const rows = [
      row(100, { acting: 90, range: 80 }),
      row(91, { acting: 80 }),
      row(80, { acting: 70, range: 60 }),
      row(55, { acting: 60, craft: 99 }),
      row(5, { acting: 50 }),
    ];
    const stats = aggregate(rows, 'ACTING', 5);
    expect(stats.count).toBe(5);
    expect(stats.mean).toBe(66);
    expect(stats.median).toBe(80);
    expect(stats.distribution).toHaveLength(10);
    expect(stats.distribution.find((b) => b.bucket === 10)!.count).toBe(1);
    expect(stats.distribution.find((b) => b.bucket === 100)!.count).toBe(2);
    expect(stats.distribution.reduce((sum, b) => sum + b.count, 0)).toBe(5);
    // Only "acting" has five values; "range" has two, "craft" is not an acting criterion.
    expect(stats.criteria).toEqual([{ key: 'acting', mean: 70, count: 5 }]);
  });

  it('keeps only valid criteria values', () => {
    expect(
      criteriaOf({ acting: 50, range: 0, style: 101, craft: 7.5, presence: '80', x: 3 }),
    ).toEqual({ acting: 50 });
    expect(criteriaOf(null)).toEqual({});
    expect(criteriaOf([1, 2])).toEqual({});
  });

  it('picks criteria by department and validates input', () => {
    expect(criteriaSetFor('Acting')).toBe('ACTING');
    expect(criteriaSetFor(null)).toBe('ACTING');
    expect(criteriaSetFor('Directing')).toBe('CREW');
    expect(personRatingInput.parse({ rating: 80 })).toEqual({
      rating: 80,
      criteria: {},
      body: '',
      visibility: 'PUBLIC',
    });
    expect(personRatingInput.safeParse({ rating: 0 }).success).toBe(false);
    expect(personRatingInput.safeParse({ rating: 80, criteria: { charm: 50 } }).success).toBe(
      false,
    );
    expect(personRatingInput.safeParse({ rating: 80, body: 'x'.repeat(2001) }).success).toBe(false);
    expect(personRatingInput.parse({ rating: 80, body: '  gut  ' }).body).toBe('gut');
  });
});
