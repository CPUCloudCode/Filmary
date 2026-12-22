import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Redis } from 'ioredis';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  developerScope,
  developerScopes,
  developerTokenPrefix,
  type DeveloperConsent,
  type DeveloperScope,
} from '@taleshelf/contracts';
import type { DeveloperClient, Prisma } from '@taleshelf/database';
import { AuthService } from '../auth/auth.service.js';
import { CACHE, DB, type PrismaClient } from '../platform.js';
import { activeSanction } from '../users/sanctions.js';
import { canAuthorize, lockClient } from './developer.service.js';
import {
  clientCredentials,
  clientId,
  credential,
  digest,
  matches,
  OAuthError,
  proof,
  verifier,
} from './credentials.js';

const CONSENT_SECONDS = 600;
const CODE_MS = 120_000;
const ACCESS_SECONDS = 600;
const GRANT_MS = 30 * 86_400_000;

const destination = z.object({
  client_id: clientId,
  redirect_uri: z.string().min(1).max(1000),
});
const authorization = z.object({
  response_type: z.string(),
  state: z
    .string()
    .regex(/^[\x21-\x7e]{1,512}$/)
    .optional(),
  scope: z.string().max(120),
  code_challenge_method: z.literal('S256'),
  code_challenge: proof,
  response_mode: z.literal('query').optional(),
});
const codeExchange = z.object({
  code: proof,
  code_verifier: verifier,
  redirect_uri: z.string().min(1).max(1000),
});
const refreshExchange = z.object({
  refresh_token: proof,
  scope: z.string().max(120).optional(),
});
const revocation = z.object({
  token: z.string().min(1).max(2048),
  token_type_hint: z.string().max(60).optional(),
});
type PendingAuthorization = {
  id: string;
  configurationVersion: number;
  redirectUri: string;
  scopes: DeveloperScope[];
  state?: string;
  challenge: string;
  userId?: string;
};

function parseScopes(scope: string, allowed: string[]) {
  const parsed = developerScope.array().safeParse(scope.split(' '));
  if (!parsed.success || parsed.data.some((value) => !allowed.includes(value))) return null;
  return [...new Set(parsed.data)];
}

