/**
 * Lifecycle of the opaque app session (BFF pattern). The browser only holds a random id; the
 * session in Redis stays coupled to the Keycloak session through an encrypted refresh token.
 *
 * - Lifetime follows Keycloak: the refresh token expiry already reflects "Remember me" and the
 *   realm's idle/max limits (see apps/identity/realm.json), so the app never outlives the IdP.
 * - Revalidation: at most every few minutes the next request refreshes the tokens. That slides
 *   the lifetime, picks up role changes and ends sessions of disabled, deleted or logged-out
 *   accounts (Keycloak answers `invalid_grant`).
 * - Refresh tokens rotate (`revokeRefreshToken`), so exactly one request may refresh at a time.
 */
export type AuthSession = {
  /** OIDC client which created this BFF session. Legacy sessions belong to the web client. */
  clientId?: string;
  userId: string;
  csrf: string;
  roles: string[];
  idToken: string;
  sid: string | null;
  subject: string;
  /** Encrypted Keycloak refresh token. Missing only in sessions created before revalidation. */
  refreshToken?: string;
  /** "Remember me": the cookie survives browser restarts. Otherwise it is a browser-session cookie. */
  persistent?: boolean;
  /** Epoch ms after which the next request revalidates against Keycloak. */
  revalidateAt?: number;
  /** Epoch ms of the last successful revalidation (or login); doubles as "last active". */
  validatedAt?: number;
  /** Set only after an explicit, session-bound MFA challenge. Refresh does not extend it. */
  staffVerifiedAt?: number;
  /** Epoch ms of the sign-in. */
  createdAt?: number;
  /** Coarse device summary such as "Firefox · Windows" (no raw user agent, no IP address). */
  device?: string;
  /** Signed in through a native shell's hand-off (WebView session of the TaleShelf app). */
  app?: 'android' | 'ios' | 'windows' | 'macos' | 'linux';
};

/** Role and account changes in Keycloak reach running sessions within this interval. */
export const SESSION_REVALIDATE_MS = 5 * 60_000;
/** Retry interval while Keycloak is temporarily unreachable. */
export const SESSION_RETRY_MS = 60_000;
/** Without any successful revalidation for this long, the session ends (fail closed). */
export const SESSION_STALE_LIMIT_MS = 24 * 3_600_000;
/** Staff access never inherits the ordinary 24-hour availability grace period. */
export const STAFF_FRESHNESS_MS = 10 * 60_000;
export const STAFF_VERIFICATION_MS = 5 * 60_000;
export function staffVerificationFresh(
  session: Pick<AuthSession, 'staffVerifiedAt'>,
  now = Date.now(),
) {
  const at = session.staffVerifiedAt;
  return typeof at === 'number' && at <= now && now - at <= STAFF_VERIFICATION_MS;
}
export function staffSessionFresh(session: Pick<AuthSession, 'validatedAt'>, now = Date.now()) {
  return (
    typeof session.validatedAt === 'number' &&
    session.validatedAt <= now &&
    now - session.validatedAt <= STAFF_FRESHNESS_MS
  );
}
/**
 * Keycloak sessions without "Remember me" end after at most 8 hours; remember-me sessions idle
 * for 30 days. Anything above one day can only be a remember-me session.
 */
export const PERSISTENT_THRESHOLD_SECONDS = 24 * 3_600;
const FALLBACK_TTL_SECONDS = 8 * 3_600;
const MAX_TTL_SECONDS = 90 * 86_400;
const MIN_TTL_SECONDS = 60;

export const PRIVILEGED_ROLES = ['admin', 'moderator'] as const;

/** Keep the original web sessions valid while refusing them in the support BFF. */
export function sessionMatchesClient(
  session: Pick<AuthSession, 'clientId'>,
  clientId: string,
  acceptLegacy: boolean,
) {
  return session.clientId === clientId || (acceptLegacy && session.clientId === undefined);
}

/** Server-side lifetime derived from Keycloak's `refresh_expires_in`. */
export function sessionLifetime(refreshExpiresIn: unknown): { ttl: number; persistent: boolean } {
  const seconds =
    typeof refreshExpiresIn === 'number' &&
    Number.isFinite(refreshExpiresIn) &&
    refreshExpiresIn > 0
      ? Math.floor(refreshExpiresIn)
      : FALLBACK_TTL_SECONDS;
  const ttl = Math.max(MIN_TTL_SECONDS, Math.min(seconds, MAX_TTL_SECONDS));
  return { ttl, persistent: ttl > PERSISTENT_THRESHOLD_SECONDS };
}

