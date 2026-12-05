import { afterEach, expect, it, vi } from 'vitest';
import { TmdbService } from '../../apps/api/src/tmdb/tmdb.service.js';
import { TmdbSyncEngine } from '../../apps/api/src/tmdb/sync-engine.js';
import { tmdbSettingsInput } from '../../packages/contracts/src/tmdb.js';
import { TmdbAccountClient } from '../../packages/metadata/dist/index.js';
import { encrypt } from '../../apps/api/src/auth/auth.service.js';
afterEach(() => vi.restoreAllMocks());

function fixture() {
  const userId = '11111111-1111-4111-8111-111111111111';
  const runId = '22222222-2222-4222-8222-222222222222';
  const settings = tmdbSettingsInput.parse({
    mode: 'TWO_WAY',
    schedule: 'MANUAL',
    syncRatings: true,
    syncFavorites: true,
    syncWatchlist: true,
  });
  const row = {
    userId,
    tmdbUserId: 42,
    username: 'reader',
    sessionToken: encrypt('session', 'ab'.repeat(32)),
    needsReauth: false,
    ...settings,
  };
  const run = {
    id: runId,
    userId,
    tmdbUserId: 42,
    settings,
    status: 'PREVIEW',
    automatic: false,
    createdAt: new Date(),
    preparedAt: new Date(),
    unavailableCount: 0,
    connection: row,
  };
  const state = new Map<string, string>();
  const redis = {
    set: vi.fn(async (key: string, value: string) => {
      state.set(key, value);
      return 'OK';
    }),
    get: vi.fn(async (key: string) => state.get(key)),
    eval: vi.fn(async () => 1),
  };
  const db = {
    tmdbConnection: {
      findUnique: vi.fn(async () => row),
      updateMany: vi.fn(async () => ({ count: 1 })),
      update: vi.fn(async () => row),
    },
    tmdbSyncRun: {
      findFirst: vi.fn(async (query: { where: { id: string; userId: string } }) =>
        query.where.id === runId && query.where.userId === userId ? run : null,
      ),
      findUnique: vi.fn(async () => run),
      findUniqueOrThrow: vi.fn(async () => run),
      count: vi.fn(async () => 0),
      updateMany: vi.fn(async () => ({ count: 1 })),
      update: vi.fn(async () => run),
    },
    tmdbSyncTask: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    $transaction: vi.fn(async (value: unknown) =>
      typeof value === 'function' ? value(db) : Promise.all(value as Promise<unknown>[]),
    ),
  };
  type Args = ConstructorParameters<typeof TmdbService>;
  const env = { TMDB_ACCESS_TOKEN: 'app', SESSION_ENCRYPTION_KEY: 'ab'.repeat(32) } as Args[2];
  const log = { warn: vi.fn() } as unknown as Args[3];
  const worker = { info: vi.fn(async () => null), pump: vi.fn(async () => undefined) };
  const service = new TmdbService(
    db as unknown as Args[0],
    redis as unknown as Args[1],
    env,
    log,
    worker as unknown as Args[4],
  );
  const engine = () =>
    new TmdbSyncEngine(db as unknown as Args[0], redis as unknown as Args[1], env, log);
  return { service, engine, worker, db, redis, state, row, run, settings, userId, runId };
}
it('rejects another account’s preview without starting work', async () => {
  const { service, db, worker, runId } = fixture();
  await expect(service.requestSync('33333333-3333-4333-8333-333333333333', runId)).rejects.toThrow(
    'Vorschau',
  );
  expect(db.tmdbSyncRun.updateMany).not.toHaveBeenCalled();
  expect(worker.pump).not.toHaveBeenCalled();
});
it('rejects expired previews and previews whose settings have changed', async () => {
  const first = fixture();
  first.run.preparedAt = new Date(Date.now() - 61 * 60000);
  await expect(first.service.requestSync(first.userId, first.runId)).rejects.toThrow('veraltet');
  const second = fixture();
  second.row.conflictPolicy = 'TMDB';
  await expect(second.service.requestSync(second.userId, second.runId)).rejects.toThrow('veraltet');
  expect(first.db.tmdbSyncRun.updateMany).not.toHaveBeenCalled();
  expect(second.db.tmdbSyncRun.updateMany).not.toHaveBeenCalled();
});
it('keeps a prepared preview valid when only the badge or automatic schedule changes', async () => {
  const { service, row, userId, runId, worker } = fixture();
  row.showBadge = true;
  row.schedule = 'AUTO';
  await service.requestSync(userId, runId);
  expect(worker.pump).toHaveBeenCalled();
});
it('can hide a badge during a running sync without touching the saved plan', async () => {
  const { service, db, userId } = fixture();
  db.tmdbSyncRun.count.mockResolvedValue(1);
  await service.badge(userId, false);
  expect(db.tmdbConnection.updateMany).toHaveBeenCalledWith({
    where: { userId },
    data: { showBadge: false },
  });
  expect(db.tmdbSyncRun.updateMany).not.toHaveBeenCalled();
});
it('requires a fresh session before resuming any failed run', async () => {
  const { service, row, userId, runId, db } = fixture();
  row.needsReauth = true;
  await expect(service.retry(userId, runId)).rejects.toThrow('erneut verbinden');
  expect(db.tmdbSyncTask.updateMany).not.toHaveBeenCalled();
});
it('does not permit settings edits while a durable run is active', async () => {
  const { service, db, userId, settings } = fixture();
  db.tmdbSyncRun.count.mockResolvedValue(1);
  await expect(service.settings(userId, settings)).rejects.toThrow('warte');
  expect(db.tmdbConnection.updateMany).not.toHaveBeenCalled();
});
it('never processes a run when another instance owns its lease', async () => {
  const { engine, redis, run, db } = fixture();
  run.status = 'RUNNING';
  redis.set.mockResolvedValue(null as never);
  const me = vi.spyOn(TmdbAccountClient.prototype, 'me');
  await engine().process(run.id);
  expect(me).not.toHaveBeenCalled();
  expect(db.tmdbSyncTask.findMany).not.toHaveBeenCalled();
});
it('stops after losing the lease without failing or modifying the new owner’s run', async () => {
  const { engine, run, db, state } = fixture();
  run.status = 'RUNNING';
  db.tmdbSyncRun.count.mockResolvedValue(1);
  vi.spyOn(TmdbAccountClient.prototype, 'me').mockImplementation(async () => {
    state.set('tmdb:sync:' + run.userId, 'new-owner');
    return { id: 42, username: 'reader' };
  });
  await engine().process(run.id);
  expect(db.tmdbSyncRun.updateMany).not.toHaveBeenCalled();
  expect(db.tmdbConnection.updateMany).not.toHaveBeenCalled();
});
it('can finalize a resumed run whose tasks were already committed before a restart', async () => {
  const { engine, run, db } = fixture();
  run.status = 'RUNNING';
  db.tmdbSyncRun.count.mockResolvedValueOnce(1).mockResolvedValueOnce(1);
  vi.spyOn(TmdbAccountClient.prototype, 'me').mockResolvedValue({ id: 42, username: 'reader' });
  await engine().process(run.id);
  expect(db.tmdbSyncRun.updateMany).toHaveBeenCalledWith(
    expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) }),
  );
  expect(db.tmdbConnection.update).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ lastCompletedAt: expect.any(Date) }),
    }),
  );
});
