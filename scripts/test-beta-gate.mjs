import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { request as httpRequest } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

// Test the exact production snippet with fixture credentials, no public port and
// the local Keycloak upstream. Never read or mount the real environment file.
const source = readFileSync('infrastructure/deployment/Caddyfile', 'utf8');
const begin = source.indexOf('(beta_gate) {');
const end = source.indexOf('\n{$APP_HOST} {', begin);
assert.ok(begin >= 0 && end > begin, 'Cannot locate the production beta gate.');
const directory = resolve('.local/beta-gate-test');
mkdirSync(directory, { recursive: true });
const config = resolve(directory, 'Caddyfile');
writeFileSync(
  config,
  '{\n admin off\n auto_https off\n}\n' +
    source.slice(begin, end) +
    '\nhttp://:8080 {\n import beta_gate\n handle /realms/* {\n reverse_proxy identity:8080\n }\n @oauthFixture {\n method POST\n path /api/oauth/token /api/oauth/revoke\n }\n handle @oauthFixture {\n respond "OAuth fixture {http.request.header.Authorization}" 200\n }\n handle {\n respond "Private fixture {path}" 200\n }\n}\n',
);
const docker = (args) =>
  execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gateway = docker(['compose', 'ps', '-q', 'gateway']);
assert.match(gateway, /^[a-f0-9]{64}$/);
const image = docker(['inspect', '--format', '{{.Image}}', gateway]);
assert.match(image, /^sha256:[a-f0-9]{64}$/);
const identity = docker(['compose', 'ps', '-q', 'identity']);
assert.match(identity, /^[a-f0-9]{64}$/);
const networks = JSON.parse(
  docker(['inspect', '--format', '{{json .NetworkSettings.Networks}}', identity]),
);
const network = Object.keys(networks).find((name) => name.endsWith('_default'));
assert.ok(network, 'A healthy local identity service is required.');
const password = 'fixture-only-never-used';
const hash = docker([
  'run',
  '--rm',
  '--memory=128m',
  '--cpus=0.5',
  '--network',
  'none',
  image,
  'caddy',
  'hash-password',
  '--plaintext',
  password,
]);
const credentials = 'Basic ' + Buffer.from('beta:' + password).toString('base64');

function get(port, host, path, authorization, extra = {}, method = 'GET') {
  return new Promise((resolveResponse, reject) => {
    const request = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          Host: host,
          Accept: 'application/json',
          ...(authorization ? { Authorization: authorization } : {}),
          ...extra,
        },
      },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => (body += chunk));
        response.on('end', () =>
          resolveResponse({
            status: response.statusCode,
            challenge: response.headers['www-authenticate'] ?? '',
            body,
          }),
        );
      },
    );
    request.on('error', reject);
    request.setTimeout(5000, () => request.destroy(new Error('Gate probe timed out.')));
    request.end();
  });
}

