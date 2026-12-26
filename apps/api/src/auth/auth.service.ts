import { initialProfileIdentity, verifiedEmail } from './profile-identity.js';
import { firstStepsPath } from './first-steps.js';
import { earlyAccessFor } from './early-access.js';
import {
  accountSecurity,
  actionResult,
  isCredentialId,
  isLoginProvider,
  keycloakAction,
} from './identity-security.js';
import { requestLocale } from '../i18n.js';
import {
  Injectable,
  Inject,
  UnauthorizedException,
  ForbiddenException,
  HttpException,
  ServiceUnavailableException,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import * as oidc from 'openid-client';
import { createRemoteJWKSet, jwtVerify, customFetch } from 'jose';
import { Redis } from 'ioredis';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import {
  ENV,
  DB,
  CACHE,
  LOG,
  type Environment,
  type PrismaClient,
  type Logger,
} from '../platform.js';
import { safeReturnPath } from '@taleshelf/utils';
import {
  NATIVE_APP,
  ONBOARDING_COOKIE,
  appChallenge,
  appHandoffExchange,
  isAppPlatform,
  type AppPlatform,
  effectiveStaffRoles,
  permissionsFor,
  securityLabelInput,
  type AccountSecurity,
  type SecurityAction,
  type StaffIdentity,
} from '@taleshelf/contracts';
import { SUPPORT_REDIS_PREFIX } from '@taleshelf/config';
import { imageSelect, toProfile } from '../users/access.js';
import { deviceLabel } from './device.js';
import { KNOWN_DEVICE_SECONDS, knownDeviceUser, rememberDevice } from './known-device.js';
import { decrypt, encrypt } from './sealed.js';
import {
  type AuthSession,
  type SessionGrant,
  type SessionStore,
  SESSION_REVALIDATE_MS,
  needsRevalidation,
  realmRoles,
  revalidateSession,
  sessionLifetime,
  sessionMatchesClient,
  staffSessionFresh,
  staffVerificationFresh,
} from './session-lifecycle.js';
import { activeRestriction, activeSanction } from '../users/sanctions.js';
import { acquireLease } from '../sync/redis-lease.js';
export type { AuthSession };
type Transaction = {
  clientId?: string;
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
  /** Keycloak application-initiated action instead of a normal sign-in. */
  action?: 'delete_account' | 'staff_verify' | 'security';
  /** Self-service step and its `kc_action` value (action `security`). */
  security?: { step: SecurityAction; kcAction: string; subject?: string };
  sessionHash?: string;
  /**
   * Started by a native shell in the system browser. A sign-in then ends with a one-time code for
   * the app's WebView instead of a cookie in the system browser (see `exchangeAppHandoff`).
   */
  app?: { platform: AppPlatform; challenge?: string };
};
/** Prepared app session waiting for the WebView to redeem its one-time code. */
type AppHandoff = {
  challenge: string;
  platform: AppPlatform;
  session: AuthSession;
  ttl: number;
  returnTo: string;
  replaceSessionHash?: string;
};
const APP_HANDOFF_SECONDS = 120;
const REFRESH_LOCK_SECONDS = 15;
const SECURITY_PAGE = '/settings?section=account';
const AUTH_TRANSACTION_SECONDS = 600;
export function sessionHash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
/**
 * Redis keys: `session:<hash>` holds the session, `sid:<hash>` indexes it for backchannel
 * logout, `user-sessions:<userId>` lists an account's sessions (devices).
 */
class RedisSessionStore implements SessionStore {
  constructor(
    private readonly redis: Redis,
    private readonly prefix = '',
  ) {}
  async read(hash: string) {
    const raw = await this.redis.get(this.prefix + 'session:' + hash);
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  }
  /** Adds to an index set and never shortens its lifetime below another member's. */
  private async index(key: string, hash: string, ttl: number) {
    key = this.prefix + key;
    await this.redis.sadd(key, hash);
    if (!(await this.redis.expire(key, ttl, 'GT'))) await this.redis.expire(key, ttl, 'NX');
  }
  async write(hash: string, session: AuthSession, ttl: number | 'keep') {
    const value = JSON.stringify(session);
    const key = this.prefix + 'session:' + hash;
    const stored =
      ttl === 'keep'
        ? await this.redis.set(key, value, 'KEEPTTL', 'XX')
        : await this.redis.set(key, value, 'EX', ttl, 'XX');
    if (stored && ttl !== 'keep') {
      if (session.sid)
        await this.redis.expire(this.prefix + 'sid:' + sessionHash(session.sid), ttl, 'GT');
      // Also picks up sessions created before the device index existed.
      await this.index('user-sessions:' + session.userId, hash, ttl);
    }
    return stored === 'OK';
  }
  async create(hash: string, session: AuthSession, ttl: number) {
    await this.redis.set(this.prefix + 'session:' + hash, JSON.stringify(session), 'EX', ttl);
    await this.index('user-sessions:' + session.userId, hash, ttl);
    if (session.sid) await this.index('sid:' + sessionHash(session.sid), hash, ttl);
  }
  async remove(hash: string, session: AuthSession) {
    await this.redis.del(this.prefix + 'session:' + hash);
    await this.redis.srem(this.prefix + 'user-sessions:' + session.userId, hash);
    if (session.sid) await this.redis.srem(this.prefix + 'sid:' + sessionHash(session.sid), hash);
  }
  /** Live sessions of an account; expired entries are pruned from the index. */
  async forUser(userId: string) {
    const key = this.prefix + 'user-sessions:' + userId;
    const hashes = await this.redis.smembers(key);
    const found: { hash: string; session: AuthSession }[] = [];
    for (const hash of hashes) {
      const session = await this.read(hash);
      if (session && session.userId === userId) found.push({ hash, session });
      else await this.redis.srem(key, hash);
    }
    return found;
  }
  async lock(hash: string) {
    const token = randomBytes(16).toString('hex');
    const acquired = await this.redis.set(
      this.prefix + 'session-refresh:' + hash,
      token,
      'EX',
      REFRESH_LOCK_SECONDS,
      'NX',
    );
    return acquired ? token : null;
  }
  async unlock(hash: string, token: string) {
    // Release only our own lock, even if it expired and another request took it over.
    await this.redis.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0",
      1,
      this.prefix + 'session-refresh:' + hash,
      token,
    );
  }
}
export { decrypt, encrypt };
export function enforceCsrf(req: Request, session: AuthSession, origin: string) {
  if (req.get('origin') !== origin || req.get('x-csrf-token') !== session.csrf)
    throw new ForbiddenException('Ungültiger CSRF-Schutz.');
}
@Injectable()
export class AuthService {
  private configPromise?: Promise<oidc.Configuration>;
  private jwks?: ReturnType<typeof createRemoteJWKSet>;
  private readonly requestSessions = new WeakMap<
    Request,
    Promise<(AuthSession & { staff: StaffIdentity }) | null>
  >();
  readonly secure: boolean;
  readonly cookieName: string;
  readonly transactionName: string;
  readonly suspensionName: string;
  /** Sealed note of the last sign-in on this device (known-device.ts). */
  readonly deviceName: string;
  private readonly sessions: RedisSessionStore;
  private readonly supportSessions?: RedisSessionStore;
  constructor(
    @Inject(ENV) readonly env: Environment,
    @Inject(DB) readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(LOG) private readonly log: Logger,
  ) {
    this.secure = new URL(env.APP_ORIGIN).protocol === 'https:';
    const name = env.AUTH_COOKIE_NAMESPACE === 'support' ? 'taleshelf_support' : 'taleshelf';
    this.cookieName = this.secure ? '__Host-' + name : name + '_session';
    this.transactionName = this.secure ? '__Host-' + name + '_tx' : name + '_tx';
    this.suspensionName = this.secure ? '__Host-' + name + '_suspension' : name + '_suspension';
    this.deviceName = this.secure ? '__Host-' + name + '_device' : name + '_device';
    this.sessions = new RedisSessionStore(redis);
    if (env.AUTH_COOKIE_NAMESPACE === 'web')
      this.supportSessions = new RedisSessionStore(redis, SUPPORT_REDIS_PREFIX);
  }
  readonly fetchOidc: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof globalThis.Request ? input.url : String(input));
    const issuer = new URL(this.env.OIDC_ISSUER);
    if (url.origin !== issuer.origin) throw new Error('Unexpected OIDC endpoint origin');
    if (this.env.OIDC_INTERNAL_ORIGIN) {
      const internal = new URL(this.env.OIDC_INTERNAL_ORIGIN);
      url.protocol = internal.protocol;
      url.host = internal.host;
    }
    return fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(8000) });
  };
  private async configuration() {
    this.configPromise ??= oidc
      .discovery(
        new URL(this.env.OIDC_ISSUER),
        this.env.OIDC_CLIENT_ID,
        { client_secret: this.env.OIDC_CLIENT_SECRET },
        oidc.ClientSecretPost(this.env.OIDC_CLIENT_SECRET),
        {
          [oidc.customFetch]: (input, options) =>
            this.fetchOidc(input, {
              ...options,
              body: options.body instanceof Uint8Array ? Buffer.from(options.body) : options.body,
            }),
          ...(this.env.NODE_ENV !== 'production' ? { execute: [oidc.allowInsecureRequests] } : {}),
        },
      )
      .then((configuration) => {
        // Enforce ID-token signature validation in addition to the code/nonce checks.
        // JWT signatures are checked explicitly in the callback.
        return configuration;
      })
      .catch(() => {
        this.configPromise = undefined;
        throw new ServiceUnavailableException('Der Identitätsdienst ist derzeit nicht erreichbar.');
      });
    return this.configPromise;
  }
  private cookieOptions() {
    return { httpOnly: true, secure: this.secure, sameSite: 'lax' as const, path: '/' };
  }
  /** Remember-me sessions get a persistent cookie; others end with the browser session. */
  private setSessionCookie(res: Response, value: string, persistent: boolean, ttl: number) {
    res.cookie(this.cookieName, value, {
      ...this.cookieOptions(),
      ...(persistent ? { maxAge: ttl * 1000 } : {}),
    });
  }
  /** Picture for the sign-in page: only for the name that last signed in on this device. */
  async deviceAvatar(req: Request, res: Response) {
    const userId = knownDeviceUser(
      req.cookies?.[this.deviceName],
      req.query.name,
      this.env.SESSION_ENCRYPTION_KEY,
    );
    const image =
      userId &&
      (await this.db.userImage.findUnique({
        where: { userId_kind: { userId, kind: 'AVATAR' } },
        select: { mime: true, data: true },
      }));
    if (!image) throw new NotFoundException();
    res.setHeader('content-type', image.mime);
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('content-security-policy', "default-src 'none'; sandbox");
    res.setHeader('content-disposition', 'inline');
    // Shown by the sign-in page on its own (same-site) origin.
    res.setHeader('cross-origin-resource-policy', 'same-site');
    res.end(Buffer.from(image.data));
  }
  private keys(configuration: oidc.Configuration) {
    const jwksUri = configuration.serverMetadata().jwks_uri;
    if (!jwksUri) throw new UnauthorizedException('Fehlende Signaturschlüssel.');
    this.jwks ??= createRemoteJWKSet(new URL(jwksUri), { [customFetch]: this.fetchOidc });
    return this.jwks;
  }
  /** Verifies the ID token (if present) and the API access token of a token response. */
  private async verifyTokens(
    configuration: oidc.Configuration,
    tokens: { id_token?: string; access_token: string },
  ) {
    const keys = this.keys(configuration);
    const id = tokens.id_token
      ? await jwtVerify(tokens.id_token, keys, {
          issuer: this.env.OIDC_ISSUER,
          audience: this.env.OIDC_CLIENT_ID,
          algorithms: ['RS256'],
          requiredClaims: ['sub', 'iat', 'exp'],
        })
      : null;
    const { payload } = await jwtVerify(tokens.access_token, keys, {
      issuer: this.env.OIDC_ISSUER,
      audience: 'taleshelf-api',
      algorithms: ['RS256'],
      requiredClaims: ['sub', 'iat', 'exp'],
    });
    if (id && id.payload.sub !== payload.sub)
      throw new UnauthorizedException('Die Token-Identitäten stimmen nicht überein.');
    return payload;
  }
  /** Refresh-token grant against Keycloak: current roles, rotated tokens, sliding lifetime. */
  private async refreshGrant(session: AuthSession): Promise<SessionGrant> {
    const configuration = await this.configuration();
    const key = this.env.SESSION_ENCRYPTION_KEY;
    const tokens = await oidc.refreshTokenGrant(configuration, decrypt(session.refreshToken!, key));
    const payload = await this.verifyTokens(configuration, tokens);
    return {
      subject: String(payload.sub),
      roles: realmRoles(payload),
      idToken: tokens.id_token ? encrypt(tokens.id_token, key) : undefined,
      refreshToken: tokens.refresh_token ? encrypt(tokens.refresh_token, key) : undefined,
      ttl: sessionLifetime(tokens.refresh_expires_in).ttl,
      accessToken: tokens.access_token,
    };
  }
  async login(
    req: Request,
    res: Response,
    action?: Transaction['action'],
    currentSessionHash?: string,
    security?: Transaction['security'],
  ) {
    const app = this.appRequest(req, action, security?.step === 'link');
    const configuration = await this.configuration();
    const handle = randomBytes(32).toString('base64url');
    const transaction: Transaction = {
      clientId: this.env.OIDC_CLIENT_ID,
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
      verifier: oidc.randomPKCECodeVerifier(),
      returnTo:
        security?.step === 'link'
          ? SECURITY_PAGE + '&security=link&result=success'
          : safeReturnPath(req.query.returnTo),
      ...(app ? { app } : {}),
      ...(action ? { action } : {}),
      ...(security ? { security } : {}),
      ...(currentSessionHash ? { sessionHash: currentSessionHash } : {}),
    };
    await this.redis.set(
      'oidc:' + sessionHash(handle),
      JSON.stringify(transaction),
      'EX',
      AUTH_TRANSACTION_SECONDS,
    );
    res.cookie(this.transactionName, handle, {
      ...this.cookieOptions(),
      maxAge: AUTH_TRANSACTION_SECONDS * 1000,
    });
    const url = oidc.buildAuthorizationUrl(configuration, {
      redirect_uri: this.env.APP_ORIGIN + '/api/auth/callback',
      scope: 'openid profile email',
      state: transaction.state,
      nonce: transaction.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(transaction.verifier),
      code_challenge_method: 'S256',
      // Opens Keycloak's registration form directly (OIDC prompt=create).
      ...(req.query.register === '1' && !action ? { prompt: 'create' } : {}),
      // Keycloak asks for its own confirmation before running the action.
      ...(action === 'delete_account' ? { kc_action: action } : {}),
      ...(action === 'security' && security ? { kc_action: security.kcAction } : {}),
      ...(security?.step === 'link' ? { max_age: '0' } : {}),
      ...(action === 'staff_verify'
        ? {
            max_age: '0',
            claims: JSON.stringify({
              id_token: { acr: { essential: true, values: [this.env.STAFF_STEP_UP_ACR] } },
            }),
          }
        : {}),
      ui_locales: requestLocale(req),
    });
    res.redirect(url.href);
  }
  /**
   * Deleting the sign-in identity runs as Keycloak's own, user-confirmed action: the app holds
   * no administrative IdP access. On success Keycloak shows its confirmation page.
   */
  deleteLogin(req: Request, res: Response) {
    return this.login(req, res, 'delete_account');
  }
  /**
   * Password, e-mail, authenticator app, passkeys and recovery codes: the app only starts the
   * step; Keycloak runs it (asking for the password again where needed) in the Taleshelf theme.
   */
  async securityAction(req: Request, res: Response, step: string) {
    this.assertSecuritySettings();
    if (step === 'link') {
      const ticket = req.query.ticket;
      const failed = SECURITY_PAGE + '&security=link&result=error';
      const back = (page: string) =>
        res.redirect(
          isAppPlatform(req.query.app) ? this.appReturn(req.query.app, { return: page }) : page,
        );
      if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) return back(failed);
      const raw = await this.redis.getdel('identity-link:' + sessionHash(ticket));
      if (!raw) return back(failed);
      const link = JSON.parse(raw) as { provider: unknown; sessionHash: string; subject: string };
      const session = await this.sessions.read(link.sessionHash);
      const kcAction = keycloakAction(step, link.provider);
      if (
        !kcAction ||
        !session ||
        session.subject !== link.subject ||
        (!isAppPlatform(req.query.app) && this.currentSessionHash(req) !== link.sessionHash)
      )
        return back(failed);
      return this.login(req, res, 'security', link.sessionHash, {
        step,
        kcAction,
        subject: link.subject,
      });
    }
    // From a native shell the step opens in the system browser, which holds no Taleshelf cookie;
    // Keycloak authenticates the person itself (a browser link already works the same way).
    if (!isAppPlatform(req.query.app) && !(await this.session(req)))
      return res.redirect('/api/auth/login?returnTo=' + encodeURIComponent(SECURITY_PAGE));
    const kcAction = keycloakAction(step, req.query.credential);
    if (!kcAction) return res.redirect(SECURITY_PAGE);
    return this.login(req, res, 'security', undefined, {
      step: step as SecurityAction,
      kcAction,
    });
  }
  /**
   * Stored sign-in methods from Keycloak's account API, read with the person's own access token
   * (no administrative IdP access). A verified e-mail change is mirrored into the profile.
   */
  async security(req: Request): Promise<AccountSecurity> {
    this.assertSecuritySettings();
    const session = await this.require(req);
    const token = await this.accountAccessToken(req, session);
    const read = async (path: string) => {
      const response = await this.fetchOidc(this.env.OIDC_ISSUER + path, {
        headers: { Authorization: 'Bearer ' + token, accept: 'application/json' },
      }).catch(() => null);
      if (!response?.ok)
        throw new ServiceUnavailableException('Der Identitätsdienst ist derzeit nicht erreichbar.');
      return (await response.json()) as unknown;
    };
    const [account, credentials, linked, available] = await Promise.all([
      read('/account?userProfileMetadata=false'),
      read('/account/credentials'),
      read('/account/linked-accounts?linked=true'),
      read('/account/linked-accounts?linked=false'),
    ]);
    const result = accountSecurity(
      account as Record<string, unknown>,
      credentials,
      linked,
      available,
    );
    const email = verifiedEmail(result.email, result.emailVerified);
    if (email)
      await this.db.user.updateMany({
        where: { id: session.userId, NOT: { email } },
        data: { email },
      });
    return result;
  }
  /** One-use link initiation bound to the existing session, including native system browsers. */
  async prepareLoginLink(req: Request, provider: string) {
    const session = await this.require(req);
    if (!isLoginProvider(provider)) throw new NotFoundException('Unbekannter Anmeldeanbieter.');
    const security = await this.security(req);
    if (
      !security.loginProviders.some(
        (item) => item.provider === provider && item.available && !item.connected,
      )
    )
      throw new ConflictException('Diese Anmeldemethode kann derzeit nicht hinzugefügt werden.');
    const hash = this.currentSessionHash(req);
    if (!hash) throw new UnauthorizedException('Bitte melde dich erneut an.');
    const ticket = randomBytes(32).toString('base64url');
    await this.redis.set(
      'identity-link:' + sessionHash(ticket),
      JSON.stringify({
        provider,
        sessionHash: hash,
        subject: session.subject,
      }),
      'EX',
      AUTH_TRANSACTION_SECONDS,
    );
    return { next: '/api/auth/security/link?ticket=' + ticket };
  }
  /** Unlink only through the user's own Keycloak account API, preserving a working login. */
  async unlinkLoginProvider(req: Request, provider: string) {
    this.assertSecuritySettings();
    if (!isLoginProvider(provider)) throw new NotFoundException('Unbekannter Anmeldeanbieter.');
    const session = await this.require(req);
    const lease = await acquireLease(this.redis, 'identity-unlink:' + session.userId);
    if (!lease) throw new ConflictException('Eine Anmeldemethode wird bereits geändert.');
    try {
      const security = await this.security(req);
      const connection = security.loginProviders.find((item) => item.provider === provider);
      if (!connection?.connected)
        throw new NotFoundException('Diese Anmeldemethode ist nicht verknüpft.');
      if (!connection.removable)
        throw new ConflictException(
          'Lege zuerst ein Passwort fest oder verbinde einen weiteren Anmeldeanbieter.',
        );
      const token = await this.accountAccessToken(req, session);
      if (!(await lease.owned())) throw new ConflictException('Bitte versuche es erneut.');
      const response = await this.fetchOidc(
        this.env.OIDC_ISSUER + '/account/linked-accounts/' + provider,
        {
          method: 'DELETE',
          headers: { Authorization: 'Bearer ' + token, accept: 'application/json' },
        },
      ).catch(() => null);
      if (response?.status === 400 || response?.status === 409)
        throw new ConflictException('Diese Anmeldemethode kann derzeit nicht entfernt werden.');
      if (!response?.ok)
        throw new ServiceUnavailableException('Der Identitätsdienst ist derzeit nicht erreichbar.');
      return { removed: true };
    } finally {
      await lease.release();
    }
  }
  /**
   * Renames one of the person's own credentials through Keycloak's account API. Keycloak only
   * accepts ids of the token's user, so a foreign id ends as "not found".
   */
  async renameCredential(req: Request, id: string, body: unknown) {
    this.assertSecuritySettings();
    const session = await this.require(req);
    if (!isCredentialId(id)) throw new NotFoundException('Diese Anmeldemethode gibt es nicht.');
    const parsed = securityLabelInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Gib einen Namen mit bis zu 60 Zeichen ein.');
    const token = await this.accountAccessToken(req, session);
    const response = await this.fetchOidc(
      this.env.OIDC_ISSUER + '/account/credentials/' + id + '/label',
      {
        method: 'PUT',
        headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify(parsed.data.label),
      },
    ).catch(() => null);
    if (response?.status === 404)
      throw new NotFoundException('Diese Anmeldemethode gibt es nicht.');
    if (response?.status === 409 || response?.status === 400)
      throw new ConflictException('Diesen Namen verwendest du schon für eine andere Methode.');
    if (!response?.ok)
      throw new ServiceUnavailableException('Der Identitätsdienst ist derzeit nicht erreichbar.');
    return { label: parsed.data.label };
  }
  /** The settings page exists in the main app only, not in the support portal. */
  private assertSecuritySettings() {
    if (this.env.AUTH_COOKIE_NAMESPACE !== 'web')
      throw new ForbiddenException('Die Kontosicherheit verwaltest du in Taleshelf.');
  }
  /** Refreshes the session's tokens now and returns the new access token without storing it. */
  private async accountAccessToken(req: Request, session: AuthSession) {
    const value = req.cookies?.[this.cookieName] as string | undefined;
    if (!value || !session.refreshToken)
      throw new UnauthorizedException('Bitte melde dich erneut an.');
    const hash = sessionHash(value);
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = await revalidateSession(
        this.sessions,
        hash,
        session,
        (current) => this.refreshGrant(current),
        Date.now(),
        true,
      );
      if (result.status === 'renewed' && result.accessToken) {
        if (result.session.persistent && req.res && !req.res.headersSent)
          this.setSessionCookie(req.res, value, true, result.ttl);
        return result.accessToken;
      }
      if (result.status === 'ended') {
        if (req.res && !req.res.headersSent)
          req.res.clearCookie(this.cookieName, this.cookieOptions());
        throw new UnauthorizedException('Bitte melde dich erneut an.');
      }
      if (result.status === 'deferred') break;
      // Another request of this session is refreshing right now.
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new ServiceUnavailableException('Der Identitätsdienst ist derzeit nicht erreichbar.');
  }
  async staffVerify(req: Request, res: Response) {
    if (this.env.AUTH_COOKIE_NAMESPACE !== 'support' || !this.env.STAFF_STEP_UP_ACR)
      throw new ForbiddenException('Die Staff-Bestätigung steht hier nicht zur Verfügung.');
    const session = await this.require(req);
    const hash = this.currentSessionHash(req);
    if (!hash || !session.staff.permissions.length)
      throw new ForbiddenException('Diese Staff-Berechtigung fehlt.');
    return this.login(req, res, 'staff_verify', hash);
  }
  assertStaffVerification(session: AuthSession) {
    if (this.env.STAFF_STEP_UP_ACR && !staffVerificationFresh(session))
      throw new HttpException('Bitte bestätige diese Aktion mit deinem zweiten Faktor.', 428);
  }
  async suspension(req: Request) {
    const value: unknown = req.cookies?.[this.suspensionName];
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value))
      return { restriction: null, contact: this.env.LEGAL_EMAIL || null };
    const userId = await this.redis.get('suspension:' + sessionHash(value));
    const restriction = userId ? await activeRestriction(this.db, userId, 'SUSPEND') : null;
    return { restriction, contact: this.env.LEGAL_EMAIL || null };
  }
  async callback(req: Request, res: Response) {
    const handle = req.cookies?.[this.transactionName] as string | undefined;
    res.clearCookie(this.transactionName, this.cookieOptions());
    if (!handle)
      throw new UnauthorizedException('Die Anmeldung ist abgelaufen. Bitte erneut anmelden.');
    const raw = await this.redis.getdel('oidc:' + sessionHash(handle));
    if (!raw)
      throw new UnauthorizedException('Die Anmeldung wurde bereits verwendet oder ist abgelaufen.');
    const tx = JSON.parse(raw) as Transaction;
    if (
      !sessionMatchesClient(tx, this.env.OIDC_CLIENT_ID, this.env.AUTH_COOKIE_NAMESPACE === 'web')
    )
      throw new UnauthorizedException('Die Anmeldung gehört zu einer anderen Anwendung.');
    const linking = tx.action === 'security' && tx.security?.step === 'link';
    if (tx.action === 'security') {
      // The step ran in Keycloak on the existing sign-in; the app session simply continues.
      if (req.query.state !== tx.state || !tx.security)
        throw new UnauthorizedException('Die Anmeldung konnte nicht validiert werden.');
      const result = actionResult(req.query.kc_action_status, req.query.error);
      if (!linking || result !== 'success') {
        const page =
          SECURITY_PAGE + '&security=' + encodeURIComponent(tx.security.step) + '&result=' + result;
        return res.redirect(tx.app ? this.appReturn(tx.app.platform, { return: page }) : page);
      }
      // Linking uses the new, validated authorization grant to replace the original session.
      // The refresh token may have rotated during the reauthentication.
    }
    if (tx.action === 'delete_account') {
      // Coming back here means the login was not deleted (cancelled or failed); success ends on
      // Keycloak's own page. Never provision a fresh profile on this path.
      if (req.query.state !== tx.state)
        throw new UnauthorizedException('Die Anmeldung konnte nicht validiert werden.');
      const deleted = req.query.kc_action_status === 'success';
      const page = '/account-deleted' + (deleted ? '' : '?login=kept');
      return res.redirect(tx.app ? this.appReturn(tx.app.platform, { return: page }) : page);
    }
    const configuration = await this.configuration();
    let tokens: Awaited<ReturnType<typeof oidc.authorizationCodeGrant>>;
    try {
      tokens = await oidc.authorizationCodeGrant(
        configuration,
        new URL(req.originalUrl, this.env.APP_ORIGIN),
        {
          pkceCodeVerifier: tx.verifier,
          expectedState: tx.state,
          expectedNonce: tx.nonce,
          idTokenExpected: true,
          ...(tx.action === 'staff_verify' ? { maxAge: 0 } : {}),
        },
      );
    } catch {
      if (tx.action === 'staff_verify')
        throw new ForbiddenException('Die Staff-Bestätigung konnte nicht abgeschlossen werden.');
      if (linking) {
        const page = SECURITY_PAGE + '&security=link&result=error';
        return res.redirect(tx.app ? this.appReturn(tx.app.platform, { return: page }) : page);
      }
      throw new UnauthorizedException('Die Anmeldung konnte nicht validiert werden.');
    }
    const claims = tokens.claims();
    if (!claims?.sub || !tokens.id_token) throw new UnauthorizedException('Fehlende Identität.');
    const payload = await this.verifyTokens(configuration, tokens);
    if (payload.sub !== claims.sub)
      throw new UnauthorizedException('Die Token-Identitäten stimmen nicht überein.');
    const verification = tx.action === 'staff_verify';
    const verificationSession = verification ? await this.session(req) : null;
    if (
      verification &&
      (!this.env.STAFF_STEP_UP_ACR ||
        claims.acr !== this.env.STAFF_STEP_UP_ACR ||
        !verificationSession?.staff.permissions.length ||
        verificationSession.subject !== claims.sub ||
        !tx.sessionHash ||
        this.currentSessionHash(req) !== tx.sessionHash)
    )
      throw new ForbiddenException('Die Staff-Bestätigung benötigt dieselbe Identität und MFA.');
    const linkedSession =
      linking && tx.sessionHash ? await this.sessions.read(tx.sessionHash) : null;
    if (
      linking &&
      (!linkedSession ||
        linkedSession.subject !== claims.sub ||
        tx.security?.subject !== claims.sub ||
        (tx.app ? !tx.app.challenge : this.currentSessionHash(req) !== tx.sessionHash))
    ) {
      const page = SECURITY_PAGE + '&security=link&result=error';
      return res.redirect(tx.app ? this.appReturn(tx.app.platform, { return: page }) : page);
    }
    const previous = verificationSession ?? linkedSession;
    const roles = realmRoles(payload);
    const user = await this.provision(claims.sub, claims.preferred_username, claims.given_name, {
      email: verifiedEmail(claims.email, claims.email_verified),
      locale: requestLocale(req),
      staffRealmRoles: roles,
    });
    const suspension = await activeRestriction(this.db, user.id, 'SUSPEND');
    if (suspension) {
      const handle = randomBytes(32).toString('base64url');
      await this.redis.set(
        'suspension:' + sessionHash(handle),
        user.id,
        'EX',
        AUTH_TRANSACTION_SECONDS,
      );
      res.cookie(this.suspensionName, handle, {
        ...this.cookieOptions(),
        maxAge: AUTH_TRANSACTION_SECONDS * 1000,
      });
      return res.redirect('/account-suspended');
    }
    const key = this.env.SESSION_ENCRYPTION_KEY;
    const { ttl, persistent } = sessionLifetime(tokens.refresh_expires_in);
    const now = Date.now();
    const session: AuthSession = {
      clientId: this.env.OIDC_CLIENT_ID,
      userId: user.id,
      csrf: randomBytes(32).toString('base64url'),
      roles,
      idToken: encrypt(tokens.id_token, key),
      sid: typeof payload.sid === 'string' ? payload.sid : null,
      subject: claims.sub,
      ...(tokens.refresh_token ? { refreshToken: encrypt(tokens.refresh_token, key) } : {}),
      persistent,
      revalidateAt: now + SESSION_REVALIDATE_MS,
      validatedAt: now,
      ...(verification ? { staffVerifiedAt: now } : {}),
      createdAt: now,
      device: deviceLabel(req.get('user-agent')),
    };
    res.clearCookie(this.suspensionName, this.cookieOptions());
    if (this.env.AUTH_COOKIE_NAMESPACE === 'web') {
      // Only with "stay signed in": the person agreed to cookies that outlive the browser.
      if (persistent)
        res.cookie(
          this.deviceName,
          rememberDevice(user.id, [claims.preferred_username, claims.email], key),
          { ...this.cookieOptions(), maxAge: KNOWN_DEVICE_SECONDS * 1000 },
        );
      else res.clearCookie(this.deviceName, this.cookieOptions());
    }
    // A new account starts with the first steps and goes on to the wanted page from there.
    const returnTo =
      user.created && this.env.AUTH_COOKIE_NAMESPACE === 'web'
        ? firstStepsPath(tx.returnTo, req.cookies?.[ONBOARDING_COOKIE])
        : tx.returnTo;
    if (tx.app?.challenge && !verification) {
      // The system browser never gets a Taleshelf session; the app's WebView redeems the code.
      const code = randomBytes(32).toString('base64url');
      const handoff: AppHandoff = {
        challenge: tx.app.challenge,
        platform: tx.app.platform,
        session,
        ttl,
        returnTo,
        ...(linking && tx.sessionHash ? { replaceSessionHash: tx.sessionHash } : {}),
      };
      await this.redis.set(
        'app-handoff:' + sessionHash(code),
        JSON.stringify(handoff),
        'EX',
        APP_HANDOFF_SECONDS,
      );
      return res.redirect(this.appReturn(tx.app.platform, { code }));
    }
    const value = randomBytes(32).toString('base64url');
    await this.sessions.create(sessionHash(value), session, ttl);
    if (previous && tx.sessionHash) await this.sessions.remove(tx.sessionHash, previous);
    this.setSessionCookie(res, value, persistent, ttl);
    res.redirect(returnTo);
  }
  /**
   * Native shells start sign-in in the system browser (`?app=<platform>&app_challenge=<S256>`):
   * Google refuses OAuth in embedded WebViews, and passkeys and password managers work there.
   * Keycloak, its client and redirect URI stay exactly as for the web.
   */
  private appRequest(
    req: Request,
    action?: Transaction['action'],
    handoff = false,
  ): Transaction['app'] {
    const platform = req.query.app;
    if (platform === undefined) return undefined;
    if (!isAppPlatform(platform)) throw new BadRequestException('Unbekannte App-Plattform.');
    if (action === 'staff_verify') return undefined;
    if (action && !handoff) return { platform };
    const challenge = appChallenge.safeParse(req.query.app_challenge);
    if (!challenge.success) throw new BadRequestException('Der App-Anmeldecode fehlt.');
    return { platform, challenge: challenge.data };
  }
  /**
   * Back into the app. Mobile system browsers follow a redirect to the private-use scheme
   * directly; desktop browsers ask first, so a small page offers the step with a button.
   */
  private appReturn(platform: AppPlatform, params: { code?: string; return?: string }) {
    const query = new URLSearchParams();
    if (params.code) query.set('code', params.code);
    if (params.return) query.set('return', safeReturnPath(params.return));
    return platform === 'android' || platform === 'ios'
      ? NATIVE_APP.scheme + ':/auth/callback?' + query.toString()
      : '/auth/app-return?' + query.toString();
  }
  /**
   * Redeems a sign-in hand-off inside the app's WebView: single use, two minutes, bound to the
   * S256 challenge only the app knows the verifier of (RFC 7636). Another app catching the
   * redirect therefore cannot use the code. The cookie is always persistent, because WebViews
   * drop session cookies when the app is closed.
   */
  async exchangeAppHandoff(req: Request, res: Response, body: unknown) {
    if (req.get('origin') !== this.env.APP_ORIGIN)
      throw new ForbiddenException('Ungültiger CSRF-Schutz.');
    const input = appHandoffExchange.safeParse(body);
    if (!input.success)
      throw new UnauthorizedException('Die App-Anmeldung ist abgelaufen. Bitte erneut anmelden.');
    const raw = await this.redis.getdel('app-handoff:' + sessionHash(input.data.code));
    if (!raw)
      throw new UnauthorizedException('Die App-Anmeldung ist abgelaufen. Bitte erneut anmelden.');
    const handoff = JSON.parse(raw) as AppHandoff;
    const expected = Buffer.from(handoff.challenge);
    const actual = Buffer.from(
      createHash('sha256').update(input.data.verifier).digest('base64url'),
    );
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual))
      throw new UnauthorizedException('Die App-Anmeldung konnte nicht bestätigt werden.');
    const previous = handoff.replaceSessionHash
      ? await this.sessions.read(handoff.replaceSessionHash)
      : null;
    if (
      handoff.replaceSessionHash &&
      (!previous ||
        previous.subject !== handoff.session.subject ||
        this.currentSessionHash(req) !== handoff.replaceSessionHash)
    )
      throw new UnauthorizedException('Die App-Anmeldung gehört zu einer anderen Sitzung.');
    const now = Date.now();
    const session: AuthSession = {
      ...handoff.session,
      csrf: randomBytes(32).toString('base64url'),
      persistent: true,
      app: handoff.platform,
      createdAt: now,
      device: deviceLabel(req.get('user-agent')),
    };
    const value = randomBytes(32).toString('base64url');
    await this.sessions.create(sessionHash(value), session, handoff.ttl);
    if (previous && handoff.replaceSessionHash)
      await this.sessions.remove(handoff.replaceSessionHash, previous);
    await this.db.auditEvent
      .create({ data: { userId: session.userId, action: 'session.app' }, select: { id: true } })
      .catch(() => undefined);
    this.setSessionCookie(res, value, true, handoff.ttl);
    return { returnTo: safeReturnPath(handoff.returnTo) };
  }
  /** Creates the app profile on first login; contact details are refreshed on every login. */
  private async provision(
    subject: string,
    preferredUsername: unknown,
    givenName: unknown,
    contact: { email: string | null; locale: string; staffRealmRoles: string[] },
  ) {
    const identity = { issuer: this.env.OIDC_ISSUER, subject };
    const initial = initialProfileIdentity(
      preferredUsername,
      givenName,
      'viewer_' + randomBytes(8).toString('hex'),
    );
    for (let attempt = 0; attempt < 3; attempt++) {
      const username =
        attempt === 0
          ? initial.username
          : initial.username.slice(0, 15) + '_' + randomBytes(4).toString('hex');
      const user = await this.db.$transaction(async (tx) => {
        const [existing] = await tx.user.updateManyAndReturn({
          where: identity,
          data: contact,
          select: { id: true },
        });
        if (existing) return { id: existing.id, created: false };
        // Name the writable columns so Prisma's array defaults never initialize privileged roles.
        const [created] = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO "User" (
            id, issuer, subject, username, "displayName", email, locale,
            "staffRealmRoles", "earlyAccess", "updatedAt"
          ) VALUES (
            ${randomUUID()}::uuid, ${identity.issuer}, ${subject}, ${username},
            ${initial.displayName}, ${contact.email}, ${contact.locale},
            ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(contact.staffRealmRoles)}::jsonb)),
            ${earlyAccessFor(this.env)}::"EarlyAccess", now()
          ) ON CONFLICT DO NOTHING RETURNING id
        `;
        if (created)
          await tx.auditEvent.create({
            data: { userId: created.id, action: 'identity.provisioned' },
            select: { id: true },
          });
        return created && { id: created.id, created: true };
      });
      if (user) return user;
    }
    throw new ServiceUnavailableException('Das Profil konnte nicht angelegt werden.');
  }
  private async rawSession(req: Request): Promise<AuthSession | null> {
    const value = req.cookies?.[this.cookieName] as string | undefined;
    if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null;
    const hash = sessionHash(value);
    const session = await this.sessions.read(hash);
    if (
      session &&
      !sessionMatchesClient(
        session,
        this.env.OIDC_CLIENT_ID,
        this.env.AUTH_COOKIE_NAMESPACE === 'web',
      )
    )
      return null;
    if (!session || !needsRevalidation(session, Date.now())) return session;
    const result = await revalidateSession(this.sessions, hash, session, (current) =>
      this.refreshGrant(current),
    );
    switch (result.status) {
      case 'renewed':
        // Slide the persistent cookie together with the server-side lifetime.
        if (result.session.persistent && req.res && !req.res.headersSent)
          this.setSessionCookie(req.res, value, true, result.ttl);
        await this.db.user
          .updateMany({
            where: {
              id: result.session.userId,
              NOT: { staffRealmRoles: { equals: result.session.roles } },
            },
            data: { staffRealmRoles: result.session.roles },
          })
          .catch(() => this.log.warn('Keycloak staff role inventory update failed'));
        return result.session;
      case 'unchanged':
        return result.session;
      case 'deferred':
        this.log.warn(
          { error: result.error instanceof Error ? result.error.name : 'unknown' },
          'Session revalidation deferred; identity provider unavailable',
        );
        return result.session;
      case 'ended':
        if (result.reason !== 'gone')
          this.log.info({ reason: result.reason }, 'Session ended by identity revalidation');
        if (req.res && !req.res.headersSent)
          req.res.clearCookie(this.cookieName, this.cookieOptions());
        return null;
    }
  }
  session(req: Request) {
    const cached = this.requestSessions.get(req);
    if (cached) return cached;
    const session = this.resolveSession(req);
    this.requestSessions.set(req, session);
    return session;
  }

  private async resolveSession(
    req: Request,
  ): Promise<(AuthSession & { staff: StaffIdentity }) | null> {
    const session = await this.rawSession(req);
    if (!session) return null;
    const user = await this.db.user.findUnique({
      where: { id: session.userId },
      select: {
        staffRoles: true,
        staffOwnership: true,
        sanctions: { where: activeSanction('SUSPEND'), select: { id: true }, take: 1 },
      },
    });
    if (!user) return null;
    if (user.sanctions.length) {
      // A suspension ends existing sessions on their next request, not only new sign-ins.
      const value = req.cookies?.[this.cookieName] as string | undefined;
      if (value) await this.sessions.remove(sessionHash(value), session);
      if (req.res && !req.res.headersSent)
        req.res.clearCookie(this.cookieName, this.cookieOptions());
      return null;
    }
    const fresh = staffSessionFresh(session);
    const owner = fresh && !!user.staffOwnership;
    const roles = fresh ? effectiveStaffRoles(user.staffRoles, session.roles) : [];
    const staff: StaffIdentity = {
      userId: session.userId,
      owner,
      roles,
      permissions: permissionsFor(roles, owner),
    };
    const effectiveRoles = roles.map((role) => role.toLowerCase());
    if (owner && !effectiveRoles.includes('admin')) effectiveRoles.push('admin');
    return { ...session, roles: effectiveRoles, staff };
  }
  async require(req: Request) {
    const session = await this.session(req);
    if (!session) throw new UnauthorizedException('Bitte melde dich an.');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method))
      enforceCsrf(req, session, this.env.APP_ORIGIN);
    return session;
  }
  async publicSession(req: Request) {
    const session = await this.session(req);
    if (!session) return { user: null, csrfToken: null, roles: [] };
    const user = await this.db.user.findUnique({
      where: { id: session.userId },
      include: imageSelect,
    });
    if (!user) return { user: null, csrfToken: null, roles: [] };
    // E-mails follow the language the person currently uses.
    const locale = requestLocale(req);
    if (user.locale !== locale)
      await this.db.user.update({ where: { id: user.id }, data: { locale } });
    return {
      user: toProfile(user),
      csrfToken: session.csrf,
      roles: session.roles,
      restriction: await activeRestriction(this.db, user.id, 'MUTE'),
    };
  }
  async logout(req: Request, res: Response) {
    const session = await this.require(req);
    const value = req.cookies[this.cookieName] as string;
    await this.sessions.remove(sessionHash(value), session);
    res.clearCookie(this.cookieName, this.cookieOptions());
    // Local logout must succeed even when fresh OIDC discovery is unavailable.
    const configuration = await this.configuration().catch(() => null);
    if (session.app) {
      // The Keycloak sign-in of an app lives in the system browser, not in this WebView. Ending
      // it server-side with the refresh token also lets the next sign-in pick another account.
      await this.endKeycloakSession(configuration, session);
      return { url: '/' };
    }
    if (!configuration) return { url: this.env.APP_ORIGIN };
    return {
      url: oidc.buildEndSessionUrl(configuration, {
        id_token_hint: decrypt(session.idToken, this.env.SESSION_ENCRYPTION_KEY),
        post_logout_redirect_uri: this.env.APP_ORIGIN,
      }).href,
    };
  }
  /** Keycloak's logout with a refresh token (confidential client) ends the whole SSO session. */
  private async endKeycloakSession(configuration: oidc.Configuration | null, session: AuthSession) {
    const endpoint = configuration?.serverMetadata().end_session_endpoint;
    if (!endpoint || !session.refreshToken) return;
    await this.fetchOidc(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.env.OIDC_CLIENT_ID,
        client_secret: this.env.OIDC_CLIENT_SECRET,
        refresh_token: decrypt(session.refreshToken, this.env.SESSION_ENCRYPTION_KEY),
      }),
    })
      .then((response) => {
        if (!response.ok) this.log.warn('App sign-out at the identity service failed');
      })
      .catch(() => this.log.warn('App sign-out at the identity service failed'));
  }
  /** Hash of the request's own session cookie (identifies "this device"). */
  currentSessionHash(req: Request): string | null {
    const value = req.cookies?.[this.cookieName] as string | undefined;
    return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? sessionHash(value) : null;
  }
  /** All live sessions (devices) of an account. */
  async listSessions(userId: string) {
    const [current, support] = await Promise.all([
      this.sessions.forUser(userId),
      this.supportSessions?.forUser(userId) ?? [],
    ]);
    return [
      ...current.filter(({ session }) =>
        sessionMatchesClient(session, this.env.OIDC_CLIENT_ID, !!this.supportSessions),
      ),
      ...support.filter(({ session }) => session.clientId === 'taleshelf-support'),
    ];
  }
  removeSession(hash: string, session: AuthSession) {
    const store =
      session.clientId === 'taleshelf-support'
        ? (this.supportSessions ?? this.sessions)
        : this.sessions;
    return store.remove(hash, session);
  }
  /**
   * Ends app sessions and revokes their refresh tokens at Keycloak (best effort), so the device
   * cannot silently continue with the old grant.
   */
  async endSessions(userId: string, hashes: string[]) {
    const configuration = await this.configuration().catch(() => null);
    let ended = 0;
    for (const { hash, session } of await this.listSessions(userId)) {
      if (!hashes.includes(hash)) continue;
      await this.removeSession(hash, session);
      ended++;
      if (
        configuration &&
        session.refreshToken &&
        sessionMatchesClient(session, this.env.OIDC_CLIENT_ID, !!this.supportSessions)
      )
        await oidc
          .tokenRevocation(
            configuration,
            decrypt(session.refreshToken, this.env.SESSION_ENCRYPTION_KEY),
            { token_type_hint: 'refresh_token' },
          )
          .catch(() => this.log.warn('Refresh token revocation failed'));
    }
    return ended;
  }
  async backchannel(token: unknown) {
    if (typeof token !== 'string' || token.length > 20000) throw new UnauthorizedException();
    const configuration = await this.configuration();
    const { payload } = await jwtVerify(token, this.keys(configuration), {
      issuer: this.env.OIDC_ISSUER,
      audience: this.env.OIDC_CLIENT_ID,
      algorithms: ['RS256'],
      requiredClaims: ['iat', 'jti'],
      maxTokenAge: '5m',
    });
    const events = payload.events as Record<string, unknown> | undefined;
    if (
      !payload.sid ||
      typeof payload.sid !== 'string' ||
      !payload.jti ||
      payload.nonce ||
      !events?.['http://schemas.openid.net/event/backchannel-logout']
    )
      throw new UnauthorizedException();
    const accepted = await this.redis.set(
      'logout:' + sessionHash(String(payload.jti)),
      '1',
      'EX',
      600,
      'NX',
    );
    if (!accepted) return;
    const key = 'sid:' + sessionHash(payload.sid);
    const hashes = await this.redis.smembers(key);
    if (hashes.length) await this.redis.del(...hashes.map((hash) => 'session:' + hash));
    await this.redis.del(key);
    this.log.info({ count: hashes.length }, 'OIDC backchannel logout completed');
  }
}
export { toProfile };
