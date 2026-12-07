import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { Redis } from 'ioredis';
import { z } from 'zod';
import type { Prisma } from '@filmary/database';
import { traktImportInput, traktSettingsInput, type TraktSettings } from '@filmary/contracts';
import { decrypt, encrypt } from '../auth/auth.service.js';
import { pkce } from '../books/hardcover-client.js';
import {
  CACHE,
  DB,
  ENV,
  LOG,
  type Environment,
  type Logger,
  type PrismaClient,
} from '../platform.js';
import { createTransfer } from '../transfers/transfers.module.js';
import {
  TRAKT,
  TraktAuthError,
  TraktUserClient,
  traktRevoke,
  traktToken,
  type TraktTokens,
} from './trakt-client.js';

/** Compressed JSON stays below the 10 MB upload limit of the transfer pipeline. */
export const MAX_UPLOAD = 10 * 1024 * 1024;
/** One full account fetch per two minutes; the transfer pipeline limits further. */
const PAUSE = 120;
const oauthState = z.object({ userId: z.string().min(1), verifier: z.string().min(43).max(128) });
const safeJson = (value: string): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};
export type TraktConnectionRow = Prisma.TraktConnectionGetPayload<object>;
export const settingsOf = (row: TraktConnectionRow): TraktSettings =>
  traktSettingsInput.strip().parse(row);
export const openTransfer = { in: ['QUEUED', 'MATCHING', 'PREVIEW', 'IMPORTING', 'UNDOING'] };

/**
 * Trakt account connection: OAuth with PKCE (S256; no client secret needed), state bound to the
 * signed-in account, encrypted tokens. Used by the sync engine and by full imports on request.
 */
