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
