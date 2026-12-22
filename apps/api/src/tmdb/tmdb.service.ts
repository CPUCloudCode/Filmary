import { conflictPage, conflictPageSize, resolveConflicts } from '../sync/conflicts.js';
import type { SyncConflictResolution } from '@taleshelf/contracts';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { Redis } from 'ioredis';
import { z } from 'zod';
import type { Prisma } from '@taleshelf/database';
import {
  currentSyncSettings,
  tmdbSyncSummarySchema,
  tmdbSettingsInput,
  type TmdbConnectionInfo,
  type TmdbEpisodeRatingPreview,
  type TmdbOverview,
  type TmdbSettings,
} from '@taleshelf/contracts';
import { TmdbAccountClient, TmdbError, TmdbListClient, tmdbGate } from '@taleshelf/metadata';
import { gzipSync } from 'node:zlib';
import { createTransfer } from '../transfers/transfers.module.js';
import { extrasSnapshot, remoteCounts } from './extras.js';
import { direction, tmdbRating } from './merge.js';
import { decrypt, encrypt } from '../auth/auth.service.js';
import {
  CACHE,
  DB,
  ENV,
  LOG,
  type Environment,
  type Logger,
  type PrismaClient,
} from '../platform.js';
import { ACTIVE_RUNS, BUSY_RUNS, previewLifetime, TmdbSyncEngine } from './sync-engine.js';

type Connection = Prisma.TmdbConnectionGetPayload<object>;
const HOUR = 60 * 60 * 1000;
const pendingSchema = z.object({ userId: z.uuid(), sessionHash: z.string(), token: z.string() });
const fingerprint = (value: string) => createHash('sha256').update(value).digest('hex');
export const settingsOf = (row: Connection): TmdbSettings => tmdbSettingsInput.strip().parse(row);
const ruleKey = (settings: TmdbSettings) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(settings).filter(
        ([key]) => key !== 'showBadge' && key !== 'schedule' && key !== 'intervalHours',
      ),
    ),
  );

