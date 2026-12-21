import { expect, it } from 'vitest';
import { countByField, countByType, emptySummary } from '../../apps/api/src/tmdb/sync-context.js';
import { tmdbSyncSummarySchema } from '../../packages/contracts/src/tmdb.js';

it('counts TMDB plans in the total and per media type', () => {
  const summary = emptySummary();
  countByType(summary, 'MOVIE', 'pushed');
  countByType(summary, 'MOVIE', 'pushed');
  countByType(summary, 'TV', 'pushed');
  countByType(summary, 'TV', 'imported');
  expect(summary.pushed).toBe(3);
  expect(summary.imported).toBe(1);
  expect(summary.byType).toEqual({
    MOVIE: { imported: 0, updated: 0, pushed: 2 },
    TV: { imported: 1, updated: 0, pushed: 1 },
  });
});

it('still reads summaries stored before the media type split', () => {
  const parsed = tmdbSyncSummarySchema.parse({ imported: 1, updated: 0, pushed: 2, skipped: 0 });
  expect(parsed.byType).toBeUndefined();
  expect(parsed.pushed).toBe(2);
});

it('splits TMDB plans by data kind and side', () => {
  const summary = emptySummary();
  const none = { rating: null, favorite: false, watchlist: false };
  // Taleshelf sends a rating and a favourite; nothing changes locally.
  countByField(summary, {
    local: { ...none, rating: 90, favorite: true },
    next: { ...none, rating: 90, favorite: true },
    push: { rating: 90, favorite: true },
  });
  // TMDB brings a watchlist entry into Taleshelf.
  countByField(summary, { local: none, next: { ...none, watchlist: true }, push: {} });
  expect(summary.byField).toEqual({
    rating: { pull: 0, push: 1 },
    favorite: { pull: 0, push: 1 },
    watchlist: { pull: 1, push: 0 },
  });
  expect(summary.remote).toEqual({ rating: 0, favorite: 0, watchlist: 0 });
});
