import { afterEach, describe, expect, it, vi } from 'vitest';
import { TraktLoginController } from '../../apps/api/src/trakt/trakt-login.js';
import type { Environment } from '../../apps/api/src/platform.js';

const issuer = 'http://localhost:4181/realms/taleshelf';
const redirect = issuer + '/broker/trakt/endpoint';
const uuid = '3f0b6c1e-6f0c-4c39-9a51-2f8c0e8d1a77';
const login = new TraktLoginController({
  OIDC_ISSUER: issuer,
  TRAKT_LOGIN_CLIENT_ID: 'login-client',
  TRAKT_LOGIN_CLIENT_SECRET: '',
} as Environment);
const input = {
  client_id: 'login-client',
  client_secret: '',
  grant_type: 'authorization_code',
  redirect_uri: redirect,
  code: 'code',
  code_verifier: 'a'.repeat(43),
};

afterEach(() => vi.unstubAllGlobals());

describe('Trakt login bridge', () => {
  it('exchanges the PKCE code with Trakt using the configured client, without a public-client secret', async () => {
    const fetcher = vi.fn(async () =>
      Response.json({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600 }),
    );
    vi.stubGlobal('fetch', fetcher);
    await expect(login.exchange(input)).resolves.toMatchObject({
      access_token: 'access',
      token_type: 'Bearer',
    });
    const [url, options] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://auth.trakt.tv/oauth/token');
    expect(options.redirect).toBe('error');
    expect(JSON.parse(String(options.body))).toEqual({
      client_id: 'login-client',
      grant_type: 'authorization_code',
      code: 'code',
      code_verifier: 'a'.repeat(43),
      redirect_uri: redirect,
    });
  });

  it('rejects foreign clients, redirects and missing PKCE before calling Trakt', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    for (const body of [
      { ...input, client_id: 'other' },
      { ...input, redirect_uri: 'https://other.example/callback' },
      { ...input, code_verifier: '' },
      { ...input, grant_type: 'refresh_token' },
    ])
      await expect(login.exchange(body)).rejects.toMatchObject({ status: 401 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('provides only a stable subject and username from authenticated user settings', async () => {
    const fetcher = vi.fn(async () =>
      Response.json({
        user: { username: 'reader', ids: { uuid, slug: 'reader' }, email: 'ignored@example.test' },
      }),
    );
    vi.stubGlobal('fetch', fetcher);
    await expect(login.userinfo('Bearer access')).resolves.toEqual({
      sub: uuid,
      preferred_username: 'reader',
    });
    const [url, options] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.trakt.tv/users/settings');
    expect(options.headers).toMatchObject({
      authorization: 'Bearer access',
      'trakt-api-key': 'login-client',
      'trakt-api-version': '2',
    });
  });

  it('cannot use a mutable slug as an authentication subject', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ user: { username: 'reader', ids: { slug: 'reader' } } })),
    );
    await expect(login.userinfo('Bearer access')).rejects.toMatchObject({ status: 401 });
  });
});
