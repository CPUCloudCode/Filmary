import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { request as httpRequest } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { URLSearchParams } from 'node:url';

// Test the exact production snippet and the API's password page with a fixture password, no public
// port and the local Keycloak upstream. Never read or mount the real environment file. The API
// runs in a container of its own from the local image with an empty Redis, so the attempt counters of
// the running stack stay untouched.
const source = readFileSync('infrastructure/deployment/Caddyfile', 'utf8');
const begin = source.indexOf('(beta_gate) {');
const end = source.indexOf('\n{$APP_HOST} {', begin);
assert.ok(begin >= 0 && end > begin, 'Cannot locate the production beta gate.');
const directory = resolve('.local/beta-gate-test');
mkdirSync(directory, { recursive: true });
const config = resolve(directory, 'Caddyfile');
const run = randomBytes(5).toString('hex');
const apiName = 'taleshelf-beta-gate-api-' + run;
const redisName = 'taleshelf-beta-gate-redis-' + run;
const snippet = source.slice(begin, end);
assert.equal(snippet.split('api:4000').length, 2, 'The gate must ask the API exactly once.');
writeFileSync(
  config,
  '{\n admin off\n auto_https off\n}\n' +
    snippet.replace('api:4000', apiName + ':4000') +
    '\nhttp://:8080 {\n import beta_gate\n handle /realms/* {\n reverse_proxy identity:8080\n }\n @oauthFixture {\n method POST\n path /api/oauth/token /api/oauth/revoke\n }\n handle @oauthFixture {\n respond "OAuth fixture {http.request.header.Authorization}" 200\n }\n @gate path /alpha /alpha/enter /api/alpha/*\n handle @gate {\n reverse_proxy ' +
    apiName +
    ':4000\n }\n @echo path /echo\n handle @echo {\n respond "Echo {method} {http.request.body}" 200\n }\n handle {\n respond "Private fixture {path}" 200\n }\n}\n',
);
const docker = (args) =>
  execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gateway = docker(['compose', 'ps', '-q', 'gateway']);
assert.match(gateway, /^[a-f0-9]{64}$/);
const image = docker(['inspect', '--format', '{{.Image}}', gateway]);
assert.match(image, /^sha256:[a-f0-9]{64}$/);
const redis = docker(['compose', 'ps', '-q', 'redis']);
assert.match(redis, /^[a-f0-9]{64}$/);
const redisImage = docker(['inspect', '--format', '{{.Image}}', redis]);
const identity = docker(['compose', 'ps', '-q', 'identity']);
assert.match(identity, /^[a-f0-9]{64}$/);
const networks = JSON.parse(
  docker(['inspect', '--format', '{{json .NetworkSettings.Networks}}', identity]),
);
const network = Object.keys(networks).find((name) => name.endsWith('_default'));
assert.ok(network, 'A healthy local identity service is required.');
const password = 'fixture-only-never-used';
const salt = randomBytes(16);
const hash = `scrypt.${salt.toString('base64url')}.${scryptSync(password, salt, 32).toString('base64url')}`;
const app = 'app.validation.invalid';
const support = 'support.validation.invalid';
const identityHost = 'identity.validation.invalid';
const locked = (response, label) => {
  assert.equal(response.status, 401, label + ': gate bypass');
  assert.equal(JSON.parse(response.body).code, 'ALPHA_LOCKED', label);
};

function get(port, host, path, authorization, extra = {}, method = 'GET', content) {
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
            location: response.headers.location ?? '',
            cookie: response.headers['set-cookie']?.[0] ?? '',
            body,
          }),
        );
      },
    );
    request.on('error', reject);
    request.setTimeout(5000, () => request.destroy(new Error('Gate probe timed out.')));
    request.end(content);
  });
}

