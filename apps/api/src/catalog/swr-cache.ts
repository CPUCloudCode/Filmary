/** Minimal Redis surface, so the cache can be tested without a server. */
export interface CacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: 'EX', seconds: number): Promise<unknown>;
}
const FORMAT = 's1|';
/** Stale copies are kept this long after they turn stale: at least 6 h, at most 7 days. */
export const staleSeconds = (seconds: number) => Math.min(7 * 86400, Math.max(seconds, 6 * 3600));

/**
 * Stale-while-revalidate cache for TMDB data:
 * - fresh values are returned straight from Redis;
 * - a stale value is returned at once while a single refresh runs in the background, and stays
 *   the fallback while TMDB is busy (429) or unreachable;
 * - concurrent misses for the same key share one load instead of each calling TMDB;
 * - a Redis hiccup only skips the cache, it never fails the request.
 */
export class SwrCache {
  private readonly loading = new Map<string, Promise<unknown>>();
  constructor(
    private readonly store: CacheStore,
    private readonly now: () => number = Date.now,
  ) {}

  async get<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T> {
    const raw = await this.store.get(key).catch(() => null);
    const entry = raw === null ? null : this.parse<T>(raw);
    if (entry && entry.freshUntil > this.now()) return entry.value;
    if (entry) {
      void this.refresh(key, seconds, load).catch(() => undefined);
      return entry.value;
    }
    return this.refresh(key, seconds, load);
  }

  /** Loads once per key and process, then stores the value with its stale window. */
  refresh<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T> {
    const running = this.loading.get(key) as Promise<T> | undefined;
    if (running) return running;
    const task = (async () => {
      const value = await load();
      if (value !== undefined)
        await this.store
          .set(
            key,
            FORMAT + (this.now() + seconds * 1000) + '|' + JSON.stringify(value),
            'EX',
            seconds + staleSeconds(seconds),
          )
          .catch(() => undefined);
      return value;
    })().finally(() => this.loading.delete(key));
    this.loading.set(key, task);
    return task;
  }

  private parse<T>(raw: string): { value: T; freshUntil: number } | null {
    try {
      if (!raw.startsWith(FORMAT))
        // Written before the stale window existed: valid until its own (short) TTL ends.
        return { value: JSON.parse(raw) as T, freshUntil: Infinity };
      const split = raw.indexOf('|', FORMAT.length);
      return {
        freshUntil: Number(raw.slice(FORMAT.length, split)),
        value: JSON.parse(raw.slice(split + 1)) as T,
      };
    } catch {
      return null;
    }
  }
}
