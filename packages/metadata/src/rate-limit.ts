interface RedisGate {
  eval(script: string, numberOfKeys: number, ...args: (string | number)[]): Promise<unknown>;
}
export interface ProviderGate {
  /** Waits for a request slot; the returned function (if any) frees it after the response. */
  beforeRequest(): Promise<void | (() => Promise<void>)>;
  cooldown(milliseconds: number): Promise<void>;
}

/**
 * TMDB documents its upper limit as "somewhere in the 40 requests per second range", counted for
 * the whole server (all users share one IP and key). Taleshelf stays just below it and also caps
 * requests in flight; both can be tuned per server.
 */
export const TMDB_LIMITS = { perSecond: 35, concurrent: 20 } as const;
export interface TmdbGateOptions {
  /** Imports: an extra, slower slot so they never crowd out people browsing. */
  bulk?: boolean;
  perSecond?: number;
  concurrent?: number;
  /** Longest wait for a slot before giving up (interactive requests); unlimited if unset. */
  maxWait?: number;
}
/** How long a request may hold a concurrency lease (longer than the 8 s request timeout). */
const LEASE = 20000;

// One atomic step: global cooldown after a 429, then the concurrency cap, then the rate slot.
// Returns 0 when the lease was taken, otherwise how long to wait. Uses Redis time, so the clocks
// of API and worker containers do not matter.
const ACQUIRE = `
local cool = redis.call('PTTL', KEYS[3])
if cool > 0 then return cool end
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now)
if redis.call('ZCARD', KEYS[2]) >= tonumber(ARGV[2]) then return 15 end
if not redis.call('SET', KEYS[1], '1', 'PX', ARGV[1], 'NX') then
  return math.max(1, redis.call('PTTL', KEYS[1]))
end
redis.call('ZADD', KEYS[2], now + tonumber(ARGV[3]), ARGV[4])
redis.call('PEXPIRE', KEYS[2], ARGV[3])
return 0`;

export class TmdbError extends Error {
  constructor(readonly status: number) {
    super('TMDB request failed (' + status + ')');
  }
}
/** No request slot within `maxWait`: treated like a busy TMDB (503), so caches can step in. */
export class GateTimeoutError extends TmdbError {
  constructor() {
    super(503);
  }
}

/** Shared across API, worker and replicas through Redis. */
export function tmdbGate(redis: RedisGate, options: TmdbGateOptions = {}): ProviderGate {
  const perSecond = Math.max(1, options.perSecond ?? TMDB_LIMITS.perSecond);
  const concurrent = Math.max(1, options.concurrent ?? TMDB_LIMITS.concurrent);
  const interval = Math.max(1, Math.floor(1000 / perSecond));
  async function wait(milliseconds: number, deadline: number) {
    if (Date.now() + milliseconds > deadline) throw new GateTimeoutError();
    await new Promise((resolve) => setTimeout(resolve, Math.min(milliseconds, 30000)));
  }
  return {
    async beforeRequest() {
      const deadline = options.maxWait ? Date.now() + options.maxWait : Infinity;
      if (options.bulk)
        for (;;) {
          const left = Number(
            await redis.eval(
              "local t=redis.call('PTTL',KEYS[2]); if t>0 then return t end; if redis.call('SET',KEYS[1],'1','PX',ARGV[1],'NX') then return 0 end; return math.max(1,redis.call('PTTL',KEYS[1]))",
              2,
              'tmdb:bulk-slot',
              'tmdb:cooldown',
              250,
            ),
          );
          if (!left) break;
          await wait(left, deadline);
        }
      const lease = Math.random().toString(36).slice(2) + Date.now().toString(36);
      for (;;) {
        const left = Number(
          await redis.eval(
            ACQUIRE,
            3,
            'tmdb:request-slot',
            'tmdb:in-flight',
            'tmdb:cooldown',
            interval,
            concurrent,
            LEASE,
            lease,
          ),
        );
        if (!left) break;
        await wait(left, deadline);
      }
      return async () => {
        await redis
          .eval("return redis.call('ZREM',KEYS[1],ARGV[1])", 1, 'tmdb:in-flight', lease)
          .catch(() => undefined);
      };
    },
    async cooldown(milliseconds) {
      await redis.eval(
        "local t=redis.call('PTTL',KEYS[1]); if t<tonumber(ARGV[1]) then redis.call('SET',KEYS[1],'1','PX',ARGV[1]) end; return 1",
        1,
        'tmdb:cooldown',
        Math.max(1, Math.ceil(milliseconds)),
      );
    },
  };
}
export function retryAfter(value: string | null, now = Date.now()): number {
  if (!value) return 0;
  const seconds = Number(value);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
  return Number.isFinite(delay) ? Math.max(0, delay) : 0;
}
