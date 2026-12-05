import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Redis } from 'ioredis';
import {
  tmdbSettingsInput,
  tmdbSyncSummarySchema,
  type TmdbRunInfo,
  type TmdbSyncSummary,
} from '@filmary/contracts';
import { TmdbAccountClient, TmdbError, TmdbProvider, tmdbGate } from '@filmary/metadata';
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
import { emptySummary, type SyncContext } from './sync-context.js';

class Interrupted extends Error {}
export const ACTIVE_RUNS = ['PREPARING', 'PREVIEW', 'RUNNING'];
export const BUSY_RUNS = ['PREPARING', 'RUNNING'];
export const previewLifetime = 60 * 60000;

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
    const key = 'tmdb:sync:' + run.userId;
    const token = randomBytes(24).toString('hex');
    if ((await this.redis.set(key, token, 'EX', 60, 'NX')) !== 'OK') return;
    let lost = false;
    const heartbeat = setInterval(() => {
      void this.redis
        .eval(
          "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('EXPIRE',KEYS[1],60) end return 0",
          1,
          key,
          token,
        )
        .then((value) => {
          if (Number(value) !== 1) lost = true;
        })
        .catch(() => {
          lost = true;
        });
    }, 10000);
    heartbeat.unref();
    const lease = async () => {
      if (lost || this.stopping || (await this.redis.get(key)) !== token) throw new Interrupted();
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
      if (run.status === 'PREPARING') await prepareRun(context, me.username);
      else {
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
        if (!(await this.db.tmdbSyncTask.count({ where: { runId, status: 'PENDING' } })))
          await this.finish(runId, run.userId);
        else
          await this.db.tmdbSyncRun.updateMany({
            where: { id: runId, status: 'RUNNING' },
            data: { updatedAt: new Date() },
          });
      }
    } catch (error) {
      if (
        !(error instanceof Interrupted) &&
        !lost &&
        (await this.redis.get(key).catch(() => null)) === token
      ) {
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
      clearInterval(heartbeat);
      await this.redis
        .eval(
          "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
          1,
          key,
          token,
        )
        .catch(() => undefined);
    }
  }
  private async finish(runId: string, userId: string) {
    const tasks = await this.db.tmdbSyncTask.findMany({
      where: { runId },
      select: { status: true, plan: true, error: true },
    });
    const summary: TmdbSyncSummary = emptySummary();
    const run = await this.db.tmdbSyncRun.findUniqueOrThrow({ where: { id: runId } });
    summary.skipped = run.unavailableCount;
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
        if (!plan.entryId) summary.imported++;
        else summary.updated++;
      }
      if (Object.keys(plan.push).length) summary.pushed++;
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
    const failed = tasks.some((task) => task.status === 'FAILED');
    const partial = failed || summary.conflicts > 0 || summary.skipped > 0;
    const status = partial ? 'PARTIAL' : 'COMPLETED';
    await this.db.$transaction(async (tx) => {
      const completed = await tx.tmdbSyncRun.updateMany({
        where: { id: runId, status: 'RUNNING' },
        data: {
          status,
          summary: { ...summary },
          error: failed ? 'Einige Titel benötigen einen erneuten Versuch.' : null,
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
            lastError: failed ? 'Einige Titel benötigen einen erneuten Versuch.' : null,
          },
        });
    });
  }
}
