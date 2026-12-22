import { describe, expect, it } from 'vitest';
import {
  currentSyncSettings,
  tmdbSettingsInput,
  traktSettingsInput,
} from '../../packages/contracts/src/index.js';
import {
  effectiveDirection,
  planEpisodeRating,
  planListItems,
  planText,
  roundRating,
  type ExtrasRules,
} from '../../apps/api/src/sync/extras.js';
import { extrasRules } from '../../apps/api/src/trakt/trakt-sync.js';
import { tmdbExtrasRules } from '../../apps/api/src/tmdb/sync-engine.js';

const rules = (overrides: Partial<ExtrasRules> = {}): ExtrasRules => ({
  episodeRatings: 'TWO_WAY',
  lists: 'TWO_WAY',
  initial: 'MERGE',
  conflict: 'SKIP',
  removals: false,
  ...overrides,
});
const base = (local: number | null, remote: number | null, direction = 'TWO_WAY') => ({
  local,
  remote,
  direction,
});

describe('sync directions', () => {
  it('turns a kind off with the switch or the whole sync and inherits the mode', () => {
    expect(effectiveDirection('TWO_WAY', false, 'IMPORT')).toBe('OFF');
    expect(effectiveDirection('OFF', true, 'IMPORT')).toBe('OFF');
    expect(effectiveDirection('EXPORT', true, 'INHERIT')).toBe('EXPORT');
    expect(effectiveDirection('TWO_WAY', true, 'IMPORT')).toBe('IMPORT');
  });
  it('maps the former fill switch onto an importing episode-rating sync', () => {
    const legacy = traktSettingsInput.parse({
      mode: 'TWO_WAY',
      schedule: 'MANUAL',
      syncHistory: true,
      syncRatings: true,
      syncWatchlist: true,
      syncFavorites: true,
      importEpisodeRatings: true,
    });
    expect(currentSyncSettings(legacy)).toMatchObject({
      syncEpisodeRatings: true,
      episodeRatingsDirection: 'IMPORT',
    });
    expect('importEpisodeRatings' in currentSyncSettings(legacy)).toBe(false);
    expect(extrasRules(legacy)).toMatchObject({ episodeRatings: 'IMPORT', lists: 'OFF' });
  });
  it('keeps TMDB lists off until the list approval exists', () => {
    const settings = tmdbSettingsInput.parse({
      mode: 'TWO_WAY',
      schedule: 'MANUAL',
      syncRatings: true,
      syncFavorites: true,
      syncWatchlist: true,
      syncLists: true,
      syncEpisodeRatings: true,
      initialPolicy: 'TMDB',
      conflictPolicy: 'TALESHELF',
    });
    expect(tmdbExtrasRules(settings, false)).toMatchObject({
      lists: 'OFF',
      episodeRatings: 'TWO_WAY',
      initial: 'REMOTE',
      conflict: 'TALESHELF',
    });
    expect(tmdbExtrasRules(settings, true).lists).toBe('TWO_WAY');
  });
});

