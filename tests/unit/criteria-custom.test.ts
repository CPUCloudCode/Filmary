import { describe, expect, it } from 'vitest';
import {
  communityCriteria,
  criteriaFields,
  criteriaFit,
  criteriaInsights,
  criteriaOf,
  criteriaSettingsInput,
  criteriaSettingsOf,
  criteriaSuggestion,
  reviewCriteria,
  reviewInput,
  titleCriteriaInput,
} from '../../packages/contracts/src/index.js';

const humor = 'x_humor123';
const settings = criteriaSettingsOf({
  MOVIE: {
    weights: { story: 3, [humor]: 2, sound: 1 },
    hidden: ['sound'],
    custom: [{ key: humor, name: 'Humor' }],
  },
});

describe('own criteria and weights', () => {
  it('accept well-formed own keys next to the built-in ones', () => {
    expect(titleCriteriaInput.safeParse({ criteria: { story: 80, [humor]: 60 } }).success).toBe(
      true,
    );
    expect(titleCriteriaInput.safeParse({ criteria: { x_short: 60 } }).success).toBe(false);
    expect(titleCriteriaInput.safeParse({ criteria: { x_UPPER123: 60 } }).success).toBe(false);
    expect(titleCriteriaInput.safeParse({ criteria: { __proto__x: 60 } }).success).toBe(false);
  });
  it('check own keys against the account and built-in keys against the set', () => {
    expect(criteriaFit('MOVIE', { [humor]: 60 })).toBe(false);
    expect(criteriaFit('MOVIE', { [humor]: 60 }, [humor])).toBe(true);
    expect(criteriaFit('MOVIE', { [humor]: 60 }, 'any')).toBe(true);
    expect(criteriaFit('MOVIE', { pacing: 60 }, 'any')).toBe(false);
  });
  it('keep own keys when reading stored criteria and drop everything else', () => {
    expect(criteriaOf({ story: 70, [humor]: 50, x_bad: 40, plot: 30, story2: 1 })).toEqual({
      story: 70,
      [humor]: 50,
    });
  });
  it('validate settings: unique names, known hidden criteria, weights of existing criteria', () => {
    const custom = (name: string, key = humor) => ({ key, name });
    expect(criteriaSettingsInput.safeParse({ MOVIE: { custom: [custom('Humor')] } }).success).toBe(
      true,
    );
    expect(
      criteriaSettingsInput.safeParse({
        MOVIE: { custom: [custom('Humor'), custom('humor', 'x_other123')] },
      }).success,
    ).toBe(false);
    expect(criteriaSettingsInput.safeParse({ MOVIE: { hidden: ['writing'] } }).success).toBe(false);
    expect(criteriaSettingsInput.safeParse({ MOVIE: { weights: { x_ghost123: 2 } } }).success).toBe(
      false,
    );
    expect(criteriaSettingsInput.safeParse({ MOVIE: { weights: { story: 4 } } }).success).toBe(
      false,
    );
    const six = Array.from({ length: 6 }, (_, index) => custom('C' + index, 'x_aaaaaaa' + index));
    expect(criteriaSettingsInput.safeParse({ BOOK: { custom: six } }).success).toBe(false);
    // Stored garbage falls back to the plain sets instead of failing.
    expect(criteriaSettingsOf({ MOVIE: 'nope' }).MOVIE).toEqual({
      weights: {},
      hidden: [],
      custom: [],
    });
  });
  it('list built-in criteria first, then own ones, with weights and hidden flags', () => {
    const fields = criteriaFields('MOVIE', settings);
    expect(fields[0]).toEqual({ key: 'story', name: null, weight: 3, hidden: false });
    expect(fields.find((field) => field.key === 'sound')).toMatchObject({ hidden: true });
    expect(fields.at(-1)).toEqual({ key: humor, name: 'Humor', weight: 2, hidden: false });
    // Weight 1 is the default and never stored.
    expect(settings.MOVIE.weights).toEqual({ story: 3, [humor]: 2 });
  });
  it('weigh the suggestion with own weights and the optional focus on top', () => {
    expect(criteriaSuggestion({ story: 90, acting: 60 }, [], { story: 3 })).toBe(83);
    expect(criteriaSuggestion({ story: 90, [humor]: 30 }, [], { [humor]: 2 })).toBe(50);
    expect(criteriaSuggestion({ story: 90, direction: 60 }, ['direction'], { direction: 2 })).toBe(
      66,
    );
  });
  it('name own criteria in the insights and leave nameless ones out', () => {
    const rows = [1, 2, 3, 4, 5].map((index) => ({
      criteria: { story: 50 + index * 5, [humor]: 40 + index * 10, x_gone1234: 20 },
      rating: 50 + index * 8,
    }));
    const insights = criteriaInsights('MOVIE', rows, settings.MOVIE.custom);
    expect(insights.items.map((item) => [item.criterion, item.name])).toEqual([
      ['story', null],
      [humor, 'Humor'],
    ]);
  });
});

describe('criteria with reviews and the community', () => {
  it('show the author criteria in set order with own names only', () => {
    expect(reviewCriteria('MOVIE', { [humor]: 70, story: 80, x_gone1234: 10 }, settings)).toEqual([
      { key: 'story', name: null, value: 80 },
      { key: humor, name: 'Humor', value: 70 },
    ]);
    expect(
      reviewInput.safeParse({ title: 'T', body: 'B', showCriteria: true }).data?.showCriteria,
    ).toBe(true);
  });
  it('average built-in criteria only, each from the threshold on', () => {
    const rows = [
      ...[1, 2, 3, 4, 5].map((index) => ({ story: 60 + index, [humor]: 99 })),
      { acting: 90 },
      'garbage',
    ];
    expect(communityCriteria('MOVIE', rows, 5)).toEqual([{ key: 'story', mean: 63, count: 5 }]);
    expect(communityCriteria('MOVIE', rows, 6)).toEqual([]);
  });
});
