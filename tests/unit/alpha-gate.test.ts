import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  ALPHA_ACCESS_SECONDS,
  alphaAccessValid,
  alphaCookieDomain,
  alphaKey,
  alphaPasswordMatches,
  alphaReturnUrl,
  issueAlphaAccess,
} from '../../apps/api/src/alpha/access.js';
import { alphaGate, attemptAddress } from '../../apps/api/src/alpha/gate.js';
import { SHARE_IMAGE, siteTexts } from '../../packages/contracts/src/index.js';

// The API's own dependencies are not visible from the repository root.
const apiRequire = createRequire(new URL('../../apps/api/package.json', import.meta.url));
const express = apiRequire('express') as typeof import('../../apps/api/node_modules/express');
const cookieParser = apiRequire(
  'cookie-parser',
) as typeof import('../../apps/api/node_modules/cookie-parser');
const password = 'fixture-only-never-used';
const sessionKey = 'a1'.repeat(32);
const origins = [
  'https://taleshelf.app',
  'https://support.taleshelf.app',
  'https://auth.taleshelf.app',
];
let hash = '';

/** Runs the operator's script against a throwaway environment file. */
function setPassword(content: string, input: string) {
  const directory = mkdtempSync(join(tmpdir(), 'alpha-'));
  const file = join(directory, '.env.production');
  writeFileSync(file, content);
  try {
    const output = execFileSync(process.execPath, ['scripts/beta-password.mjs'], {
      env: { ...process.env, TALESHELF_ENV_FILE: file },
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { output, saved: readFileSync(file, 'utf8') };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
beforeAll(() => {
  hash = /^BETA_PASSWORD_HASH=(.+)$/m.exec(setPassword('', password).saved)![1]!;
});

describe('alpha password script', () => {
  it('replaces the hash, drops the old user name and never shows the password', async () => {
    const { output, saved } = setPassword(
      "A=1\r\nBETA_USER=beta\r\nBETA_PASSWORD_HASH='$2a$14$old'\r\nB=2\r\n",
      password + '\n',
    );
    expect(saved).toMatch(/^A=1\r\nBETA_PASSWORD_HASH=scrypt\.[\w-]{22}\.[\w-]{43}\r\nB=2\r\n$/);
    expect(output + saved).not.toContain(password);
    expect(await alphaPasswordMatches(password, /HASH=(\S+)/.exec(saved)![1]!)).toBe(true);
  });
  it('rejects short passwords', () => {
    expect(() => setPassword('A=1\n', 'short')).toThrow(/10 to 200/);
  });
});

describe('alpha access', () => {
  it('accepts only the right password and a well-formed hash', async () => {
    expect(await alphaPasswordMatches(password, hash)).toBe(true);
    expect(await alphaPasswordMatches(password + 'x', hash)).toBe(false);
    expect(await alphaPasswordMatches('', '')).toBe(false);
    expect(await alphaPasswordMatches('', 'scrypt..')).toBe(false);
  });
  it('signs access that expires and ends with a new password', () => {
    const key = alphaKey(sessionKey, hash);
    const now = Date.UTC(2026, 11, 22);
    const token = issueAlphaAccess(key, now);
    expect(alphaAccessValid(key, token, now)).toBe(true);
    expect(alphaAccessValid(key, token, now + (ALPHA_ACCESS_SECONDS + 1) * 1000)).toBe(false);
    expect(alphaAccessValid(alphaKey(sessionKey, hash + 'x'), token, now)).toBe(false);
    expect(alphaAccessValid(alphaKey('b2'.repeat(32), hash), token, now)).toBe(false);
    const [version, expires, mac] = token.split('.') as [string, string, string];
    const later = String(Number(expires) + 1);
    for (const forged of [`${version}.${later}.${mac}`, `${version}.${expires}.${'A'.repeat(43)}`])
      expect(alphaAccessValid(key, forged, now)).toBe(false);
    for (const forged of ['', 'v1', undefined, null, {}, [token]])
      expect(alphaAccessValid(key, forged, now)).toBe(false);
  });
  it('shares the cookie between the public hosts only', () => {
    expect(alphaCookieDomain(origins)).toBe('taleshelf.app');
    expect(alphaCookieDomain(['https://app.example.org', 'https://auth.example.org'])).toBe(
      'example.org',
    );
    expect(alphaCookieDomain(['https://taleshelf.app', 'https://other.app'])).toBeUndefined();
    expect(alphaCookieDomain(['http://localhost:4180', 'http://localhost:4181'])).toBeUndefined();
    expect(alphaCookieDomain(['http://10.0.2.2:4180', 'http://10.0.2.2:4181'])).toBeUndefined();
  });
  it('returns only to its own addresses', () => {
    const home = 'https://taleshelf.app/';
    expect(alphaReturnUrl('/library?tab=books', origins)).toBe(home + 'library?tab=books');
    expect(alphaReturnUrl('https://auth.taleshelf.app/realms/x?a=1', origins)).toBe(
      'https://auth.taleshelf.app/realms/x?a=1',
    );
    for (const value of [
      'https://evil.example',
      '//evil.example/a',
      '/\\evil.example',
      'https://taleshelf.app.evil.example/',
      'https://user@taleshelf.app/',
      'http://taleshelf.app/',
      'javascript:alert(1)',
      '/alpha?next=/alpha',
      '/alpha/enter?ticket=x',
      ['/a'],
      undefined,
    ])
      expect(alphaReturnUrl(value, origins)).toBe(home);
  });
  it('counts an IPv6 network as one address', () => {
    expect(attemptAddress('203.0.113.7')).toBe('203.0.113.7');
    expect(attemptAddress('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(attemptAddress('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2');
    expect(attemptAddress('2001:db8:1:2::9')).toBe('2001:db8:1:2');
    expect(attemptAddress('2001:db8::9')).toBe('2001:db8:0:0');
    expect(attemptAddress(undefined)).toBe('unknown');
  });
});

describe('alpha gate', () => {
  const servers: Server[] = [];
  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
  });
  async function start(gate: 'on' | 'off' = 'on', redisDown = false) {
    const store = new Map<string, unknown>();
    const fail = () => Promise.reject(new Error('down'));
    const redis = {
      eval: (_script: string, count: number, ...args: string[]) =>
        Promise.resolve(
          args.slice(0, count).map((key) => {
            store.set(key, Number(store.get(key) ?? 0) + 1);
            return store.get(key);
          }),
        ),
      set: (key: string, value: string) => Promise.resolve(store.set(key, value) && 'OK'),
      getdel: (key: string) => {
        const value = store.get(key) ?? null;
        store.delete(key);
        return Promise.resolve(value);
      },
    };
    const env = {
      BETA_GATE: gate,
      BETA_PASSWORD_HASH: hash,
      SESSION_ENCRYPTION_KEY: sessionKey,
      APP_ORIGIN: origins[0],
      SUPPORT_ORIGIN: origins[1],
      OIDC_ISSUER: origins[2] + '/realms/taleshelf',
    };
    const app = express();
    app.use(cookieParser());
    app.use(
      alphaGate(
        env as never,
        (redisDown ? { eval: fail, set: fail, getdel: fail } : redis) as never,
      ),
    );
    app.get('/api/other', (_req, res) => void res.json({}));
    const server = createServer(app).listen(0, '127.0.0.1');
    servers.push(server);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    // Not fetch(): it overwrites Sec-Fetch-Mode, which tells pages from other requests.
    return (
      path: string,
      init: { method?: string; headers?: Record<string, string>; body?: string } = {},
    ) =>
      new Promise<Response>((resolve, reject) => {
        const { method, headers, body } = init;
        const outgoing = request({ host: '127.0.0.1', port, path, method, headers }, (incoming) => {
          let text = '';
          incoming.setEncoding('utf8');
          incoming.on('data', (chunk: string) => (text += chunk));
          incoming.on('end', () => {
            const entries = Object.entries(incoming.headers).map(
              ([name, value]) => [name, String(value)] as [string, string],
            );
            resolve(new Response(text || null, { status: incoming.statusCode, headers: entries }));
          });
        });
        outgoing.on('error', reject);
        outgoing.end(body);
      });
  }
  type Call = Awaited<ReturnType<typeof start>>;
  const enter = (call: Call, value: string, next = '/library', origin = origins[0]!) =>
    call('/alpha', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ password: value, next }).toString(),
    });
  const cookieOf = (response: Response) => response.headers.get('set-cookie')?.split(';')[0] ?? '';

  it('redirects pages to the password page and rejects everything else', async () => {
    const call = await start();
    const forwarded = {
      'x-forwarded-host': 'auth.taleshelf.app',
      'x-forwarded-uri': '/realms/taleshelf/x?a=1&b=2',
      'x-forwarded-method': 'GET',
    };
    const page = await call('/api/alpha/check', {
      headers: { ...forwarded, 'sec-fetch-mode': 'navigate', cookie: 'taleshelf_alpha=v1' },
    });
    expect(page.status).toBe(303);
    const target = new URL(page.headers.get('location')!);
    expect(target.origin + target.pathname).toBe('https://taleshelf.app/alpha');
    expect(target.searchParams.get('next')).toBe(
      'https://auth.taleshelf.app/realms/taleshelf/x?a=1&b=2',
    );
    for (const headers of [
      { ...forwarded, accept: 'application/json' },
      { ...forwarded, accept: 'text/html', 'sec-fetch-mode': 'cors' },
      { ...forwarded, accept: 'text/html', rsc: '1' },
    ]) {
      const other = await call('/api/alpha/check', { headers });
      expect(other.status).toBe(401);
      expect(((await other.json()) as { code: string }).code).toBe('ALPHA_LOCKED');
    }
  });
  it('unlocks app, support and sign-in with the password', async () => {
    const call = await start();
    const done = await enter(call, password, 'https://support.taleshelf.app/x');
    expect(done.status).toBe(303);
    expect(done.headers.get('location')).toBe('https://support.taleshelf.app/x');
    const cookie = done.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^__Secure-taleshelf_alpha=v1\./);
    for (const part of ['Domain=taleshelf.app', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/'])
      expect(cookie).toContain(part);
    const check = await call('/api/alpha/check', { headers: { cookie: cookieOf(done) } });
    expect(check.status).toBe(204);
  });
  it('never sets the cookie for wrong passwords or foreign forms and limits attempts', async () => {
    const call = await start();
    const foreign = await enter(call, password, '/', 'https://evil.example');
    expect(foreign.headers.get('set-cookie')).toBeNull();
    for (let attempt = 0; attempt < 20; attempt++) {
      const wrong = await enter(call, 'wrong');
      expect(wrong.headers.get('location')).toContain('/alpha?error=wrong');
      expect(wrong.headers.get('set-cookie')).toBeNull();
    }
    const limited = await enter(call, password);
    expect(limited.headers.get('location')).toContain('/alpha?error=wait');
    expect(limited.headers.get('set-cookie')).toBeNull();
  });
  it('stays closed without Redis', async () => {
    const response = await enter(await start('on', true), password);
    expect(response.headers.get('location')).toContain('error=wait');
    expect(response.headers.get('set-cookie')).toBeNull();
  });
  it('shows the page in the visitor’s language and escapes the target', async () => {
    const call = await start();
    const response = await call('/alpha?error=wrong&next=' + encodeURIComponent('/a?"><script>x'), {
      headers: { 'accept-language': 'fr-FR' },
    });
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('<html lang="fr">');
    expect(html).toContain('Ce mot de passe est incorrect.');
    expect(html).not.toContain('<script>x');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
  });
  it('shows link previews of messengers what Taleshelf is, for every locked page', async () => {
    const call = await start();
    const check = (uri: string, headers: Record<string, string> = {}) =>
      call('/api/alpha/check', {
        headers: {
          'x-forwarded-host': 'taleshelf.app',
          'x-forwarded-uri': uri,
          'x-forwarded-method': 'GET',
          ...headers,
        },
      });
    for (const [uri, headers] of [
      ['/', {}],
      ['/', { accept: '*/*' }],
      ['/movies/550?a=b.c', { accept: '*/*', 'x-forwarded-method': 'HEAD' }],
      ['/u/some.name', { accept: '*/*' }],
    ] as const) {
      const response = await check(uri, headers);
      expect(response.status, uri).toBe(303);
      expect(response.headers.get('location')).toMatch(/^https:\/\/taleshelf\.app\/alpha\?next=/);
    }
    for (const [uri, headers] of [
      ['/api', { accept: '*/*' }],
      ['/api/me', { accept: '*/*' }],
      ['/_next/image?url=x', { accept: '*/*' }],
      ['/robots.txt', { accept: '*/*' }],
      ['/.well-known/security.txt', {}],
      ['/library', { accept: '*/*', 'x-forwarded-method': 'POST' }],
      ['/library', { accept: '*/*', rsc: '1' }],
      ['/library', { accept: '*/*', 'sec-fetch-mode': 'cors' }],
      ['/library', { accept: 'image/png' }],
    ] as const)
      expect((await check(uri, headers)).status, uri).toBe(401);

    const page = await (await call('/alpha?next=' + encodeURIComponent('/movies/550'))).text();
    const meta = (key: string) =>
      new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)" />`).exec(page)?.[1];
    expect(meta('og:title')).toBe(siteTexts.de.title);
    expect(meta('og:description')).toBe(siteTexts.de.description);
    expect(meta('og:locale')).toBe('de_DE');
    expect(meta('twitter:card')).toBe('summary_large_image');
    expect(meta('og:image')).toBe('https://taleshelf.app' + SHARE_IMAGE.path);
    expect(meta('og:url')).toBeUndefined();
  });
  it('keeps the preview picture reachable, at the announced size and small enough', () => {
    const gateway = readFileSync('infrastructure/deployment/Caddyfile', 'utf8');
    expect(gateway).toContain('|icons/[a-z0-9-]+\\.png|');
    expect(SHARE_IMAGE.path).toMatch(/^\/icons\/[a-z0-9-]+\.png$/);
    const file = readFileSync('apps/web/public' + SHARE_IMAGE.path);
    expect([file.readUInt32BE(16), file.readUInt32BE(20)]).toEqual([
      SHARE_IMAGE.width,
      SHARE_IMAGE.height,
    ]);
    // WhatsApp drops larger pictures.
    expect(file.length).toBeLessThan(300_000);
  });
  it('hands access to the system browser with a one-time ticket', async () => {
    const call = await start();
    const ticket = (cookie: string, origin = origins[0]!) =>
      call('/api/alpha/ticket', {
        method: 'POST',
        headers: { origin, cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ next: 'https://taleshelf.app/api/auth/login?app=android' }),
      });
    expect((await ticket('')).status).toBe(401);
    const cookie = cookieOf(await enter(call, password));
    expect((await ticket(cookie, 'https://evil.example')).status).toBe(401);
    const { url } = (await (await ticket(cookie)).json()) as { url: string };
    const path = new URL(url).pathname + new URL(url).search;
    const first = await call(path);
    expect(first.headers.get('location')).toBe('https://taleshelf.app/api/auth/login?app=android');
    expect(cookieOf(first)).toMatch(/^__Secure-taleshelf_alpha=/);
    const second = await call(path);
    expect(second.headers.get('set-cookie')).toBeNull();
    expect(second.headers.get('location')).toContain('/alpha?next=');
  });
  it('does nothing when the gate is off', async () => {
    const call = await start('off');
    expect((await call('/api/alpha/check')).status).toBe(204);
    expect((await call('/alpha')).headers.get('location')).toBe('https://taleshelf.app/');
    // Other API answers stay untouched, so search engines may index the site after the launch.
    expect((await call('/api/other')).headers.get('x-robots-tag')).toBeNull();
    const ticket = await call('/api/alpha/ticket', { method: 'POST' });
    expect(await ticket.json()).toEqual({ url: null });
  });
});
