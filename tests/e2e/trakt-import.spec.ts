import { test, expect, type APIRequestContext, type Browser } from './fixtures';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const origin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
const identity = process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181';
const subjects: string[] = [];
const password = randomBytes(24).toString('hex');

async function admin(request: APIRequestContext) {
  const result = await request.post(identity + '/realms/master/protocol/openid-connect/token', {
    form: {
      client_id: 'admin-cli',
      grant_type: 'password',
      username: process.env.KEYCLOAK_ADMIN ?? '',
      password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? '',
    },
  });
  expect(result.ok()).toBeTruthy();
  return { Authorization: 'Bearer ' + (await result.json()).access_token };
}
async function member(browser: Browser, request: APIRequestContext) {
  const username = 'tk_' + randomBytes(5).toString('hex');
  const result = await request.post(identity + '/admin/realms/filmary/users', {
    headers: await admin(request),
    data: {
      username,
      email: username + '@example.test',
      emailVerified: true,
      enabled: true,
      credentials: [{ type: 'password', value: password, temporary: false }],
    },
  });
  expect(result.status()).toBe(201);
  subjects.push(result.headers().location!.split('/').at(-1)!);
  const context = await browser.newContext({
    baseURL: origin,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    viewport: { width: 1360, height: 960 },
  });
  const page = await context.newPage();
  for (let attempt = 0; attempt < 3; attempt++) {
    const login = await page.goto('/api/auth/login?returnTo=/');
    if (login?.status() !== 429) break;
    const seconds = Math.min(120, Math.max(1, Number(login.headers()['retry-after']) || 60));
    await new Promise((resolve) => setTimeout(resolve, (seconds + 1) * 1000));
  }
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + '/');
  const session = await page.request.get('/api/auth/session').then((r) => r.json());
  return {
    context,
    page,
    username: session.user.username as string,
    headers: { Origin: origin, 'x-csrf-token': session.csrfToken as string },
  };
}
test.beforeAll(() => {
  if (
    ![origin, identity].every((url) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname))
  )
    throw Error('Local fixtures only.');
});
test.afterAll(async ({ request }) => {
  await mkdir('test-results', { recursive: true });
  const previous = JSON.parse(
    await readFile('test-results/identity-subjects.json', 'utf8').catch(() => '[]'),
  ) as string[];
  await writeFile(
    'test-results/identity-subjects.json',
    JSON.stringify([...new Set([...previous, ...subjects])]),
  );
  for (const subject of subjects)
    await request.delete(identity + '/admin/realms/filmary/users/' + subject, {
      headers: await admin(request),
    });
});

const traktFile = {
  history: [
    {
      id: 9001,
      watched_at: '2024-05-17T20:54:26.000Z',
      action: 'watch',
      type: 'movie',
      movie: { title: 'Fight Club', year: 1999, ids: { tmdb: 550, imdb: 'tt0137523' } },
    },
    ...[1, 2].map((number) => ({
      id: 9001 + number,
      watched_at: '2024-06-0' + number + 'T21:00:00.000Z',
      action: 'watch',
      type: 'episode',
      show: { title: 'Breaking Bad', year: 2008, ids: { tmdb: 1396 } },
      episode: { season: 1, number },
    })),
  ],
  ratings: [
    {
      rated_at: '2024-06-02T22:00:00.000Z',
      rating: 9,
      type: 'episode',
      show: { title: 'Breaking Bad', year: 2008, ids: { tmdb: 1396 } },
      episode: { season: 1, number: 1 },
    },
  ],
};

