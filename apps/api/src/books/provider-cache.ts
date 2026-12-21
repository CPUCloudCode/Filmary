import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { BookProviderError, type ProviderGate } from '@taleshelf/metadata';
import {
  CACHE,
  DB,
  ENV,
  LOG,
  type Environment,
  type Logger,
  type PrismaClient,
} from '../platform.js';

const DAY = 86400000;
export const BOOK_CACHE = {
  search: { fresh: DAY, stale: 7 * DAY },
  metadata: { fresh: 30 * DAY, stale: 365 * DAY },
  /** Google Books may only be cached, not copied: snapshots expire and must be refreshed. */
  licensed: { fresh: 7 * DAY, stale: 30 * DAY },
  bestsellers: { fresh: 12 * 3600000, stale: 7 * DAY },
};
export type BookUpstream = 'openlibrary' | 'dnb' | 'googlebooks' | 'hardcover' | 'nyt';
/**
 * Request spacing per source (shared by all API instances through Redis) and a daily budget
 * below each free plan: Google 1,000/day, Hardcover 5,000/day (60/min), NYT 500/day (5/min).
 */
export const BOOK_LIMITS: Record<BookUpstream, { interval: number; daily: number; name: string }> =
  {
    openlibrary: { interval: 1250, daily: 0, name: 'Open Library' },
    dnb: { interval: 1000, daily: 0, name: 'Deutsche Nationalbibliothek' },
    googlebooks: { interval: 1000, daily: 900, name: 'Google Books' },
    hardcover: { interval: 1100, daily: 4500, name: 'Hardcover' },
    nyt: { interval: 12500, daily: 450, name: 'New York Times' },
  };
const slotKeys = (provider: BookUpstream) =>
  provider === 'openlibrary'
    ? ['books:ol:slot:v1', 'books:ol:cooldown:v1']
    : ['books:' + provider + ':slot:v1', 'books:' + provider + ':cooldown:v1'];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

