import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { NATIVE_APP, compareVersions, parseAppShell } from '../../packages/contracts/src/native.js';
import {
  assetKind,
  desktopUpdate,
  downloadRelease,
  latestAppRelease,
  parseChecksums,
  updateBundle,
  type GithubRelease,
} from '../../apps/api/src/apps/releases.js';
import { AuthService } from '../../apps/api/src/auth/auth.service.js';
import { deviceLabel } from '../../apps/api/src/auth/device.js';
import { pageSecurity } from '../../packages/ui/src/csp.js';

const androidUa =
  'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Mobile Safari/537.36 TaleshelfApp/0.1.0 (android; direct)';
const windowsUa =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36 Edg/142.0 TaleshelfApp/1.2.3 (windows; store)';

describe('native shell identity', () => {
  it('keeps the contracts and the native build config in step', () => {
    const config = JSON.parse(
      readFileSync(new URL('../../apps/native.app.json', import.meta.url), 'utf8'),
    ) as Record<string, unknown>;
    expect(config.name).toBe(NATIVE_APP.name);
    expect(config.appId).toBe(NATIVE_APP.appId);
    expect(config.scheme).toBe(NATIVE_APP.scheme);
  });
  it('recognises the shells from the user agent', () => {
    expect(parseAppShell(androidUa)).toEqual({
      platform: 'android',
      version: '0.1.0',
      channel: 'direct',
      kind: 'mobile',
    });
    expect(parseAppShell(windowsUa)).toMatchObject({ platform: 'windows', kind: 'desktop' });
    expect(parseAppShell('Mozilla/5.0 TaleshelfApp/1.0 (android; direct)')).toBeNull();
    expect(parseAppShell('Mozilla/5.0 TaleshelfApp/1.0.0 (beos; direct)')).toBeNull();
    expect(parseAppShell(null)).toBeNull();
  });
  it('labels app sessions in the device list', () => {
    expect(deviceLabel(androidUa)).toBe('Taleshelf App · Android');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0) Firefox/140.0')).toBe('Firefox · Windows');
  });
  it('compares versions numerically', () => {
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0-beta.1', '1.0.0')).toBe(-1);
    expect(compareVersions('0.9.0', '1.0.0')).toBe(-1);
  });
  it('opens IPC only for the desktop shell', () => {
    const web = pageSecurity(new Headers({ 'user-agent': 'Mozilla/5.0' }), { web: true }).policy;
    const desktop = pageSecurity(new Headers({ 'user-agent': windowsUa }), { web: true }).policy;
    const android = pageSecurity(new Headers({ 'user-agent': androidUa }), { web: true }).policy;
    expect(web).toContain("connect-src 'self';");
    expect(android).toContain("connect-src 'self';");
    expect(desktop).toContain("connect-src 'self' ipc: http://ipc.localhost;");
  });
});

const asset = (name: string, size = 1000) => ({
  name,
  size,
  browser_download_url: 'https://github.com/o/r/releases/download/apps-v1.2.0/' + name,
});
const release = (tag: string, extra: Partial<GithubRelease> = {}): GithubRelease => ({
  tag_name: tag,
  draft: false,
  prerelease: false,
  published_at: '2026-12-12T10:00:00Z',
  html_url: 'https://github.com/o/r/releases/tag/' + tag,
  body: 'Notes',
  assets: [],
  ...extra,
});

