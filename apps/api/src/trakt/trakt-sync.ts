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
import { gzipSync } from 'node:zlib';
import { Redis } from 'ioredis';
import { acquireLease } from '../sync/redis-lease.js';
import { writeSyncedMediaEntry } from '../sync/media-entry.js';
import { effectiveDirection, hasExtras, syncExtras, type ExtrasRules } from '../sync/extras.js';
import { traktExtras } from './trakt-extras.js';
import { z } from 'zod';
import type { Prisma } from '@taleshelf/database';
import {
  syncExtrasSummarySchema,
  traktSettingsInput,
  traktSyncSummarySchema,
  type TraktConnectionInfo,
  type TraktRunInfo,
  type TraktSettings,
  type TraktSyncSummary,
  currentSyncSettings,
} from '@taleshelf/contracts';
import { persistTitle, TmdbError, TmdbProvider, tmdbGate } from '@taleshelf/metadata';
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
  direction,
  emptyState,
  fields,
  planAccountState,
  sameState,
  snapshotSchema,
  type AccountState,
  type Field,
  type Snapshot,
} from '../tmdb/merge.js';
import { planSchema, type Plan } from '../tmdb/plan.js';
import {
  TraktAuthError,
  TraktLimitError,
  WRITE_BATCH,
  type TraktUserClient,
} from './trakt-client.js';
import {
  exportable,
  historyBody,
  historyDirection,
  notFound,
  planHistory,
  pulls,
  pushes,
  remoteStates,
  traktRules,
  traktScale,
  type LocalViewing,
} from './trakt-plan.js';
import { MAX_UPLOAD, TraktService, openTransfer, settingsOf } from './trakt.service.js';

class Interrupted extends Error {}
class StalePlan extends Error {}
export const ACTIVE_RUNS = ['PREPARING', 'PREVIEW', 'RUNNING'];
export const BUSY_RUNS = ['PREPARING', 'RUNNING'];
const PREVIEW_LIFETIME = 60 * 60000;
const RUN_LIFETIME = 24 * 60 * 60000;
const HOUR = 60 * 60000;
const DAY = 24 * HOUR;
type Run = Prisma.TraktSyncRunGetPayload<{ include: { connection: true } }>;
type Task = Prisma.TraktSyncTaskGetPayload<object>;
type Json = Record<string, unknown>;
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const progressSchema = z.object({
  /** Ratings, watchlist and favourites were written to Trakt. */
  state: z.boolean().default(false),
  stateStarted: z.boolean().default(false),
  /** Fields whose write Trakt refused (account limit): their baseline stays unchanged. */
  refused: z.array(z.enum(fields)).default([]),
  /** Titles Trakt did not know ("MOVIE:603"): their written fields keep the old baseline. */
  unknown: z.array(z.string()).default([]),
  limit: z.string().nullable().default(null),
  history: z.boolean().default(false),
  transfer: z.enum(['CREATED', 'DEFERRED']).nullable().default(null),
  /** Titles left out of the plan because nothing changed since the last sync. */
  upToDate: z.number().default(0),
  unavailable: z.number().default(0),
  /** Own lists and episode ratings were synced (their own resumable step). */
  extras: z.boolean().default(false),
  extrasSummary: syncExtrasSummarySchema.nullable().default(null),
  extrasNotes: z.array(z.string()).default([]),
});
type Progress = z.infer<typeof progressSchema>;
const emptySummary = (): TraktSyncSummary => traktSyncSummarySchema.parse({});
const has = (value: unknown) => value !== null && value !== false;
/** What Trakt shows after a write, in Taleshelf's scale (whole points). */
const remoteValue = (field: Field, value: number | boolean | null) =>
  field === 'rating'
    ? value === null
      ? null
      : traktScale(value as number)! * 10
    : (value as boolean);
const kinds = { rating: 'ratings', watchlist: 'watchlist', favorite: 'favorites' } as const;

interface Context {
  run: Run;
  settings: TraktSettings;
  client: TraktUserClient;
  progress: Progress;
  assertActive(): Promise<void>;
}

/**
 * Trakt sync: a prepared plan (preview) that is applied on confirmation; automatic runs apply
 * directly. Ratings, watchlist and favourites follow the TMDB merge rules with the state of the
 * last sync as baseline. History is additive: Trakt plays become an undoable transfer, Taleshelf
 * viewings are written to Trakt once and remembered. Every step is resumable after a restart.
 */
