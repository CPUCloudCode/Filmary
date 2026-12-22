import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { localOnly, member, origin, removeSubjects } from './book-accounts';
import { expect, test, type Page } from './fixtures';
import type { DeveloperClientView } from '../../packages/contracts/src/index.js';

const localCallback = 'http://127.0.0.1:49153/oauth/callback?source=taleshelf';
const secureCallback = 'https://oauth-client.example/callback';
const tokenPath = '/api/oauth/token';

function flow(clientId: string, callback: string, scope: string) {
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(16).toString('base64url');
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callback,
    response_type: 'code',
    scope,
    state,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
  return { params, state, verifier, url: '/api/oauth/authorize?' + params };
}

async function callbackOn(page: Page, destination: string) {
  await page.route(destination.split('?')[0]! + '**', (route) =>
    route.fulfill({ contentType: 'text/plain', body: 'OAuth client callback' }),
  );
}

async function decision(page: Page, destination: string, approved: boolean) {
  await page.getByRole('button', { name: approved ? 'Zugriff erlauben' : 'Ablehnen' }).click();
  await page.waitForURL(destination.split('?')[0]! + '**');
  return new URL(page.url()).searchParams;
}

test.beforeEach(() => localOnly());
test.afterEach(async ({ request, browser }) => {
  await Promise.all(browser.contexts().map((context) => context.close()));
  await removeSubjects(request);
});

