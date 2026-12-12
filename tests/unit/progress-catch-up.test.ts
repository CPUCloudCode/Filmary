import { describe, expect, it } from 'vitest';
import { progressInput } from '../../packages/contracts/src/index.js';
import { progressChanges, seriesStatus } from '../../apps/api/src/tracking/progress.js';

const episodes = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'];

it('logs every added episode as watched now, also when jumping ahead', () => {
  expect(progressChanges(episodes.slice(0, 5), ['e1'])).toEqual({
    remove: [],
    watchedNow: ['e2', 'e3', 'e4', 'e5'],
  });
  expect(progressChanges(episodes.slice(0, 3), ['e1', 'e2'])).toEqual({
    remove: [],
    watchedNow: ['e3'],
  });
});

it('fills gaps in episode order and removes episodes past the new progress', () => {
  expect(progressChanges(episodes.slice(0, 4), ['e1', 'e3', 'e6'])).toEqual({
    remove: ['e6'],
    watchedNow: ['e2', 'e4'],
  });
  expect(progressChanges([], ['e1', 'e2'])).toEqual({
    remove: ['e1', 'e2'],
    watchedNow: [],
  });
});

it('still accepts the retired allWatchedNow flag from older open tabs', () => {
  expect(
    progressInput.safeParse({
      count: 3,
      idempotencyKey: 'progress-test-key-1',
      allWatchedNow: false,
    }).success,
  ).toBe(true);
  expect(
    progressInput.safeParse({ count: 3, idempotencyKey: 'k', allWatchedNow: 'yes' }).success,
  ).toBe(false);
});

describe('series status after progress', () => {
  const change = { increased: true, backfill: false, finished: false, watched: 13, total: 18 };
  it('reopens a completed series when a new episode of a running show is watched', () => {
    expect(seriesStatus('COMPLETED', change).status).toBe('WATCHING');
  });
  it('keeps a completed series completed when catch-up fills it in', () => {
    expect(seriesStatus('COMPLETED', { ...change, backfill: true }).status).toBe('COMPLETED');
  });
  it('completes a finished series and counts a finished rewatch', () => {
    const done = { ...change, finished: true, watched: 18 };
    expect(seriesStatus('WATCHING', done)).toEqual({
      status: 'COMPLETED',
      completes: true,
      rewatch: false,
    });
    expect(seriesStatus('REWATCHING', done).rewatch).toBe(true);
    expect(seriesStatus('COMPLETED', done).status).toBe('COMPLETED');
  });
  it('starts watching planned titles and reopens on removed progress', () => {
    expect(seriesStatus('PLANNING', change).status).toBe('WATCHING');
    expect(seriesStatus('COMPLETED', { ...change, increased: false }).status).toBe('WATCHING');
  });
});
