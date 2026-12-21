import { describe, expect, it } from 'vitest';
import { traktSettingsInput } from '../../packages/contracts/src/index.js';
import {
  historyBody,
  historyDirection,
  planHistory,
  remoteStates,
  traktRules,
  traktScale,
  type LocalViewing,
} from '../../apps/api/src/trakt/trakt-plan.js';
import { planAccountState } from '../../apps/api/src/tmdb/merge.js';

const settings = traktSettingsInput.parse({
  mode: 'TWO_WAY',
  schedule: 'AUTO',
  syncHistory: true,
  syncRatings: true,
  syncWatchlist: true,
  syncFavorites: true,
});
const movie = { title: 'Arrival', year: 2016, ids: { tmdb: 329865 } };
const show = { title: 'Dark', year: 2017, ids: { tmdb: 70523 } };
const viewing = (patch: Partial<LocalViewing>): LocalViewing => ({
  id: crypto.randomUUID(),
  type: 'MOVIE',
  tmdb: '329865',
  season: null,
  number: null,
  watchedAt: new Date('2024-05-17T20:00:00Z'),
  precision: 'DAY',
  backfill: false,
  known: false,
  ...patch,
});

describe('Trakt sync planning', () => {
  it('maps whole Trakt points to Taleshelf and compares at Trakt precision', () => {
    expect(traktScale(75)).toBe(8);
    expect(traktScale(5)).toBe(1);
    expect(traktScale(100)).toBe(10);
    const { titles, unmatched } = remoteStates({
      ratings: [
        { rating: 8, type: 'movie', movie },
        { rating: 9, type: 'show', show },
        { rating: 7, type: 'movie', movie: { title: 'No id', ids: {} } },
      ],
      watchlist: [{ type: 'show', show }],
    });
    expect(unmatched).toBe(1);
    expect(titles.get('MOVIE:329865')!.state).toEqual({
      rating: 80,
      favorite: false,
      watchlist: false,
    });
    expect(titles.get('TV:70523')!.state).toMatchObject({ rating: 90, watchlist: true });
    // 78 in Taleshelf and 8 on Trakt are the same rating: no ping-pong between the two.
    const plan = planAccountState(
      { rating: 78, favorite: false, watchlist: false },
      { rating: 80, favorite: false, watchlist: false },
      null,
      traktRules(settings),
      false,
      traktScale,
    );
    expect(plan.push).toEqual({});
    expect(plan.next.rating).toBe(78);
  });

  it('resolves first syncs and conflicts by the chosen rules', () => {
    const local = { rating: 60, favorite: true, watchlist: false };
    const remote = { rating: 90, favorite: false, watchlist: true };
    const merge = planAccountState(local, remote, null, traktRules(settings), false, traktScale);
    // Both sides rated differently: a conflict; one-sided values are merged.
    expect(merge.conflicts).toEqual(['rating']);
    expect(merge.push).toEqual({ favorite: true });
    expect(merge.next.watchlist).toBe(true);
    const traktWins = planAccountState(
      local,
      remote,
      null,
      traktRules({ ...settings, initialPolicy: 'TRAKT' }),
      false,
      traktScale,
    );
    // Without “sync removals” the winner adds and changes, but never takes anything away.
    expect(traktWins.next).toEqual({ ...remote, favorite: true });
    const withRemovals = planAccountState(
      local,
      remote,
      null,
      traktRules({ ...settings, initialPolicy: 'TRAKT', syncRemovals: true }),
      false,
      traktScale,
    );
    expect(withRemovals.next).toEqual(remote);
    // Later syncs: the side that changed since the last sync wins.
    const baseline = {
      local: { rating: 60, favorite: false, watchlist: false },
      remote: { rating: 60, favorite: false, watchlist: false },
      tracked: ['rating', 'favorite', 'watchlist'] as ('rating' | 'favorite' | 'watchlist')[],
      directions: { rating: 'TWO_WAY', favorite: 'TWO_WAY', watchlist: 'TWO_WAY' } as const,
    };
    const later = planAccountState(
      { rating: 60, favorite: false, watchlist: false },
      { rating: 90, favorite: false, watchlist: false },
      baseline,
      traktRules(settings),
      false,
      traktScale,
    );
    expect(later.next.rating).toBe(90);
    expect(later.conflicts).toEqual([]);
    // Import only: Taleshelf values never reach Trakt.
    const importOnly = planAccountState(
      { rating: 60, favorite: true, watchlist: false },
      { rating: null, favorite: false, watchlist: false },
      null,
      traktRules({ ...settings, mode: 'IMPORT' }),
      false,
      traktScale,
    );
    expect(importOnly.push).toEqual({});
  });

  it('compares history per title and day in both directions without duplicates', () => {
    const remote = [
      { id: 1, watched_at: '2024-05-17T20:54:26.000Z', type: 'movie', movie },
      { id: 2, watched_at: '2024-06-01T21:00:00.000Z', type: 'movie', movie },
      { id: 2, watched_at: '2024-06-01T21:00:00.000Z', type: 'movie', movie },
      {
        id: 3,
        watched_at: '2024-06-02T21:00:00.000Z',
        type: 'episode',
        show,
        episode: { season: 1, number: 1 },
      },
    ];
    const sameDay = viewing({});
    const newer = viewing({ watchedAt: new Date('2024-07-01T19:00:00Z') });
    const episode = viewing({
      type: 'TV',
      tmdb: '70523',
      season: 1,
      number: 2,
      watchedAt: new Date('2024-06-03T20:00:00Z'),
    });
    const inexact = viewing({ precision: 'YEAR', watchedAt: new Date('2021-01-01T12:00:00Z') });
    const undated = viewing({ backfill: true });
    const sent = viewing({ known: true, watchedAt: new Date('2024-08-01T19:00:00Z') });
    const plan = planHistory(remote, [sameDay, newer, episode, inexact, undated, sent], {
      pull: true,
      push: true,
      since: null,
    });
    // Trakt → Taleshelf: the 1 June play and the episode; 17 May exists on both sides.
    expect(plan.imports.map((row) => row.id)).toEqual([2, 3]);
    // Taleshelf → Trakt: the July viewing and the episode; inexact, undated and sent ones never.
    expect(plan.exports.sort()).toEqual([newer.id, episode.id].sort());
    expect(plan.present).toEqual([sameDay.id]);
    expect(plan.inexact).toBe(2);
    // Later syncs read only plays since the cursor.
    const since = planHistory(remote, [], {
      pull: true,
      push: false,
      since: new Date('2024-06-02T00:00:00Z'),
    });
    expect(since.imports.map((row) => row.id)).toEqual([3]);
    expect(since.exports).toEqual([]);
  });

  it('imports a Trakt play of unknown date (Unix epoch) once, as an undated viewing', () => {
    const remote = [{ id: 9, watched_at: '1970-01-01T00:00:00.000Z', type: 'movie', movie }];
    const options = { pull: true, push: true, since: null };
    expect(planHistory(remote, [], options).imports.map((row) => row.id)).toEqual([9]);
    // After the import Taleshelf keeps it undated (backfill): nothing to pull or push again.
    const again = planHistory(remote, [viewing({ backfill: true })], options);
    expect(again.imports).toEqual([]);
    expect(again.exports).toEqual([]);
  });

  it('builds Trakt history bodies grouped by show and season', () => {
    const body = historyBody([
      viewing({}),
      viewing({ type: 'TV', tmdb: '70523', season: 1, number: 1 }),
      viewing({ type: 'TV', tmdb: '70523', season: 1, number: 2 }),
    ]);
    expect(body.movies).toEqual([
      { ids: { tmdb: 329865 }, watched_at: '2024-05-17T20:00:00.000Z' },
    ]);
    expect(body.shows).toEqual([
      {
        ids: { tmdb: 70523 },
        seasons: [
          {
            number: 1,
            episodes: [
              { number: 1, watched_at: '2024-05-17T20:00:00.000Z' },
              { number: 2, watched_at: '2024-05-17T20:00:00.000Z' },
            ],
          },
        ],
      },
    ]);
    expect(historyDirection({ ...settings, historyDirection: 'IMPORT' })).toBe('IMPORT');
    expect(historyDirection({ ...settings, syncHistory: false })).toBe('OFF');
  });

  it('spaces writes one second apart and reports account limits', async () => {
    const { TraktUserClient, TraktLimitError } =
      await import('../../apps/api/src/trakt/trakt-client.js');
    const waits: number[] = [];
    let status = 201;
    const fetcher = (async (_input: string | URL, init?: RequestInit) => {
      expect(init?.method).toBe('POST');
      return status === 201
        ? Response.json({ added: { movies: 1 }, not_found: { movies: [] } }, { status })
        : new Response(null, { status });
    }) as typeof fetch;
    const client = new TraktUserClient('client', 'token', fetcher, async (ms) => {
      waits.push(ms);
    });
    await client.write('/sync/ratings', { movies: [] });
    await client.write('/sync/ratings', { movies: [] });
    expect(waits.length).toBe(1);
    expect(waits[0]).toBeGreaterThan(1000);
    status = 420;
    await expect(client.write('/sync/watchlist', { movies: [] })).rejects.toBeInstanceOf(
      TraktLimitError,
    );
  });

  it('does not mistake an unavailable or truncated Trakt list for removals', async () => {
    const { TraktUserClient } = await import('../../apps/api/src/trakt/trakt-client.js');
    const missing = new TraktUserClient(
      'client',
      'token',
      async () => new Response(null, { status: 404 }),
    );
    await expect(missing.state('ratings')).rejects.toThrow('404');
    const truncated = new TraktUserClient('client', 'token', async () =>
      Response.json([], {
        headers: { 'x-pagination-page-count': '1', 'x-pagination-item-count': '1' },
      }),
    );
    await expect(truncated.state('ratings')).rejects.toThrow('während des Abrufs');
  });

  it('limits review writes to the selected Trakt item and accepts an empty deletion response', async () => {
    const { TraktUserClient } = await import('../../apps/api/src/trakt/trakt-client.js');
    const calls: { url: string; method: string | undefined; body: unknown }[] = [];
    const client = new TraktUserClient(
      'client',
      'token',
      async (input, init) => {
        calls.push({
          url: String(input),
          method: init?.method,
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        });
        return init?.method === 'DELETE'
          ? new Response(null, { status: 204 })
          : Response.json({ id: 12 });
      },
      async () => undefined,
    );
    await client.writeReview('movie', 329865, 'New review', true, null);
    await client.writeReview('movie', 329865, 'Changed review', false, '12');
    await client.deleteReview('12');
    expect(calls).toEqual([
      {
        url: 'https://api.trakt.tv/comments',
        method: 'POST',
        body: {
          movie: { ids: { tmdb: 329865 } },
          comment: 'New review',
          spoiler: true,
          sharing: { twitter: false, tumblr: false, medium: false },
        },
      },
      {
        url: 'https://api.trakt.tv/comments/12',
        method: 'PUT',
        body: { comment: 'Changed review', spoiler: false },
      },
      { url: 'https://api.trakt.tv/comments/12', method: 'DELETE', body: undefined },
    ]);
  });
});
