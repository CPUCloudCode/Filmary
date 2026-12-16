import { expect, it } from 'vitest';
import { countByType, emptySummary } from '../../apps/api/src/tmdb/sync-context.js';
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
