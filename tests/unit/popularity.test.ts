import { describe, expect, it } from 'vitest';
import {
  dayKey,
  popularityRanks,
  popularityScore,
  popularityVisible,
  windowDays,
} from '../../packages/utils/src/index.js';

describe('Taleshelf popularity', () => {
  it('lets recent visitors count more than old ones', () => {
    expect(popularityScore(0, [10])).toBe(10);
    expect(popularityScore(0, [0, 0, 0, 0, 0, 0, 0, 10])).toBe(5);
    expect(popularityScore(12.25, [4, 2])).toBeGreaterThan(popularityScore(12.25, [0, 0, 4, 2]));
    expect(popularityScore(-3, [])).toBe(0);
  });
  it('shows and ranks titles only from the community threshold on', () => {
    expect(popularityVisible(4, 24)).toBe(false);
    expect(popularityVisible(5, 0)).toBe(true);
    expect(popularityVisible(0, 25)).toBe(true);
    const ranks = popularityRanks([
      { id: 'a', score: 30, visible: true },
      { id: 'b', score: 50, visible: true },
      { id: 'c', score: 30, visible: true },
      { id: 'hidden', score: 99, visible: false },
      { id: 'zero', score: 0, visible: true },
    ]);
    expect(Object.fromEntries(ranks)).toEqual({ b: 1, a: 2, c: 2 });
  });
  it('uses UTC day keys for a 30 day window, today first', () => {
    const now = Date.UTC(2026, 10, 9, 23, 30);
    expect(dayKey(now)).toBe('2026-11-09');
    const days = windowDays(now);
    expect(days).toHaveLength(30);
    expect(days[1]).toBe('2026-11-08');
    expect(days.at(-1)).toBe('2026-10-11');
  });
});
