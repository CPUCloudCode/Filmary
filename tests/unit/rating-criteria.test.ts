import { describe, expect, it } from 'vitest';
import {
  bookEntryInput,
  criteriaFit,
  criteriaInsights,
  criteriaOf,
  criteriaSuggestion,
  preferencesInput,
  titleCriteriaInput,
} from '../../packages/contracts/src/index.js';

describe('ratings by criteria', () => {
  it('accept known criteria on the 1–100 scale only', () => {
    expect(titleCriteriaInput.safeParse({ criteria: { story: 80, sound: 1 } }).success).toBe(true);
    expect(titleCriteriaInput.safeParse({ criteria: {} }).success).toBe(true);
    expect(titleCriteriaInput.safeParse({ criteria: { story: 0 } }).success).toBe(false);
    expect(titleCriteriaInput.safeParse({ criteria: { story: 101 } }).success).toBe(false);
    expect(titleCriteriaInput.safeParse({ criteria: { story: 7.5 } }).success).toBe(false);
    expect(titleCriteriaInput.safeParse({ criteria: { plot: 50 } }).success).toBe(false);
    expect(titleCriteriaInput.safeParse({ criteria: {}, extra: 1 }).success).toBe(false);
  });
  it('use different sets for films and series', () => {
    expect(criteriaFit('MOVIE', { visuals: 70 })).toBe(true);
    expect(criteriaFit('MOVIE', { pacing: 70 })).toBe(false);
    expect(criteriaFit('TV', { pacing: 70, story: 60 })).toBe(true);
    expect(criteriaFit('TV', { visuals: 70 })).toBe(false);
  });
  it('give books their own set, saved with the entry', () => {
    expect(criteriaFit('BOOK', { writing: 80, world: 60, impact: 90, pacing: 50 })).toBe(true);
    expect(criteriaFit('BOOK', { acting: 70 })).toBe(false);
    expect(criteriaFit('MOVIE', { writing: 70 })).toBe(false);
    const base = { revision: null };
    // Left out keeps the stored criteria; an empty object removes them.
    expect(bookEntryInput.parse(base).criteria).toBeUndefined();
    expect(bookEntryInput.parse({ ...base, criteria: {} }).criteria).toEqual({});
    expect(bookEntryInput.safeParse({ ...base, criteria: { writing: 75 } }).success).toBe(true);
    expect(bookEntryInput.safeParse({ ...base, criteria: { visuals: 75 } }).success).toBe(false);
    expect(bookEntryInput.safeParse({ ...base, criteria: { writing: 0 } }).success).toBe(false);
  });
  it('make the automatic overall score an account preference', () => {
    expect(preferencesInput.safeParse({ criteriaAutoScore: true }).success).toBe(true);
    expect(preferencesInput.safeParse({ criteriaAutoScore: 'yes' }).success).toBe(false);
  });
  it('read stored values defensively', () => {
    expect(criteriaOf({ story: 80, nope: 50, acting: 'x', sound: 0, pacing: 55 })).toEqual({
      story: 80,
      pacing: 55,
    });
    expect(criteriaOf(null)).toEqual({});
    expect(criteriaOf([1, 2])).toEqual({});
  });
  it('suggest the mean of the filled criteria, never counting empty ones as zero', () => {
    expect(criteriaSuggestion({})).toBeNull();
    expect(criteriaSuggestion({ story: 90 })).toBe(90);
    expect(criteriaSuggestion({ story: 90, acting: 71 })).toBe(81);
    expect(criteriaSuggestion({ story: 90, direction: 60 }, ['direction', 'visuals'])).toBe(70);
  });
  it('report what follows the overall rating only with enough pairs', () => {
    const few = criteriaInsights('MOVIE', [
      { criteria: { story: 90, sound: 40 }, rating: 90 },
      { criteria: { story: 50 }, rating: 50 },
      { criteria: {}, rating: 70 },
    ]);
    expect(few).toMatchObject({ titles: 2, strongest: null, enough: false });
    expect(few.items).toEqual([
      { criterion: 'story', name: null, titles: 2, average: 70, correlation: null },
      { criterion: 'sound', name: null, titles: 1, average: 40, correlation: null },
    ]);
    // Story moves with the overall rating, sound does not.
    const rows = [90, 80, 70, 60, 50, 40].map((rating, index) => ({
      criteria: { story: rating - 5, sound: index % 2 ? 80 : 30 },
      rating,
    }));
    const many = criteriaInsights('MOVIE', rows);
    expect(many.enough).toBe(true);
    expect(many.strongest).toBe('story');
    expect(many.items.find((item) => item.criterion === 'story')?.correlation).toBe(1);
    expect(
      Math.abs(many.items.find((item) => item.criterion === 'sound')!.correlation!),
    ).toBeLessThan(0.35);
    // Without spread there is no correlation at all.
    const flat = criteriaInsights(
      'TV',
      [1, 2, 3, 4, 5].map(() => ({ criteria: { pacing: 60 }, rating: 70 })),
    );
    expect(flat).toMatchObject({ strongest: null, enough: false });
  });
});
