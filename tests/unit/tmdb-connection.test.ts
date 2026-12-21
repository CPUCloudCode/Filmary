import { beforeEach, expect, it, vi } from 'vitest';
import { TmdbService } from '../../apps/api/src/tmdb/tmdb.service.js';
import { decrypt, encrypt } from '../../apps/api/src/auth/auth.service.js';

const userId = '11111111-1111-4111-8111-111111111111';
const key = 'ab'.repeat(32);
function fixture(taken = false) {
  const stored = new Map<string, string>();
  const redis = {
    set: vi.fn(async (name: string, value: string) => {
      stored.set(name, value);
      return 'OK';
    }),
    getdel: vi.fn(async (name: string) => {
      const value = stored.get(name);
      stored.delete(name);
      return value ?? null;
    }),
    eval: vi.fn(async () => 0),
    exists: vi.fn(async () => 0),
  };
  const connection = {
    findUnique: vi.fn(async (input: { where: { tmdbUserId?: number } }) =>
      input.where.tmdbUserId && taken
        ? { userId: 'another-user', sessionToken: encrypt('old-session', key) }
        : null,
    ),
    upsert: vi.fn(async () => undefined),
    delete: vi.fn(async () => undefined),
  };
  const db = {
    tmdbConnection: connection,
    tmdbSyncRun: { count: vi.fn(async () => 0) },
    $transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({ tmdbConnection: connection }),
    ),
  };
  const env = {
    TMDB_ACCESS_TOKEN: 'application-secret',
    APP_ORIGIN: 'http://localhost:4180',
    SESSION_ENCRYPTION_KEY: key,
    TMDB_REQUESTS_PER_SECOND: 35,
    TMDB_MAX_CONCURRENT: 20,
  };
  type Args = ConstructorParameters<typeof TmdbService>;
  const service = new TmdbService(
    db as unknown as Args[0],
    redis as unknown as Args[1],
    env as Args[2],
    { warn: vi.fn() } as unknown as Args[3],
    { info: vi.fn(async () => null), pump: vi.fn(async () => undefined) } as unknown as Args[4],
  );
  const fetch = vi.fn(
    async (url: URL) =>
      new Response(
        JSON.stringify(
          url.pathname.endsWith('/token/new')
            ? { success: true, request_token: 'request-secret' }
            : url.pathname.endsWith('/session/new')
              ? { success: true, session_id: 'session-secret' }
              : url.pathname.endsWith('/account')
                ? { id: 42, username: 'reader' }
                : { success: true },
        ),
      ),
  );
  vi.stubGlobal('fetch', fetch);
  async function start() {
    const url = new URL(await service.start(userId, 'taleshelf-session'));
    const callback = new URL(url.searchParams.get('redirect_to')!);
    return {
      state: callback.searchParams.get('state')!,
      request_token: 'request-secret',
      approved: 'true',
    };
  }
  return { service, start, connection, fetch };
}
beforeEach(() => {
  vi.unstubAllGlobals();
});

it('revokes TMDB only after account deletion succeeds', async () => {
  const { service, connection, fetch } = fixture();
  connection.findUnique.mockResolvedValue({ userId, sessionToken: encrypt('old-session', key) });
  const remove = vi.fn(async () => {
    expect(fetch).not.toHaveBeenCalled();
    return 'deleted';
  });
  expect(await service.withAccountDeletion(userId, remove)).toBe('deleted');
  expect(fetch).toHaveBeenCalledTimes(1);
  const call = fetch.mock.calls[0] as unknown as [URL, RequestInit];
  expect(call[1].method).toBe('DELETE');
});
it('keeps TMDB connected if account deletion fails', async () => {
  const { service, connection, fetch } = fixture();
  connection.findUnique.mockResolvedValue({ userId, sessionToken: encrypt('old-session', key) });
  await expect(
    service.withAccountDeletion(userId, async () => {
      throw new Error('owner must remain');
    }),
  ).rejects.toThrow('owner must remain');
  expect(fetch).not.toHaveBeenCalled();
  expect(connection.delete).not.toHaveBeenCalled();
});
it('can disconnect or delete an account even when an old encryption key is unavailable', async () => {
  const first = fixture();
  first.connection.findUnique.mockResolvedValue({ userId, sessionToken: 'no-longer-decryptable' });
  await first.service.disconnect(userId);
  expect(first.connection.delete).toHaveBeenCalledWith({ where: { userId } });
  expect(first.fetch).not.toHaveBeenCalled();
  const second = fixture();
  second.connection.findUnique.mockResolvedValue({ userId, sessionToken: 'no-longer-decryptable' });
  await expect(second.service.withAccountDeletion(userId, async () => 'deleted')).resolves.toBe(
    'deleted',
  );
  expect(second.fetch).not.toHaveBeenCalled();
});

it('binds approval to the initiating Taleshelf session and consumes state exactly once', async () => {
  const { service, start, fetch, connection } = fixture();
  const query = await start();
  expect(await service.callback(userId, 'different-session', query)).toContain('tmdb=expired');
  expect(await service.callback(userId, 'taleshelf-session', query)).toContain('tmdb=expired');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(connection.upsert).not.toHaveBeenCalled();
});
it('rejects substituted request tokens and cancelled approval', async () => {
  const { service, start, connection } = fixture();
  expect(
    await service.callback(userId, 'taleshelf-session', {
      ...(await start()),
      request_token: 'substituted',
    }),
  ).toContain('tmdb=failed');
  expect(
    await service.callback(userId, 'taleshelf-session', { ...(await start()), approved: 'false' }),
  ).toContain('tmdb=denied');
  expect(connection.upsert).not.toHaveBeenCalled();
});
it('exchanges the token once and stores only an encrypted session', async () => {
  const { service, start, connection } = fixture();
  const query = await start();
  expect(await service.callback(userId, 'taleshelf-session', query)).toContain('tmdb=connected');
  const input = connection.upsert.mock.calls[0] as unknown as [
    { create: { sessionToken: string } },
  ];
  expect(input[0].create.sessionToken).not.toContain('session-secret');
  expect(decrypt(input[0].create.sessionToken, key)).toBe('session-secret');
  expect(await service.callback(userId, 'taleshelf-session', query)).toContain('tmdb=expired');
});
it('rejects accounts linked elsewhere and revokes the unused upstream session', async () => {
  const { service, start, connection, fetch } = fixture(true);
  expect(await service.callback(userId, 'taleshelf-session', await start())).toContain(
    'tmdb=taken',
  );
  expect(connection.upsert).not.toHaveBeenCalled();
  const call = fetch.mock.calls.at(-1) as unknown as [URL, RequestInit];
  expect(call[0].pathname).toBe('/3/authentication/session');
  expect(call[1].method).toBe('DELETE');
  expect(JSON.parse(String(call[1].body))).toEqual({ session_id: 'session-secret' });
});