@Injectable()
export class TmdbService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Environment,
    @Inject(LOG) private readonly log: Logger,
    @Inject(TmdbSyncEngine) private readonly engine: TmdbSyncEngine,
  ) {}
  get configured() {
    return !!this.env.TMDB_ACCESS_TOKEN;
  }
  private client(bulk = false) {
    return new TmdbAccountClient(this.env.TMDB_ACCESS_TOKEN, this.gate(bulk));
  }
  private async revokeStored(sessionToken: string, listToken?: string | null) {
    try {
      await this.client().revoke(decrypt(sessionToken, this.env.SESSION_ENCRYPTION_KEY));
    } catch {
      /* Revocation is best effort, including after encryption-key rotation. */
    }
    if (listToken) await this.logoutLists(listToken);
  }
  private lists() {
    return new TmdbListClient(this.env.TMDB_ACCESS_TOKEN, this.gate());
  }
  private async logoutLists(listToken: string) {
    try {
      await this.lists().logout(decrypt(listToken, this.env.SESSION_ENCRYPTION_KEY));
    } catch {
      /* Best effort, like the v3 session above. */
    }
  }
  private gate(bulk = false) {
    return tmdbGate(this.redis, {
      bulk,
      perSecond: this.env.TMDB_REQUESTS_PER_SECOND,
      concurrent: this.env.TMDB_MAX_CONCURRENT,
      maxWait: 15000,
    });
  }
  onModuleInit() {
    if (!this.configured) return;
    this.timer = setInterval(
      () => void this.scheduled().catch(() => this.log.warn('TMDB sync round deferred')),
      600000,
    );
    this.timer.unref();
    void this.scheduled().catch(() => this.log.warn('TMDB scheduler deferred'));
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async info(userId: string): Promise<TmdbConnectionInfo> {
    const row = await this.db.tmdbConnection.findUnique({ where: { userId } });
    const run = row ? await this.engine.info(userId) : null;
    const summary = tmdbSyncSummarySchema.safeParse(row?.lastSyncSummary);
    return {
      available: this.configured,
      connected: !!row,
      username: row?.username ?? null,
      settings: row ? settingsOf(row) : null,
      syncing: !!run && BUSY_RUNS.includes(run.status),
      lastSyncAt: row?.lastSyncAt?.toISOString() ?? null,
      lastSyncStatus: row?.lastSyncStatus ?? null,
      lastSyncSummary: summary.success ? summary.data : null,
      lastError: row?.lastError ?? null,
      // Same rule as the scheduler below: automatic runs follow a completed first sync.
      nextSyncAt:
        row?.schedule === 'AUTO' && row.mode !== 'OFF' && row.lastCompletedAt
          ? new Date(
              (row.lastSyncAt ?? row.lastCompletedAt).getTime() + row.intervalHours * HOUR,
            ).toISOString()
          : null,
      needsReauth: row?.needsReauth ?? false,
      listAccess: !!row?.listToken && !!row.listAccountId,
      run,
    };
  }
  /** A single-use state bound to the precise Taleshelf session, valid for ten minutes. */
  async start(userId: string, sessionId: string) {
    if (!this.configured)
      throw new ServiceUnavailableException('Die TMDB-Verbindung ist nicht eingerichtet.');
    const token = await this.client().createToken();
    const state = randomBytes(32).toString('base64url');
    await this.redis.set(
      'tmdb:auth:' + state,
      JSON.stringify({ userId, sessionHash: fingerprint(sessionId), token }),
      'EX',
      600,
    );
    const callback = this.env.APP_ORIGIN + '/api/tmdb/callback?' + new URLSearchParams({ state });
    return (
      'https://www.themoviedb.org/authenticate/' +
      encodeURIComponent(token) +
      '?' +
      new URLSearchParams({ redirect_to: callback })
    );
  }
  async callback(userId: string | null, sessionId: string | null, query: Record<string, unknown>) {
    const back = (result: string) => '/settings?section=connections&tmdb=' + result;
    const state =
      typeof query.state === 'string' && /^[A-Za-z0-9_-]{43}$/.test(query.state)
        ? query.state
        : null;
    const stored = state ? await this.redis.getdel('tmdb:auth:' + state) : null;
    if (!stored || !userId || !sessionId) return back('expired');
    const parsed = pendingSchema.safeParse(JSON.parse(stored));
    if (
      !parsed.success ||
      parsed.data.userId !== userId ||
      parsed.data.sessionHash !== fingerprint(sessionId)
    )
      return back('expired');
    if (query.denied === 'true' || query.approved === 'false') return back('denied');
    if (query.approved !== 'true' || query.request_token !== parsed.data.token)
      return back('failed');
    const lock = await this.lock(userId);
    if (!lock) return back('busy');
    const client = this.client();
    let session: string | null = null;
    try {
      if (await this.db.tmdbSyncRun.count({ where: { userId, status: { in: BUSY_RUNS } } }))
        return back('busy');
      session = await client.createSession(parsed.data.token);
      const me = await client.me(session);
      const taken = await this.db.tmdbConnection.findUnique({ where: { tmdbUserId: me.id } });
      if (taken && taken.userId !== userId) return back('taken');
      const old = await this.db.tmdbConnection.findUnique({ where: { userId } });
      const data = {
        tmdbUserId: me.id,
        username: me.username,
        sessionToken: encrypt(session, this.env.SESSION_ENCRYPTION_KEY),
        lastError: null,
        needsReauth: false,
      };
      await this.db.$transaction(async (tx) => {
        if (old && old.tmdbUserId !== me.id) {
          await tx.tmdbConnection.delete({ where: { userId } });
        }
        await tx.tmdbConnection.upsert({
          where: { userId },
          create: { userId, ...data },
          update: data,
        });
      });
      session = null; // Ownership transferred to the encrypted database row.
      // A different TMDB account drops the row and with it the old list approval.
      if (old)
        await this.revokeStored(old.sessionToken, old.tmdbUserId !== me.id ? old.listToken : null);
      return back('connected');
    } catch (error) {
      this.log.warn('TMDB account connection failed');
      return back(
        error && typeof error === 'object' && 'code' in error && error.code === 'P2002'
          ? 'taken'
          : 'failed',
      );
    } finally {
      if (session) await client.revoke(session).catch(() => undefined);
      await this.unlock(userId, lock);
    }
  }
  private async lock(userId: string) {
    const token = randomBytes(24).toString('hex');
    return (await this.redis.set('tmdb:sync:' + userId, token, 'EX', 60, 'NX')) === 'OK'
      ? token
      : null;
  }
  private async unlock(userId: string, token: string) {
    await this.redis.eval(
      "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
      1,
      'tmdb:sync:' + userId,
      token,
    );
  }
  async settings(userId: string, raw: TmdbSettings) {
    const input = currentSyncSettings(raw);
    const lock = await this.lock(userId);
    if (!lock) throw new ConflictException('Bitte warte, bis der TMDB-Abgleich beendet ist.');
    try {
      const current = await this.db.tmdbConnection.findUnique({ where: { userId } });
      if (!current) throw new NotFoundException('Kein TMDB-Konto verbunden.');
      if (await this.db.tmdbSyncRun.count({ where: { userId, status: { in: BUSY_RUNS } } }))
        throw new ConflictException('Bitte warte, bis der TMDB-Abgleich beendet ist.');
      const changed = await this.db.tmdbConnection.updateMany({ where: { userId }, data: input });
      if (!changed.count) throw new NotFoundException('Kein TMDB-Konto verbunden.');
      if (ruleKey(settingsOf(current)) !== ruleKey(input))
        await this.db.tmdbSyncRun.updateMany({
          where: { userId, status: 'PREVIEW' },
          data: { status: 'CANCELLED' },
        });
    } finally {
      await this.unlock(userId, lock);
    }
    return this.info(userId);
  }
  async badge(userId: string, showBadge: boolean) {
    const result = await this.db.tmdbConnection.updateMany({
      where: { userId },
      data: { showBadge },
    });
    if (!result.count) throw new NotFoundException('Kein TMDB-Konto verbunden.');
    return this.info(userId);
  }
  async disconnect(userId: string) {
    const lock = await this.lock(userId);
    if (!lock) throw new ConflictException('Bitte warte, bis der TMDB-Abgleich beendet ist.');
    try {
      if (await this.db.tmdbSyncRun.count({ where: { userId, status: { in: BUSY_RUNS } } }))
        throw new ConflictException('Bitte zuerst den laufenden TMDB-Abgleich beenden.');
      const row = await this.db.tmdbConnection.findUnique({ where: { userId } });
      if (!row) return;
      await this.revokeStored(row.sessionToken, row.listToken);
      await this.db.tmdbConnection.delete({ where: { userId } });
    } finally {
      await this.unlock(userId, lock);
    }
  }
  /** TMDB v4 approval for writing own lists; bound to the session like the v3 connection. */
  async startLists(userId: string, sessionId: string) {
    if (!this.configured)
      throw new ServiceUnavailableException('Die TMDB-Verbindung ist nicht eingerichtet.');
    if (!(await this.db.tmdbConnection.count({ where: { userId } })))
      throw new NotFoundException('Kein TMDB-Konto verbunden.');
    const state = randomBytes(32).toString('base64url');
    const callback =
      this.env.APP_ORIGIN + '/api/tmdb/lists/callback?' + new URLSearchParams({ state });
    const token = await this.lists().requestToken(callback);
    await this.redis.set(
      'tmdb:lists:' + state,
      JSON.stringify({ userId, sessionHash: fingerprint(sessionId), token }),
      'EX',
      600,
    );
    return (
      'https://www.themoviedb.org/auth/access?' + new URLSearchParams({ request_token: token })
    );
  }
  async listsCallback(
    userId: string | null,
    sessionId: string | null,
    query: Record<string, unknown>,
  ) {
    const back = (result: string) => '/settings?section=connections&tmdbLists=' + result;
    const state =
      typeof query.state === 'string' && /^[A-Za-z0-9_-]{43}$/.test(query.state)
        ? query.state
        : null;
    const stored = state ? await this.redis.getdel('tmdb:lists:' + state) : null;
    if (!stored || !userId || !sessionId) return back('expired');
    const parsed = pendingSchema.safeParse(JSON.parse(stored));
    if (
      !parsed.success ||
      parsed.data.userId !== userId ||
      parsed.data.sessionHash !== fingerprint(sessionId)
    )
      return back('expired');
    const lock = await this.lock(userId);
    if (!lock) return back('busy');
    const lists = this.lists();
    const account = this.client();
    let access: string | null = null;
    let session: string | null = null;
    try {
      if (await this.db.tmdbSyncRun.count({ where: { userId, status: { in: BUSY_RUNS } } }))
        return back('busy');
      const row = await this.db.tmdbConnection.findUnique({ where: { userId } });
      if (!row) return back('failed');
      let grantedAccount: string;
      try {
        const granted = await lists.accessToken(parsed.data.token);
        access = granted.access_token;
        grantedAccount = granted.account_id;
      } catch (error) {
        // An unapproved request token cannot be exchanged: TMDB sends the person back either way.
        if (error instanceof TmdbError && error.status < 500) return back('denied');
        throw error;
      }
      // The approval must belong to the TMDB account that is connected here.
      session = await account.sessionFromV4(access);
      const me = await account.me(session);
      if (me.id !== row.tmdbUserId) return back('mismatch');
      await this.db.tmdbConnection.update({
        where: { userId },
        data: {
          listToken: encrypt(access, this.env.SESSION_ENCRYPTION_KEY),
          listAccountId: grantedAccount,
        },
      });
      access = null; // Ownership transferred to the encrypted database row.
      await this.db.tmdbSyncRun.updateMany({
        where: { userId, status: 'PREVIEW' },
        data: { status: 'CANCELLED' },
      });
      if (row.listToken) await this.logoutLists(row.listToken);
      return back('connected');
    } catch {
      this.log.warn('TMDB list approval failed');
      return back('failed');
    } finally {
      if (session) await account.revoke(session).catch(() => undefined);
      if (access) await lists.logout(access).catch(() => undefined);
      await this.unlock(userId, lock);
    }
  }
  async disconnectLists(userId: string) {
    const lock = await this.lock(userId);
    if (!lock) throw new ConflictException('Bitte warte, bis der TMDB-Abgleich beendet ist.');
    try {
      if (await this.db.tmdbSyncRun.count({ where: { userId, status: { in: BUSY_RUNS } } }))
        throw new ConflictException('Bitte zuerst den laufenden TMDB-Abgleich beenden.');
      const row = await this.db.tmdbConnection.findUnique({ where: { userId } });
      if (!row) throw new NotFoundException('Kein TMDB-Konto verbunden.');
      await this.db.tmdbConnection.update({
        where: { userId },
        data: { listToken: null, listAccountId: null, syncLists: false },
      });
      await this.db.tmdbSyncRun.updateMany({
        where: { userId, status: 'PREVIEW' },
        data: { status: 'CANCELLED' },
      });
      if (row.listToken) await this.logoutLists(row.listToken);
    } finally {
      await this.unlock(userId, lock);
    }
    return this.info(userId);
  }
  /** Hold the sync lock through account deletion, revoke only after that deletion succeeds. */
  async withAccountDeletion<T>(userId: string, remove: () => Promise<T>): Promise<T> {
    const lock = await this.lock(userId);
    if (!lock) throw new ConflictException('Bitte warte, bis der TMDB-Abgleich beendet ist.');
    try {
      const row = await this.db.tmdbConnection.findUnique({ where: { userId } });
      const result = await remove();
      if (row) await this.revokeStored(row.sessionToken, row.listToken);
      return result;
    } finally {
      await this.unlock(userId, lock);
    }
  }
  /** Connected account and its session, for read-only account requests. */
  private async readable(userId: string) {
    if (!this.configured)
      throw new ServiceUnavailableException('Die TMDB-Verbindung ist nicht eingerichtet.');
    const row = await this.db.tmdbConnection.findUnique({ where: { userId } });
    if (!row) throw new NotFoundException('Kein TMDB-Konto verbunden.');
    if (row.needsReauth) throw new ConflictException('Bitte TMDB erneut verbinden.');
    return { row, session: decrypt(row.sessionToken, this.env.SESSION_ENCRYPTION_KEY) };
  }
  private async remote<T>(userId: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof TmdbError && [401, 403].includes(error.status)) {
        await this.db.tmdbConnection.updateMany({ where: { userId }, data: { needsReauth: true } });
        throw new ConflictException('Bitte TMDB erneut verbinden.');
      }
      throw new ServiceUnavailableException('TMDB ist gerade nicht erreichbar.');
    }
  }
  private async episodeToRate(userId: string, episodeId: string) {
    const row = await this.db.episodeProgress.findUnique({
      where: { userId_episodeId: { userId, episodeId } },
      select: {
        rating: true,
        episode: {
          select: {
            number: true,
            season: { select: { number: true } },
            media: {
              select: {
                references: {
                  where: { provider: 'tmdb', type: 'TV' },
                  select: { externalId: true },
                  take: 1,
                },
              },
            },
          },
        },
      },
    });
    const series = row?.episode.media.references[0]?.externalId;
    if (!row?.rating || !series || !/^\d{1,9}$/.test(series) || row.episode.season.number < 1)
      throw new NotFoundException('Keine übertragbare Taleshelf-Folgenbewertung gefunden.');
    return {
      position: [Number(series), row.episode.season.number, row.episode.number] as const,
      local: row.rating,
    };
  }
  async episodeRating(userId: string, episodeId: string): Promise<TmdbEpisodeRatingPreview> {
    const { row, session } = await this.readable(userId);
    const episode = await this.episodeToRate(userId, episodeId);
    const remote = await this.remote(userId, () =>
      this.client().episodeRating(session, ...episode.position),
    );
    return {
      remote,
      local: episode.local,
      target: tmdbRating(episode.local)!,
      account: fingerprint(row.sessionToken),
    };
  }
  async writeEpisodeRating(userId: string, episodeId: string, preview: TmdbEpisodeRatingPreview) {
    const lock = await this.lock(userId);
    if (!lock) throw new ConflictException('Bitte warte, bis der TMDB-Abgleich beendet ist.');
    try {
      const { row, session } = await this.readable(userId);
      if (fingerprint(row.sessionToken) !== preview.account)
        throw new ConflictException('Das TMDB-Konto wurde geändert. Bitte erneut prüfen.');
      const episode = await this.episodeToRate(userId, episodeId);
      const target = tmdbRating(episode.local)!;
      if (episode.local !== preview.local || target !== preview.target)
        throw new ConflictException('Die Taleshelf-Bewertung wurde geändert. Bitte erneut prüfen.');
      const client = this.client();
      const remote = await this.remote(userId, () =>
        client.episodeRating(session, ...episode.position),
      );
      if (remote === target) return;
      if (remote !== preview.remote)
        throw new ConflictException('Die TMDB-Bewertung wurde geändert. Bitte erneut prüfen.');
      if ((await this.episodeToRate(userId, episodeId)).local !== episode.local)
        throw new ConflictException('Die Taleshelf-Bewertung wurde geändert. Bitte erneut prüfen.');
      await this.remote(userId, () =>
        client.writeEpisodeRating(session, ...episode.position, target),
      );
      await this.redis.del('tmdb:overview:' + userId).catch(() => undefined);
    } finally {
      await this.unlock(userId, lock);
    }
  }
  /** Per data type: totals on TMDB and in Taleshelf (cached for five minutes). */
  async overview(userId: string): Promise<TmdbOverview> {
    const cached = await this.redis.get('tmdb:overview:' + userId).catch(() => null);
    if (cached) return JSON.parse(cached) as TmdbOverview;
    const { row, session } = await this.readable(userId);
    const remote = await this.remote(userId, () =>
      remoteCounts(this.client(), row.tmdbUserId, session),
    );
    const [ratings, favorites, watchlist, lists, episodeRatings] = await Promise.all([
      this.db.userMediaEntry.count({ where: { userId, rating: { not: null } } }),
      this.db.userMediaEntry.count({ where: { userId, favorite: true } }),
      this.db.userMediaEntry.count({ where: { userId, status: 'PLANNING' } }),
      this.db.customList.count({ where: { userId } }),
      this.db.episodeProgress.count({ where: { userId, rating: { not: null } } }),
    ]);
    const settings = settingsOf(row);
    const result: TmdbOverview = {
      items: [
        {
          kind: 'ratings',
          tmdb: remote.ratings,
          taleshelf: ratings,
          direction: direction(settings, 'rating'),
        },
        {
          kind: 'favorites',
          tmdb: remote.favorites,
          taleshelf: favorites,
          direction: direction(settings, 'favorite'),
        },
        {
          kind: 'watchlist',
          tmdb: remote.watchlist,
          taleshelf: watchlist,
          direction: direction(settings, 'watchlist'),
        },
        { kind: 'lists', tmdb: remote.lists, taleshelf: lists, direction: 'REVIEW' },
        {
          kind: 'episodeRatings',
          tmdb: remote.episodeRatings,
          taleshelf: episodeRatings,
          direction: 'REVIEW',
        },
      ],
      checkedAt: new Date().toISOString(),
    };
    await this.redis
      .set('tmdb:overview:' + userId, JSON.stringify(result), 'EX', 300)
      .catch(() => undefined);
    return result;
  }
  /**
   * Own lists and episode ratings: read from TMDB and handed to the transfer pipeline as a
   * reviewable import (preview, conflicts, undo). Nothing is written to TMDB.
   */
  async importExtras(userId: string, wanted: { lists: boolean; episodeRatings: boolean }) {
    if (!wanted.lists && !wanted.episodeRatings)
      throw new BadRequestException('Bitte mindestens eine Datenart wählen.');
    const { row, session } = await this.readable(userId);
    if (
      await this.db.dataTransfer.count({
        where: {
          userId,
          status: { in: ['QUEUED', 'MATCHING', 'PREVIEW', 'IMPORTING', 'UNDOING'] },
          expiresAt: { gt: new Date() },
        },
      })
    )
      throw new ConflictException(
        'Eine Übertragung ist noch offen. Bitte abschließen oder abbrechen.',
      );
    if ((await this.redis.set('tmdb:extras:' + userId, '1', 'EX', 120, 'NX')) !== 'OK')
      throw new ConflictException('Bitte warte kurz, bevor du TMDB erneut abrufst.');
    const snapshot = await this.remote(userId, () =>
      extrasSnapshot(this.client(true), row.tmdbUserId, session, wanted),
    ).catch(async (error: unknown) => {
      await this.redis.del('tmdb:extras:' + userId).catch(() => undefined);
      throw error;
    });
    const found = Object.entries(snapshot).some(
      ([key, rows]) => key !== 'lists' && rows.length > 0,
    );
    if (!found)
      throw new BadRequestException(
        'Auf TMDB gibt es keine eigenen Listen oder Folgenbewertungen.',
      );
    const upload = gzipSync(Buffer.from(JSON.stringify(snapshot)));
    if (upload.length > 10 * 1024 * 1024)
      throw new BadRequestException('Die TMDB-Daten sind für einen Abruf zu groß.');
    const options = {
      source: 'trakt' as const,
      ratingScale: '10' as const,
      defaultStatus: 'COMPLETED' as const,
      columns: {},
      visibility: 'PRIVATE' as const,
      mergePolicy: 'KEEP' as const,
    };
    return createTransfer(
      this.db,
      userId,
      'IMPORT',
      'tmdb-account.json.gz',
      options,
      new Uint8Array(upload),
      createHash('sha256').update(upload).update(JSON.stringify(options)).digest('hex'),
    );
  }
  private async connection(userId: string) {
    if (!this.configured)
      throw new ServiceUnavailableException('Die TMDB-Verbindung ist nicht eingerichtet.');
    const row = await this.db.tmdbConnection.findUnique({ where: { userId } });
    if (!row) throw new NotFoundException('Kein TMDB-Konto verbunden.');
    if (row.needsReauth) throw new ConflictException('Bitte TMDB erneut verbinden.');
    if (row.mode === 'OFF') throw new BadRequestException('Der Abgleich ist ausgeschaltet.');
    return row;
  }
  async preview(userId: string, automatic = false) {
    const lock = await this.lock(userId);
    if (!lock) throw new ConflictException('Der TMDB-Abgleich ist beschäftigt.');
    try {
      const row = await this.connection(userId);
      if (await this.db.tmdbSyncRun.count({ where: { userId, status: { in: BUSY_RUNS } } }))
        throw new ConflictException('Der TMDB-Abgleich läuft bereits.');
      if (
        !automatic &&
        (await this.redis.set('tmdb:preview:' + userId, '1', 'EX', 15, 'NX')) !== 'OK'
      )
        throw new ConflictException('Bitte warte kurz vor einer neuen Vorschau.');
      await this.db.$transaction(async (tx) => {
        await tx.tmdbSyncRun.updateMany({
          where: { userId, status: 'PREVIEW' },
          data: { status: 'CANCELLED' },
        });
        await tx.tmdbSyncRun.create({
          data: { userId, tmdbUserId: row.tmdbUserId, settings: settingsOf(row), automatic },
        });
      });
    } finally {
      await this.unlock(userId, lock);
    }
    void this.engine.pump();
    return this.info(userId);
  }
  async conflicts(userId: string, runId: string, after?: string) {
    const row = await this.connection(userId);
    const tasks = await this.db.tmdbSyncTask.findMany({
      where: {
        run: { id: runId, userId, status: 'PREVIEW', tmdbUserId: row.tmdbUserId },
        status: 'CONFLICT',
        ...(after ? { id: { gt: after } } : {}),
      },
      orderBy: { id: 'asc' },
      take: conflictPageSize + 1,
      select: { id: true, title: true, type: true, plan: true },
    });
    return conflictPage(tasks, settingsOf(row));
  }
  async requestSync(userId: string, runId: string, resolutions: SyncConflictResolution[] = []) {
    const lock = await this.lock(userId);
    if (!lock) throw new ConflictException('Der TMDB-Abgleich ist beschäftigt.');
    try {
      const row = await this.connection(userId);
      const run = await this.db.tmdbSyncRun.findFirst({
        where: { id: runId, userId, status: 'PREVIEW' },
      });
      if (
        !run ||
        !run.preparedAt ||
        Date.now() - run.preparedAt.getTime() > previewLifetime ||
        run.tmdbUserId !== row.tmdbUserId ||
        ruleKey(tmdbSettingsInput.parse(run.settings)) !== ruleKey(settingsOf(row))
      )
        throw new ConflictException(
          'Die Vorschau ist veraltet. Bitte eine neue Vorschau erstellen.',
        );
      await this.db.$transaction(async (tx) => {
        const claimed = await tx.tmdbSyncRun.updateMany({
          where: { id: runId, userId, status: 'PREVIEW' },
          data: { status: 'RUNNING' },
        });
        if (!claimed.count) throw new ConflictException('Die Vorschau ist nicht mehr verfügbar.');
        if (!resolutions.length) return;
        const tasks = await tx.tmdbSyncTask.findMany({
          where: { runId, status: 'CONFLICT', id: { in: resolutions.map((item) => item.taskId) } },
          select: { id: true, plan: true },
        });
        for (const { id, plan } of resolveConflicts(tasks, resolutions, settingsOf(row))) {
          await tx.tmdbSyncTask.update({ where: { id }, data: { plan, status: 'PENDING' } });
        }
      });
    } finally {
      await this.unlock(userId, lock);
    }
    void this.engine.pump();
    return this.info(userId);
  }
  async cancel(userId: string, runId: string) {
    const result = await this.db.tmdbSyncRun.updateMany({
      where: { id: runId, userId, status: { in: ACTIVE_RUNS } },
      data: { status: 'CANCELLED' },
    });
    if (!result.count) throw new ConflictException('Dieser Abgleich ist bereits beendet.');
    return this.info(userId);
  }
  async retry(userId: string, runId: string) {
    const lock = await this.lock(userId);
    if (!lock) throw new ConflictException('Der TMDB-Abgleich ist beschäftigt.');
    try {
      const row = await this.connection(userId);
      const run = await this.db.tmdbSyncRun.findFirst({
        where: { id: runId, userId, status: { in: ['FAILED', 'PARTIAL'] } },
      });
      if (
        !run ||
        Date.now() - run.createdAt.getTime() > 24 * 60 * 60000 ||
        run.tmdbUserId !== row.tmdbUserId ||
        ruleKey(tmdbSettingsInput.parse(run.settings)) !== ruleKey(settingsOf(row))
      )
        throw new ConflictException(
          'Bitte mit den aktuellen Einstellungen eine neue Vorschau erstellen.',
        );
      if (await this.db.tmdbSyncRun.count({ where: { userId, status: { in: ACTIVE_RUNS } } }))
        throw new ConflictException('Ein neuerer Abgleich ist bereits aktiv.');
      await this.db.$transaction(async (tx) => {
        if (run.preparedAt) {
          const result = await tx.tmdbSyncTask.updateMany({
            where: { runId, status: 'FAILED' },
            data: { status: 'PENDING', attempts: 0, error: null },
          });
          if (
            !result.count &&
            !(await tx.tmdbSyncTask.count({ where: { runId, status: 'PENDING' } }))
          )
            throw new ConflictException(
              'Konflikte und geänderte Titel brauchen eine neue Vorschau.',
            );
        }
        await tx.tmdbSyncRun.update({
          where: { id: runId },
          data: { status: run.preparedAt ? 'RUNNING' : 'PREPARING', error: null },
        });
      });
    } finally {
      await this.unlock(userId, lock);
    }
    void this.engine.pump();
    return this.info(userId);
  }
  private async scheduled() {
    if ((await this.redis.set('tmdb:scheduler', '1', 'EX', 540, 'NX')) !== 'OK') return;
    await this.db.tmdbSyncRun.updateMany({
      where: { status: 'PREVIEW', preparedAt: { lt: new Date(Date.now() - previewLifetime) } },
      data: { status: 'CANCELLED' },
    });
    await this.db.tmdbSyncRun.deleteMany({
      where: {
        status: { notIn: ACTIVE_RUNS },
        createdAt: { lt: new Date(Date.now() - 7 * 24 * 60 * 60000) },
      },
    });
    const rows = await this.db.tmdbConnection.findMany({
      where: {
        schedule: 'AUTO',
        mode: { not: 'OFF' },
        needsReauth: false,
        lastCompletedAt: { not: null },
        lastSyncAt: { lt: new Date(Date.now() - HOUR) },
        runs: { none: { status: { in: ACTIVE_RUNS } } },
      },
      take: 50,
      orderBy: { lastSyncAt: 'asc' },
      select: { userId: true, intervalHours: true, lastSyncAt: true },
    });
    // Each account keeps its own interval (1–24 hours); a few start per round.
    const due = rows
      .filter((row) => row.lastSyncAt!.getTime() < Date.now() - row.intervalHours * HOUR)
      .slice(0, 5);
    for (const row of due) await this.preview(row.userId, true).catch(() => undefined);
  }
}