@Injectable()
export class TraktService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Environment,
    @Inject(LOG) private readonly log: Logger,
  ) {}
  /** Replaceable in tests. */
  fetcher: typeof fetch = (input, init) => fetch(input, init);
  get configured() {
    return !!this.env.TRAKT_CLIENT_ID;
  }
  get clientId() {
    return this.env.TRAKT_CLIENT_ID;
  }
  private get client() {
    return { id: this.env.TRAKT_CLIENT_ID, secret: this.env.TRAKT_CLIENT_SECRET };
  }
  get redirectUri() {
    return this.env.TRAKT_REDIRECT_URI ?? this.env.APP_ORIGIN + '/api/me/trakt/callback';
  }
  /** Step 1: state and PKCE verifier bound to the signed-in account for ten minutes. */
  async start(userId: string) {
    if (!this.configured)
      throw new ServiceUnavailableException('Die Trakt-Verbindung ist nicht eingerichtet.');
    const { verifier, challenge, state } = pkce();
    await this.redis.set('trakt:oauth:' + state, JSON.stringify({ userId, verifier }), 'EX', 600);
    return (
      TRAKT.authorize +
      '?' +
      new URLSearchParams({
        response_type: 'code',
        client_id: this.client.id,
        redirect_uri: this.redirectUri,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      })
    );
  }
  /** Step 2: state and account checks, token exchange, profile; returns a page path. */
  async callback(userId: string | null, query: Record<string, unknown>) {
    const back = (result: string) => '/settings?section=connections&trakt=' + result;
    const state = typeof query.state === 'string' ? query.state : '';
    const raw = state ? await this.redis.getdel('trakt:oauth:' + state).catch(() => null) : null;
    const stored = oauthState.safeParse(raw ? safeJson(raw) : null);
    if (typeof query.error === 'string') return back('denied');
    if (!stored.success || !userId || stored.data.userId !== userId) return back('expired');
    if (typeof query.code !== 'string' || !this.configured) return back('failed');
    try {
      const tokens = await traktToken(
        this.client,
        {
          code: query.code,
          code_verifier: stored.data.verifier,
          redirect_uri: this.redirectUri,
          grant_type: 'authorization_code',
        },
        this.fetcher,
      );
      const me = await new TraktUserClient(this.client.id, tokens.accessToken, this.fetcher).me();
      const taken = await this.db.traktConnection.findUnique({ where: { traktUserId: me.id } });
      if (taken && taken.userId !== userId) {
        await traktRevoke(this.client, tokens.accessToken, this.fetcher);
        return back('taken');
      }
      const old = await this.db.traktConnection.findUnique({ where: { userId } });
      const data = {
        traktUserId: me.id,
        username: me.username,
        needsReauth: false,
        lastError: null,
        ...this.sealed(tokens),
      };
      await this.db.$transaction(async (tx) => {
        // Another Trakt account: its sync state (baselines, sent viewings, runs) does not apply.
        if (old && old.traktUserId !== me.id)
          await tx.traktConnection.delete({ where: { userId } });
        await tx.traktConnection.upsert({
          where: { userId },
          create: { userId, ...data },
          update: data,
        });
        await tx.auditEvent.create({ data: { userId, action: 'trakt.connected' } });
      });
      return back('connected');
    } catch (error) {
      this.log.warn({ error: String(error) }, 'Trakt connection failed');
      return back('failed');
    }
  }
  private sealed(tokens: TraktTokens) {
    const key = this.env.SESSION_ENCRYPTION_KEY;
    return {
      accessToken: encrypt(tokens.accessToken, key),
      refreshToken: encrypt(tokens.refreshToken, key),
      expiresAt: tokens.expiresAt,
    };
  }
  /**
   * A valid access token; refreshed shortly before it expires. Refresh tokens are single-use, so
   * one refresh per account runs at a time (Redis lock) and the new pair is stored right away.
   * A refused refresh marks the connection for a new sign-in; settings and sync state stay.
   */
  async token(userId: string) {
    const key = this.env.SESSION_ENCRYPTION_KEY;
    for (let attempt = 0; attempt < 30; attempt++) {
      const row = await this.db.traktConnection.findUnique({ where: { userId } });
      if (!row) throw new NotFoundException('Kein Trakt-Konto verbunden.');
      if (row.needsReauth) throw new TraktAuthError('Die Trakt-Verbindung ist abgelaufen.');
      if (row.expiresAt.getTime() - Date.now() > 5 * 60000) return decrypt(row.accessToken, key);
      const lock = 'trakt:refresh:' + userId;
      if ((await this.redis.set(lock, '1', 'EX', 30, 'NX')) !== 'OK') {
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      try {
        const tokens = await traktToken(
          this.client,
          {
            refresh_token: decrypt(row.refreshToken, key),
            redirect_uri: this.redirectUri,
            grant_type: 'refresh_token',
          },
          this.fetcher,
        );
        await this.db.traktConnection.update({ where: { userId }, data: this.sealed(tokens) });
        return tokens.accessToken;
      } catch (error) {
        if (error instanceof TraktAuthError) await this.expire(userId);
        throw error;
      } finally {
        await this.redis.del(lock).catch(() => undefined);
      }
    }
    throw new ServiceUnavailableException('Trakt ist gerade beschäftigt. Bitte später erneut.');
  }
  async expire(userId: string) {
    await this.db.traktConnection.updateMany({
      where: { userId },
      data: {
        needsReauth: true,
        lastError: 'Die Trakt-Verbindung ist abgelaufen. Bitte verbinde dein Konto neu.',
      },
    });
  }
  /** Signed-in Trakt client for an account. */
  async userClient(userId: string) {
    return new TraktUserClient(this.client.id, await this.token(userId), this.fetcher);
  }
  /**
   * Full account fetch as a reviewable Trakt import (preview first, as with a file): also brings
   * lists, reviews, dropped shows and episode/season ratings, which the sync does not compare.
   */
  async startImport(userId: string, input: z.infer<typeof traktImportInput>) {
    if (!this.configured)
      throw new ServiceUnavailableException('Die Trakt-Verbindung ist nicht eingerichtet.');
    if (!this.env.TMDB_ACCESS_TOKEN)
      throw new ServiceUnavailableException(
        'TMDB ist nicht konfiguriert. Der Import benötigt echte Metadaten.',
      );
    const open = await this.db.dataTransfer.count({
      where: { userId, status: openTransfer, expiresAt: { gt: new Date() } },
    });
    if (open)
      throw new ConflictException(
        'Eine Übertragung ist noch offen. Bitte abschließen oder abbrechen.',
      );
    if (!(await this.redis.set('trakt:import:' + userId, '1', 'EX', PAUSE, 'NX')))
      throw new ConflictException('Bitte warte kurz, bevor du Trakt erneut abrufst.');
    let snapshot: Record<string, unknown>;
    try {
      snapshot = await (await this.userClient(userId)).snapshot();
    } catch (error) {
      await this.redis.del('trakt:import:' + userId).catch(() => undefined);
      if (error instanceof TraktAuthError)
        throw new ConflictException(
          'Die Trakt-Verbindung ist abgelaufen. Bitte verbinde dein Konto neu.',
        );
      if (error instanceof NotFoundException) throw error;
      this.log.warn({ error: String(error) }, 'Trakt fetch failed');
      throw new ServiceUnavailableException(
        'Trakt ist gerade nicht erreichbar. Bitte später erneut versuchen.',
      );
    }
    const upload = gzipSync(Buffer.from(JSON.stringify(snapshot)));
    if (upload.length > MAX_UPLOAD)
      throw new BadRequestException(
        'Das Trakt-Konto ist für einen Abruf zu groß. Bitte den Trakt-Datenexport hochladen.',
      );
    const options = {
      source: 'trakt' as const,
      ratingScale: '10' as const,
      defaultStatus: 'COMPLETED' as const,
      columns: {},
      visibility: input.visibility,
      mergePolicy: input.mergePolicy,
    };
    const transfer = await createTransfer(
      this.db,
      userId,
      'IMPORT',
      'trakt-account.json.gz',
      options,
      new Uint8Array(upload),
      createHash('sha256').update(upload).update(JSON.stringify(options)).digest('hex'),
    );
    await this.db.traktConnection.update({
      where: { userId },
      data: { lastImportAt: new Date(), lastTransferId: transfer.id },
    });
    return transfer;
  }
  /** Revokes the token; sync state goes with the connection, Filmary data stays. */
  async disconnect(userId: string) {
    const row = await this.db.traktConnection.findUnique({ where: { userId } });
    if (!row) return;
    try {
      await traktRevoke(
        this.client,
        decrypt(row.accessToken, this.env.SESSION_ENCRYPTION_KEY),
        this.fetcher,
      );
    } catch {
      // Revocation is best effort; the stored tokens are deleted either way.
    }
    await this.db.traktConnection.deleteMany({ where: { userId } });
    await this.db.auditEvent.create({ data: { userId, action: 'trakt.disconnected' } });
  }
}
