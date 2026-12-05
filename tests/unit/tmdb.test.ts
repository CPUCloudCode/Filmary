import { it, expect, vi } from 'vitest';
import { TmdbProvider } from '../../packages/metadata/src/index.js';
it('never calls TMDB when no credential is configured', async () => {
  const fetcher = vi.spyOn(globalThis, 'fetch');
  await expect(new TmdbProvider('').discover('MOVIE', 1)).rejects.toThrow('TMDB_NOT_CONFIGURED');
  expect(fetcher).not.toHaveBeenCalled();
});
it('uses a fixed provider host with server-side authorization, region and language', async () => {
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(
      new Response(
        JSON.stringify({ results: [{ id: 1, title: 'Test fixture' }], page: 1, total_pages: 900 }),
        { status: 200 },
      ),
    );
  const data = await new TmdbProvider('test-only-token', 'de-DE', 'DE').discover(
    'MOVIE',
    1,
    'hello & world',
  );
  const [url, init] = fetcher.mock.calls[0]!;
  expect(new URL(String(url)).origin).toBe('https://api.themoviedb.org');
  expect(new URL(String(url)).searchParams.get('query')).toBe('hello & world');
  expect(new URL(String(url)).searchParams.get('language')).toBe('de-DE');
  expect(init?.headers).toMatchObject({ Authorization: 'Bearer test-only-token' });
  expect(data.totalPages).toBe(500);
});
it('matches imports by original release year without regional rerelease dates', async () => {
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(
      new Response(JSON.stringify({ results: [], page: 1, total_pages: 0 }), { status: 200 }),
    );
  await new TmdbProvider('test-only-token', 'de-DE', 'DE').matchTitle(
    'MOVIE',
    'Seven Samurai',
    1954,
    'en-US',
  );
  const url = new URL(String(fetcher.mock.calls[0]![0]));
  expect(url.searchParams.has('region')).toBe(false);
  expect(url.searchParams.get('primary_release_year')).toBe('1954');
  expect(url.searchParams.get('language')).toBe('en-US');
});
it('rejects malformed metadata and does not retry authentication errors', async () => {
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response('{}', { status: 401 }));
  await expect(new TmdbProvider('test-only-token').discover('TV', 1)).rejects.toThrow('401');
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('honors Retry-After and invokes the shared cooldown before retrying 429', async () => {
  vi.useFakeTimers();
  try {
    const gate = { beforeRequest: vi.fn(async () => {}), cooldown: vi.fn(async () => {}) };
    const fetcher = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 429, headers: { 'retry-after': '2' } }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ results: [], page: 1, total_pages: 1 }), { status: 200 }),
      );
    const task = new TmdbProvider('test-only-token', 'de-DE', 'DE', gate).discover('MOVIE', 1);
    await vi.runAllTimersAsync();
    await task;
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(gate.beforeRequest).toHaveBeenCalledTimes(2);
    expect(gate.cooldown).toHaveBeenCalledWith(2000);
  } finally {
    vi.useRealTimers();
  }
});
