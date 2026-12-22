import { describe, expect, it } from 'vitest';
import { conflictPage, resolveConflicts } from '../../apps/api/src/sync/conflicts.js';
import { emptyState } from '../../apps/api/src/tmdb/merge.js';
import type { Plan } from '../../apps/api/src/tmdb/plan.js';
import { tmdbSettingsInput } from '../../packages/contracts/src/tmdb.js';

const settings = tmdbSettingsInput.parse({
  mode: 'TWO_WAY',
  schedule: 'MANUAL',
  syncRatings: true,
  syncFavorites: true,
  syncWatchlist: true,
});
const id = '11111111-1111-4111-8111-111111111111';
const local = { ...emptyState(), rating: 60 };
const remote = { ...emptyState(), rating: 90 };
const plan: Plan = {
  mediaId: id,
  entryAt: null,
  entryId: null,
  local,
  remote,
  next: local,
  push: { favorite: true },
  conflicts: ['rating'],
  tracked: ['rating', 'favorite'],
  protectedStatus: false,
  previous: null,
  review: null,
  reason: null,
};
const task = { id, title: 'Title', type: 'MOVIE' as const, plan };

describe('choices for a saved connection preview', () => {
  it('resolves only the selected conflict and preserves the rest of the plan', () => {
    const [resolved] = resolveConflicts(
      [task],
      [{ taskId: id, fields: { rating: 'REMOTE' } }],
      settings,
    );
    expect(resolved?.plan).toMatchObject({ next: remote, push: { favorite: true }, conflicts: [] });
    expect(task.plan.conflicts).toEqual(['rating']);
    expect(task.plan.local.rating).toBe(60);
  });

  it('prevents a choice from crossing directions or enabling removals', () => {
    const blank = { ...task, plan: { ...plan, local: { ...local, rating: null } } };
    expect(conflictPage([blank], settings).items[0]?.fields[0]?.sources).toEqual(['REMOTE']);
    expect(() =>
      resolveConflicts([blank], [{ taskId: id, fields: { rating: 'TALESHELF' } }], settings),
    ).toThrow();
    expect(() =>
      resolveConflicts([task], [{ taskId: id, fields: { rating: 'REMOTE' } }], {
        ...settings,
        ratingsDirection: 'EXPORT',
      }),
    ).toThrow();
  });

  it('rejects partial, duplicated, foreign and protected watchlist choices', () => {
    const watchlist = {
      ...task,
      plan: { ...plan, conflicts: ['rating', 'watchlist'], protectedStatus: true },
    };
    expect(() =>
      resolveConflicts([watchlist], [{ taskId: id, fields: { rating: 'REMOTE' } }], settings),
    ).toThrow();
    expect(() =>
      resolveConflicts(
        [watchlist],
        [{ taskId: id, fields: { rating: 'REMOTE', watchlist: 'REMOTE' } }],
        {
          ...settings,
          syncRemovals: true,
        },
      ),
    ).toThrow();
    const choice = { taskId: id, fields: { rating: 'REMOTE' } } as const;
    expect(() => resolveConflicts([task], [choice, choice], settings)).toThrow();
    expect(() => resolveConflicts([], [choice], settings)).toThrow();
  });
});