@Injectable()
export class TraktSyncEngine implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private scheduler?: ReturnType<typeof setInterval>;
  private pumping = false;
  private stopping = false;
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Environment,
    @Inject(LOG) private readonly log: Logger,
    @Inject(TraktService) private readonly trakt: TraktService,
  ) {}
  onModuleInit() {
    if (!this.trakt.configured) return;
    this.timer = setInterval(() => void this.pump(), 3000);
    this.timer.unref();
    this.scheduler = setInterval(
      () => void this.scheduled().catch(() => this.log.warn('Trakt sync round deferred')),
      600000,
    );
    this.scheduler.unref();
    void this.pump();
    void this.scheduled().catch(() => this.log.warn('Trakt scheduler deferred'));
  }
  onModuleDestroy() {
    this.stopping = true;
    clearInterval(this.timer);
    clearInterval(this.scheduler);
  }

  /* ───────────── Connection info and settings ───────────── */

  async info(userId: string): Promise<TraktConnectionInfo> {
    const row = await this.db.traktConnection.findUnique({ where: { userId } });
    const run = row ? await this.runInfo(userId) : null;
    const summary = traktSyncSummarySchema.safeParse(row?.lastSyncSummary);
    const settings = row ? settingsOf(row) : null;
    return {
      available: this.trakt.configured,
      connected: !!row,
      username: row?.username ?? null,
      tier: row ? (row.tier as TraktConnectionInfo['tier']) : null,
      showBadge: row?.showBadge ?? false,
      lastImportAt: row?.lastImportAt?.toISOString() ?? null,
      lastTransferId: row?.lastTransferId ?? null,
      settings,
      syncing: !!run && BUSY_RUNS.includes(run.status),
      needsReauth: row?.needsReauth ?? false,
      lastSyncAt: row?.lastSyncAt?.toISOString() ?? null,
      lastSyncStatus: (row?.lastSyncStatus ?? null) as TraktConnectionInfo['lastSyncStatus'],
      lastSyncSummary: row?.lastSyncAt && summary.success ? summary.data : null,
      lastError: row?.lastError ?? null,
      nextSyncAt:
        row && settings?.schedule === 'AUTO' && settings.mode !== 'OFF' && row.lastCompletedAt
          ? new Date(
              (row.lastSyncAt ?? row.lastCompletedAt).getTime() + settings.intervalHours * HOUR,
            ).toISOString()
          : null,
      run,
    };
  }
  private async lock(userId: string) {
    const token = randomBytes(24).toString('hex');
    return (await this.redis.set('trakt:sync:' + userId, token, 'EX', 60, 'NX')) === 'OK'
      ? token
      : null;
  }
  private async unlock(userId: string, token: string) {
    await this.redis
      .eval(
        "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
        1,
        'trakt:sync:' + userId,
        token,
      )
      .catch(() => undefined);
  }
  private async busy(userId: string) {
    return !!(await this.db.traktSyncRun.count({ where: { userId, status: { in: BUSY_RUNS } } }));
  }
  /** The profile badge is not a sync rule: it never touches a prepared preview. */
  async badge(userId: string, showBadge: boolean) {
    const { count } = await this.db.traktConnection.updateMany({
      where: { userId },
      data: { showBadge },
    });
    if (!count) throw new NotFoundException('Kein Trakt-Konto verbunden.');
    return this.info(userId);
  }
  async settings(userId: string, raw: TraktSettings) {
    const input = currentSyncSettings(raw);
    const lock = await this.lock(userId);
    if (!lock) throw new ConflictException('Bitte warte, bis der Trakt-Abgleich beendet ist.');
    try {
      const current = await this.db.traktConnection.findUnique({ where: { userId } });
      if (!current) throw new NotFoundException('Kein Trakt-Konto verbunden.');
      if (await this.busy(userId))
        throw new ConflictException('Bitte warte, bis der Trakt-Abgleich beendet ist.');
      await this.db.traktConnection.update({ where: { userId }, data: input });
      // A prepared preview no longer matches the rules.
      if (ruleKey(settingsOf(current)) !== ruleKey(input))
        await this.db.traktSyncRun.updateMany({
          where: { userId, status: 'PREVIEW' },
          data: { status: 'CANCELLED' },
        });
    } finally {
      await this.unlock(userId, lock);
    }
    return this.info(userId);
  }
  private async connection(userId: string) {
    if (!this.trakt.configured)
      throw new ServiceUnavailableException('Die Trakt-Verbindung ist nicht eingerichtet.');
    if (!this.env.TMDB_ACCESS_TOKEN)
      throw new ServiceUnavailableException(
        'TMDB ist nicht konfiguriert. Der Abgleich benötigt echte Metadaten.',
      );
    const row = await this.db.traktConnection.findUnique({ where: { userId } });
    if (!row) throw new NotFoundException('Kein Trakt-Konto verbunden.');
    if (row.needsReauth) throw new ConflictException('Bitte Trakt erneut verbinden.');
    if (row.mode === 'OFF') throw new BadRequestException('Der Abgleich ist ausgeschaltet.');
    return row;
  }

  /* ───────────── Runs ───────────── */

  /** Prepares a plan; manual runs stop at the preview, automatic ones apply it right away. */
  async preview(userId: string, automatic = false) {
    const lock = await this.lock(userId);
    if (!lock) throw new ConflictException('Der Trakt-Abgleich ist beschäftigt.');
    try {
      const row = await this.connection(userId);
      if (await this.busy(userId)) throw new ConflictException('Der Trakt-Abgleich läuft bereits.');
      if (
        !automatic &&
        (await this.redis.set('trakt:preview:' + userId, '1', 'EX', 15, 'NX')) !== 'OK'
      )
        throw new ConflictException('Bitte warte kurz vor einer neuen Vorschau.');
      await this.db.$transaction(async (tx) => {
        await tx.traktSyncRun.updateMany({
          where: { userId, status: 'PREVIEW' },
          data: { status: 'CANCELLED' },
        });
        await tx.traktSyncRun.create({
          data: {
            userId,
            traktUserId: row.traktUserId,
            settings: json(settingsOf(row)),
            automatic,
          },
        });
      });
    } finally {
      await this.unlock(userId, lock);
    }
    void this.pump();
    return this.info(userId);
  }
  async conflicts(userId: string, runId: string, after?: string) {
    const row = await this.connection(userId);
    const tasks = await this.db.traktSyncTask.findMany({
      where: {
        run: { id: runId, userId, status: 'PREVIEW', traktUserId: row.traktUserId },
        status: 'CONFLICT',
        ...(after ? { id: { gt: after } } : {}),
      },
      orderBy: { id: 'asc' },
      take: conflictPageSize + 1,
      select: { id: true, title: true, type: true, plan: true },
    });
    return conflictPage(tasks, traktRules(settingsOf(row)));
  }
  async requestSync(userId: string, runId: string, resolutions: SyncConflictResolution[] = []) {
    const lock = await this.lock(userId);
    if (!lock) throw new ConflictException('Der Trakt-Abgleich ist beschäftigt.');
    try {
      const row = await this.connection(userId);
      const run = await this.db.traktSyncRun.findFirst({
        where: { id: runId, userId, status: 'PREVIEW' },
      });
      if (
        !run ||
        !run.preparedAt ||
        Date.now() - run.preparedAt.getTime() > PREVIEW_LIFETIME ||
        run.traktUserId !== row.traktUserId ||
        ruleKey(traktSettingsInput.parse(run.settings)) !== ruleKey(settingsOf(row))
      )
        throw new ConflictException(
          'Die Vorschau ist veraltet. Bitte eine neue Vorschau erstellen.',
        );
      await this.db.$transaction(async (tx) => {
        const claimed = await tx.traktSyncRun.updateMany({
          where: { id: runId, userId, status: 'PREVIEW' },
          data: { status: 'RUNNING' },
        });
        if (!claimed.count) throw new ConflictException('Die Vorschau ist nicht mehr verfügbar.');
        if (!resolutions.length) return;
        const tasks = await tx.traktSyncTask.findMany({
          where: { runId, status: 'CONFLICT', id: { in: resolutions.map((item) => item.taskId) } },
          select: { id: true, plan: true },
        });
        for (const { id, plan } of resolveConflicts(
          tasks,
          resolutions,
          traktRules(settingsOf(row)),
        )) {
          await tx.traktSyncTask.update({ where: { id }, data: { plan, status: 'PENDING' } });
        }
      });
    } finally {
      await this.unlock(userId, lock);
    }
    void this.pump();
    return this.info(userId);
  }
  async cancel(userId: string, runId: string) {
    const result = await this.db.traktSyncRun.updateMany({
      where: { id: runId, userId, status: { in: ACTIVE_RUNS } },
      data: { status: 'CANCELLED' },
    });
    if (!result.count) throw new ConflictException('Dieser Abgleich ist bereits beendet.');
    return this.info(userId);
  }
  /** An interrupted run continues where it stopped (every step is resumable). */
  async retry(userId: string, runId: string) {
    const lock = await this.lock(userId);
    if (!lock) throw new ConflictException('Der Trakt-Abgleich ist beschäftigt.');
    try {
      const row = await this.connection(userId);
      const run = await this.db.traktSyncRun.findFirst({
        where: { id: runId, userId, status: 'FAILED' },
      });
      if (
        !run ||
        Date.now() - run.createdAt.getTime() > RUN_LIFETIME ||
        run.traktUserId !== row.traktUserId ||
        ruleKey(traktSettingsInput.parse(run.settings)) !== ruleKey(settingsOf(row))
      )
        throw new ConflictException(
          'Bitte mit den aktuellen Einstellungen eine neue Vorschau erstellen.',
        );
      if (await this.db.traktSyncRun.count({ where: { userId, status: { in: ACTIVE_RUNS } } }))
        throw new ConflictException('Ein neuerer Abgleich ist bereits aktiv.');
      await this.db.traktSyncRun.update({
        where: { id: runId },
        data: { status: run.preparedAt ? 'RUNNING' : 'PREPARING', error: null },
      });
    } finally {
      await this.unlock(userId, lock);
    }
    void this.pump();
    return this.info(userId);
  }
  private async scheduled() {
    if ((await this.redis.set('trakt:scheduler', '1', 'EX', 540, 'NX')) !== 'OK') return;
    await this.db.traktSyncRun.updateMany({
      where: { status: 'PREVIEW', preparedAt: { lt: new Date(Date.now() - PREVIEW_LIFETIME) } },
      data: { status: 'CANCELLED' },
    });
    await this.db.traktSyncRun.deleteMany({
      where: {
        status: { notIn: ACTIVE_RUNS },
        createdAt: { lt: new Date(Date.now() - 7 * DAY) },
      },
    });
    const rows = await this.db.traktConnection.findMany({
      where: {
        schedule: 'AUTO',
        mode: { not: 'OFF' },
        needsReauth: false,
        // The first sync is always confirmed by hand in a preview.
        lastCompletedAt: { not: null },
        lastSyncAt: { lt: new Date(Date.now() - HOUR) },
        runs: { none: { status: { in: ACTIVE_RUNS } } },
      },
      take: 50,
      orderBy: { lastSyncAt: 'asc' },
      select: { userId: true, intervalHours: true, lastSyncAt: true },
    });
    const due = rows
      .filter((row) => row.lastSyncAt!.getTime() < Date.now() - row.intervalHours * HOUR)
      .slice(0, 5);
    for (const row of due) await this.preview(row.userId, true).catch(() => undefined);
  }

  async runInfo(userId: string): Promise<TraktRunInfo | null> {
    const run = await this.db.traktSyncRun.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    if (!run) return null;
    const [counts, attention, changes] = await Promise.all([
      this.db.traktSyncTask.groupBy({ by: ['status'], where: { runId: run.id }, _count: true }),
      this.db.traktSyncTask.findMany({
        where: { runId: run.id, status: { in: ['CONFLICT', 'SKIPPED'] } },
        orderBy: { id: 'asc' },
        take: 6,
      }),
      this.db.traktSyncTask.findMany({
        where: {
          runId: run.id,
          status: { notIn: ['CONFLICT', 'SKIPPED'] },
          NOT: { plan: { path: ['reason'], equals: 'UNCHANGED' } },
        },
        orderBy: [{ status: 'asc' }, { id: 'asc' }],
        take: 6,
      }),
    ]);
    const summary = traktSyncSummarySchema.safeParse(run.summary);
    return {
      id: run.id,
      status: run.status as TraktRunInfo['status'],
      automatic: run.automatic,
      createdAt: run.createdAt.toISOString(),
      updatedAt: run.updatedAt.toISOString(),
      total: counts.reduce((sum, row) => sum + row._count, 0),
      processed: counts
        .filter((row) => row.status !== 'PENDING')
        .reduce((sum, row) => sum + row._count, 0),
      failed: counts.find((row) => row.status === 'FAILED')?._count ?? 0,
      error: run.error,
      summary: summary.success ? summary.data : emptySummary(),
      transferId: run.transferId,
      samples: [...attention, ...changes].flatMap((row) => {
        const parsed = planSchema.safeParse(row.plan);
        if (!parsed.success) return [];
        const plan = parsed.data;
        return [
          {
            title: row.title,
            type: row.type,
            status: row.status,
            fields: fields.filter((key) => plan.local[key] !== plan.next[key] || key in plan.push),
            conflicts: plan.conflicts,
            local: plan.local,
            remote: plan.remote,
            nextLocal: plan.next,
            nextRemote: nextRemote(plan),
            reason: row.error ?? plan.reason,
          },
        ];
      }),
    };
  }

  /* ───────────── Processing ───────────── */

  async pump() {
    if (this.pumping || this.stopping) return;
    this.pumping = true;
    try {
      const runs = await this.db.traktSyncRun.findMany({
        where: { status: { in: BUSY_RUNS } },
        orderBy: { updatedAt: 'asc' },
        take: 2,
        select: { id: true },
      });
      await Promise.allSettled(runs.map((run) => this.process(run.id)));
    } catch {
      this.log.warn('Trakt sync processor deferred');
    } finally {
      this.pumping = false;
    }
  }
  async process(runId: string) {
    const run = await this.db.traktSyncRun.findUnique({
      where: { id: runId },
      include: { connection: true },
    });
    if (!run || !BUSY_RUNS.includes(run.status)) return;
    const lock = await acquireLease(this.redis, 'trakt:sync:' + run.userId);
    if (!lock) return;
    const assertActive = async () => {
      if (this.stopping || !(await lock.owned())) throw new Interrupted();
      if (Date.now() - run.createdAt.getTime() > RUN_LIFETIME) throw new Error('Trakt run expired');
      if (!(await this.db.traktSyncRun.count({ where: { id: run.id, status: { in: BUSY_RUNS } } })))
        throw new Interrupted();
    };
    try {
      await assertActive();
      if (run.traktUserId !== run.connection.traktUserId || run.connection.needsReauth)
        throw new TraktAuthError('Die Trakt-Verbindung ist abgelaufen.');
      const context: Context = {
        run,
        settings: traktSettingsInput.parse(run.settings),
        client: await this.trakt.userClient(run.userId),
        progress: progressSchema.parse(run.progress),
        assertActive,
      };
      if (run.status === 'PREPARING') {
        // VIP can run out or start; every prepared run refreshes the tier for the badge.
        const me = await context.client.me().catch(() => null);
        if (me)
          await this.db.traktConnection.updateMany({
            where: { userId: run.userId, traktUserId: me.id },
            data: { tier: me.tier },
          });
        await this.prepare(context);
      } else await this.apply(context);
    } catch (error) {
      if (!(error instanceof Interrupted) && (await lock.owned())) {
        const auth = error instanceof TraktAuthError;
        const message = auth
          ? 'Die Trakt-Verbindung ist abgelaufen. Bitte verbinde dein Konto neu.'
          : 'Der Trakt-Abgleich wurde unterbrochen. Du kannst ihn fortsetzen oder eine neue Vorschau erstellen.';
        if (!auth) this.log.warn({ error: String(error) }, 'Trakt sync interrupted');
        await this.db.$transaction([
          this.db.traktSyncRun.updateMany({
            where: { id: runId, status: { in: BUSY_RUNS } },
            data: { status: 'FAILED', error: message },
          }),
          this.db.traktConnection.updateMany({
            where: { userId: run.userId, traktUserId: run.traktUserId },
            data: {
              lastSyncAt: new Date(),
              lastSyncStatus: 'FAILED',
              lastError: message,
              ...(auth ? { needsReauth: true } : {}),
            },
          }),
        ]);
      }
    } finally {
      await lock.release();
    }
  }

  /** Reads Trakt and Taleshelf and stores the plan; writes nothing to either side. */
  private async readStates(client: TraktUserClient, rules: ReturnType<typeof traktRules>) {
    const wanted = (field: Field) => direction(rules, field) !== 'OFF';
    return remoteStates({
      ratings: wanted('rating') ? await client.state('ratings') : [],
      watchlist: wanted('watchlist') ? await client.state('watchlist') : [],
      favorites: wanted('favorite') ? await client.state('favorites') : [],
    });
  }

  private async prepare(context: Context) {
    const { run, settings, client } = context;
    const rules = traktRules(settings);
    await this.db.traktSyncTask.deleteMany({ where: { runId: run.id } });
    const summary = emptySummary();
    const progress = progressSchema.parse({});
    const wanted = (field: Field) => direction(rules, field) !== 'OFF';
    if (fields.some(wanted)) {
      const remote = await this.readStates(client, rules);
      await context.assertActive();
      progress.unavailable = remote.unmatched;
      await this.prepareStates(context, remote.titles, summary, progress);
    }
    const history = historyDirection(settings);
    let historyData: Prisma.TraktSyncRunUpdateManyMutationInput = {};
    if (history !== 'OFF') {
      const readAt = new Date();
      const pull = pulls(history);
      const push = pushes(history);
      const viewings = await this.viewings(run.userId);
      const cursor = run.connection.historyCursor;
      const since = pull && cursor ? new Date(cursor.getTime() - DAY) : null;
      const unsent = push
        ? viewings.filter((viewing) => !viewing.known && exportable(viewing))
        : [];
      const earliest = unsent.length
        ? new Date(
            unsent.reduce((min, viewing) => Math.min(min, viewing.watchedAt.getTime()), Infinity) -
              DAY,
          )
        : null;
      // Read as far back as the import (since the cursor) and the unsent viewings need.
      const bounds = [since, earliest].filter((value): value is Date => !!value);
      const startAt =
        (pull && !since) || !bounds.length
          ? null
          : new Date(Math.min(...bounds.map((value) => value.getTime())));
      const remote = pull || unsent.length ? await client.history(startAt) : [];
      await context.assertActive();
      const plan = planHistory(remote, viewings, { pull, push, since });
      summary.historyIn = plan.imports.length;
      summary.historyOut = plan.exports.length;
      summary.historyInexact = plan.inexact;
      const upload = plan.imports.length
        ? gzipSync(Buffer.from(JSON.stringify({ history: plan.imports })))
        : null;
      if (upload && upload.length > MAX_UPLOAD)
        throw new Error('Trakt history too large for one transfer');
      historyData = {
        historyUpload: upload ? new Uint8Array(upload) : null,
        historyExport: plan.exports,
        historyPresent: plan.present,
        historyReadAt: pull ? readAt : null,
      };
    }
    const extras = extrasRules(settings);
    if (hasExtras(extras)) summary.extras = (await this.extras(context, extras, false)).summary;
    summary.unchanged += progress.upToDate;
    summary.skipped += progress.unavailable;
    await context.assertActive();
    await this.db.traktSyncRun.updateMany({
      where: { id: run.id, status: 'PREPARING' },
      data: {
        ...historyData,
        status: run.automatic ? 'RUNNING' : 'PREVIEW',
        summary: json(summary),
        progress: json(progress),
        error: null,
        preparedAt: new Date(),
      },
    });
  }
  private async prepareStates(
    context: Context,
    remote: Map<string, { type: 'MOVIE' | 'TV'; tmdb: string; state: AccountState }>,
    summary: TraktSyncSummary,
    progress: Progress,
  ) {
    const { run, settings } = context;
    const rules = traktRules(settings);
    const [snapshots, entries] = await Promise.all([
      this.db.traktSyncItem.findMany({
        where: { userId: run.userId },
        include: { media: { select: { references: { where: { provider: 'tmdb' } } } } },
      }),
      this.db.userMediaEntry.findMany({
        where: { userId: run.userId },
        include: { media: { select: { references: { where: { provider: 'tmdb' } } } } },
      }),
    ]);
    const byMedia = new Map(entries.map((row) => [row.mediaId, row]));
    const previous = new Map(
      snapshots.map((row) => [row.mediaId, snapshotSchema.safeParse(row.snapshot)]),
    );
    const items = new Map(remote);
    for (const item of [...snapshots, ...entries]) {
      const ref = item.media.references[0];
      if (ref && !items.has(ref.type + ':' + ref.externalId))
        items.set(ref.type + ':' + ref.externalId, {
          type: ref.type,
          tmdb: ref.externalId,
          state: emptyState(),
        });
    }
    const provider = this.tmdbProvider();
    let count = 0;
    for (const item of items.values()) {
      if (++count % 50 === 0) await context.assertActive();
      const reference = await this.db.externalReference.findUnique({
        where: {
          provider_type_externalId: { provider: 'tmdb', type: item.type, externalId: item.tmdb },
        },
        include: { media: { select: { id: true, title: true } } },
      });
      const entry = reference ? byMedia.get(reference.media.id) : undefined;
      const local: AccountState = {
        rating: entry?.rating ?? null,
        favorite: entry?.favorite ?? false,
        watchlist: entry?.status === 'PLANNING',
      };
      const parsed = reference ? previous.get(reference.media.id) : undefined;
      const baseline = parsed?.success ? parsed.data : null;
      // Nothing on either side and nothing to remember: not part of the sync.
      if (!fields.some((field) => has(local[field]) || has(item.state[field])) && !baseline)
        continue;
      if (baseline && upToDate(baseline, local, item.state, rules)) {
        progress.upToDate++;
        continue;
      }
      let media = reference?.media;
      if (!media) {
        try {
          media = await persistTitle(
            this.db,
            item.type,
            await provider.detail(item.type, item.tmdb),
            this.env.TMDB_LANGUAGE,
            this.env.TMDB_REGION,
          );
        } catch (error) {
          if (error instanceof TmdbError && error.status === 404) {
            progress.unavailable++;
            continue;
          }
          throw error;
        }
      }
      const merged = planAccountState(
        local,
        item.state,
        baseline,
        rules,
        !!entry?.status && entry.status !== 'PLANNING',
        traktScale,
      );
      const plan: Plan = {
        mediaId: media.id,
        entryId: entry?.id ?? null,
        entryAt: entry?.updatedAt.toISOString() ?? null,
        local,
        remote: item.state,
        ...merged,
        protectedStatus: !!entry?.status && entry.status !== 'PLANNING',
        previous: baseline,
        review: null,
        reason: null,
      };
      const changed = !sameState(local, plan.next);
      const outgoing = Object.keys(plan.push).length > 0;
      if (plan.conflicts.length) summary.conflicts++;
      else {
        if (changed && !entry) summary.imported++;
        else if (changed) summary.updated++;
        if (outgoing) summary.pushed++;
        if (removes(plan)) summary.removals++;
        if (!changed && !outgoing) summary.unchanged++;
      }
      if (!changed && !outgoing && !plan.conflicts.length) plan.reason = 'UNCHANGED';
      await this.db.traktSyncTask.create({
        data: {
          runId: run.id,
          type: item.type,
          externalId: item.tmdb,
          title: media.title,
          plan: json(plan),
          status: plan.conflicts.length ? 'CONFLICT' : 'PENDING',
        },
      });
    }
  }
  /** Taleshelf viewings with TMDB ids and episode numbers, and whether Trakt already knows them. */
  private async viewings(userId: string): Promise<LocalViewing[]> {
    const rows = await this.db.watchEvent.findMany({
      where: { userId },
      select: {
        id: true,
        watchedAt: true,
        datePrecision: true,
        backfill: true,
        media: {
          select: {
            type: true,
            references: { where: { provider: 'tmdb' }, select: { externalId: true } },
          },
        },
        episode: { select: { number: true, season: { select: { number: true } } } },
        traktExport: { select: { result: true } },
      },
    });
    return rows.flatMap((row) =>
      row.media.type === 'TV' && !row.episode
        ? []
        : [
            {
              id: row.id,
              type: row.media.type,
              tmdb: row.media.references[0]?.externalId ?? null,
              season: row.episode?.season.number ?? null,
              number: row.episode?.number ?? null,
              watchedAt: row.watchedAt,
              precision: row.datePrecision,
              backfill: row.backfill,
              known: !!row.traktExport,
            },
          ],
    );
  }

  /** Applies a prepared plan: Trakt writes first (idempotent), then Taleshelf, then history. */
  private async apply(context: Context) {
    const { run, progress } = context;
    const save = async () => {
      await this.db.traktSyncRun.update({
        where: { id: run.id },
        data: { progress: json(progress) },
      });
    };
    const remote = await this.checkedStates(context);
    if (!progress.state) {
      progress.stateStarted = true;
      await save();
      await this.pushStates(context, remote);
      progress.state = true;
      await save();
    }
    for (;;) {
      await context.assertActive();
      const tasks = await this.db.traktSyncTask.findMany({
        where: { runId: run.id, status: 'PENDING' },
        orderBy: { id: 'asc' },
        take: 100,
      });
      if (!tasks.length) break;
      for (const task of tasks) {
        try {
          await this.commit(context, task);
        } catch (error) {
          if (!(error instanceof StalePlan)) throw error;
          await this.db.traktSyncTask.update({
            where: { id: task.id },
            data: { status: 'SKIPPED', error: 'CHANGED_AFTER_PREVIEW' },
          });
        }
      }
    }
    const extras = extrasRules(context.settings);
    if (!progress.extras && hasExtras(extras)) {
      const result = await this.extras(context, extras, true);
      progress.extras = true;
      progress.extrasSummary = result.summary;
      progress.extrasNotes = result.notes;
      await save();
    }
    if (!progress.history) {
      await this.pushHistory(context);
      progress.history = true;
      await save();
    }
    if (run.historyUpload && !progress.transfer) {
      await context.assertActive();
      const options = {
        source: 'trakt' as const,
        ratingScale: '10' as const,
        defaultStatus: 'COMPLETED' as const,
        columns: {},
        visibility: 'PRIVATE' as const,
        mergePolicy: 'KEEP' as const,
        autoConfirm: true,
      };
      let transferId: string | null = null;
      try {
        if (
          await this.db.dataTransfer.count({
            where: { userId: run.userId, status: openTransfer, expiresAt: { gt: new Date() } },
          })
        )
          throw new ConflictException('open transfer');
        const upload = Buffer.from(run.historyUpload);
        transferId = (
          await createTransfer(
            this.db,
            run.userId,
            'IMPORT',
            'trakt-sync.json.gz',
            options,
            new Uint8Array(upload),
            createHash('sha256').update(upload).update(run.id).digest('hex'),
          )
        ).id;
        progress.transfer = 'CREATED';
      } catch (error) {
        if (!(error instanceof ConflictException)) throw error;
        // Another transfer is open: the plays come with the next sync (cursor stays).
        progress.transfer = 'DEFERRED';
      }
      await this.db.traktSyncRun.update({
        where: { id: run.id },
        data: { progress: json(progress), transferId, historyUpload: null },
      });
    }
    await this.finish(context);
  }
  /** Batch writes per data kind; refused kinds and unknown titles are remembered. */
  private async checkedStates(context: Context) {
    const { run, client, settings, progress } = context;
    const tasks = await this.db.traktSyncTask.findMany({
      where: { runId: run.id, status: 'PENDING' },
      select: { id: true, type: true, externalId: true, plan: true },
    });
    const current = new Map<string, AccountState>();
    if (!tasks.length) return current;
    const { titles } = await this.readStates(client, traktRules(settings));
    const stale: string[] = [];
    for (const task of tasks) {
      const plan = planSchema.parse(task.plan);
      const key = task.type + ':' + task.externalId;
      const actual = titles.get(key)?.state ?? emptyState();
      const matches = plan.tracked.every((field) => {
        const attempted =
          (progress.stateStarted || progress.state) &&
          field in plan.push &&
          !progress.refused.includes(field) &&
          !progress.unknown.includes(key);
        const desired = remoteValue(field, plan.push[field] ?? null);
        if (progress.state && attempted) return actual[field] === desired;
        return actual[field] === plan.remote[field] || (attempted && actual[field] === desired);
      });
      if (matches) current.set(task.id, actual);
      else stale.push(task.id);
    }
    await context.assertActive();
    if (stale.length)
      await this.db.traktSyncTask.updateMany({
        where: { runId: run.id, status: 'PENDING', id: { in: stale } },
        data: { status: 'SKIPPED', error: 'CHANGED_AFTER_PREVIEW' },
      });
    return current;
  }

  private async pushStates(context: Context, remote: Map<string, AccountState>) {
    const { run, client, progress } = context;
    const tasks = await this.db.traktSyncTask.findMany({
      where: { runId: run.id, status: 'PENDING' },
    });
    type Bucket = { movies: Json[]; shows: Json[] };
    const writes = new Map<string, { field: Field; bucket: Bucket }>();
    const add = (field: Field, remove: boolean, type: string, item: Json) => {
      const path = '/sync/' + kinds[field] + (remove ? '/remove' : '');
      const entry = writes.get(path) ?? { field, bucket: { movies: [], shows: [] } };
      entry.bucket[type === 'MOVIE' ? 'movies' : 'shows'].push(item);
      writes.set(path, entry);
    };
    for (const task of tasks) {
      const plan = planSchema.parse(task.plan);
      if (!Object.keys(plan.push).length) continue;
      const current = remote.get(task.id);
      if (!current) throw new Error('Trakt sync task was not verified');
      if (!(await this.localUnchanged(run.userId, plan))) {
        await this.db.traktSyncTask.update({
          where: { id: task.id },
          data: { status: 'SKIPPED', error: 'CHANGED_AFTER_PREVIEW' },
        });
        continue;
      }
      const ids = { ids: { tmdb: Number(task.externalId) } };
      if (
        'rating' in plan.push &&
        current.rating !== remoteValue('rating', plan.push.rating ?? null)
      )
        add(
          'rating',
          plan.push.rating === null,
          task.type,
          plan.push.rating === null ? ids : { ...ids, rating: traktScale(plan.push.rating!) },
        );
      if ('watchlist' in plan.push && current.watchlist !== plan.push.watchlist)
        add('watchlist', !plan.push.watchlist, task.type, ids);
      if ('favorite' in plan.push && current.favorite !== plan.push.favorite)
        add('favorite', !plan.push.favorite, task.type, ids);
    }
    for (const [path, { field, bucket }] of writes) {
      const all = [
        ...bucket.movies.map((item) => ['movies', item] as const),
        ...bucket.shows.map((item) => ['shows', item] as const),
      ];
      for (let start = 0; start < all.length; start += WRITE_BATCH) {
        await context.assertActive();
        const chunk = all.slice(start, start + WRITE_BATCH);
        const body = {
          movies: chunk.filter(([kind]) => kind === 'movies').map(([, item]) => item),
          shows: chunk.filter(([kind]) => kind === 'shows').map(([, item]) => item),
        };
        try {
          const missing = notFound(await client.write(path, body));
          progress.unknown.push(
            ...[...missing.movies].map((id) => 'MOVIE:' + id),
            ...[...missing.shows].map((id) => 'TV:' + id),
          );
        } catch (error) {
          if (!(error instanceof TraktLimitError)) throw error;
          if (!progress.refused.includes(field)) progress.refused.push(field);
          progress.limit = error.message;
          break;
        }
      }
    }
  }
  private async localUnchanged(userId: string, plan: Plan) {
    const row = await this.db.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId, mediaId: plan.mediaId } },
    });
    return (
      (row?.id ?? null) === plan.entryId &&
      (row?.updatedAt.toISOString() ?? null) === plan.entryAt &&
      sameState(localState(row), plan.local)
    );
  }
  /** Taleshelf side of one title plus its new baseline, in one transaction with a CAS check. */
  private async commit(context: Context, task: Task) {
    const { run, settings, progress } = context;
    const plan = planSchema.parse(task.plan);
    const rules = traktRules(settings);
    const unknown = progress.unknown.includes(task.type + ':' + task.externalId);
    const written = (field: Field) =>
      field in plan.push && !unknown && !progress.refused.includes(field);
    const changed = !sameState(plan.local, plan.next);
    await this.db.$transaction(async (tx) => {
      const current = await tx.userMediaEntry.findUnique({
        where: { userId_mediaId: { userId: run.userId, mediaId: plan.mediaId } },
      });
      if (
        (current?.id ?? null) !== plan.entryId ||
        (current?.updatedAt.toISOString() ?? null) !== plan.entryAt ||
        !sameState(localState(current), plan.local)
      )
        throw new StalePlan();
      if (changed) {
        let status = current?.status ?? null;
        if (!status || status === 'PLANNING') {
          if (plan.next.watchlist) status = 'PLANNING';
          else if (status === 'PLANNING') {
            // Off the watchlist after watching (Trakt removes watched titles): keep it tracked.
            const watched = await tx.watchEvent.count({
              where: { userId: run.userId, mediaId: plan.mediaId },
            });
            status = watched ? (task.type === 'MOVIE' ? 'COMPLETED' : 'WATCHING') : null;
          }
        }
        const applied = await writeSyncedMediaEntry(
          tx,
          { userId: run.userId, mediaId: plan.mediaId },
          current,
          { rating: plan.next.rating, favorite: plan.next.favorite, status },
          plan.next.rating !== null || plan.next.favorite || plan.next.watchlist,
        );
        if (!applied) throw new StalePlan();
      }
      const snapshot: Snapshot = plan.previous
        ? structuredClone(plan.previous)
        : { local: emptyState(), remote: emptyState(), tracked: [] };
      const tracked: Field[] = [];
      for (const field of plan.tracked) {
        // A write Trakt refused or could not place keeps the old baseline for that field.
        if (field in plan.push && !written(field)) continue;
        tracked.push(field);
        Object.assign(snapshot.local, { [field]: plan.next[field] });
        Object.assign(snapshot.remote, {
          [field]: written(field)
            ? remoteValue(field, plan.push[field] ?? null)
            : plan.remote[field],
        });
        const mode = direction(rules, field);
        if (mode !== 'OFF') snapshot.directions = { ...snapshot.directions, [field]: mode };
      }
      snapshot.tracked = [...new Set([...(snapshot.tracked ?? []), ...tracked])];
      await tx.traktSyncItem.upsert({
        where: { userId_mediaId: { userId: run.userId, mediaId: plan.mediaId } },
        create: { userId: run.userId, mediaId: plan.mediaId, snapshot: json(snapshot) },
        update: { snapshot: json(snapshot) },
      });
      const failed = Object.keys(plan.push).some((field) => !written(field as Field));
      await tx.traktSyncTask.update({
        where: { id: task.id },
        data: {
          status: 'APPLIED',
          error: failed ? (unknown ? 'NOT_FOUND' : 'TRAKT_LIMIT') : plan.reason,
        },
      });
    });
  }
  /** Sends unsent Taleshelf viewings once; remembers sent, present and unknown ones. */
  private async pushHistory(context: Context) {
    const { run, client } = context;
    const toSend = new Set(run.historyExport);
    const planned = new Set([...run.historyExport, ...run.historyPresent]);
    if (!planned.size) return;
    const viewings = await this.viewings(run.userId);
    const candidates = viewings.filter(
      (viewing) => planned.has(viewing.id) && !viewing.known && exportable(viewing),
    );
    if (!candidates.length) return;
    const since = new Date(
      candidates.reduce(
        (earliest, item) => Math.min(earliest, item.watchedAt.getTime()),
        Infinity,
      ) - DAY,
    );
    // A previous POST can have succeeded even if its response or the local receipt was lost.
    const observed = await client.history(since);
    await context.assertActive();
    const checked = planHistory(
      observed,
      viewings.map((viewing) => (planned.has(viewing.id) ? viewing : { ...viewing, known: true })),
      { pull: false, push: true, since: null },
    );
    if (checked.present.length) {
      await this.db.traktHistoryExport.createMany({
        data: checked.present.map((id) => ({
          watchEventId: id,
          userId: run.userId,
          result: 'PRESENT',
        })),
        skipDuplicates: true,
      });
    }
    const wanted = new Set(checked.exports);
    const pending = candidates.filter(
      (viewing) => wanted.has(viewing.id) && toSend.has(viewing.id),
    );
    for (let start = 0; start < pending.length; start += WRITE_BATCH) {
      await context.assertActive();
      const chunk = pending.slice(start, start + WRITE_BATCH);
      const missing = notFound(await client.write('/sync/history', historyBody(chunk)));
      await this.db.traktHistoryExport.createMany({
        data: chunk.map((viewing) => ({
          watchEventId: viewing.id,
          userId: run.userId,
          result: (viewing.type === 'MOVIE' ? missing.movies : missing.shows).has(viewing.tmdb!)
            ? 'NOT_FOUND'
            : 'PUSHED',
        })),
        skipDuplicates: true,
      });
    }
  }
  /** Own lists and episode ratings: counted for the preview, written when `apply` is set. */
  private extras(context: Context, rules: ExtrasRules, apply: boolean) {
    const provider = this.tmdbProvider();
    return syncExtras({
      db: this.db,
      userId: context.run.userId,
      rules,
      adapter: traktExtras(context.client),
      apply,
      active: context.assertActive,
      media: async (type, tmdb) => {
        const reference = await this.db.externalReference.findUnique({
          where: { provider_type_externalId: { provider: 'tmdb', type, externalId: tmdb } },
          select: { mediaId: true },
        });
        if (reference) return reference.mediaId;
        try {
          const media = await persistTitle(
            this.db,
            type,
            await provider.detail(type, tmdb),
            this.env.TMDB_LANGUAGE,
            this.env.TMDB_REGION,
          );
          return media.id;
        } catch (error) {
          if (error instanceof TmdbError && error.status === 404) return null;
          throw error;
        }
      },
    });
  }
  private tmdbProvider() {
    const gate = tmdbGate(this.redis, {
      bulk: true,
      perSecond: this.env.TMDB_REQUESTS_PER_SECOND,
      concurrent: this.env.TMDB_MAX_CONCURRENT,
      maxWait: 15000,
    });
    return new TmdbProvider(
      this.env.TMDB_ACCESS_TOKEN,
      this.env.TMDB_LANGUAGE,
      this.env.TMDB_REGION,
      gate,
    );
  }

  private async finish(context: Context) {
    const { run, progress } = context;
    const prepared = traktSyncSummarySchema.parse(run.summary);
    const tasks = await this.db.traktSyncTask.findMany({
      where: { runId: run.id },
      select: { status: true, plan: true, error: true },
    });
    const summary: TraktSyncSummary = {
      ...emptySummary(),
      unchanged: progress.upToDate,
      skipped: progress.unavailable,
      historyIn: progress.transfer === 'DEFERRED' ? 0 : prepared.historyIn,
      historyOut: prepared.historyOut,
      historyInexact: prepared.historyInexact,
    };
    for (const task of tasks) {
      const plan = planSchema.parse(task.plan);
      if (task.status === 'CONFLICT') {
        summary.conflicts++;
        continue;
      }
      if (task.status !== 'APPLIED' || task.error === 'NOT_FOUND' || task.error === 'TRAKT_LIMIT') {
        summary.skipped++;
        if (task.status !== 'APPLIED') continue;
      }
      const changed = !sameState(plan.local, plan.next);
      if (changed && !plan.entryId) summary.imported++;
      else if (changed) summary.updated++;
      if (Object.keys(plan.push).length) summary.pushed++;
      if (removes(plan)) summary.removals++;
      if (!changed && !Object.keys(plan.push).length) summary.unchanged++;
    }
    if (progress.extrasSummary) summary.extras = progress.extrasSummary;
    const extrasConflicts = progress.extrasSummary
      ? progress.extrasSummary.episodeRatingConflicts + progress.extrasSummary.listConflicts
      : 0;
    const notes = [
      progress.limit,
      ...progress.extrasNotes,
      progress.transfer === 'DEFERRED'
        ? 'Die Sichtungen von Trakt kommen beim nächsten Abgleich, weil gerade eine andere Übertragung offen ist.'
        : null,
    ].filter(Boolean) as string[];
    const partial =
      summary.conflicts > 0 || summary.skipped > 0 || extrasConflicts > 0 || notes.length > 0;
    const error = notes.join(' ') || null;
    // The cursor moves only when the plays read in this run are on their way into Taleshelf.
    const cursor =
      run.historyReadAt && progress.transfer !== 'DEFERRED' ? run.historyReadAt : undefined;
    await this.db.$transaction(async (tx) => {
      const completed = await tx.traktSyncRun.updateMany({
        where: { id: run.id, status: 'RUNNING' },
        data: {
          status: partial ? 'PARTIAL' : 'COMPLETED',
          summary: json(summary),
          error,
        },
      });
      if (completed.count)
        await tx.traktConnection.update({
          where: { userId: run.userId },
          data: {
            lastSyncAt: new Date(),
            lastCompletedAt: new Date(),
            lastSyncStatus: partial ? 'PARTIAL' : 'OK',
            lastSyncSummary: json(summary),
            lastError: error,
            ...(cursor ? { historyCursor: cursor } : {}),
          },
        });
    });
  }
}

