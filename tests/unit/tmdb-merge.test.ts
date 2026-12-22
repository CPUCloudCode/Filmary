import { describe, expect, it } from 'vitest';
import { tmdbSettingsInput } from '../../packages/contracts/src/tmdb.js';
import {
  direction,
  emptyState,
  planAccountState,
  tmdbRating,
  type AccountState,
} from '../../apps/api/src/tmdb/merge.js';
const config = (input: object = {}) =>
  tmdbSettingsInput.parse({
    mode: 'TWO_WAY',
    schedule: 'MANUAL',
    syncRatings: true,
    syncFavorites: true,
    syncWatchlist: true,
    ...input,
  });
const state = (input: Partial<AccountState> = {}): AccountState => ({ ...emptyState(), ...input });
describe('TMDB merge priorities and directions', () => {
  it('re-establishes a field baseline when its direction changes', () => {
    const remote = state({ rating: 90 });
    const result = planAccountState(
      state(),
      remote,
      { local: state(), remote, tracked: ['rating'], directions: { rating: 'EXPORT' } },
      config({ ratingsDirection: 'IMPORT' }),
    );
    expect(result.next.rating).toBe(90);
    expect(result.conflicts).toEqual([]);
  });
  it('adds missing values and unions favorites/planning on the first merge', () => {
    const local = state({ rating: 83, favorite: true });
    const remote = state({ watchlist: true });
    const plan = planAccountState(local, remote, null, config());
    expect(plan.next).toEqual({ rating: 83, favorite: true, watchlist: true });
    expect(plan.push).toEqual({ rating: 83, favorite: true });
    expect(plan.conflicts).toEqual([]);
    expect(local).toEqual(state({ rating: 83, favorite: true }));
  });
  it.each(['TALESHELF', 'TMDB', 'SKIP'] as const)(
    'makes conflicting initial ratings explicit: %s',
    (conflictPolicy) => {
      const result = planAccountState(
        state({ rating: 80 }),
        state({ rating: 90 }),
        null,
        config({ conflictPolicy }),
      );
      expect(result.next.rating).toBe(conflictPolicy === 'TMDB' ? 90 : 80);
      expect(result.push).toEqual(conflictPolicy === 'TALESHELF' ? { rating: 80 } : {});
      expect(result.conflicts).toEqual(conflictPolicy === 'SKIP' ? ['rating'] : []);
    },
  );
  it.each(['TALESHELF', 'TMDB'] as const)(
    'honors explicit initial authority without clearing by default: %s',
    (initialPolicy) => {
      const result = planAccountState(
        state({ favorite: true }),
        state({ rating: 90 }),
        null,
        config({ initialPolicy }),
      );
      if (initialPolicy === 'TALESHELF') {
        expect(result.push).toEqual({ favorite: true });
        expect(result.next.favorite).toBe(true);
      } else {
        expect(result.next.rating).toBe(90);
        expect(result.next.favorite).toBe(true);
      }
    },
  );
  it('requires opt-in for removals, including a source-authoritative first run', () => {
    const old = state({ rating: 85, favorite: true, watchlist: true });
    expect(planAccountState(old, state(), { local: old, remote: old }, config()).next).toEqual(old);
    expect(
      planAccountState(old, state(), { local: old, remote: old }, config({ syncRemovals: true }))
        .next,
    ).toEqual(state());
    expect(
      planAccountState(
        state(),
        old,
        null,
        config({ initialPolicy: 'TALESHELF', syncRemovals: true }),
      ).push,
    ).toEqual(state());
  });
  it('follows one-sided edits and applies the selected policy to simultaneous edits', () => {
    const old = state({ rating: 70 });
    const local = state({ rating: 90 });
    const remote = state({ rating: 80 });
    expect(planAccountState(old, remote, { local: old, remote: old }, config()).next.rating).toBe(
      80,
    );
    expect(planAccountState(local, old, { local: old, remote: old }, config()).push.rating).toBe(
      90,
    );
    expect(
      planAccountState(local, remote, { local: old, remote: old }, config()).conflicts,
    ).toEqual(['rating']);
    expect(
      planAccountState(
        local,
        remote,
        { local: old, remote: old },
        config({ conflictPolicy: 'TMDB' }),
      ).next.rating,
    ).toBe(80);
  });
  it('never fabricates a most-recent winner after an unresolved conflict', () => {
    const local = state({ rating: 90 });
    const remote = state({ rating: 80 });
    expect(planAccountState(local, remote, { local, remote }, config()).conflicts).toEqual([
      'rating',
    ]);
  });
  it('respects per-field export/import overrides and the global off switch', () => {
    const settings = config({
      mode: 'IMPORT',
      ratingsDirection: 'EXPORT',
      favoritesDirection: 'IMPORT',
    });
    const result = planAccountState(
      state({ rating: 90 }),
      state({ favorite: true }),
      null,
      settings,
    );
    expect(result.push).toEqual({ rating: 90 });
    expect(result.next.favorite).toBe(true);
    expect(direction(config({ mode: 'OFF', ratingsDirection: 'EXPORT' }), 'rating')).toBe('OFF');
  });
  it('does not let a newly enabled field reuse an unrelated old baseline', () => {
    const old = state({ rating: 70 });
    const result = planAccountState(
      state({ rating: 80 }),
      state({ rating: 90 }),
      { local: old, remote: old, tracked: ['favorite'] },
      config(),
    );
    expect(result.conflicts).toEqual(['rating']);
  });
  it('preserves active watch statuses and exact local rating precision', () => {
    const local = state({ rating: 83 });
    const remote = state({ rating: 85, watchlist: true });
    const result = planAccountState(local, remote, null, config(), true);
    expect(result.next.rating).toBe(83);
    expect(result.next.watchlist).toBe(false);
    expect(result.push).toEqual({});
    expect(tmdbRating(1)).toBe(0.5);
    expect(tmdbRating(100)).toBe(10);
    expect(tmdbRating(null)).toBeNull();
  });
  it('never crosses a disabled direction or clears values without permission across the state matrix', () => {
    const states: AccountState[] = [];
    for (const rating of [null, 1, 83, 90, 100])
      for (const favorite of [false, true])
        for (const watchlist of [false, true]) states.push({ rating, favorite, watchlist });
    for (const local of states)
      for (const remote of states)
        for (const mode of ['IMPORT', 'EXPORT', 'OFF'] as const) {
          const result = planAccountState(
            local,
            remote,
            null,
            config({ mode, conflictPolicy: 'TMDB' }),
          );
          if (mode !== 'EXPORT') expect(result.push).toEqual({});
          if (mode === 'EXPORT' || mode === 'OFF') expect(result.next).toEqual(local);
          if (local.rating !== null) expect(result.next.rating).not.toBeNull();
          if (local.favorite) expect(result.next.favorite).toBe(true);
          if (local.watchlist) expect(result.next.watchlist).toBe(true);
        }
  });
});