@Injectable()
export class OAuthService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  metadata() {
    const issuer = this.auth.env.APP_ORIGIN;
    return {
      issuer,
      authorization_endpoint: issuer + '/api/oauth/authorize',
      token_endpoint: issuer + '/api/oauth/token',
      revocation_endpoint: issuer + '/api/oauth/revoke',
      scopes_supported: developerScopes,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
      revocation_endpoint_auth_methods_supported: [
        'none',
        'client_secret_basic',
        'client_secret_post',
      ],
      authorization_response_iss_parameter_supported: true,
      service_documentation: issuer + '/developers',
    };
  }

  async authorize(req: Request, res: Response) {
    const target = destination.safeParse(req.query);
    if (!target.success) throw new OAuthError('invalid_request');
    const client = await this.db.developerClient.findUnique({
      where: { id: target.data.client_id },
    });
    const redirectUri = target.data.redirect_uri;
    if (!client?.redirectUris.includes(redirectUri)) throw new OAuthError('invalid_request');

    const input = authorization.safeParse(req.query);
    if (!input.success) {
      const state = authorization.shape.state.safeParse(req.query.state);
      return res.redirect(this.redirect(redirectUri, { error: 'invalid_request' }, state.data));
    }
    const { state, scope, code_challenge: challenge } = input.data;
    if (input.data.response_type !== 'code')
      return res.redirect(
        this.redirect(redirectUri, { error: 'unsupported_response_type' }, state),
      );
    const scopes = parseScopes(scope, client.scopes);
    if (!scopes) return res.redirect(this.redirect(redirectUri, { error: 'invalid_scope' }, state));

    const session = await this.auth.session(req);
    if (session && !(await canAuthorize(this.db, client, session.userId)))
      return res.redirect(this.redirect(redirectUri, { error: 'access_denied' }, state));
    const browser = proof.safeParse(req.cookies?.[this.cookieName]).data ?? credential();
    const handle = credential();
    const pending: PendingAuthorization = {
      id: client.id,
      configurationVersion: client.configurationVersion,
      redirectUri,
      state,
      challenge,
      scopes,
      userId: session?.userId,
    };
    await this.redis.set(
      this.pendingKey(browser, handle),
      JSON.stringify(pending),
      'EX',
      CONSENT_SECONDS,
    );
    res.cookie(this.cookieName, browser, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.cookieName.startsWith('__Host-'),
      path: '/',
      maxAge: CONSENT_SECONDS * 1000,
    });
    const page = '/oauth/consent?request=' + handle;
    const continuation = '/api/oauth/continue?request=' + handle;
    return res.redirect(
      session ? page : '/api/auth/login?returnTo=' + encodeURIComponent(continuation),
    );
  }

  async continue(req: Request, res: Response) {
    const session = await this.auth.require(req);
    const pending = await this.pending(req, req.query.request, session.userId);
    const client = await this.db.developerClient.findUnique({
      where: { id: pending.id, configurationVersion: pending.configurationVersion },
    });
    if (!client) throw new NotFoundException('Diese OAuth-Anfrage ist nicht mehr gültig.');
    if (!(await canAuthorize(this.db, client, session.userId)))
      return res.redirect(
        this.redirect(pending.redirectUri, { error: 'access_denied' }, pending.state),
      );
    return res.redirect('/oauth/consent?request=' + String(req.query.request));
  }

  async preview(req: Request): Promise<DeveloperConsent> {
    const session = await this.auth.require(req);
    const pending = await this.pending(req, req.query.request, session.userId);
    const client = await this.db.developerClient.findUnique({
      where: { id: pending.id, configurationVersion: pending.configurationVersion },
      include: { owner: { select: { username: true } } },
    });
    if (!client) throw new NotFoundException('Diese OAuth-Anfrage ist nicht mehr gültig.');
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: session.userId },
      select: { username: true },
    });
    return {
      name: client.name,
      owner: client.owner.username,
      username: user.username,
      environment: client.environment,
      redirectUri: pending.redirectUri,
      scopes: pending.scopes,
    };
  }

  async consent(req: Request, data: unknown) {
    const session = await this.auth.require(req);
    const decision = z.object({ request: proof, approved: z.boolean() }).safeParse(data);
    if (!decision.success) throw new BadRequestException('Ungültige OAuth-Anfrage.');
    const pending = await this.pending(req, decision.data.request, session.userId, true);
    return this.db.$transaction(async (db) => {
      const client = await lockClient(db, pending.id);
      // Never send the browser to a URI removed during consent.
      if (!client || !client.redirectUris.includes(pending.redirectUri))
        throw new NotFoundException('Diese OAuth-Anfrage ist nicht mehr gültig.');
      const send = (params: Record<string, string>) => ({
        redirectTo: this.redirect(pending.redirectUri, params, pending.state),
      });
      if (
        !decision.data.approved ||
        client.configurationVersion !== pending.configurationVersion ||
        !(await canAuthorize(db, client, session.userId))
      )
        return send({ error: 'access_denied' });

      const userId = session.userId;
      const now = new Date();
      const old = await db.developerGrant.findMany({
        where: { clientId: client.id, userId, expiresAt: { gt: now } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 9,
        select: { id: true },
      });
      if (old.length)
        await db.developerGrant.deleteMany({ where: { id: { in: old.map((grant) => grant.id) } } });
      const code = credential();
      const codeExpiresAt = new Date(now.getTime() + CODE_MS);
      await db.developerGrant.create({
        data: {
          clientId: client.id,
          userId,
          scopes: pending.scopes,
          redirectUri: pending.redirectUri,
          challenge: pending.challenge,
          codeHash: digest(code),
          codeExpiresAt,
          expiresAt: codeExpiresAt,
        },
      });
      return send({ code });
    });
  }

  async token(req: Request) {
    const body = this.form(req);
    const method = z.string().safeParse(body.grant_type);
    if (!method.success) throw new OAuthError('invalid_request');
    if (method.data !== 'authorization_code' && method.data !== 'refresh_token')
      throw new OAuthError('unsupported_grant_type');
    const credentials = await this.authenticate(req, body);
    const result = await this.db.$transaction(async (db) => {
      const client = await this.lockAuthenticated(db, credentials);
      return method.data === 'authorization_code'
        ? this.exchangeCode(db, client, body)
        : this.exchangeRefresh(db, client, body);
    });
    if (!result) throw new OAuthError('invalid_grant');
    return result;
  }

  async revoke(req: Request) {
    const body = this.form(req);
    const input = revocation.safeParse(body);
    if (!input.success) throw new OAuthError('invalid_request');
    const credentials = await this.authenticate(req, body);
    if (!proof.safeParse(input.data.token).success) return;
    const hash = digest(input.data.token);
    await this.db.$transaction(async (db) => {
      const client = await this.lockAuthenticated(db, credentials);
      await db.developerGrant.deleteMany({
        where: { clientId: client.id, OR: [{ accessHash: hash }, { refreshHash: hash }] },
      });
    });
  }

  async resource(req: Request, scope: DeveloperScope) {
    const personal = new RegExp('^Bearer ' + developerTokenPrefix + '([A-Za-z0-9_-]{43})$').exec(
      req.get('authorization') ?? '',
    )?.[1];
    if (personal) return this.personal(personal, scope);
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.get('authorization') ?? '')?.[1];
    if (!token) throw new OAuthError('invalid_token', 401, 'Bearer realm="Taleshelf API"');
    const grant = await this.db.developerGrant.findUnique({
      where: { accessHash: digest(token) },
      select: {
        accessExpiresAt: true,
        expiresAt: true,
        userId: true,
        scopes: true,
        client: { select: { id: true, ownerId: true, environment: true } },
      },
    });
    const now = new Date();
    if (
      !grant?.accessExpiresAt ||
      grant.accessExpiresAt <= now ||
      grant.expiresAt <= now ||
      !(await canAuthorize(this.db, grant.client, grant.userId))
    )
      throw new OAuthError(
        'invalid_token',
        401,
        'Bearer realm="Taleshelf API", error="invalid_token"',
      );
    if (!grant.scopes.includes(scope))
      throw new OAuthError(
        'insufficient_scope',
        403,
        'Bearer error="insufficient_scope", scope="' + scope + '"',
      );
    return grant.userId;
  }

  /** Personal access tokens act only for their owner and never outlive their expiry. */
  private async personal(secret: string, scope: DeveloperScope) {
    const now = new Date();
    const token = await this.db.developerToken.findUnique({
      where: { tokenHash: digest(secret) },
      select: { id: true, userId: true, scopes: true, expiresAt: true, lastUsedAt: true },
    });
    const suspended =
      token &&
      (await this.db.userSanction.findFirst({
        where: { userId: token.userId, ...activeSanction('SUSPEND') },
        select: { id: true },
      }));
    if (!token || token.expiresAt <= now || suspended)
      throw new OAuthError(
        'invalid_token',
        401,
        'Bearer realm="Taleshelf API", error="invalid_token"',
      );
    if (!token.scopes.includes(scope))
      throw new OAuthError(
        'insufficient_scope',
        403,
        'Bearer error="insufficient_scope", scope="' + scope + '"',
      );
    // Record use at most every five minutes, so reads do not turn into a write per request.
    if (!token.lastUsedAt || now.getTime() - token.lastUsedAt.getTime() > 300_000)
      await this.db.developerToken.updateMany({
        where: {
          id: token.id,
          OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: new Date(now.getTime() - 300_000) } }],
        },
        data: { lastUsedAt: now },
      });
    return token.userId;
  }

  private async exchangeCode(db: Prisma.TransactionClient, client: DeveloperClient, body: unknown) {
    const input = codeExchange.safeParse(body);
    if (!input.success) throw new OAuthError('invalid_request');
    const grant = await db.developerGrant.findUnique({
      where: { codeHash: digest(input.data.code) },
    });
    const now = new Date();
    if (
      !grant ||
      grant.clientId !== client.id ||
      grant.codeExpiresAt <= now ||
      grant.redirectUri !== input.data.redirect_uri ||
      !matches(grant.challenge, digest(input.data.code_verifier))
    )
      return null;
    if (grant.codeUsed) {
      await db.developerGrant.delete({ where: { id: grant.id } });
      return null;
    }
    if (!(await canAuthorize(db, client, grant.userId))) return null;
    return this.issue(db, grant, new Date(now.getTime() + GRANT_MS), grant.scopes, now);
  }

  private async exchangeRefresh(
    db: Prisma.TransactionClient,
    client: DeveloperClient,
    body: unknown,
  ) {
    const input = refreshExchange.safeParse(body);
    if (!input.success) throw new OAuthError('invalid_request');
    const refreshHash = digest(input.data.refresh_token);
    const grant = await db.developerGrant.findUnique({ where: { refreshHash } });
    if (!grant) {
      const spent = await db.developerSpentRefreshToken.findUnique({
        where: { hash: refreshHash },
      });
      if (spent)
        await db.developerGrant.deleteMany({ where: { id: spent.grantId, clientId: client.id } });
      return null;
    }
    const now = new Date();
    if (
      grant.clientId !== client.id ||
      grant.expiresAt <= now ||
      !(await canAuthorize(db, client, grant.userId))
    )
      return null;
    const scopes =
      input.data.scope === undefined ? grant.scopes : parseScopes(input.data.scope, grant.scopes);
    if (!scopes) throw new OAuthError('invalid_scope');
    await db.developerSpentRefreshToken.create({ data: { hash: refreshHash, grantId: grant.id } });
    return this.issue(db, grant, grant.expiresAt, scopes, now);
  }

  private async issue(
    db: Prisma.TransactionClient,
    grant: { id: string },
    expiresAt: Date,
    scopes: string[],
    now: Date,
  ) {
    const access = credential();
    const refresh = credential();
    const expiresIn = Math.min(
      ACCESS_SECONDS,
      Math.floor((expiresAt.getTime() - now.getTime()) / 1000),
    );
    if (expiresIn < 1) throw new OAuthError('invalid_grant');
    await db.developerGrant.update({
      where: { id: grant.id },
      data: {
        codeUsed: true,
        scopes,
        expiresAt,
        accessHash: digest(access),
        accessExpiresAt: new Date(now.getTime() + expiresIn * 1000),
        refreshHash: digest(refresh),
      },
    });
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: expiresIn,
      refresh_token: refresh,
      scope: scopes.join(' '),
    };
  }

  private form(req: Request): Record<string, unknown> {
    if (!req.is('application/x-www-form-urlencoded') || !req.body || typeof req.body !== 'object')
      throw new OAuthError('invalid_request');
    return req.body as Record<string, unknown>;
  }

  private async authenticate(req: Request, body: Record<string, unknown>) {
    const { id, secret } = clientCredentials(req, body);
    const parsedId = clientId.safeParse(id);
    const client = parsedId.success
      ? await this.db.developerClient.findUnique({ where: { id: parsedId.data } })
      : null;
    this.checkCredentials(client, secret);
    return { id: client.id, secret };
  }

  private async lockAuthenticated(
    db: Prisma.TransactionClient,
    { id, secret }: { id: string; secret: unknown },
  ) {
    const client = await lockClient(db, id);
    this.checkCredentials(client, secret);
    return client;
  }

  private checkCredentials(
    client: DeveloperClient | null,
    secret: unknown,
  ): asserts client is DeveloperClient {
    const parsed = proof.safeParse(secret);
    if (
      !client ||
      (client.type === 'PUBLIC'
        ? secret !== undefined
        : !client.secretHash || !parsed.success || !matches(client.secretHash, digest(parsed.data)))
    )
      throw new OAuthError('invalid_client', 401, 'Basic realm="Taleshelf OAuth"');
  }

  private get cookieName() {
    return this.auth.env.APP_ORIGIN.startsWith('https:')
      ? '__Host-taleshelf-oauth'
      : 'taleshelf_oauth';
  }

  private pendingKey(browser: string, handle: string) {
    return 'developer:pending:' + digest(browser) + ':' + digest(handle);
  }

  private async pending(req: Request, handle: unknown, userId: string, consume = false) {
    const browser = proof.safeParse(req.cookies?.[this.cookieName]);
    const request = proof.safeParse(handle);
    if (!browser.success || !request.success)
      throw new NotFoundException('Diese OAuth-Anfrage ist abgelaufen.');
    const key = this.pendingKey(browser.data, request.data);
    const stored = consume ? await this.redis.getdel(key) : await this.redis.get(key);
    const pending = stored ? (JSON.parse(stored) as PendingAuthorization) : null;
    if (!pending || (pending.userId && pending.userId !== userId))
      throw new NotFoundException('Diese OAuth-Anfrage ist abgelaufen.');
    return pending;
  }

  private redirect(uri: string, params: Record<string, string>, state?: string) {
    const query = new URLSearchParams({
      ...params,
      iss: this.auth.env.APP_ORIGIN,
      ...(state ? { state } : {}),
    });
    return uri + (uri.includes('?') ? '&' : '?') + query.toString();
  }
}