describe('app releases', () => {
  it('picks the newest published shell release, never web tags, drafts or pre-releases', () => {
    const picked = latestAppRelease([
      release('v0.30.0'),
      release('apps-v1.9.0'),
      release('apps-v1.10.0'),
      release('apps-v2.0.0', { draft: true }),
      release('apps-v1.11.0', { prerelease: true }),
    ]);
    expect(picked?.tag_name).toBe('apps-v1.10.0');
    expect(latestAppRelease([release('v1.0.0')])).toBeNull();
  });
  it('takes the apps from a platform release under their own shell version', () => {
    const files = [
      asset('Taleshelf_1.10.0_x64-setup.exe'),
      asset('Taleshelf_1.10.0_x64-setup.exe.sig'),
    ];
    const older = release('v0.30.0', { assets: files, published_at: '2026-12-01T10:00:00Z' });
    const newer = release('v0.31.0', { assets: files, published_at: '2026-12-20T10:00:00Z' });
    const picked = latestAppRelease([older, newer, release('apps-v1.9.0'), release('v0.32.0')])!;
    expect(picked.tag_name).toBe('v0.31.0');
    expect(downloadRelease(picked, new Map()).version).toBe('1.10.0');
    // The platform version 0.31.0 must never be mistaken for a shell update.
    expect(desktopUpdate(picked, 'x', 'sig', '1.10.0')).toBeNull();
    expect(desktopUpdate(picked, 'x', 'sig', '1.9.0')?.version).toBe('1.10.0');
    // Test builds without a stable signature are not offered on the download page.
    expect(assetKind('Taleshelf-1.10.0-preview.apk')).toBeNull();
    expect(assetKind('Taleshelf-1.10.0-ios-unsigned.ipa')).toBeNull();
    expect(latestAppRelease([release('v0.33.0-beta.1', { assets: files })])).toBeNull();
  });
  it('offers only known installers with their checksums', () => {
    const sums = parseChecksums(
      'a'.repeat(64) +
        '  Taleshelf-1.2.0.apk\n' +
        'B'.repeat(64) +
        ' *Taleshelf_1.2.0_x64-setup.exe\n',
    );
    const result = downloadRelease(
      release('apps-v1.2.0', {
        assets: [
          asset('Taleshelf-1.2.0.apk', 9_000_000),
          asset('Taleshelf_1.2.0_x64-setup.exe'),
          asset('Taleshelf_1.2.0_x64-setup.exe.sig'),
          asset('app-release.aab'),
          asset('SHA256SUMS.txt'),
        ],
      }),
      sums,
    );
    expect(result.version).toBe('1.2.0');
    expect(result.assets.map((item) => [item.kind, item.sha256?.[0]])).toEqual([
      ['android-apk', 'a'],
      ['windows-exe', 'b'],
    ]);
    expect(assetKind('Taleshelf_1.2.0_amd64.deb')).toBe('linux-deb');
    expect(assetKind('Taleshelf-1.2.0-1.x86_64.rpm')).toBe('linux-rpm');
    expect(assetKind('Taleshelf_1.2.0_universal.dmg')).toBe('macos-dmg');
  });
  it('answers the desktop updater only with a signed, newer bundle', () => {
    const latest = release('apps-v1.2.0', {
      assets: [
        asset('Taleshelf_1.2.0_x64-setup.exe'),
        asset('Taleshelf_1.2.0_x64-setup.exe.sig'),
        asset('Taleshelf_1.2.0_amd64.AppImage'),
      ],
    });
    const windows = updateBundle(latest, 'windows', 'x86_64')!;
    expect(windows.bundle.name).toBe('Taleshelf_1.2.0_x64-setup.exe');
    // Unsigned bundles are never offered.
    expect(updateBundle(latest, 'linux', 'x86_64')).toBeNull();
    expect(updateBundle(latest, 'windows', 'arm')).toBeNull();
    expect(desktopUpdate(latest, windows.bundle.browser_download_url, ' sig \n', '1.1.9')).toEqual({
      version: '1.2.0',
      notes: 'Notes',
      pub_date: '2026-12-12T10:00:00Z',
      url: windows.bundle.browser_download_url,
      signature: 'sig',
    });
    expect(desktopUpdate(latest, 'x', 'sig', '1.2.0')).toBeNull();
    expect(desktopUpdate(latest, 'x', 'sig', '2.0.0')).toBeNull();
  });
});

