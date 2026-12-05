import { describe, expect, it } from 'vitest';
import {
  defaultStatsLayout,
  preferencesInput,
  shareBelow,
  statsLayoutInput,
  statsLayoutOf,
  statsWidgets,
} from '../../packages/contracts/src/index.js';

describe('statistics layout', () => {
  it('defaults to films and series on the overview, books on, every panel visible', () => {
    expect(defaultStatsLayout.overview).toEqual(['TV', 'MOVIE']);
    expect(defaultStatsLayout.books).toBe(true);
    expect(defaultStatsLayout.colors.MOVIE).not.toBe('amber');
    expect(defaultStatsLayout.widgets.map((item) => item.id)).toEqual([...statsWidgets]);
    expect(defaultStatsLayout.widgets.every((item) => item.visible)).toBe(true);
  });
  it('reads stored layouts defensively and appends panels added later', () => {
    expect(statsLayoutOf(null)).toEqual(defaultStatsLayout);
    const stored = statsLayoutOf({
      overview: ['BOOK', 'BOOK', 'MOVIE'],
      books: 'yes',
      colors: { MOVIE: 'green', BOOK: 'nope' },
      widgets: [
        { id: 'activity', visible: false, wide: false },
        { id: 'unknown', visible: true, wide: true },
        { id: 'activity', visible: true, wide: true },
        { id: 'scores', visible: true, wide: true },
      ],
    });
    expect(stored.overview).toEqual(['BOOK', 'MOVIE']);
    expect(stored.books).toBe(true);
    // An invalid colour discards the stored colours, never the whole layout.
    expect(stored.colors).toEqual(defaultStatsLayout.colors);
    expect(stored.widgets.slice(0, 2)).toEqual([
      { id: 'activity', visible: false, wide: false },
      { id: 'scores', visible: true, wide: true },
    ]);
    expect(stored.widgets).toHaveLength(statsWidgets.length);
    expect(statsLayoutOf({ colors: { MOVIE: 'green' } }).colors).toEqual({
      ...defaultStatsLayout.colors,
      MOVIE: 'green',
    });
  });
  it('accepts complete layouts only, without duplicates', () => {
    expect(statsLayoutInput.safeParse(defaultStatsLayout).success).toBe(true);
    expect(
      statsLayoutInput.safeParse({ ...defaultStatsLayout, overview: ['TV', 'TV'] }).success,
    ).toBe(false);
    expect(
      statsLayoutInput.safeParse({
        ...defaultStatsLayout,
        widgets: [...defaultStatsLayout.widgets, defaultStatsLayout.widgets[0]],
      }).success,
    ).toBe(false);
    expect(
      statsLayoutInput.safeParse({
        ...defaultStatsLayout,
        colors: { ...defaultStatsLayout.colors, TV: 'teal' },
      }).success,
    ).toBe(false);
    expect(preferencesInput.safeParse({ statsLayout: defaultStatsLayout }).success).toBe(true);
    expect(preferencesInput.safeParse({ statsLayout: { books: false } }).success).toBe(false);
  });
  it('accepts own type colours as #rrggbb only', () => {
    const parsed = statsLayoutInput.parse({
      ...defaultStatsLayout,
      colors: { ...defaultStatsLayout.colors, TV: '#FF5500' },
    });
    expect(parsed.colors.TV).toBe('#ff5500');
    for (const bad of ['#f50', '#ff550g', 'url(x)', '#ff5500;color:red'])
      expect(
        statsLayoutInput.safeParse({
          ...defaultStatsLayout,
          colors: { ...defaultStatsLayout.colors, TV: bad },
        }).success,
      ).toBe(false);
    expect(statsLayoutOf({ colors: { BOOK: '#12AB34' } }).colors.BOOK).toBe('#12ab34');
  });
  it('accepts an own profile colour', () => {
    expect(preferencesInput.parse({ accent: '#2F9E8F' }).accent).toBe('#2f9e8f');
    expect(preferencesInput.parse({ accent: 'blue' }).accent).toBe('blue');
    expect(preferencesInput.safeParse({ accent: '#zzz' }).success).toBe(false);
  });
  it('places a figure among the percentile limits without overclaiming ties', () => {
    const limits = Array.from({ length: 99 }, (_, index) => index + 1);
    expect(shareBelow(limits, 0)).toBe(0);
    expect(shareBelow(limits, 50)).toBe(49);
    expect(shareBelow(limits, 50.5)).toBe(50);
    expect(shareBelow(limits, 1000)).toBe(99);
    // Everyone has the same value: nobody is below.
    expect(shareBelow(Array(99).fill(3), 3)).toBe(0);
  });
});
