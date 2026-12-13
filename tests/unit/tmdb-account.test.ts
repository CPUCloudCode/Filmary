import { expect, it, vi } from 'vitest';
import { TmdbAccountClient } from '../../packages/metadata/src/tmdb-account.js';
const gate = () => ({
  beforeRequest: vi.fn(async () => vi.fn(async () => undefined)),
  cooldown: vi.fn(async () => undefined),
});
it('keeps application credentials in headers and user sessions server-side', async () => {
  const fetch = vi.fn(
    async () => new Response(JSON.stringify({ success: true, session_id: 'test-session' })),
  );
  vi.stubGlobal('fetch', fetch);
  const client = new TmdbAccountClient('test-app-token', gate());
  expect(await client.createSession('test-request')).toBe('test-session');
  const [url, options] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
  expect(url.origin).toBe('https://api.themoviedb.org');
  expect(url.search).toBe('');
  expect(options.headers).toMatchObject({ Authorization: 'Bearer test-app-token' });
  expect(JSON.parse(String(options.body))).toEqual({ request_token: 'test-request' });
  vi.unstubAllGlobals();
});
it('bounds rate limiting and never includes secret response bodies in errors', async () => {
  const limiter = gate();
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () => new Response('secret-session', { status: 429, headers: { 'retry-after': '3' } }),
    ),
  );
  await expect(new TmdbAccountClient('test-token', limiter).createToken()).rejects.toThrow(
    'TMDB request failed (429)',
  );
  expect(limiter.cooldown).toHaveBeenCalledWith(3000);
  expect(await limiter.beforeRequest.mock.results[0].value).toHaveBeenCalled();
  vi.unstubAllGlobals();
});

it('reads and writes one episode rating with the connected user session', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ rated: { value: 7.5 } })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ success: true })));
  vi.stubGlobal('fetch', fetch);
  try {
    const client = new TmdbAccountClient('test-app-token', gate());
    expect(await client.episodeRating('test-session', 123, 2, 4)).toBe(7.5);
    await client.writeEpisodeRating('test-session', 123, 2, 4, 8.5);
    const [read, write] = fetch.mock.calls as [URL, RequestInit][];
    expect(read?.[0].pathname).toBe('/3/tv/123/season/2/episode/4/account_states');
    expect(read?.[0].searchParams.get('session_id')).toBe('test-session');
    expect(write?.[0].pathname).toBe('/3/tv/123/season/2/episode/4/rating');
    expect(write?.[0].searchParams.get('session_id')).toBe('test-session');
    expect(write?.[1]).toMatchObject({ method: 'POST', body: JSON.stringify({ value: 8.5 }) });
  } finally {
    vi.unstubAllGlobals();
  }
});