test('DEV client uses browser consent, tester membership and rotating scoped access', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const owner = await member(browser, request);
  const tester = await member(browser, request);
  const catalog = await request
    .get('/api/catalog?type=MOVIE&list=popular')
    .then((response) => response.json());
  const media: { id: string } | undefined = catalog.configured ? catalog.items[0] : undefined;
  if (media) {
    expect((await request.get('/api/catalog/' + media.id)).ok()).toBe(true);
    for (const [member, date] of [
      [owner, '2024-01-03'],
      [tester, '2024-01-02'],
      [tester, '2024-01-01'],
    ] as const) {
      const logged = await member.page.request.post('/api/tracking/' + media.id + '/watches', {
        headers: member.headers,
        data: { idempotencyKey: randomUUID(), watchedAt: date, place: 'HOME' },
      });
      expect(logged.status()).toBe(200);
    }
  }
  await owner.page.goto('/settings?section=developer');
  await owner.page.getByRole('button', { name: 'Neue App' }).click();
  const creation = owner.page.getByRole('dialog', { name: 'Neue OAuth-App' });
  await creation.getByLabel('App-Name').fill('OAuth DEV fixture');
  // Each rejected callback line is explained before anything is sent.
  await creation.getByLabel('Callback-URLs').fill('http://example.com/callback');
  await expect(creation.getByText('Zeile 1: HTTP ist nur für localhost')).toBeVisible();
  await creation.getByLabel('Callback-URLs').fill(localCallback);
  await creation.getByRole('checkbox', { name: /Sichtungsverlauf/ }).check();
  await creation.getByRole('button', { name: 'App erstellen' }).click();
  const created = owner.page.getByRole('dialog', { name: 'App erstellt' });
  const clientId = await created.getByLabel('Client-ID', { exact: true }).inputValue();
  await owner.page.keyboard.press('Escape');
  await expect(created).toBeHidden();
  const app = owner.page
    .locator('details')
    .filter({ has: owner.page.locator('summary', { hasText: 'OAuth DEV fixture' }) })
    .first();
  await expect(app.getByLabel('Client-ID', { exact: true })).toHaveValue(clientId);
  await expect(app.getByLabel('Beispiel-Autorisierungs-URL', { exact: true })).toHaveValue(
    new RegExp('client_id=' + clientId),
  );
  const OAuth = flow(clientId, localCallback, 'history:read');

  const discovery = await request.get('/.well-known/oauth-authorization-server');
  expect(discovery.status()).toBe(200);
  expect(await discovery.json()).toMatchObject({
    issuer: origin,
    token_endpoint: origin + tokenPath,
    code_challenge_methods_supported: ['S256'],
  });
  const preflight = await request.fetch('/api/v1/me/history', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://oauth-client.example',
      'Access-Control-Request-Headers': 'authorization',
    },
  });
  expect(preflight.status()).toBe(204);
  expect(preflight.headers()['access-control-allow-origin']).toBe('*');
  expect((await owner.page.request.get('/api/v1/me/history')).status()).toBe(401);
  expect(
    (await owner.page.request.post('/api/developer/apps/' + clientId + '/testers')).status(),
  ).toBe(403);
  expect(
    (
      await tester.page.request.delete('/api/developer/apps/' + clientId, {
        headers: tester.headers,
      })
    ).status(),
  ).toBe(404);

  const wrongCallback = new URLSearchParams(OAuth.params);
  wrongCallback.set('redirect_uri', localCallback + 'x');
  const mismatch = await owner.page.request.get('/api/oauth/authorize?' + wrongCallback, {
    maxRedirects: 0,
  });
  expect(mismatch.status()).toBe(400);
  expect(mismatch.headers().location).toBeUndefined();
  const notInvited = await tester.page.request.get(OAuth.url, { maxRedirects: 0 });
  expect(new URL(notInvited.headers().location!).searchParams.get('error')).toBe('access_denied');

  await app.getByRole('button', { name: 'Testkonto einladen' }).click();
  const receipt = owner.page.getByRole('dialog', { name: 'Einladungslink' });
  const inviteUrl = await receipt.getByLabel('Einladungslink', { exact: true }).inputValue();
  await tester.page.goto(inviteUrl);
  await tester.page.getByRole('button', { name: 'Einladung annehmen' }).click();
  await expect(tester.page.getByRole('status')).toContainText('Du kannst die App jetzt testen.');
  const invite = new URL(inviteUrl).searchParams.get('invite');
  expect(
    (
      await tester.page.request.post('/api/developer/testers/accept', {
        headers: tester.headers,
        data: { invite },
      })
    ).status(),
  ).toBe(404);

  // With the Taleshelf cookie removed, the OAuth request survives a round trip through Keycloak.
  await tester.context.clearCookies({ name: 'taleshelf_session' });
  await callbackOn(tester.page, localCallback);
  await tester.page.goto(OAuth.url);
  await expect(tester.page).toHaveURL(/\/oauth\/consent\?request=/);
  await expect(
    tester.page.getByText('Die Freigabe umfasst auch deine privaten Einträge', { exact: false }),
  ).toBeVisible();
  const requestId = new URL(tester.page.url()).searchParams.get('request');
  const wrongBrowser = await owner.page.request.get('/api/oauth/consent?request=' + requestId);
  expect(wrongBrowser.status()).toBe(404);
  const callback = await decision(tester.page, localCallback, true);
  expect(callback.get('state')).toBe(OAuth.state);
  expect(callback.get('iss')).toBe(origin);
  expect(callback.get('source')).toBe('taleshelf');
  expect(callback.get('code')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const form = {
    grant_type: 'authorization_code',
    client_id: clientId,
    code: callback.get('code')!,
    redirect_uri: localCallback,
    code_verifier: OAuth.verifier,
  };
  const badProof = await request.post(tokenPath, {
    form: { ...form, code_verifier: randomBytes(32).toString('base64url') },
  });
  expect(await badProof.json()).toEqual({ error: 'invalid_grant' });
  const tokens = await request.post(tokenPath, { form });
  expect(tokens.status()).toBe(200);
  expect(tokens.headers()['cache-control']).toBe('no-store');
  const original = await tokens.json();
  const bearer = (access: string) => ({ Authorization: 'Bearer ' + access });
  const history = await request.get('/api/v1/me/history?limit=1&userId=other', {
    headers: bearer(original.access_token),
  });
  expect(history.status()).toBe(200);
  const first = await history.json();
  if (media) {
    expect(first.items).toEqual([
      {
        id: expect.any(String),
        mediaId: media.id,
        episodeId: null,
        watchedAt: '2024-01-02T12:00:00.000Z',
        datePrecision: 'DAY',
        backfill: false,
      },
    ]);
    const next = await request.get(
      '/api/v1/me/history?limit=1&cursor=' + encodeURIComponent(first.next_cursor),
      {
        headers: bearer(original.access_token),
      },
    );
    expect(await next.json()).toMatchObject({
      items: [{ watchedAt: '2024-01-01T12:00:00.000Z' }],
      next_cursor: null,
    });
  } else {
    expect(first).toEqual({ items: [], next_cursor: null });
  }
  expect(
    (await request.get('/api/v1/me/library', { headers: bearer(original.access_token) })).status(),
  ).toBe(403);
  expect(
    (await request.get('/api/library', { headers: bearer(original.access_token) })).status(),
  ).toBe(401);
  const refresh = {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: original.refresh_token,
  };
  const rotated = await request.post(tokenPath, { form: refresh });
  expect(rotated.status()).toBe(200);
  const replacement = await rotated.json();
  expect(replacement.refresh_token).not.toBe(original.refresh_token);
  expect((await request.post(tokenPath, { form: refresh })).status()).toBe(400);
  expect(
    (
      await request.get('/api/v1/me/history', { headers: bearer(replacement.access_token) })
    ).status(),
  ).toBe(401);

  // An exhausted DEV allowlist counts outstanding invites and cannot race over the limit.
  const invites = await Promise.all(
    Array.from({ length: 9 }, () =>
      owner.page.request.post('/api/developer/apps/' + clientId + '/testers', {
        headers: owner.headers,
      }),
    ),
  );
  expect(invites.map((response) => response.status()).sort()).toEqual([
    201, 201, 201, 201, 201, 201, 201, 201, 409,
  ]);
  expect(
    (
      await owner.page.request.delete('/api/developer/apps/' + clientId + '/testers/1', {
        headers: owner.headers,
      })
    ).status(),
  ).toBe(204);
  const removed = await tester.page.request.get(OAuth.url, { maxRedirects: 0 });
  expect(new URL(removed.headers().location!).searchParams.get('error')).toBe('access_denied');
  expect(
    (
      await owner.page.request.delete('/api/developer/apps/' + clientId, { headers: owner.headers })
    ).status(),
  ).toBe(204);
});

