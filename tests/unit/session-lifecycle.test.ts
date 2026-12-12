import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  type AuthSession,
  type SessionGrant,
  type SessionStore,
  PERSISTENT_THRESHOLD_SECONDS,
  SESSION_RETRY_MS,
  SESSION_REVALIDATE_MS,
  SESSION_STALE_LIMIT_MS,
  isRevocation,
  realmRoles,
  revalidateSession,
  sessionLifetime,
  staffSessionFresh,
  STAFF_FRESHNESS_MS,
} from '../../apps/api/src/auth/session-lifecycle.js';

const now = Date.UTC(2026, 10, 12, 12);
describe('privileged session freshness', () => {
  it('keeps ordinary outage grace from extending staff permissions', () => {
    expect(staffSessionFresh({ validatedAt: now - STAFF_FRESHNESS_MS + 1 }, now)).toBe(true);
    expect(staffSessionFresh({ validatedAt: now - STAFF_FRESHNESS_MS - 1 }, now)).toBe(false);
    expect(staffSessionFresh({}, now)).toBe(false);
  });
});
function session(overrides: Partial<AuthSession> = {}): AuthSession {
  return {
    userId: 'user-1',
    csrf: 'csrf',
    roles: [],
    idToken: 'id-1',
    sid: 'sid-1',
    subject: 'subject-1',
    refreshToken: 'refresh-1',
    persistent: true,
    revalidateAt: now - 1,
    validatedAt: now - SESSION_REVALIDATE_MS,
    ...overrides,
  };
}
function memoryStore(initial: AuthSession | null) {
  const state = { session: initial, ttl: 0 as number | 'keep', locked: false };
  const store: SessionStore = {
    read: async () => (state.session ? structuredClone(state.session) : null),
    write: async (_hash, next, ttl) => {
      if (!state.session) return false;
      state.session = next;
      state.ttl = ttl;
      return true;
    },
    remove: async () => {
      state.session = null;
    },
    lock: async () => (state.locked ? null : ((state.locked = true), 'token')),
    unlock: async () => {
      state.locked = false;
    },
  };
  return { store, state };
}
const grant = (overrides: Partial<SessionGrant> = {}): SessionGrant => ({
  subject: 'subject-1',
  roles: ['moderator'],
  idToken: 'id-2',
  refreshToken: 'refresh-2',
  ttl: 30 * 86_400,
  ...overrides,
});

describe('session lifetime', () => {
  it('follows Keycloak and separates remember-me sessions', () => {
    expect(sessionLifetime(8 * 3600)).toEqual({ ttl: 8 * 3600, persistent: false });
    expect(sessionLifetime(30 * 86_400)).toEqual({ ttl: 30 * 86_400, persistent: true });
    expect(sessionLifetime(undefined)).toEqual({ ttl: 8 * 3600, persistent: false });
    expect(sessionLifetime(10 ** 9).ttl).toBe(90 * 86_400);
    expect(sessionLifetime(5).ttl).toBe(60);
  });
  it('matches the realm configuration', () => {
    const realm = JSON.parse(readFileSync('apps/identity/realm.json', 'utf8'));
    expect(realm.rememberMe).toBe(true);
    expect(realm.revokeRefreshToken).toBe(true);
    // Normal sessions must never be classified as remember-me sessions and vice versa.
    expect(realm.ssoSessionMaxLifespan).toBeLessThanOrEqual(PERSISTENT_THRESHOLD_SECONDS);
    expect(realm.ssoSessionIdleTimeout).toBeLessThanOrEqual(PERSISTENT_THRESHOLD_SECONDS);
    expect(realm.ssoSessionIdleTimeoutRememberMe).toBeGreaterThan(PERSISTENT_THRESHOLD_SECONDS);
    expect(realm.ssoSessionMaxLifespanRememberMe).toBeGreaterThanOrEqual(
      realm.ssoSessionIdleTimeoutRememberMe,
    );
  });
  it('keeps only app roles from the access token', () => {
    expect(
      realmRoles({ realm_access: { roles: ['admin', 'offline_access', 7, 'moderator'] } }),
    ).toEqual(['admin', 'moderator']);
    expect(realmRoles({})).toEqual([]);
  });
});

