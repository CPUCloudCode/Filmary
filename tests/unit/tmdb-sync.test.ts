import { afterEach, expect, it, vi } from 'vitest';
import { tmdbSettingsInput } from '../../packages/contracts/src/tmdb.js';
import { applyTask, StalePlan } from '../../apps/api/src/tmdb/apply.js';
import { readRemote } from '../../apps/api/src/tmdb/prepare.js';
import { digest, type Plan } from '../../apps/api/src/tmdb/plan.js';
import type { SyncContext } from '../../apps/api/src/tmdb/sync-context.js';
afterEach(() => vi.restoreAllMocks());

function fixture(input: { review?: boolean; pull?: boolean } = {}) {
  const mediaId = '11111111-1111-4111-8111-111111111111';
  const now = new Date('2026-01-01');
  let entry = { id: 'entry', rating: 93, favorite: true, status: 'PLANNING', updatedAt: now };
  const remote = { rating: 85, favorite: true, watchlist: true };
  const plan: Plan = {
    mediaId,
    entryId: 'entry',
    entryAt: now.toISOString(),
    local: { rating: 93, favorite: true, watchlist: true },
    remote: { ...remote },
    next: { rating: input.pull ? 85 : 93, favorite: true, watchlist: true },
    push: input.pull ? {} : { rating: 93 },
    conflicts: [],
    tracked: ['rating', 'favorite', 'watchlist'],
    previous: null,
    review: input.review
      ? {
          sourceId: 'review',
          body: 'Own public review',
          title: 'Title',
          localId: null,
          localAt: null,
          hash: digest('Own public review'),
        }
      : null,
    reason: null,
  };
  const task = {
    id: 'task',
    runId: 'run',
    type: 'MOVIE',
    externalId: '11',
    plan,
    progress: {},
    attempts: 0,
    status: 'PENDING',
  };
  let review: object | null = null;
  const db = {
    userMediaEntry: {
      findUnique: vi.fn(async () => entry),
      updateMany: vi.fn(async (input: { data: object }) => {
        entry = { ...entry, ...input.data };
        return { count: 1 };
      }),
      create: vi.fn(),
    },
    review: {
      findUnique: vi.fn(async () => review),
      findUniqueOrThrow: vi.fn(async () => {
        if (!review) throw new Error('review missing');
        return review;
      }),
      create: vi.fn(async (input: { data: object }) => {
        review = input.data;
      }),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    tmdbSyncTask: {
      update: vi.fn(async (input: { data: object }) => {
        Object.assign(task, structuredClone(input.data));
      }),
    },
    tmdbSyncItem: { upsert: vi.fn(async () => undefined) },
    $transaction: vi.fn(async (callback: (tx: unknown) => unknown) => callback(db)),
  };
  const client = {
    reviewDetails: vi.fn(async () => ({
      id: 'review',
      content: 'Own public review',
      media_id: 11,
      media_type: 'movie',
      author_details: { username: 'reader' },
    })),
    state: vi.fn(async () => ({ ...remote })),
    set: vi.fn(
      async (
        _account: number,
        _session: string,
        _type: string,
        _id: number,
        field: string,
        value: unknown,
      ) => {
        Object.assign(remote, {
          [field]: field === 'rating' && typeof value === 'number' ? value * 10 : value,
        });
        if (field === 'rating' && value !== null) remote.watchlist = false;
      },
    ),
  };
  const context = {
    db,
    client,
    session: 'secret',
    username: 'reader',
    run: { id: 'run', userId: 'user', tmdbUserId: 42 },
    settings: tmdbSettingsInput.parse({
      mode: 'TWO_WAY',
      schedule: 'MANUAL',
      syncRatings: true,
      syncFavorites: true,
      syncWatchlist: true,
    }),
    assertActive: vi.fn(async (_repair?: boolean) => undefined),
  } as unknown as SyncContext;
  return {
    context,
    db,
    client,
    task,
    plan,
    remote,
    editLocal: () => {
      entry = { ...entry, rating: 99, updatedAt: new Date('2026-01-02') };
    },
    editReview: () => {
      review = { id: 'mine', published: true };
    },
  };
}
it('persists a rating acknowledgement and restores watchlist membership afterwards', async () => {
  const { context, task, db, remote, client } = fixture();
  await applyTask(context, task as never);
  expect(remote).toEqual({ rating: 95, favorite: true, watchlist: true });
  expect(client.set.mock.calls.map((call) => [call[4], call[5]])).toEqual([
    ['rating', 9.5],
    ['watchlist', true],
  ]);
  expect(task.status).toBe('APPLIED');
  expect(db.userMediaEntry.updateMany).not.toHaveBeenCalled();
});
it('does not block selected ratings because an unselected remote favorite exists', async () => {
  const { context, task, plan, remote } = fixture();
  plan.tracked = ['rating'];
  plan.remote.favorite = false;
  remote.favorite = true;
  await applyTask(context, task as never);
  expect(task.status).toBe('APPLIED');
  expect(remote.favorite).toBe(true);
  expect(remote.rating).toBe(95);
});
it('clears a planned TMDB rating without touching favorites or watchlist', async () => {
  const { context, task, plan, remote, client } = fixture();
  context.settings.syncRemovals = true;
  plan.push = { rating: null };
  await applyTask(context, task as never);
  expect(client.set).toHaveBeenCalledExactlyOnceWith(42, 'secret', 'movie', 11, 'rating', null);
  expect(remote).toEqual({ rating: null, favorite: true, watchlist: true });
  expect(task.status).toBe('APPLIED');
});
it('can import only reviews without reading or changing disabled tracking fields', async () => {
  const { context, task, plan, client, db } = fixture({ review: true });
  plan.tracked = [];
  plan.push = {};
  plan.remote = { rating: null, favorite: false, watchlist: false };
  await applyTask(context, task as never);
  expect(client.state).not.toHaveBeenCalled();
  expect(client.set).not.toHaveBeenCalled();
  expect(db.review.create).toHaveBeenCalled();
});
it('reconciles a network failure after TMDB accepted a write, without duplicating the rating', async () => {
  const { context, task, client, remote } = fixture();
  const write = client.set.getMockImplementation()!;
  let fail = true;
  client.set.mockImplementation(async (...args) => {
    await write(...args);
    if (args[4] === 'rating' && fail) {
      fail = false;
      throw new Error('response lost');
    }
  });
  await expect(applyTask(context, task as never)).rejects.toThrow('response lost');
  task.attempts = 1;
  await applyTask(context, structuredClone(task) as never);
  expect(remote.watchlist).toBe(true);
  expect(client.set.mock.calls.filter((call) => call[4] === 'rating')).toHaveLength(1);
  expect(task.status).toBe('APPLIED');
});
it('skips remote edits made since the preview without local or remote mutations', async () => {
  const { context, task, remote, client, db } = fixture({ pull: true });
  remote.rating = 80;
  await expect(applyTask(context, task as never)).rejects.toBeInstanceOf(StalePlan);
  expect(client.set).not.toHaveBeenCalled();
  expect(db.userMediaEntry.updateMany).not.toHaveBeenCalled();
});
it('preserves concurrent local edits and repairs an in-flight rating side effect', async () => {
  const { context, task, client, remote, editLocal } = fixture();
  const write = client.set.getMockImplementation()!;
  client.set.mockImplementation(async (...args) => {
    await write(...args);
    if (args[4] === 'rating') editLocal();
  });
  await expect(applyTask(context, task as never)).rejects.toBeInstanceOf(StalePlan);
  expect(remote.watchlist).toBe(true);
});
it('imports reviews as private spoiler-protected drafts and preserves existing reviews', async () => {
  const fixture1 = fixture({ review: true, pull: true });
  await applyTask(fixture1.context, fixture1.task as never);
  expect(fixture1.db.review.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ published: false, visibility: 'PRIVATE', spoiler: true }),
    }),
  );
  const fixture2 = fixture({ review: true, pull: true });
  fixture2.editReview();
  await expect(applyTask(fixture2.context, fixture2.task as never)).rejects.toBeInstanceOf(
    StalePlan,
  );
  expect(fixture2.db.review.create).not.toHaveBeenCalled();
});
it('rechecks the source review before copying it or exporting any values', async () => {
  const { context, task, client, db } = fixture({ review: true });
  client.reviewDetails.mockResolvedValue({
    id: 'review',
    content: 'Edited on TMDB after preview',
    media_id: 11,
    media_type: 'movie',
    author_details: { username: 'reader' },
  });
  await expect(applyTask(context, task as never)).rejects.toBeInstanceOf(StalePlan);
  expect(client.set).not.toHaveBeenCalled();
  expect(db.review.create).not.toHaveBeenCalled();
});
it('reads all pages for 900 films and series without discarding the final partial page', async () => {
  const config = tmdbSettingsInput.parse({
    mode: 'TWO_WAY',
    schedule: 'MANUAL',
    syncRatings: true,
    syncFavorites: true,
    syncWatchlist: true,
  });
  const page = vi.fn(
    async (_id: number, _session: string, category: string, type: string, page: number) => {
      const total = category === 'rated' ? (type === 'movies' ? 900 : 37) : 0;
      return {
        page,
        total_pages: Math.ceil(total / 20),
        total_results: total,
        results: Array.from(
          { length: Math.max(0, Math.min(20, total - (page - 1) * 20)) },
          (_, index) => ({ id: (page - 1) * 20 + index + 1, rating: 8.5 }),
        ),
      };
    },
  );
  const context = {
    client: { page },
    settings: config,
    run: { tmdbUserId: 42 },
    session: 'secret',
    assertActive: async () => undefined,
  } as unknown as SyncContext;
  const result = await readRemote(context);
  expect(result.size).toBe(937);
  expect(result.get('MOVIE:900')?.state.rating).toBe(85);
  expect(result.get('TV:37')?.state.rating).toBe(85);
  expect(page).toHaveBeenCalledTimes(51);
});
it.each(['duplicate', 'missing', 'changed'])(
  'rejects %s pagination before absence can become a removal',
  async (failure) => {
    const page = vi.fn(
      async (_id: number, _session: string, _category: string, _type: string, index: number) => ({
        page: index,
        total_pages: 2,
        total_results: failure === 'changed' && index === 2 ? 3 : 2,
        results:
          failure === 'missing' && index === 2
            ? []
            : [{ id: failure === 'duplicate' ? 1 : index, rating: 8 }],
      }),
    );
    const context = {
      client: { page },
      settings: tmdbSettingsInput.parse({
        mode: 'IMPORT',
        schedule: 'MANUAL',
        syncRatings: true,
        syncFavorites: true,
        syncWatchlist: true,
      }),
      run: { tmdbUserId: 42 },
      session: 'secret',
      assertActive: async () => undefined,
    } as unknown as SyncContext;
    await expect(readRemote(context)).rejects.toThrow();
  },
);
