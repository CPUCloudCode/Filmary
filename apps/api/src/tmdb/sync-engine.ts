import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';
import { acquireLease } from '../sync/redis-lease.js';
import { z } from 'zod';
import {
  currentSyncSettings,
  syncExtrasSummarySchema,
  tmdbSettingsInput,
  tmdbSyncSummarySchema,
  type TmdbRunInfo,
  type TmdbSettings,
  type TmdbSyncSummary,
} from '@taleshelf/contracts';
import {
  persistTitle,
  TmdbAccountClient,
  TmdbError,
  TmdbListClient,
  TmdbProvider,
  tmdbGate,
} from '@taleshelf/metadata';
import { decrypt } from '../auth/auth.service.js';
import {
  CACHE,
  DB,
  ENV,
  LOG,
  type PrismaClient,
  type Environment,
  type Logger,
} from '../platform.js';
import { applyTask, StalePlan } from './apply.js';
import { prepareRun } from './prepare.js';
import { planSchema } from './plan.js';
import { fields, remoteRating, sameState } from './merge.js';
import {
  effectiveDirection,
  hasExtras,
  syncExtras,
  type ExtrasAdapter,
  type ExtrasRules,
} from '../sync/extras.js';
import { tmdbExtras } from './tmdb-extras.js';
import { countByField, countByType, emptySummary, type SyncContext } from './sync-context.js';

class Interrupted extends Error {}
export const ACTIVE_RUNS = ['PREPARING', 'PREVIEW', 'RUNNING'];
export const BUSY_RUNS = ['PREPARING', 'RUNNING'];
export const previewLifetime = 60 * 60000;
const extrasResult = z.object({
  summary: syncExtrasSummarySchema,
  notes: z.array(z.string()).default([]),
});

/** Lists (only with the v4 approval) and episode ratings with the connection's merge rules. */
export function tmdbExtrasRules(settings: TmdbSettings, listAccess: boolean): ExtrasRules {
  // Runs prepared before 0.24 carry the former "fill missing episode ratings" switch.
  const current = currentSyncSettings(settings);
  return {
    episodeRatings: effectiveDirection(
      settings.mode,
      current.syncEpisodeRatings,
      current.episodeRatingsDirection,
    ),
    lists: effectiveDirection(
      settings.mode,
      settings.syncLists && listAccess,
      settings.listsDirection,
    ),
    initial:
      settings.initialPolicy === 'TMDB'
        ? 'REMOTE'
        : settings.initialPolicy === 'TALESHELF'
          ? 'TALESHELF'
          : 'MERGE',
    conflict:
      settings.conflictPolicy === 'TMDB'
        ? 'REMOTE'
        : settings.conflictPolicy === 'TALESHELF'
          ? 'TALESHELF'
          : 'SKIP',
    removals: settings.syncRemovals,
  };
}