test('PROD client requires TLS callbacks and a confidential secret, with immediate user revocation', async ({
  browser,
  request,
}) => {
  test.setTimeout(90_000);
  const owner = await member(browser, request);
  const input = {
    name: 'OAuth PROD fixture',
    environment: 'PROD',
    type: 'CONFIDENTIAL',
    redirectUris: [localCallback],
    scopes: ['library:read', 'history:read'],
  };
  const appsPath = '/api/developer/apps';
  expect(
    (await owner.page.request.post(appsPath, { headers: owner.headers, data: input })).status(),
  ).toBe(400);
  const registered = await owner.page.request.post(appsPath, {
    headers: owner.headers,
    data: { ...input, redirectUris: [secureCallback] },
  });
  expect(registered.status()).toBe(201);
  const { client, secret } = (await registered.json()) as {
    client: DeveloperClientView;
    secret: string;
  };
  const list = await owner.page.request.get(appsPath);
  expect((await list.text()).includes(secret)).toBe(false);
  await callbackOn(owner.page, secureCallback);
  const authorization = flow(client.id, secureCallback, 'library:read history:read');
  await owner.page.goto(authorization.url);
  const denied = await decision(owner.page, secureCallback, false);
  expect(denied.get('error')).toBe('access_denied');
  expect(denied.get('code')).toBeNull();

  await owner.page.goto(authorization.url);
  const allowed = await decision(owner.page, secureCallback, true);
  const form = {
    grant_type: 'authorization_code',
    code: allowed.get('code')!,
    redirect_uri: secureCallback,
    code_verifier: authorization.verifier,
  };
  expect(
    (await request.post(tokenPath, { form: { ...form, client_id: client.id } })).status(),
  ).toBe(401);
  const headers = {
    Authorization: 'Basic ' + Buffer.from(client.id + ':' + secret).toString('base64'),
  };
  const exchanged = await request.post(tokenPath, { form, headers });
  expect(exchanged.status()).toBe(200);
  const access = { Authorization: 'Bearer ' + (await exchanged.json()).access_token };
  expect(await (await request.get('/api/v1/me/library', { headers: access })).json()).toEqual({
    items: [],
    next_cursor: null,
  });
  await owner.page.goto('/settings?section=developer');
  const connection = owner.page.locator('.developer-grants li', { hasText: 'OAuth PROD fixture' });
  await expect(connection).toContainText('Zuletzt aktiv');
  await expect(connection).toContainText('Bibliothek, Bewertungen und Favoriten lesen');
  await owner.page.getByRole('button', { name: 'Zugriff widerrufen' }).click();
  await owner.page.getByRole('dialog').getByRole('button', { name: 'Zugriff widerrufen' }).click();
  await expect(owner.page.getByText('Du hast noch keine externe App freigegeben.')).toBeVisible();
  expect((await request.get('/api/v1/me/library', { headers: access })).status()).toBe(401);
  expect((await request.post(tokenPath, { form, headers })).status()).toBe(400);
  expect(
    (
      await owner.page.request.delete(appsPath + '/' + client.id, { headers: owner.headers })
    ).status(),
  ).toBe(204);
});