test(
  'Trakt import: preview, episodes, confirm and undo',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const catalog = await request.get('/api/catalog?type=MOVIE&list=popular').then((r) => r.json());
    test.skip(!catalog.configured, 'TMDB not configured');
    const me = await member(browser, request);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    const api = me.page.request;
    try {
      const page = me.page;
      await page.goto('/settings?section=data');
      const sourcePicker = page.getByRole('button', { name: 'Datenquelle', exact: true });
      await sourcePicker.click();
      await page.getByRole('menuitemradio', { name: 'Trakt', exact: true }).click();
      await expect(page.getByText(/Trakt-Datenexport als ZIP/)).toBeVisible();
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Datei auswählen', exact: true }).click();
      await (
        await chooser
      ).setFiles({
        name: 'trakt-export.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(traktFile)),
      });
      await page.screenshot({ path: 'test-results/trakt-import-form.png', fullPage: true });
      await page.getByRole('button', { name: 'Vorschau vorbereiten', exact: true }).click();
      await expect(page.getByText('Bereit zur Prüfung', { exact: true })).toBeVisible({
        timeout: 120000,
      });
      await page.getByLabel('Nur offene Zuordnungen zeigen').uncheck();
      await expect(page.locator('.transfer-row')).toHaveCount(2);
      await expect(page.locator('.transfer-row').filter({ hasText: 'Breaking Bad' })).toContainText(
        '2 Folgen im Verlauf · 1 Staffel-/Folgenwertungen',
      );
      await page.screenshot({ path: 'test-results/trakt-import-preview.png', fullPage: true });
      // Nothing is written before the confirmation.
      const show = await api.get('/api/catalog/resolve/TV/1396').then((r) => r.json());
      const movie = await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json());
      expect(await api.get('/api/library/' + show.id).then((r) => r.json())).toBeNull();
      await page.getByRole('button', { name: '2 Titel importieren', exact: true }).click();
      await expect
        .poll(
          async () => {
            const jobs = await api.get('/api/me/transfers').then((r) => r.json());
            return jobs.items[0]?.status;
          },
          { timeout: 60000 },
        )
        .toBe('COMPLETED');
      const series = await api.get('/api/library/' + show.id).then((r) => r.json());
      expect(series.status).toBe('WATCHING');
      expect(series.visibility).toBe('PRIVATE');
      const tracking = await api.get('/api/tracking/' + show.id).then((r) => r.json());
      expect(tracking.progress.watched).toBe(2);
      const film = await api.get('/api/library/' + movie.id).then((r) => r.json());
      expect(film.status).toBe('COMPLETED');
      const diary = await api.get('/api/tracking/diary').then((r) => r.json());
      expect(JSON.stringify(diary)).toContain('2024-05-17T20:54:26');

      const jobs = await api.get('/api/me/transfers').then((r) => r.json());
      expect(
        (
          await api.post('/api/me/transfers/' + jobs.items[0].id + '/undo', { headers: me.headers })
        ).status(),
      ).toBe(202);
      await expect
        .poll(
          async () => (await api.get('/api/me/transfers').then((r) => r.json())).items[0]?.status,
          {
            timeout: 60000,
          },
        )
        .toBe('UNDONE');
      expect(await api.get('/api/library/' + show.id).then((r) => r.json())).toBeNull();
      expect(
        (await api.get('/api/tracking/' + show.id).then((r) => r.json())).progress.watched,
      ).toBe(0);

      // Account connection: missing configuration is shown openly, nothing is fetched.
      const connection = await api.get('/api/me/trakt').then((r) => r.json());
      expect(connection).toMatchObject({ connected: false, username: null });
      if (!connection.available) {
        expect(
          (await api.post('/api/me/trakt/import', { headers: me.headers, data: {} })).status(),
        ).toBe(503);
        await page.goto('/settings?section=connections');
        const card = page.locator('section[aria-labelledby="trakt-title"]');
        await expect(card).toContainText('Nicht eingerichtet');
        await expect(card).toContainText('TRAKT_CLIENT_ID');
        await card.scrollIntoViewIfNeeded();
        await page.screenshot({ path: 'test-results/trakt-connection.png' });
      } else {
        // Configured: the connect link goes to Trakt with PKCE (S256) and never carries a secret.
        const start = await api.get('/api/me/trakt/connect', { maxRedirects: 0 });
        expect(start.status()).toBe(302);
        const target = new URL(start.headers()['location']!);
        expect(target.origin + target.pathname).toBe('https://auth.trakt.tv/oauth/authorize');
        expect(target.searchParams.get('code_challenge_method')).toBe('S256');
        expect(target.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
        expect(target.searchParams.get('redirect_uri')).toMatch(/\/api\/me\/trakt\/callback$/);
        expect(target.searchParams.has('client_secret')).toBe(false);
        // A callback with a foreign state never exchanges a code.
        const forged = await api.get('/api/me/trakt/callback?code=x&state=forged', {
          maxRedirects: 0,
        });
        expect(forged.headers()['location']).toContain('trakt=expired');
        // Without a connected account there are no rules to save and nothing to sync.
        expect(connection).toMatchObject({ settings: null, syncing: false, run: null });
        expect((await api.post('/api/me/trakt/preview', { headers: me.headers })).status()).toBe(
          404,
        );
        expect(
          (
            await api.put('/api/me/trakt', {
              headers: me.headers,
              data: { mode: 'TWO_WAY', schedule: 'AUTO', intervalHours: 2 },
            })
          ).status(),
        ).toBe(400);
        await page.goto('/settings?section=connections');
        const card = page.locator('section[aria-labelledby="trakt-title"]');
        await expect(card.getByRole('link', { name: 'Mit Trakt verbinden' })).toBeVisible();
        await expect(card).toContainText('was in welche Richtung abgeglichen wird');
      }
      // Without a TMDB account there is no overview and no list import.
      expect((await api.get('/api/tmdb/overview')).status()).toBe(404);
      expect((await api.post('/api/tmdb/extras', { headers: me.headers, data: {} })).status()).toBe(
        404,
      );
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
    }
  },
);

test.describe('installable app', () => {
  test.use({ serviceWorkers: 'allow' });

  test('manifest, icons, offline page and service worker', async ({ page }) => {
    const manifest = await page.request.get('/manifest.webmanifest');
    expect(manifest.ok()).toBeTruthy();
    const data = await manifest.json();
    expect(data.name).toBe('Filmary');
    expect(data.display).toBe('standalone');
    expect(data.icons.some((icon: { purpose?: string }) => icon.purpose === 'maskable')).toBe(true);
    for (const icon of data.icons as { src: string }[])
      expect((await page.request.get(icon.src)).ok(), icon.src).toBeTruthy();
    const offline = await page.request.get('/offline.html');
    expect(await offline.text()).toContain('Du bist offline');
    await page.goto('/');
    expect(await page.locator('link[rel="manifest"]').getAttribute('href')).toContain('manifest');
    const scope = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return registration.scope;
    });
    expect(scope).toBe(new URL('/', page.url()).href);
    // The worker never answers API requests from a cache.
    const keys = await page.evaluate(async () => {
      const names = await caches.keys();
      const entries = await Promise.all(
        names.map(async (name) => (await (await caches.open(name)).keys()).map((r) => r.url)),
      );
      return entries.flat();
    });
    expect(keys.some((url) => url.includes('/api/'))).toBe(false);
    expect(keys.some((url) => url.endsWith('/offline.html'))).toBe(true);
  });
});
