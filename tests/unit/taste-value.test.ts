import { describe, expect, it } from 'vitest';
import {
  COMPARE_MINIMUM,
  appOnlyNotificationTypes,
  defaultNotificationSettings,
  notificationSettings,
  streamingInput,
} from '../../packages/contracts/src/index.js';
import {
  compareRatings,
  correlation,
  topGenres,
  type ComparedEntry,
} from '../../apps/api/src/users/compare.js';

const entry = (
  id: number,
  rating: number | null,
  type: 'MOVIE' | 'TV' = 'MOVIE',
): ComparedEntry => ({
  mediaId: 'm' + String(id).padStart(2, '0'),
  type,
  rating,
});

describe('taste comparison', () => {
  it('ignores how strictly someone scores in general', () => {
    const mine = Array.from({ length: 12 }, (_, i) => entry(i, 40 + i * 5));
    // Same order, but 15 points stricter throughout.
    const theirs = mine.map((item) => ({ ...item, rating: item.rating! - 15 }));
    const result = compareRatings(mine, theirs);
    expect(result.sharedRated).toBe(12);
    expect(result.match).toBe(100);
    expect(result.offset).toBe(-15);
    // Agreement is judged after the offset, so every title agrees and none disagrees.
    expect(result.agree).toHaveLength(6);
    expect(result.disagree).toHaveLength(0);
  });
  it('shows no match value below the minimum of shared ratings', () => {
    const mine = Array.from({ length: COMPARE_MINIMUM - 1 }, (_, i) => entry(i, 50 + i));
    const result = compareRatings(mine, mine);
    expect(result.sharedRated).toBe(COMPARE_MINIMUM - 1);
    expect(result.match).toBeNull();
  });
  it('finds opposite taste and splits shared ratings by type', () => {
    const mine = Array.from({ length: 10 }, (_, i) => entry(i, 10 + i * 9, i < 4 ? 'TV' : 'MOVIE'));
    const theirs = mine.map((item) => ({ ...item, rating: 110 - item.rating! }));
    const result = compareRatings(mine, theirs);
    expect(result.match).toBe(0);
    expect(result.byType).toEqual({ MOVIE: 6, TV: 4 });
    expect(result.disagree[0]!.mine === 10 || result.disagree[0]!.mine === 91).toBe(true);
  });
  it('suggests only highly rated titles missing from the own library', () => {
    const mine = [entry(1, 80), entry(2, null)];
    const theirs = [
      entry(1, 90),
      entry(2, 95),
      entry(3, 92),
      entry(4, 60),
      entry(5, 88),
      entry(6, 85),
    ];
    const result = compareRatings(mine, theirs, new Set(['m05']));
    expect(result.sharedTitles).toBe(2);
    expect(result.sharedRated).toBe(1);
    expect(result.forYou.map((item) => item.mediaId)).toEqual(['m03']);
  });
  it('returns no correlation without variation', () => {
    expect(
      correlation([
        { mediaId: 'a', mine: 50, theirs: 10 },
        { mediaId: 'b', mine: 50, theirs: 90 },
      ]),
    ).toBeNull();
  });
  it('ranks genres by frequency', () => {
    const genres = new Map([
      ['a', ['Drama', 'Krimi']],
      ['b', ['Drama']],
      ['c', ['Komödie']],
    ]);
    expect(topGenres(genres, ['a', 'b', 'c'], 2)).toEqual(['Drama', 'Komödie']);
  });
});

describe('subscription prices and notices', () => {
  it('needs price and currency together', () => {
    const base = { providerId: 8, endsOn: null };
    expect(
      streamingInput.safeParse({ subscriptions: [{ ...base, priceCents: 1399 }] }).success,
    ).toBe(false);
    expect(
      streamingInput.parse({
        subscriptions: [{ ...base, priceCents: 1399, currency: 'EUR' }],
      }).subscriptions[0],
    ).toMatchObject({ priceCents: 1399, currency: 'EUR' });
    expect(streamingInput.parse({ subscriptions: [base] }).subscriptions[0]).toMatchObject({
      priceCents: null,
      currency: null,
    });
    expect(
      streamingInput.safeParse({
        subscriptions: [{ ...base, priceCents: 1399, currency: 'eur' }],
      }).success,
    ).toBe(false);
  });
  it('keeps "now in your subscription" in the app by default', () => {
    expect(defaultNotificationSettings.NOW_STREAMING).toEqual({ app: true, email: false });
    expect(appOnlyNotificationTypes).toContain('NOW_STREAMING');
    expect(notificationSettings.safeParse(defaultNotificationSettings).success).toBe(true);
  });
});