for (const gate of ['on', 'off']) {
  let container;
  try {
    docker([
      'run',
      '-d',
      '--name',
      redisName,
      '--label',
      'taleshelf.audit=beta-gate',
      '--memory=128m',
      '--cpus=0.5',
      '--network',
      network,
      redisImage,
      'redis-server',
      '--save',
      '',
    ]);
    docker([
      'compose',
      'run',
      '-d',
      '--no-deps',
      '--name',
      apiName,
      ...Object.entries({
        REDIS_URL: 'redis://' + redisName + ':6379',
        CACHE_REDIS_URL: 'redis://' + redisName + ':6379',
        BETA_GATE: gate,
        BETA_PASSWORD_HASH: hash,
        APP_ORIGIN: 'https://' + app,
        SUPPORT_ORIGIN: 'https://' + support,
        OIDC_ISSUER: 'https://' + identityHost + '/realms/taleshelf',
      }).flatMap(([name, value]) => ['-e', name + '=' + value]),
      'api',
    ]);
    container = docker([
      'run',
      '-d',
      '--name',
      'taleshelf-beta-gate-' + run,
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
      'BETA_GATE=' + gate,
      image,
    ]);
    assert.match(container, /^[a-f0-9]{64}$/);
    const ports = JSON.parse(
      docker(['inspect', '--format', '{{json .NetworkSettings.Ports}}', container]),
    );
    const port = Number(ports['8080/tcp'][0].HostPort);
    for (let attempt = 0; ; attempt++) {
      try {
        // 502 until the API of this test listens.
        const { status } = await get(port, app, '/alpha');
        assert.ok(status < 500, 'The API of this test did not start (HTTP ' + status + ').');
        break;
      } catch (error) {
        if (attempt === 120) throw error;
        await delay(250);
      }
    }
    if (gate === 'off') {
      assert.equal((await get(port, 'app.validation.invalid', '/private')).status, 200);
      assert.equal(
        (await get(port, 'app.validation.invalid', '/private', 'Bearer invalid')).status,
        200,
      );
      assert.equal((await get(port, app, '/alpha')).location, 'https://' + app + '/');
      continue;
    }
    // Entering the password: only from the page itself, only with the right one.
    const enter = (value, origin = 'https://' + app, next = '/library') =>
      get(
        port,
        app,
        '/alpha',
        undefined,
        { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
        'POST',
        new URLSearchParams({ password: value, next }).toString(),
      );
    for (const response of [
      await enter('wrong'),
      await enter(''),
      await enter(password, 'https://evil.example'),
    ]) {
      assert.equal(response.status, 303);
      assert.equal(response.cookie, '');
      assert.ok(response.location.startsWith('https://' + app + '/alpha?'));
    }
    const unlocked = await enter(password, undefined, 'https://evil.example/');
    assert.equal(unlocked.location, 'https://' + app + '/', 'open redirect');
    assert.match(unlocked.cookie, /^__Secure-taleshelf_alpha=v1\..*Domain=validation\.invalid/);
    assert.match(unlocked.cookie, /; HttpOnly; Secure; SameSite=Lax$/);
    const access = { Cookie: unlocked.cookie.split(';')[0] };
    const forged = [
      '__Secure-taleshelf_alpha=v1.9999999999.' + 'A'.repeat(43),
      access.Cookie.slice(0, -1) + (access.Cookie.endsWith('A') ? 'B' : 'A') + 'x',
      access.Cookie.replace('__Secure-', ''),
    ];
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
          locked(await get(port, host, path, auth), host + path);
        }
      }
      locked(
        await get(
          port,
          host,
          '/private',
          'Basic ' + Buffer.from('beta:' + password).toString('base64'),
        ),
        host + ' with the password as basic auth',
      );
      for (const cookie of forged)
        locked(await get(port, host, '/private', undefined, { Cookie: cookie }), host + ' forged');
      locked(await get(port, host, '/echo', undefined, {}, 'POST', 'secret'), host + ' POST');
      assert.equal((await get(port, host, '/private', undefined, access)).status, 200);
      assert.equal(
        (await get(port, host, '/echo', undefined, access, 'POST', 'kept')).body,
        'Echo POST kept',
        'the check must not swallow the request body',
      );
      // Pages lead to the password page and remember the address, whatever a client claims.
      const page = await get(port, host, '/realms/taleshelf/x?a=1&b=2', undefined, {
        Accept: 'text/html',
        'X-Forwarded-Host': 'evil.example',
        'X-Forwarded-Uri': '/icon.svg',
        'X-Forwarded-Method': 'POST',
      });
      assert.equal(page.status, 303);
      const target = new URL(page.location);
      assert.equal(target.origin + target.pathname, 'https://' + app + '/alpha');
      assert.equal(
        target.searchParams.get('next'),
        'https://' + host + '/realms/taleshelf/x?a=1&b=2',
      );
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
      '/alpha/../private',
      '/alpha/enter/../../private',
      '/alpha/enter/other',
      '/alphabet',
      '/api/alpha/check',
      '/api/alpha/ticket',
      '/api/apps/downloads',
      '/api/apps/desktop/update/windows/x86_64/0.1',
      '/api/apps/desktop/update/android/x86_64/0.1.0',
      '/api/apps/desktop/update/windows/x86_64/0.1.0/../../../../../me',
      '/api/apps/desktop/update/windows/x86_64/0.1.0%2f..%2f..%2fme',
    ]) {
      locked(await get(port, app, path), path);
    }
    // Messengers building a link preview ask without saying what they want. They end up on the
    // password page, which describes Taleshelf; data and other methods stay locked.
    const messenger = { Accept: '*/*', 'User-Agent': 'WhatsApp/2.23.20.0' };
    const shared = await get(port, app, '/movies/550', undefined, messenger);
    assert.equal(shared.status, 303);
    const preview = new URL(shared.location);
    assert.equal(preview.pathname, '/alpha');
    const { status, body } = await get(
      port,
      app,
      preview.pathname + preview.search,
      undefined,
      messenger,
    );
    assert.equal(status, 200);
    const picture = /property="og:image" content="([^"]+)"/.exec(body)?.[1];
    assert.equal(picture, 'https://' + app + '/icons/share-preview.png');
    assert.equal(
      (await get(port, app, new URL(picture).pathname, undefined, messenger)).status,
      200,
      'preview picture',
    );
    for (const path of ['/api/me', '/robots.txt'])
      locked(await get(port, app, path, undefined, messenger), path + ' for a messenger');
    locked(await get(port, app, '/private', undefined, messenger, 'POST', 'x'), 'messenger POST');
    // Background prefetches of a guest get the plain answer, never the password page.
    locked(
      await get(port, app, '/private', undefined, {
        'Next-Router-Prefetch': '1',
        RSC: '1',
        Accept: 'text/html',
      }),
      'prefetch',
    );
    // An unlocked app opens the system browser with a ticket that works exactly once.
    const ticket = (headers) =>
      get(
        port,
        app,
        '/api/alpha/ticket',
        undefined,
        { Origin: 'https://' + app, 'Content-Type': 'application/json', ...headers },
        'POST',
        JSON.stringify({ next: '/api/auth/login?app=android' }),
      );
    locked(await ticket({}), 'ticket without access');
    assert.equal((await ticket({ ...access, Origin: 'https://evil.example' })).status, 401);
    const url = new URL(JSON.parse((await ticket(access)).body).url);
    const first = await get(port, app, url.pathname + url.search);
    assert.equal(first.location, 'https://' + app + '/api/auth/login?app=android');
    assert.match(first.cookie, /^__Secure-taleshelf_alpha=v1\./);
    const second = await get(port, app, url.pathname + url.search);
    assert.equal(second.cookie, '');
    assert.ok(second.location.startsWith('https://' + app + '/alpha?'));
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
    assert.doesNotMatch(account.body, /ALPHA_LOCKED/);
    // Guessing: the address is locked out for a while, even with the right password.
    for (let attempt = 0; attempt < 20; attempt++) await enter('wrong');
    const limited = await enter(password);
    assert.equal(limited.cookie, '');
    assert.match(limited.location, /error=wait/);
    console.log(
      'PASS: the password gate rejects missing, forged and basic/bearer credentials and traversal on all hosts; the password, its cookie and one-time app tickets open them; guessing is limited; capability links stay on the app host; Keycloak enforces account-token validation.',
    );
  } finally {
    if (container && /^[a-f0-9]{64}$/.test(container)) docker(['rm', '-f', container]);
    docker(['rm', '-f', apiName, redisName]);
  }
}
console.log('PASS: BETA_GATE=off opens the public routing as configured.');