describe('app sign-in hand-off', () => {
  const appOrigin = 'https://taleshelf.example';
  function fixture() {
    const stored = new Map<string, string>();
    const redis = {
      get: vi.fn(async (key: string) => stored.get(key) ?? null),
      set: vi.fn(async (key: string, value: string) => {
        stored.set(key, value);
        return 'OK';
      }),
      getdel: vi.fn(async (key: string) => {
        const value = stored.get(key) ?? null;
        stored.delete(key);
        return value;
      }),
      sadd: vi.fn(async () => 1),
      expire: vi.fn(async () => 1),
    };
    const db = { auditEvent: { create: vi.fn(async () => ({ id: 'a' })) } };
    const env = {
      APP_ORIGIN: appOrigin,
      AUTH_COOKIE_NAMESPACE: 'web',
      OIDC_CLIENT_ID: 'taleshelf-web',
      SESSION_ENCRYPTION_KEY: 'ab'.repeat(32),
    };
    const log = { warn: vi.fn(), info: vi.fn(), error: vi.fn() };
    const auth = new AuthService(env as never, db as never, redis as never, log as never);
    return { auth, stored, redis, db };
  }
  const verifier = 'v'.repeat(43);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const code = 'c'.repeat(43);
  function prepare(stored: Map<string, string>) {
    stored.set(
      'app-handoff:' + createHash('sha256').update(code).digest('hex'),
      JSON.stringify({
        challenge,
        platform: 'android',
        ttl: 3600,
        returnTo: '/library',
        session: {
          clientId: 'taleshelf-web',
          userId: 'u1',
          csrf: 'old',
          roles: [],
          idToken: 'x',
          sid: null,
          subject: 's',
          persistent: false,
        },
      }),
    );
  }
  const request = (body: unknown, origin = appOrigin) => ({
    get: (name: string) =>
      name === 'origin' ? origin : name === 'user-agent' ? androidUa : undefined,
    body,
  });
  const response = () => ({ cookie: vi.fn() });

  it('turns a valid code into a persistent app session in the WebView', async () => {
    const { auth, stored } = fixture();
    prepare(stored);
    const res = response();
    const result = await auth.exchangeAppHandoff(request({}) as never, res as never, {
      code,
      verifier,
    });
    expect(result).toEqual({ returnTo: '/library' });
    expect(res.cookie).toHaveBeenCalledWith(
      '__Host-taleshelf',
      expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      expect.objectContaining({ httpOnly: true, maxAge: 3_600_000 }),
    );
    const session = JSON.parse(
      [...stored.entries()].find(([key]) => key.startsWith('session:'))![1],
    ) as Record<string, unknown>;
    expect(session).toMatchObject({
      app: 'android',
      persistent: true,
      device: 'Taleshelf App · Android',
    });
    expect(session.csrf).not.toBe('old');
  });
  it('refuses a wrong verifier, a reused code and foreign origins', async () => {
    const { auth, stored } = fixture();
    prepare(stored);
    await expect(
      auth.exchangeAppHandoff(request({}) as never, response() as never, {
        code,
        verifier: 'w'.repeat(43),
      }),
    ).rejects.toThrow();
    // The failed attempt consumed the code: no second try with the right verifier.
    await expect(
      auth.exchangeAppHandoff(request({}) as never, response() as never, { code, verifier }),
    ).rejects.toThrow();
    prepare(stored);
    await expect(
      auth.exchangeAppHandoff(request({}, 'https://evil.example') as never, response() as never, {
        code,
        verifier,
      }),
    ).rejects.toThrow('CSRF');
  });
  it('requires a challenge for app sign-in but not for account steps', () => {
    const { auth } = fixture();
    const appRequest = (
      auth as unknown as {
        appRequest: (req: unknown, action?: string) => unknown;
      }
    ).appRequest.bind(auth);
    expect(appRequest({ query: {} })).toBeUndefined();
    expect(() => appRequest({ query: { app: 'android' } })).toThrow();
    expect(() => appRequest({ query: { app: 'symbian', app_challenge: challenge } })).toThrow();
    expect(appRequest({ query: { app: 'android', app_challenge: challenge } })).toEqual({
      platform: 'android',
      challenge,
    });
    expect(appRequest({ query: { app: 'windows' } }, 'security')).toEqual({ platform: 'windows' });
  });
  it('returns to mobile apps by scheme and to desktop apps through a page', () => {
    const { auth } = fixture();
    const appReturn = (
      auth as unknown as { appReturn: (platform: string, params: object) => string }
    ).appReturn.bind(auth);
    expect(appReturn('android', { code })).toBe(NATIVE_APP.scheme + ':/auth/callback?code=' + code);
    expect(appReturn('windows', { return: '//evil.example' })).toBe(
      '/auth/app-return?return=%2Flibrary',
    );
  });
});