for (const gate of ['on', 'off']) {
  let container;
  try {
    container = docker([
      'run',
      '-d',
      '--name',
      'taleshelf-beta-gate-' + randomBytes(5).toString('hex'),
      '--label',
      'taleshelf.audit=beta-gate',
      '--memory=128m',
      '--cpus=0.5',
      '--network',
      network,
      '-p',
      '127.0.0.1::8080',
      '-v',
      config.replaceAll('\\', '/') + ':/etc/caddy/Caddyfile:ro',
      '-e',
      'APP_HOST=app.validation.invalid',
      '-e',
      'IDENTITY_HOST=identity.validation.invalid',
      '-e',
      'BETA_USER=beta',
      '-e',
      'BETA_GATE=' + gate,
      '-e',
      'BETA_PASSWORD_HASH=' + hash,
      image,
    ]);
    assert.match(container, /^[a-f0-9]{64}$/);
    const ports = JSON.parse(
      docker(['inspect', '--format', '{{json .NetworkSettings.Ports}}', container]),
    );
    const port = Number(ports['8080/tcp'][0].HostPort);
    for (let attempt = 0; ; attempt++) {
      try {
        await get(port, 'app.validation.invalid', '/private');
        break;
      } catch (error) {
        if (attempt === 20) throw error;
        await delay(100);
      }
    }
    if (gate === 'off') {
      assert.equal((await get(port, 'app.validation.invalid', '/private')).status, 200);
      assert.equal(
        (await get(port, 'app.validation.invalid', '/private', 'Bearer invalid')).status,
        200,
      );
      continue;
    }
    for (const host of [
      'app.validation.invalid',
      'support.validation.invalid',
      'identity.validation.invalid',
    ]) {
      for (const path of [
        '/private',
        '/realms/taleshelf/protocol/openid-connect/registrations',
        '/realms/taleshelf/account/../protocol/openid-connect/registrations',
        '/realms/taleshelf/account/%252e%252e/protocol/openid-connect/registrations',
      ]) {
        for (const auth of [undefined, 'Bearer invalid']) {
          const response = await get(port, host, path, auth);
          assert.equal(response.status, 401, host + path + ': beta gate bypass');
          assert.match(response.challenge, /Basic.*Taleshelf Beta/);
        }
      }
      assert.equal((await get(port, host, '/private', credentials)).status, 200);
    }
    // Capability links and the assets of the invitation page open on the app host only.
    const token = 'A'.repeat(42) + '_';
    const capabilities = [
      '/invite/' + token,
      '/api/invites/' + token,
      '/api/invites/' + token + '/response',
      '/api/invites/' + token + '/ics',
      '/api/calendar/ical/' + token + '.ics',
      '/api/auth/session',
      '/api/users/0b5c2f6e-1d2a-4c3b-9e8f-7a6b5c4d3e2f/images/avatar?v=3',
      '/icon.svg',
      '/manifest.webmanifest',
      '/sw.js',
      '/offline.html',
      '/icons/maskable-512.png',
      '/fonts/figtree-latin.woff2',
      '/_next/static/chunks/app/invite/%5Btoken%5D/page-0a1b2c.js',
      '/_next/static/css/app-0a1b2c.css',
      '/api/apps/desktop/update/windows/x86_64/0.1.0',
      '/api/apps/desktop/update/darwin/aarch64/1.12.3',
    ];
    for (const [path, method] of [
      ['/api/oauth/token', 'POST'],
      ['/api/oauth/revoke', 'POST'],
      ['/api/oauth/token', 'OPTIONS'],
      ['/api/v1/me/library', 'GET'],
      ['/api/v1/me/history', 'OPTIONS'],
      ['/.well-known/oauth-authorization-server', 'GET'],
    ]) {
      assert.equal(
        (await get(port, 'app.validation.invalid', path, undefined, {}, method)).status,
        200,
      );
      assert.equal(
        (await get(port, 'support.validation.invalid', path, undefined, {}, method)).status,
        401,
      );
    }
    const clientCredential =
      'Basic ' + Buffer.from('oauth-client:fixture-secret').toString('base64');
    const tokenResponse = await get(
      port,
      'app.validation.invalid',
      '/api/oauth/token',
      clientCredential,
      {},
      'POST',
    );
    assert.equal(tokenResponse.body, 'OAuth fixture ' + clientCredential);
    for (const path of [
      '/api/oauth/authorize',
      '/api/oauth/consent',
      '/api/oauth/token',
      '/api/developer/apps',
    ]) {
      assert.equal((await get(port, 'app.validation.invalid', path)).status, 401);
    }
    for (const path of capabilities) {
      const open = await get(port, 'app.validation.invalid', path);
      assert.equal(open.status, 200, path + ': capability link must pass the beta gate');
      for (const host of ['support.validation.invalid', 'identity.validation.invalid'])
        assert.equal((await get(port, host, path)).status, 401, host + path + ': opened');
    }
    for (const path of [
      '/invite/' + token.slice(1),
      '/invite/' + token + 'A',
      '/invite/' + token + '/../../private',
      '/invite/' + token + '/%2e%2e/%2e%2e/private',
      '/invite/' + token + '%2f..%2f..%2fprivate',
      '/api/invites/' + token + '/other',
      '/api/invites/' + token + '/ics/../../../me',
      '/api/calendar/ical/' + token,
      '/api/calendar/ical/' + token + '.ics/../../../me',
      '/api/users/0b5c2f6e-1d2a-4c3b-9e8f-7a6b5c4d3e2f/images/banner',
      '/api/auth/session/../../me',
      '/_next/static/../../private',
      '/_next/static/%2e%2e/%2e%2e/private',
      '/_next/static/.hidden',
      '/fonts/../private',
      '/icons/../private',
      '/icons/sub/icon.png',
      '/sw.js/../private',
      '/_beta/prefetch-locked/../../private',
      '/api/apps/downloads',
      '/api/apps/desktop/update/windows/x86_64/0.1',
      '/api/apps/desktop/update/android/x86_64/0.1.0',
      '/api/apps/desktop/update/windows/x86_64/0.1.0/../../../../../me',
      '/api/apps/desktop/update/windows/x86_64/0.1.0%2f..%2f..%2fme',
    ]) {
      const response = await get(port, 'app.validation.invalid', path);
      assert.equal(response.status, 401, path + ': beta gate bypass');
      assert.match(response.challenge, /Basic.*Taleshelf Beta/);
    }
    // A guest's background prefetch lands on an empty path instead of a password dialog.
    const prefetch = { 'Next-Router-Prefetch': '1', RSC: '1' };
    const guestPrefetch = await get(
      port,
      'app.validation.invalid',
      '/private',
      undefined,
      prefetch,
    );
    assert.equal(guestPrefetch.status, 200);
    assert.equal(guestPrefetch.body, 'Private fixture /_beta/prefetch-locked');
    const memberPrefetch = await get(
      port,
      'app.validation.invalid',
      '/private',
      credentials,
      prefetch,
    );
    assert.equal(memberPrefetch.body, 'Private fixture /private');
    const wrongPrefetch = await get(
      port,
      'app.validation.invalid',
      '/private',
      'Basic ' + Buffer.from('beta:wrong').toString('base64'),
      prefetch,
    );
    assert.equal(wrongPrefetch.status, 401, 'invalid Basic credentials on a prefetch');
    for (const host of ['support.validation.invalid', 'identity.validation.invalid'])
      assert.equal((await get(port, host, '/private', undefined, prefetch)).status, 401);
    const account = await get(
      port,
      'identity.validation.invalid',
      '/realms/taleshelf/account/',
      'Bearer invalid',
    );
    assert.ok(
      [401, 403].includes(account.status),
      'Keycloak must reject an invalid account API token (HTTP ' + account.status + ').',
    );
    assert.doesNotMatch(account.challenge, /Taleshelf Beta/);
    console.log(
      'PASS: beta gate rejects missing/fake Bearer credentials and traversal on all hosts; valid Basic works; capability links and guest prefetches stay on the app host; Keycloak enforces account-token validation.',
    );
  } finally {
    if (container && /^[a-f0-9]{64}$/.test(container)) docker(['rm', '-f', container]);
  }
}
console.log('PASS: BETA_GATE=off opens the public routing as configured.');