@Injectable()
export class BookProviderCache implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Environment,
    @Inject(LOG) private readonly log: Logger,
  ) {}
  onModuleInit() {
    this.timer = setInterval(() => {
      void this.prune().catch(() => this.log.warn('Book cache cleanup unavailable'));
    }, 3600000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async prune() {
    const rows = await this.db.bookProviderCache.findMany({
      where: { staleUntil: { lt: new Date() } },
      select: { key: true },
      take: 500,
    });
    if (rows.length)
      await this.db.bookProviderCache.deleteMany({
        where: { key: { in: rows.map((row) => row.key) }, staleUntil: { lt: new Date() } },
      });
  }
  /** Global, fail-closed gate per source. A contact address never increases our request rate. */
  gate(provider: BookUpstream = 'openlibrary'): ProviderGate {
    const [slot, cooldown] = slotKeys(provider);
    const limit = BOOK_LIMITS[provider];
    return {
      beforeRequest: async () => {
        const deadline = Date.now() + 5000;
        for (;;) {
          const wait = Number(
            await this.redis.eval(
              "local c=redis.call('PTTL',KEYS[2]); if c>0 then return c end; if redis.call('SET',KEYS[1],'1','PX',ARGV[1],'NX') then return 0 end; return math.max(1,redis.call('PTTL',KEYS[1]))",
              2,
              slot!,
              cooldown!,
              limit.interval,
            ),
          );
          if (!wait) break;
          if (Date.now() + wait > deadline) throw new Error('BOOK_SOURCE_BUSY');
          await sleep(wait);
        }
        if (limit.daily) {
          const day = new Date().toISOString().slice(0, 10);
          const used = Number(
            await this.redis.eval(
              "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],172800) end; return n",
              1,
              'books:' + provider + ':day:' + day,
            ),
          );
          if (used > limit.daily) throw new Error('BOOK_SOURCE_DAILY_BUDGET');
        }
      },
      cooldown: async (milliseconds) => {
        await this.redis.eval(
          "local t=redis.call('PTTL',KEYS[1]); if t<tonumber(ARGV[1]) then redis.call('SET',KEYS[1],'1','PX',ARGV[1]) end; return 1",
          1,
          cooldown!,
          Math.ceil(milliseconds),
        );
      },
    };
  }
  async read<T>(
    resource: string,
    schema: z.ZodType<T>,
    policy: { fresh: number; stale: number },
    loader: () => Promise<T>,
    provider: BookUpstream = 'openlibrary',
  ): Promise<{ value: T | null; cache: 'fresh' | 'stale'; fetchedAt: Date }> {
    const name = BOOK_LIMITS[provider].name;
    if (provider === 'openlibrary' && !this.env.OPEN_LIBRARY_ENABLED)
      throw new ServiceUnavailableException(
        'Open Library ist deaktiviert. Der lokale Buchkatalog bleibt verfügbar.',
      );
    const key = createHash('sha256')
      .update(provider + ':v1:' + resource)
      .digest('hex');
    const read = () => this.db.bookProviderCache.findUnique({ where: { key } });
    let hit = await read();
    const valid = (row: typeof hit) =>
      row &&
      row.staleUntil.getTime() > Date.now() &&
      (row.negative || schema.safeParse(row.payload).success);
    const result = (row: NonNullable<typeof hit>, cache: 'fresh' | 'stale') => ({
      value: row.negative ? null : schema.parse(row.payload),
      cache,
      fetchedAt: row.updatedAt,
    });
    if (valid(hit) && hit!.freshUntil.getTime() > Date.now()) return result(hit!, 'fresh');
    const lock = 'books:load:' + key;
    const failed = 'books:failed:' + key;
    const token = randomUUID();
    let acquired = false;
    try {
      if (await this.redis.get(failed)) {
        if (valid(hit)) return result(hit!, 'stale');
        throw new Error('BOOK_SOURCE_BACKOFF');
      }
      acquired = (await this.redis.set(lock, token, 'PX', 30000, 'NX')) === 'OK';
      if (!acquired) {
        if (valid(hit)) return result(hit!, 'stale');
        for (let attempt = 0; attempt < 30; attempt++) {
          await sleep(100);
          hit = await read();
          if (valid(hit))
            return result(hit!, hit!.freshUntil.getTime() > Date.now() ? 'fresh' : 'stale');
        }
        throw new Error('BOOK_SOURCE_BUSY');
      }
      // Recheck after the lease: another process may have filled the cache in the meantime.
      hit = await read();
      if (valid(hit) && hit!.freshUntil.getTime() > Date.now()) return result(hit!, 'fresh');
      let value: T | null;
      try {
        value = schema.parse(await loader());
      } catch (error) {
        if (error instanceof BookProviderError && error.status === 404) value = null;
        else throw error;
      }
      const empty =
        value !== null &&
        typeof value === 'object' &&
        ((('items' in value &&
          Array.isArray(value.items) &&
          value.items.length === 0) as boolean) ||
          ('records' in value && Array.isArray(value.records) && value.records.length === 0));
      const now = Date.now();
      const fresh = value === null ? 6 * 3600000 : empty ? 3600000 : policy.fresh;
      const row = {
        payload: JSON.parse(JSON.stringify(value ?? {})),
        negative: value === null,
        freshUntil: new Date(now + fresh),
        staleUntil: new Date(now + (value === null || empty ? DAY : policy.stale)),
        updatedAt: new Date(now),
      };
      await this.db.bookProviderCache.upsert({
        where: { key },
        create: { key, ...row },
        update: row,
      });
      return { value, cache: 'fresh', fetchedAt: row.updatedAt };
    } catch {
      if (acquired) await this.redis.set(failed, '1', 'EX', 60).catch(() => {});
      if (valid(hit)) return result(hit!, 'stale');
      throw new ServiceUnavailableException(
        name + ' ist gerade nicht verfügbar. Bitte später erneut versuchen.',
      );
    } finally {
      if (acquired)
        await this.redis
          .eval(
            "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
            1,
            lock,
            token,
          )
          .catch(() => {});
    }
  }
}