describe('session revalidation', () => {
  it('renews tokens, roles and lifetime', async () => {
    const { store, state } = memoryStore(session());
    const result = await revalidateSession(store, 'h', session(), async () => grant(), now);
    expect(result.status).toBe('renewed');
    expect(state.session).toMatchObject({
      roles: ['moderator'],
      idToken: 'id-2',
      refreshToken: 'refresh-2',
      revalidateAt: now + SESSION_REVALIDATE_MS,
      validatedAt: now,
    });
    expect(state.ttl).toBe(30 * 86_400);
    expect(state.locked).toBe(false);
  });
  it('removes privileges that were withdrawn in the identity provider', async () => {
    const privileged = session({ roles: ['admin'] });
    const { store, state } = memoryStore(privileged);
    await revalidateSession(store, 'h', privileged, async () => grant({ roles: [] }), now);
    expect(state.session?.roles).toEqual([]);
  });
  it.each([
    ['disabled, deleted or logged-out account', { error: 'invalid_grant' }],
    ['invalid token signature', { code: 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED' }],
  ])('ends the session for a %s', async (_name, error) => {
    const { store, state } = memoryStore(session());
    const result = await revalidateSession(
      store,
      'h',
      session(),
      async () => Promise.reject(error),
      now,
    );
    expect(result).toMatchObject({ status: 'ended', reason: 'revoked' });
    expect(state.session).toBeNull();
  });
  it('ends the session when the token belongs to another subject', async () => {
    const { store, state } = memoryStore(session());
    const result = await revalidateSession(
      store,
      'h',
      session(),
      async () => grant({ subject: 'someone-else' }),
      now,
    );
    expect(result).toMatchObject({ status: 'ended', reason: 'revoked' });
    expect(state.session).toBeNull();
  });
  it('keeps the session during a short identity provider outage and retries soon', async () => {
    const { store, state } = memoryStore(session());
    const outage = Object.assign(new Error('fetch failed'), { name: 'TypeError' });
    const result = await revalidateSession(
      store,
      'h',
      session(),
      async () => Promise.reject(outage),
      now,
    );
    expect(result.status).toBe('deferred');
    expect(state.session?.refreshToken).toBe('refresh-1');
    expect(state.session?.revalidateAt).toBe(now + SESSION_RETRY_MS);
    expect(state.ttl).toBe('keep');
    expect(isRevocation(outage)).toBe(false);
  });
  it('fails closed when revalidation has been impossible for too long', async () => {
    const stale = session({ validatedAt: now - SESSION_STALE_LIMIT_MS - 1 });
    const { store, state } = memoryStore(stale);
    const result = await revalidateSession(
      store,
      'h',
      stale,
      async () => Promise.reject(new Error('timeout')),
      now,
    );
    expect(result).toMatchObject({ status: 'ended', reason: 'stale' });
    expect(state.session).toBeNull();
  });
  it('refreshes rotating tokens only once for parallel requests', async () => {
    const { store } = memoryStore(session());
    const refresh = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return grant();
    });
    const results = await Promise.all(
      [0, 1, 2].map(() => revalidateSession(store, 'h', session(), refresh, now)),
    );
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.status).sort()).toEqual(['renewed', 'unchanged', 'unchanged']);
    // A request that read the old session before the refresh must not reuse the old token.
    const late = await revalidateSession(store, 'h', session(), refresh, now);
    expect(late.status).toBe('unchanged');
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('never resurrects a session that was logged out during the refresh', async () => {
    const { store, state } = memoryStore(session());
    const result = await revalidateSession(
      store,
      'h',
      session(),
      async () => {
        state.session = null;
        return grant();
      },
      now,
    );
    expect(result).toMatchObject({ status: 'ended', reason: 'gone' });
    expect(state.session).toBeNull();
  });
  it('leaves sessions from before this change untouched until they expire', async () => {
    const legacy = session({ refreshToken: undefined });
    const { store } = memoryStore(legacy);
    const refresh = vi.fn(async () => grant());
    const result = await revalidateSession(store, 'h', legacy, refresh, now);
    expect(result.status).toBe('unchanged');
    expect(refresh).not.toHaveBeenCalled();
  });
  it('refreshes on demand for an account API call without storing the access token', async () => {
    // Revalidated a minute ago: an ordinary request would not refresh.
    const recent = session({ revalidateAt: now + SESSION_REVALIDATE_MS - 60_000 });
    const { store, state } = memoryStore(recent);
    const refresh = vi.fn(async () => grant({ accessToken: 'access-1' }));
    expect((await revalidateSession(store, 'h', recent, refresh, now)).status).toBe('unchanged');
    const result = await revalidateSession(store, 'h', recent, refresh, now, true);
    expect(result).toMatchObject({ status: 'renewed', accessToken: 'access-1' });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(state.session)).not.toContain('access-1');
    expect(state.session?.refreshToken).toBe('refresh-2');
  });
});