describe('episode ratings', () => {
  it('rounds Taleshelf scores to the provider precision', () => {
    expect(roundRating(84, 10)).toBe(80);
    expect(roundRating(85, 10)).toBe(90);
    expect(roundRating(83, 5)).toBe(85);
    expect(roundRating(1, 5)).toBe(5);
    expect(roundRating(100, 10)).toBe(100);
  });
  it('treats rounded equal values as in sync and stores the baseline', () => {
    expect(
      planEpisodeRating({ local: 86, remote: 90, seen: true, baseline: null }, rules(), 10),
    ).toEqual({ action: 'NONE', baseline: { local: 86, remote: 90 } });
  });
  it('moves one-sided changes in the allowed direction', () => {
    expect(
      planEpisodeRating({ local: 70, remote: 80, seen: true, baseline: base(80, 80) }, rules(), 10),
    ).toEqual({ action: 'PUSH', value: 70, baseline: { local: 70, remote: 70 } });
    expect(
      planEpisodeRating({ local: 80, remote: 60, seen: true, baseline: base(80, 80) }, rules(), 10),
    ).toEqual({ action: 'PULL', value: 60, baseline: { local: 60, remote: 60 } });
    // Import only: a local change stays local.
    expect(
      planEpisodeRating(
        { local: 70, remote: 80, seen: true, baseline: base(80, 80, 'IMPORT') },
        rules({ episodeRatings: 'IMPORT' }),
        10,
      ),
    ).toEqual({ action: 'NONE', baseline: { local: 70, remote: 80 } });
  });
  it('takes over remote ratings only for watched episodes', () => {
    expect(
      planEpisodeRating({ local: null, remote: 70, seen: false, baseline: null }, rules(), 10),
    ).toEqual({ action: 'NOT_SEEN' });
    expect(
      planEpisodeRating({ local: null, remote: 70, seen: true, baseline: null }, rules(), 10),
    ).toMatchObject({ action: 'PULL', value: 70 });
  });
  it('moves removals only with the removal switch', () => {
    const input = { local: null, remote: 80, seen: true, baseline: base(80, 80) };
    expect(planEpisodeRating(input, rules(), 10)).toEqual({
      action: 'NONE',
      baseline: { local: null, remote: 80 },
    });
    expect(planEpisodeRating(input, rules({ removals: true }), 10)).toEqual({
      action: 'PUSH',
      value: null,
      baseline: { local: null, remote: null },
    });
  });
  it('follows the conflict rule when both sides changed', () => {
    const input = { local: 40, remote: 60, seen: true, baseline: base(80, 80) };
    expect(planEpisodeRating(input, rules(), 10)).toEqual({ action: 'CONFLICT' });
    expect(planEpisodeRating(input, rules({ conflict: 'TALESHELF' }), 10)).toMatchObject({
      action: 'PUSH',
      value: 40,
    });
    expect(planEpisodeRating(input, rules({ conflict: 'REMOTE' }), 10)).toMatchObject({
      action: 'PULL',
      value: 60,
    });
    // First sync: the initial rule decides, unless it merges.
    const fresh = { ...input, baseline: null };
    expect(planEpisodeRating(fresh, rules({ initial: 'REMOTE' }), 10)).toMatchObject({
      action: 'PULL',
    });
    expect(planEpisodeRating(fresh, rules(), 10)).toEqual({ action: 'CONFLICT' });
  });
  it('ignores a baseline written under another direction', () => {
    // Without that baseline, both values count as new: a conflict, never a removal.
    expect(
      planEpisodeRating(
        { local: null, remote: 80, seen: true, baseline: base(80, 80, 'IMPORT') },
        rules({ removals: true }),
        10,
      ),
    ).toMatchObject({ action: 'PULL', value: 80 });
  });
});

describe('list items', () => {
  it('adds the missing side of a new pairing and never removes', () => {
    const plan = planListItems(
      new Set(['MOVIE:1', 'TV:2']),
      new Set(['MOVIE:1', 'MOVIE:3']),
      {},
      rules({ removals: true }),
      true,
    );
    expect(plan).toMatchObject({
      pushAdd: ['TV:2'],
      pullAdd: ['MOVIE:3'],
      pushRemove: [],
      pullRemove: [],
    });
    expect(plan.next).toEqual({
      'MOVIE:1': [true, true],
      'TV:2': [true, true],
      'MOVIE:3': [true, true],
    });
  });
  it('moves removals against the baseline only with the switch', () => {
    const before = { 'MOVIE:1': [true, true] as [boolean, boolean] };
    const without = planListItems(new Set(), new Set(['MOVIE:1']), before, rules(), false);
    expect(without.pushRemove).toEqual([]);
    expect(without.next).toEqual({ 'MOVIE:1': [false, true] });
    const removing = planListItems(
      new Set(),
      new Set(['MOVIE:1']),
      before,
      rules({ removals: true }),
      false,
    );
    expect(removing.pushRemove).toEqual(['MOVIE:1']);
    expect(removing.next).toEqual({});
  });
  it('respects the direction', () => {
    const plan = planListItems(
      new Set(['MOVIE:1']),
      new Set(['MOVIE:2']),
      {},
      rules({ lists: 'IMPORT' }),
      true,
    );
    expect(plan).toMatchObject({ pullAdd: ['MOVIE:2'], pushAdd: [] });
    expect(plan.next['MOVIE:1']).toEqual([true, false]);
  });
});

describe('list names', () => {
  it('follows one-sided changes and leaves simultaneous ones alone', () => {
    expect(planText('Neu', 'Alt', 'Alt', 'Alt', 'TWO_WAY')).toEqual({ pull: null, push: 'Neu' });
    expect(planText('Alt', 'Neu', 'Alt', 'Alt', 'TWO_WAY')).toEqual({ pull: 'Neu', push: null });
    expect(planText('Neu', 'Alt', 'Alt', 'Alt', 'IMPORT')).toEqual({ pull: null, push: null });
    expect(planText('A', 'B', 'C', 'C', 'TWO_WAY')).toEqual({ pull: null, push: null });
  });
});