/** Only app-relevant realm roles from a verified access token. */
export function realmRoles(payload: Record<string, unknown>): string[] {
  const realm = payload.realm_access as { roles?: unknown } | undefined;
  if (!Array.isArray(realm?.roles)) return [];
  return realm.roles.filter(
    (role): role is string =>
      typeof role === 'string' && (PRIVILEGED_ROLES as readonly string[]).includes(role),
  );
}

export function needsRevalidation(session: AuthSession, now: number): boolean {
  return Boolean(session.refreshToken) && now >= (session.revalidateAt ?? 0);
}

/** Thrown when Keycloak's answer proves that the session must not continue. */
export class SessionRevokedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'SessionRevokedError';
  }
}

const REVOKING_JOSE_CODES = new Set([
  'ERR_JWS_SIGNATURE_VERIFICATION_FAILED',
  'ERR_JWT_CLAIM_VALIDATION_FAILED',
  'ERR_JWT_EXPIRED',
  'ERR_JWT_INVALID',
  'ERR_JWS_INVALID',
  'ERR_JWKS_NO_MATCHING_KEY',
]);

/**
 * `invalid_grant` means the IdP session or account is gone (logout, disabled, deleted, expired).
 * Network failures, timeouts and server errors are temporary and retried instead.
 */
export function isRevocation(error: unknown): boolean {
  if (error instanceof SessionRevokedError) return true;
  if (!error || typeof error !== 'object') return false;
  if ('error' in error && error.error === 'invalid_grant') return true;
  return 'code' in error && typeof error.code === 'string' && REVOKING_JOSE_CODES.has(error.code);
}

export type SessionGrant = {
  subject: string;
  roles: string[];
  /** Encrypted tokens; undefined keeps the stored value. */
  idToken?: string;
  refreshToken?: string;
  ttl: number;
  /** Raw access token for an immediate call on the person's behalf. Never stored. */
  accessToken?: string;
};

export interface SessionStore {
  read(hash: string): Promise<AuthSession | null>;
  /** Writes only if the session still exists, so a concurrent logout is never undone. */
  write(hash: string, session: AuthSession, ttl: number | 'keep'): Promise<boolean>;
  remove(hash: string, session: AuthSession): Promise<void>;
  /** Returns a lock token, or null if another request is already revalidating. */
  lock(hash: string): Promise<string | null>;
  unlock(hash: string, token: string): Promise<void>;
}

export type RevalidationResult =
  | { status: 'unchanged'; session: AuthSession }
  | { status: 'renewed'; session: AuthSession; ttl: number; accessToken?: string }
  | { status: 'deferred'; session: AuthSession; error: unknown }
  | { status: 'ended'; reason: 'revoked' | 'stale' | 'gone'; error?: unknown };

export async function revalidateSession(
  store: SessionStore,
  hash: string,
  seen: AuthSession,
  refresh: (session: AuthSession) => Promise<SessionGrant>,
  now = Date.now(),
  /** Refresh even if the last revalidation is recent (a fresh access token is needed). */
  force = false,
): Promise<RevalidationResult> {
  const token = await store.lock(hash);
  // Another request is refreshing right now; the session it read is still valid.
  if (!token) return { status: 'unchanged', session: seen };
  try {
    // Re-read under the lock: a parallel request may have rotated the refresh token already.
    const current = await store.read(hash);
    if (!current) return { status: 'ended', reason: 'gone' };
    if (force ? !current.refreshToken : !needsRevalidation(current, now))
      return { status: 'unchanged', session: current };
    try {
      const grant = await refresh(current);
      if (grant.subject !== current.subject)
        throw new SessionRevokedError('Token subject does not match the session.');
      const next: AuthSession = {
        ...current,
        roles: grant.roles,
        idToken: grant.idToken ?? current.idToken,
        refreshToken: grant.refreshToken ?? current.refreshToken,
        revalidateAt: now + SESSION_REVALIDATE_MS,
        validatedAt: now,
      };
      if (!(await store.write(hash, next, grant.ttl))) return { status: 'ended', reason: 'gone' };
      return { status: 'renewed', session: next, ttl: grant.ttl, accessToken: grant.accessToken };
    } catch (error) {
      const stale = now - (current.validatedAt ?? 0) > SESSION_STALE_LIMIT_MS;
      if (isRevocation(error) || stale) {
        await store.remove(hash, current);
        return { status: 'ended', reason: stale ? 'stale' : 'revoked', error };
      }
      const retry = { ...current, revalidateAt: now + SESSION_RETRY_MS };
      if (!(await store.write(hash, retry, 'keep'))) return { status: 'ended', reason: 'gone' };
      return { status: 'deferred', session: current, error };
    }
  } finally {
    await store.unlock(hash, token);
  }
}
