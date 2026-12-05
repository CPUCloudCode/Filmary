import { describe, it, expect, vi } from 'vitest';
import { TmdbProvider } from '../../packages/metadata/src/index.js';
import { SwrCache, staleSeconds, type CacheStore } from '../../apps/api/src/catalog/swr-cache.js';

function memory() {
  const data = new Map<string, { value: string; ttl: number }>();
  const store: CacheStore = {
    get: vi.fn(async (key: string) => data.get(key)?.value ?? null),
    set: vi.fn(async (key: string, value: string, _mode: 'EX', ttl: number) => {
      data.set(key, { value, ttl });
      return 'OK';
    }),
  };
  return { data, store };
}

describe('stale-while-revalidate TMDB cache', () => {
  it('serves fresh values without loading and keeps a stale window', async () => {
    const { data, store } = memory();
    let now = 1_000_000;
    const cache = new SwrCache(store, () => now);
    const load = vi.fn(async () => ({ title: 'A' }));
    expect(await cache.get('k', 900, load)).toEqual({ title: 'A' });
    expect(data.get('k')!.ttl).toBe(900 + staleSeconds(900));
    now += 899_000;
    expect(await cache.get('k', 900, load)).toEqual({ title: 'A' });
    expect(load).toHaveBeenCalledOnce();
  });

  it('answers stale at once, refreshes once in the background and survives TMDB failures', async () => {
    const { store } = memory();
    let now = 0;
    const cache = new SwrCache(store, () => now);
    await cache.get('k', 60, async () => 'old');
    now = 61_000;
    let finish!: (value: string) => void;
    const slow = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)));
    // Both callers get the stale value immediately; only one refresh runs.
    expect(await cache.get('k', 60, slow)).toBe('old');
    expect(await cache.get('k', 60, slow)).toBe('old');
    expect(slow).toHaveBeenCalledOnce();
    finish('new');
    await vi.waitFor(async () => expect(await cache.get('k', 60, slow)).toBe('new'));
    // TMDB down after it went stale again: still the last good value.
    now = 200_000;
    const failing = vi.fn(async () => {
      throw new Error('TMDB 429');
    });
    expect(await cache.get('k', 60, failing)).toBe('new');
  });

  it('shares one load between concurrent misses and tolerates Redis errors', async () => {
    const store: CacheStore = {
      get: vi.fn(async () => {
        throw new Error('redis down');
      }),
      set: vi.fn(async () => {
        throw new Error('redis down');
      }),
    };
    const cache = new SwrCache(store);
    const load = vi.fn(async () => [1, 2, 3]);
    const results = await Promise.all([1, 2, 3].map(() => cache.get('k', 60, load)));
    expect(results).toEqual([
      [1, 2, 3],
      [1, 2, 3],
      [1, 2, 3],
    ]);
    expect(load).toHaveBeenCalledOnce();
  });

  it('reads values written before the stale window as fresh', async () => {
    const { data, store } = memory();
    data.set('k', { value: JSON.stringify({ legacy: true }), ttl: 60 });
    const load = vi.fn(async () => ({ legacy: false }));
    expect(await new SwrCache(store).get('k', 60, load)).toEqual({ legacy: true });
    expect(load).not.toHaveBeenCalled();
  });
});

it('frees the TMDB concurrency slot after every attempt, also on errors', async () => {
  vi.useFakeTimers();
  try {
    const release = vi.fn(async () => {});
    const gate = { beforeRequest: vi.fn(async () => release), cooldown: vi.fn(async () => {}) };
    vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ results: [], page: 1, total_pages: 1 }), { status: 200 }),
      );
    const task = new TmdbProvider('test-only-token', 'de-DE', 'DE', gate).discover('MOVIE', 1);
    await vi.runAllTimersAsync();
    await task;
    expect(gate.beforeRequest).toHaveBeenCalledTimes(3);
    expect(release).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});