@Injectable()
export class TmdbSyncEngine implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private pumping = false;
  private stopping = false;
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Environment,
    @Inject(LOG) private readonly log: Logger,
  ) {}
  onModuleInit() {
    if (!this.env.TMDB_ACCESS_TOKEN) return;
    this.timer = setInterval(() => void this.pump(), 3000);
    this.timer.unref();
    void this.pump();
  }
  onModuleDestroy() {
    this.stopping = true;
    clearInterval(this.timer);
  }
  async pump() {
    if (this.pumping || this.stopping) return;
    this.pumping = true;
    try {
      const runs = await this.db.tmdbSyncRun.findMany({
        where: { status: { in: BUSY_RUNS } },
        orderBy: { updatedAt: 'asc' },
        take: 2,
        select: { id: true },
      });
      await Promise.allSettled(runs.map((run) => this.process(run.id)));
    } catch {
      this.log.warn('TMDB sync processor deferred');
    } finally {
      this.pumping = false;
    }
  }
  async info(userId: string): Promise<TmdbRunInfo | null> {
    const run = await this.db.tmdbSyncRun.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    if (!run) return null;
    const [counts, conflicts, changes] = await Promise.all([
      this.db.tmdbSyncTask.groupBy({ by: ['status'], where: { runId: run.id }, _count: true }),
      this.db.tmdbSyncTask.findMany({
        where: { runId: run.id, status: { in: ['CONFLICT', 'FAILED', 'SKIPPED'] } },
        orderBy: { id: 'asc' },
        take: 6,
      }),
      this.db.tmdbSyncTask.findMany({
        where: {
          runId: run.id,
          status: { notIn: ['CONFLICT', 'FAILED', 'SKIPPED'] },
          NOT: { plan: { path: ['reason'], equals: 'UNCHANGED' } },
        },
        orderBy: [{ status: 'asc' }, { id: 'asc' }],
        take: 6,
      }),
    ]);
    const summary = tmdbSyncSummarySchema.safeParse(run.summary);
    return {
      id: run.id,
      status: run.status as TmdbRunInfo['status'],
      createdAt: run.createdAt.toISOString(),
      updatedAt: run.updatedAt.toISOString(),
      total: counts.reduce((sum, row) => sum + row._count, 0),
      processed: counts
        .filter((row) => row.status !== 'PENDING')
        .reduce((sum, row) => sum + row._count, 0),
      failed: counts.find((row) => row.status === 'FAILED')?._count ?? 0,
      error: run.error,
      summary: summary.success ? summary.data : emptySummary(),
      samples: [...conflicts, ...changes].flatMap((row) => {
        const parsed = planSchema.safeParse(row.plan);
        if (!parsed.success) return [];
        const plan = parsed.data;
        return [
          {
            title: row.title,
            type: row.type,
            status: row.status,
            fields: [
              ...fields.filter((key) => plan.local[key] !== plan.next[key] || key in plan.push),
              ...(plan.review ? ['review'] : []),
            ],
            conflicts: plan.conflicts,
            local: plan.local,
            remote: plan.remote,
            nextLocal: plan.next,
            nextRemote: {
              ...plan.remote,
              ...plan.push,
              rating:
                'rating' in plan.push ? remoteRating(plan.push.rating ?? null) : plan.remote.rating,
            },
            reason: row.error ?? plan.reason,
          },
        ];
      }),
    };
  }
  async process(runId: string) {
    const run = await this.db.tmdbSyncRun.findUnique({
      where: { id: runId },
      include: { connection: true },
    });
    if (!run || !BUSY_RUNS.includes(run.status)) return;
    const lock = await acquireLease(this.redis, 'tmdb:sync:' + run.userId);
    if (!lock) return;
    const lease = async () => {
      if (this.stopping || !(await lock.owned())) throw new Interrupted();
    };
    const assertActive = async (repair = false) => {
      await lease();
      if (!repair && Date.now() - run.createdAt.getTime() > 24 * 60 * 60000)
        throw new Error('TMDB run expired');
      if (
        !repair &&
        !(await this.db.tmdbSyncRun.count({ where: { id: run.id, status: { in: BUSY_RUNS } } }))
      )
        throw new Interrupted();
    };
    const gate = tmdbGate(this.redis, {
      bulk: true,
      perSecond: this.env.TMDB_REQUESTS_PER_SECOND,
      concurrent: this.env.TMDB_MAX_CONCURRENT,
      maxWait: 15000,
    });
    const guardedGate = {
      beforeRequest: async () => {
        await lease();
        return gate.beforeRequest();
      },
      cooldown: gate.cooldown,
    };
    const client = new TmdbAccountClient(this.env.TMDB_ACCESS_TOKEN, guardedGate);
    try {
      await assertActive();
      if (run.tmdbUserId !== run.connection.tmdbUserId || run.connection.needsReauth)
        throw new TmdbError(401);
      if (Date.now() - run.createdAt.getTime() > 24 * 60 * 60000)
        throw new Error('TMDB run expired');
      const settings = tmdbSettingsInput.parse(run.settings);
      let session: string;
      try {
        session = decrypt(run.connection.sessionToken, this.env.SESSION_ENCRYPTION_KEY);
      } catch {
        throw new TmdbError(401);
      }
      const me = await client.me(session);
      if (me.id !== run.tmdbUserId) throw new TmdbError(401);
      await assertActive();
      await this.db.tmdbConnection.updateMany({
        where: { userId: run.userId, tmdbUserId: me.id },
        data: { username: me.username },
      });
      const context: SyncContext = {
        db: this.db,
        client,
        provider: new TmdbProvider(
          this.env.TMDB_ACCESS_TOKEN,
          this.env.TMDB_LANGUAGE,
          this.env.TMDB_REGION,
          guardedGate,
        ),
        session,
        username: me.username,
        settings,
        run,
        language: this.env.TMDB_LANGUAGE,
        region: this.env.TMDB_REGION,
        assertActive,
      };
      let listToken: string | null = null;
      if (run.connection.listToken && run.connection.listAccountId)
        try {
          listToken = decrypt(run.connection.listToken, this.env.SESSION_ENCRYPTION_KEY);
        } catch {
          listToken = null;
        }
      const extrasRules = tmdbExtrasRules(settings, !!listToken);
      const adapter = tmdbExtras({
        client,
        accountId: me.id,
        session,
        lists:
          listToken && run.connection.listAccountId
            ? {
                client: new TmdbListClient(this.env.TMDB_ACCESS_TOKEN, guardedGate),
                token: listToken,
                account: run.connection.listAccountId,
                language: this.env.TMDB_LANGUAGE.slice(0, 2),
              }
            : null,
        active: assertActive,
      });
      if (run.status === 'PREPARING') {
        const extras = hasExtras(extrasRules)
          ? (await this.extras(context, extrasRules, adapter, false)).summary
          : undefined;
        await prepareRun(context, me.username, extras);
      } else {
        const tasks = await this.db.tmdbSyncTask.findMany({
          where: { runId, status: 'PENDING' },
          orderBy: { id: 'asc' },
          take: 100,
        });
        const deadline = Date.now() + 30000;
        for (const task of tasks) {
          if (Date.now() > deadline) break;
          await assertActive();
          await this.db.tmdbSyncTask.update({
            where: { id: task.id },
            data: { attempts: { increment: 1 } },
          });
          try {
            await applyTask(context, task);
          } catch (error) {
            if (
              error instanceof Interrupted ||
              (error instanceof TmdbError && [401, 403].includes(error.status))
            )
              throw error;
            const stale =
              error instanceof StalePlan ||
              (error && typeof error === 'object' && 'code' in error && error.code === 'P2002');
            await this.db.tmdbSyncTask.update({
              where: { id: task.id },
              data: {
                status: stale ? 'SKIPPED' : task.attempts >= 2 ? 'FAILED' : 'PENDING',
                error: stale
                  ? error instanceof StalePlan
                    ? error.reason
                    : 'CHANGED_AFTER_PREVIEW'
                  : 'RETRY_REQUIRED',
              },
            });
          }
        }
        if (!(await this.db.tmdbSyncTask.count({ where: { runId, status: 'PENDING' } }))) {
          if (hasExtras(extrasRules) && run.extras === null) {
            const result = await this.extras(context, extrasRules, adapter, true);
            await this.db.tmdbSyncRun.updateMany({
              where: { id: runId, status: 'RUNNING' },
              data: { extras: { summary: result.summary, notes: result.notes } },
            });
          }
          await this.finish(runId, run.userId);
        } else
          await this.db.tmdbSyncRun.updateMany({
            where: { id: runId, status: 'RUNNING' },
            data: { updatedAt: new Date() },
          });
      }
    } catch (error) {
      if (!(error instanceof Interrupted) && (await lock.owned())) {
        const auth = error instanceof TmdbError && [401, 403].includes(error.status);
        const message = auth
          ? 'Die TMDB-Verbindung ist abgelaufen. Bitte erneut verbinden.'
          : 'Der TMDB-Abgleich wurde unterbrochen. Du kannst ihn fortsetzen oder eine neue Vorschau erstellen.';
        await this.db.$transaction([
          this.db.tmdbSyncRun.updateMany({
            where: { id: runId, status: { in: BUSY_RUNS } },
            data: { status: 'FAILED', error: message },
          }),
          this.db.tmdbConnection.updateMany({
            where: { userId: run.userId, tmdbUserId: run.tmdbUserId },
            data: {
              lastSyncAt: new Date(),
              lastSyncStatus: 'FAILED',
              lastError: message,
              ...(auth ? { needsReauth: true } : {}),
            },
          }),
        ]);
        this.log.warn('TMDB sync interrupted; durable progress retained');
      }
    } finally {
      await lock.release();
    }
  }
  /** Own lists and episode ratings: counted for the preview, written when `apply` is set. */
  private extras(context: SyncContext, rules: ExtrasRules, adapter: ExtrasAdapter, apply: boolean) {
    return syncExtras({
      db: this.db,
      userId: context.run.userId,
      rules,
      adapter,
      apply,
      active: () => context.assertActive(),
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
            await context.provider.detail(type, tmdb),
            context.language,
            context.region,
          );
          return media.id;
        } catch (error) {
          if (error instanceof TmdbError && error.status === 404) return null;
          throw error;
        }
      },
    });
  }
  private async finish(runId: string, userId: string) {
    const tasks = await this.db.tmdbSyncTask.findMany({
      where: { runId },
      select: { status: true, plan: true, error: true, type: true },
    });
    const summary: TmdbSyncSummary = emptySummary();
    const run = await this.db.tmdbSyncRun.findUniqueOrThrow({ where: { id: runId } });
    summary.skipped = run.unavailableCount;
    // The account totals were read for the preview; the result keeps them.
    const prepared = tmdbSyncSummarySchema.safeParse(run.summary);
    if (prepared.success && prepared.data.remote) summary.remote = prepared.data.remote;
    for (const task of tasks) {
      const plan = planSchema.parse(task.plan);
      if (task.status === 'CONFLICT') {
        summary.conflicts++;
        continue;
      }
      if (task.status !== 'APPLIED') {
        summary.skipped++;
        continue;
      }
      if (!sameState(plan.local, plan.next)) {
        countByType(summary, task.type, plan.entryId ? 'updated' : 'imported');
      }
      if (Object.keys(plan.push).length) countByType(summary, task.type, 'pushed');
      countByField(summary, plan);
      if (plan.review) summary.reviews++;
      if (task.error && task.error !== 'UNCHANGED') summary.skipped++;
      if (
        fields.some(
          (key) =>
            (plan.local[key] !== null &&
              plan.local[key] !== false &&
              (plan.next[key] === null || plan.next[key] === false)) ||
            (key in plan.push && (plan.push[key] === null || plan.push[key] === false)),
        )
      )
        summary.removals++;
      if (sameState(plan.local, plan.next) && !Object.keys(plan.push).length && !plan.review)
        summary.unchanged++;
    }
    const extras = extrasResult.safeParse(run.extras);
    if (extras.success) summary.extras = extras.data.summary;
    const notes = extras.success ? extras.data.notes : [];
    const extrasConflicts = extras.success
      ? extras.data.summary.episodeRatingConflicts + extras.data.summary.listConflicts
      : 0;
    const failed = tasks.some((task) => task.status === 'FAILED');
    const partial =
      failed ||
      summary.conflicts > 0 ||
      summary.skipped > 0 ||
      extrasConflicts > 0 ||
      notes.length > 0;
    const message =
      [failed ? 'Einige Titel benötigen einen erneuten Versuch.' : null, ...notes]
        .filter(Boolean)
        .join(' ') || null;
    const status = partial ? 'PARTIAL' : 'COMPLETED';
    await this.db.$transaction(async (tx) => {
      const completed = await tx.tmdbSyncRun.updateMany({
        where: { id: runId, status: 'RUNNING' },
        data: {
          status,
          summary: { ...summary },
          error: message,
        },
      });
      if (completed.count)
        await tx.tmdbConnection.update({
          where: { userId },
          data: {
            lastSyncAt: new Date(),
            lastCompletedAt: new Date(),
            lastSyncStatus: partial ? 'PARTIAL' : 'OK',
            lastSyncSummary: { ...summary },
            lastError: message,
          },
        });
    });
  }
}