test('personal access tokens read only the own scoped data until revoked', async ({
  browser,
  request,
}) => {
  test.setTimeout(90_000);
  const owner = await member(browser, request);
  const page = owner.page;
  expect(
    (
      await page.request.post('/api/developer/tokens', {
        headers: owner.headers,
        data: { name: 'Forever', scopes: ['library:read'], days: 3650 },
      })
    ).status(),
  ).toBe(400);

  await page.goto('/settings?section=developer');
  await page.getByRole('button', { name: 'Neuer Token' }).click();
  const form = page.getByRole('dialog', { name: 'Neuer Token' });
  await form.getByLabel('Name').fill('Backup script');
  await form.getByRole('radio', { name: '7 Tage' }).check();
  await form.getByRole('checkbox', { name: /Bibliothek, Bewertungen/ }).check();
  await form.getByRole('button', { name: 'Token erstellen' }).click();
  const shown = page.getByRole('dialog', { name: 'Token erstellt' });
  const token = await shown.getByLabel('Zugriffstoken', { exact: true }).inputValue();
  expect(token).toMatch(/^fpat_[A-Za-z0-9_-]{43}$/);
  await page.keyboard.press('Escape');

  const bearer = { Authorization: 'Bearer ' + token };
  const library = await request.get('/api/v1/me/library?userId=other', { headers: bearer });
  expect(library.status()).toBe(200);
  expect(await library.json()).toEqual({ items: [], next_cursor: null });
  const history = await request.get('/api/v1/me/history', { headers: bearer });
  expect(history.status()).toBe(403);
  expect(history.headers()['www-authenticate']).toContain('insufficient_scope');
  expect((await request.get('/api/library', { headers: bearer })).status()).toBe(401);

  const listed = await page.request.get('/api/developer/tokens');
  const [view] = await listed.json();
  expect(view).toMatchObject({ name: 'Backup script', scopes: ['library:read'] });
  expect(view.lastUsedAt).not.toBeNull();
  expect(JSON.stringify(view)).not.toContain(token.slice(5));
  const lifetime = new Date(view.expiresAt).getTime() - new Date(view.createdAt).getTime();
  expect(Math.round(lifetime / 86_400_000)).toBe(7);

  await page.reload();
  const row = page.locator('.developer-tokens li', { hasText: 'Backup script' });
  await expect(row).toContainText('Zuletzt aktiv');
  await row.getByRole('button', { name: 'Widerrufen' }).click();
  await page
    .getByRole('dialog', { name: 'Widerrufen' })
    .getByRole('button', { name: 'Widerrufen' })
    .click();
  await expect(page.getByText('Du hast keine aktiven Zugriffstokens.')).toBeVisible();
  expect((await request.get('/api/v1/me/library', { headers: bearer })).status()).toBe(401);
});
