import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import type { LibraryStats, Visibility } from '@filmary/contracts';
import { localDay } from '../tracking/progress.js';
import { DB, ENV, LOG, type Environment, type Logger, type PrismaClient } from '../platform.js';
import type { LibraryService } from './library.module.js';

const QUEUE = 'filmary-user-stats';
/** `LibraryService` under its own token: avoids a runtime import cycle with library.module. */
export const STATS_SOURCE = Symbol('STATS_SOURCE');
/** Changes within this window are refreshed together. */
const DEBOUNCE_MS = 5000;
type Options = { publicOnly?: boolean; type?: 'MOVIE' | 'TV'; audience?: Visibility[] };
type Source = Awaited<ReturnType<LibraryService['statsSource']>>;

/** Snapshot key: who looks (owner or which audience), which media type, which language. */
/** Bumped when `LibraryStats` gains fields, so older snapshots are rebuilt instead of served. */
const FORMAT = 'v2';
export function statsVariant(language: string, { publicOnly, type, audience }: Options) {
  const scope = publicOnly ? [...(audience ?? ['PUBLIC'])].sort().join('+') : 'self';
  return [FORMAT, scope, type ?? 'ALL', language].join('|');
}

/**
 * Precomputed personal statistics. Reads serve one `UserStatsSnapshot` row while it matches the
 * user's `UserStatsVersion` (bumped by database triggers on entries and viewings), the local
 * calendar day and the time zone; otherwise the statistics are computed once and stored.
 * After changes a debounced background job (in the API process: the worker has no access to
 * personal tables by design) precomputes the owner's own views, so the next visit is a single read.
 */
@Injectable()
export class StatsCache implements OnModuleInit, OnModuleDestroy {
  private connection: Redis | null = null;
  private queue: Queue<{ userId: string }> | null = null;
  private worker: Worker<{ userId: string }> | null = null;
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(ENV) private readonly env: Environment,
    @Inject(LOG) private readonly log: Logger,
    @Inject(STATS_SOURCE) private readonly library: LibraryService,
  ) {}

  onModuleInit() {
    this.connection = new Redis(this.env.REDIS_URL, {
      maxRetriesPerRequest: null,
      connectTimeout: 5000,
    });
    this.queue = new Queue(QUEUE, { connection: this.connection });
    this.worker = new Worker(QUEUE, (job) => this.precompute(job.data.userId), {
      connection: this.connection.duplicate(),
      concurrency: 2,
    });
    this.worker.on('failed', (_job, error) =>
      this.log.warn({ errorType: error.name }, 'Statistics precomputation failed'),
    );
    this.worker.on('error', () => this.log.warn('Statistics queue unavailable'));
    this.connection.on('error', () => this.log.warn('Statistics Redis unavailable'));
  }
  async onModuleDestroy() {
    await this.worker?.close();
    await this.queue?.close();
    await this.connection?.quit().catch(() => undefined);
  }

  private async version(userId: string) {
    const row = await this.db.userStatsVersion.findUnique({
      where: { userId },
      select: { version: true },
    });
    return row?.version ?? 0;
  }
  private async store(userId: string, variant: string, version: number, data: LibraryStats) {
    const day = localDay(data.timezone);
    const value = { version, day, timezone: data.timezone, data: data as object };
    await this.db.userStatsSnapshot.upsert({
      where: { userId_variant: { userId, variant } },
      create: { userId, variant, ...value },
      update: { ...value, computedAt: new Date() },
    });
  }

  /** Statistics for one view: the stored snapshot when current, otherwise computed and stored. */
  async get(ownerId: string, language: string, options: Options = {}): Promise<LibraryStats> {
    const variant = statsVariant(language, options);
    // Read the version first: a change during the computation then leaves the snapshot stale.
    const [version, snapshot, user] = await Promise.all([
      this.version(ownerId),
      this.db.userStatsSnapshot.findUnique({
        where: { userId_variant: { userId: ownerId, variant } },
      }),
      this.db.user.findUnique({ where: { id: ownerId }, select: { timezone: true } }),
    ]);
    const timezone = user?.timezone ?? 'UTC';
    if (
      snapshot &&
      snapshot.version === version &&
      snapshot.timezone === timezone &&
      snapshot.day === localDay(timezone)
    )
      return snapshot.data as unknown as LibraryStats;
    const data = await this.library.stats(ownerId, language, options);
    await this.store(ownerId, variant, version, data).catch(() => undefined);
    return data;
  }

  /** Queues a refresh after a change; repeated calls within the window collapse into one job. */
  schedule(userId: string) {
    void this.queue
      ?.add(
        'refresh',
        { userId },
        {
          jobId: 'stats-' + userId,
          delay: DEBOUNCE_MS,
          removeOnComplete: true,
          removeOnFail: true,
        },
      )
      .catch(() => undefined);
  }

  /** Builds the owner's own views (all, films, series) in their language from one load. */
  async precompute(userId: string) {
    // A job whose data went missing in Redis has nothing to refresh.
    if (typeof userId !== 'string' || !userId) return;
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { locale: true, timezone: true },
    });
    if (!user) return;
    const version = await this.version(userId);
    const variants = ([undefined, 'MOVIE', 'TV'] as const).map((type) =>
      statsVariant(user.locale, { type }),
    );
    const current = await this.db.userStatsSnapshot.count({
      where: {
        userId,
        variant: { in: variants },
        version,
        timezone: user.timezone,
        day: localDay(user.timezone),
      },
    });
    // Nothing changed since the last run (the refresh is queued for any write).
    if (current === variants.length) return;
    const source: Source = await this.library.statsSource(userId, user.locale);
    for (const type of [undefined, 'MOVIE', 'TV'] as const) {
      const data = await this.library.stats(userId, user.locale, { type }, source);
      await this.store(userId, statsVariant(user.locale, { type }), version, data);
    }
    // Views of other languages or audiences are rebuilt on their next request.
    await this.db.userStatsSnapshot.deleteMany({
      where: {
        userId,
        OR: [{ version: { lt: version } }, { NOT: { variant: { startsWith: FORMAT + '|' } } }],
      },
    });
  }
}