/** Lists and episode ratings: own switches and directions, the connection's merge rules. */
export function extrasRules(settings: TraktSettings): ExtrasRules {
  // Runs prepared before 0.24 carry the former "fill missing episode ratings" switch.
  const current = currentSyncSettings(settings);
  return {
    episodeRatings: effectiveDirection(
      settings.mode,
      current.syncEpisodeRatings,
      current.episodeRatingsDirection,
    ),
    lists: effectiveDirection(settings.mode, settings.syncLists, settings.listsDirection),
    initial:
      settings.initialPolicy === 'TRAKT'
        ? 'REMOTE'
        : settings.initialPolicy === 'TALESHELF'
          ? 'TALESHELF'
          : 'MERGE',
    conflict:
      settings.conflictPolicy === 'TRAKT'
        ? 'REMOTE'
        : settings.conflictPolicy === 'TALESHELF'
          ? 'TALESHELF'
          : 'SKIP',
    removals: settings.syncRemovals,
  };
}

const ruleKey = (settings: TraktSettings) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(settings).filter(([key]) => key !== 'schedule' && key !== 'intervalHours'),
    ),
  );
const localState = (
  row: { rating: number | null; favorite: boolean; status: string | null } | null,
): AccountState => ({
  rating: row?.rating ?? null,
  favorite: row?.favorite ?? false,
  watchlist: row?.status === 'PLANNING',
});
const removes = (plan: Plan) =>
  fields.some(
    (field) =>
      (has(plan.local[field]) && !has(plan.next[field])) ||
      (field in plan.push && !has(plan.push[field] ?? null)),
  );
function nextRemote(plan: Plan): AccountState {
  return {
    ...plan.remote,
    ...plan.push,
    rating:
      'rating' in plan.push
        ? (remoteValue('rating', plan.push.rating ?? null) as number | null)
        : plan.remote.rating,
  };
}
/** Both sides still match the last sync for every tracked field under the same rules. */
function upToDate(
  baseline: Snapshot,
  local: AccountState,
  remote: AccountState,
  rules: ReturnType<typeof traktRules>,
) {
  return fields.every((field) => {
    const mode = direction(rules, field);
    if (mode === 'OFF') return true;
    if (!baseline.tracked?.includes(field) || baseline.directions?.[field] !== mode) return false;
    const same = (a: unknown, b: unknown) =>
      field === 'rating'
        ? traktScale(a as number | null) === traktScale(b as number | null)
        : a === b;
    return (
      same(local[field], baseline.local[field]) &&
      same(remote[field], baseline.remote[field]) &&
      same(local[field], remote[field])
    );
  });
}
