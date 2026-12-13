import { test, expect, type APIRequestContext, type Browser } from './fixtures';
import { randomBytes, randomUUID } from 'node:crypto';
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
  const username = 'sw_' + randomBytes(5).toString('hex');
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

test(
  'season scores: own, private, kept on rewatch and shown next to the episodes',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(180000);
    const catalog = await request.get('/api/catalog?type=MOVIE&list=popular').then((r) => r.json());
    test.skip(!catalog.configured, 'TMDB not configured');
    const me = await member(browser, request);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    const api = me.page.request;
    try {
      const show = await api.get('/api/catalog/resolve/TV/1396').then((r) => r.json());
      const movie = await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json());
      const season = await api.get('/api/catalog/' + show.id + '/seasons/1').then((r) => r.json());
      const [one, two] = season.episodes as { id: string }[];
      const rate = (number: string | number, rating: number | null, id = show.id as string) =>
        api.put('/api/tracking/' + id + '/seasons/' + number + '/rating', {
          headers: me.headers,
          data: { rating },
        });

      // Rating needs a watched episode of that season, CSRF and a regular series season.
      expect((await rate(1, 80)).status()).toBe(409);
      expect(
        (
          await api.put('/api/tracking/' + show.id + '/seasons/1/rating', { data: { rating: 80 } })
        ).status(),
      ).toBe(403);
      expect(
        (
          await api.post('/api/tracking/' + show.id + '/episodes', {
            headers: me.headers,
            data: { episodeIds: [one!.id, two!.id], watched: true, idempotencyKey: randomUUID() },
          })
        ).ok(),
      ).toBeTruthy();
      expect((await rate(0, 80)).status()).toBe(400);
      expect((await rate('1x', 80)).status()).toBe(400);
      expect((await rate(1, 101)).status()).toBe(400);
      expect((await rate(1, 80, movie.id)).status()).toBe(400);
      expect((await rate(2, 80)).status()).toBe(409);
      const saved = await rate(1, 80).then((r) => r.json());
      expect(saved.seasonRatings).toEqual({ '1': 80 });
      expect((await rate(1, 90)).ok()).toBeTruthy();

      // A series rewatch resets progress and episode scores, the season score stays.
      expect(
        (
          await api.put('/api/tracking/' + show.id + '/episodes/' + one!.id + '/rating', {
            headers: me.headers,
            data: { rating: 70 },
          })
        ).ok(),
      ).toBeTruthy();
      // Exercise the send button and confirmation using a provider response in the test browser.
      const preview = { remote: 6.5, local: 70, target: 7, account: 'a'.repeat(64) };
      let written: unknown;
      await me.page.route('**/api/tmdb', (route) =>
        route.fulfill({ json: { connected: true, needsReauth: false } }),
      );
      await me.page.route('**/api/tmdb/episode-rating/' + one!.id, async (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: preview });
        written = route.request().postDataJSON();
        await route.fulfill({ status: 204 });
      });
      await me.page.goto('/media/' + show.id + '?tab=episodes&season=1');
      const episode = me.page.locator('.episode').first();
      await expect(episode.locator('.episode-rate')).toContainText('70');
      await expect(async () => {
        await episode.locator('.episode-rate').click();
        const send = me.page.getByRole('menuitem', { name: 'An TMDB senden' });
        if (!(await send.isVisible())) {
          await me.page.keyboard.press('Escape');
          throw new Error('Waiting for the connected account');
        }
        await send.click();
      }).toPass({ timeout: 5000 });
      const confirmation = me.page.getByRole('dialog', { name: 'Folgenbewertung an TMDB senden?' });
      await expect(confirmation).toContainText('6,5');
      expect(written).toBeUndefined();
      await confirmation.getByRole('button', { name: 'An TMDB senden' }).click();
      await expect(me.page.getByText('Folgenbewertung an TMDB gesendet.')).toBeVisible();
      expect(written).toEqual(preview);
      const rewatch = await api
        .post('/api/tracking/' + show.id + '/rewatch', { headers: me.headers, data: {} })
        .then((r) => r.json());
      expect(rewatch.episodeRatings).toEqual({});
      expect(rewatch.seasonRatings).toEqual({ '1': 90 });

      // Other people never see it; signed-out visitors get nothing.
      expect((await request.get('/api/tracking/' + show.id)).status()).toBe(401);

      // Title page: own season score in the season head and in the own grid.
      await me.page.goto('/media/' + show.id + '?tab=episodes');
      const head = me.page.locator('.season-score');
      await expect(head).toContainText('Deine Staffelwertung');
      await expect(head.getByRole('button', { name: /bewerten/ })).toContainText('90');
      await head.screenshot({ path: 'test-results/season-score.png' });
      await me.page.goto('/media/' + show.id + '?tab=ratings');
      await me.page.getByRole('button', { name: 'Deine Wertungen' }).click();
      await expect(me.page.locator('.heat-cell.is-season').first()).toHaveText('90');
      await expect(me.page.getByText('Beste Staffel')).toBeVisible();

      // Removing works without a watched episode; a score reset clears it too.
      expect((await rate(1, null).then((r) => r.json())).seasonRatings).toEqual({});
      expect((await rate(1, null)).ok()).toBeTruthy();
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
    }
  },
);

test(
  'viewing details: private place and note, diary filter and year in review',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(180000);
    const catalog = await request.get('/api/catalog?type=MOVIE&list=popular').then((r) => r.json());
    test.skip(!catalog.configured, 'TMDB not configured');
    const me = await member(browser, request);
    const other = await member(browser, request);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    const api = me.page.request;
    try {
      const movie = await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json());
      const second = await api.get('/api/catalog/resolve/MOVIE/680').then((r) => r.json());
      for (const id of [movie.id, second.id])
        expect(
          (
            await api.post('/api/tracking/' + id + '/watches', {
              headers: me.headers,
              data: { watchedAt: null, idempotencyKey: randomUUID() },
            })
          ).ok(),
        ).toBeTruthy();
      const diary = await api.get('/api/tracking/diary').then((r) => r.json());
      type Row = { ids: string[]; media: { id: string; title: string } };
      const entry = diary.items.find((item: Row) => item.media.id === movie.id);
      const titles = {
        first: entry.media.title as string,
        second: diary.items.find((item: Row) => item.media.id === second.id).media.title as string,
      };
      expect(entry).toMatchObject({ place: null, note: '' });

      const details = (data: unknown, headers = me.headers, client = api) =>
        client.post('/api/tracking/watches/details', { headers, data });
      expect((await details({ ids: entry.ids, place: 'BEACH', note: '' })).status()).toBe(400);
      expect((await details({ ids: entry.ids, place: null, note: 'x'.repeat(501) })).status()).toBe(
        400,
      );
      // Someone else's viewing cannot be changed.
      expect(
        (
          await details(
            { ids: entry.ids, place: 'HOME', note: 'fremd' },
            other.headers,
            other.page.request,
          )
        ).status(),
      ).toBe(404);
      const note = 'Mitternachtsvorstellung, Originalfassung';
      expect(
        (await details({ ids: entry.ids, place: 'CINEMA', note: '  ' + note + ' ' })).status(),
      ).toBe(204);

      const filtered = await api.get('/api/tracking/diary?place=CINEMA').then((r) => r.json());
      expect(filtered.total).toBe(1);
      expect(filtered.items[0]).toMatchObject({ place: 'CINEMA', note });
      expect((await api.get('/api/tracking/diary?place=BEACH')).status()).toBe(400);
      const state = await api.get('/api/tracking/' + movie.id).then((r) => r.json());
      expect(state.events[0]).toMatchObject({ place: 'CINEMA', note });

      // Feeds never carry the details.
      const feed = await api.get('/api/activity?scope=mine').then((r) => r.text());
      expect(feed).not.toContain(note);
      expect(feed).not.toContain('CINEMA');

      // Year in review counts places; the share view stays without them.
      const year = await api.get('/api/year-review').then((r) => r.json());
      expect(year.places).toEqual([{ place: 'CINEMA', views: 1 }]);

      // Browser: the own diary shows, filters and edits the details.
      await me.page.goto('/u/' + me.username + '/diary');
      const row = me.page.locator('.diary-row', { hasText: titles.first });
      await expect(row.locator('.place-badge')).toHaveText('Kino');
      await expect(row.locator('.diary-note')).toHaveText(note);
      await me.page.getByRole('group', { name: 'Nach Ort filtern' }).getByText('Kino').click();
      await expect(me.page.locator('.diary-row')).toHaveCount(1);
      await me.page.getByRole('group', { name: 'Nach Ort filtern' }).getByText('Zuhause').click();
      await expect(me.page.getByText('Für diesen Ort hast du noch keine Sichtung')).toBeVisible();
      await me.page.getByRole('group', { name: 'Nach Ort filtern' }).getByText('Überall').click();
      const plain = me.page.locator('.diary-row', { hasText: titles.second });
      await plain
        .getByRole('button', { name: 'Datum, Ort und Notiz zu „' + titles.second + '“' })
        .click();
      const dialog = me.page.getByRole('dialog', { name: 'Sichtungsdetails' });
      await dialog.getByText('Zuhause').click();
      await dialog.getByLabel('Notiz').fill('Mit der Familie');
      await dialog.getByLabel('Sichtungskontext').fill('Filmabend Testkontext');
      await dialog.screenshot({ path: 'test-results/watch-details-dialog.png' });
      await dialog.getByRole('button', { name: 'Speichern' }).click();
      await expect(plain.locator('.place-badge')).toHaveText('Zuhause');
      await expect(plain.locator('.diary-note')).toHaveText('Mit der Familie');
      await plain.getByRole('button', { name: 'Filmabend Testkontext' }).click();
      await expect(me.page.locator('.diary-row')).toHaveCount(1);
      await expect(me.page.locator('.diary-row')).toContainText(titles.second);
      await me.page.getByRole('button', { name: /Kontextfilter entfernen/ }).click();
      expect(await api.get('/api/activity?scope=mine').then((r) => r.text())).not.toContain(
        'Filmabend Testkontext',
      );
      await me.page.locator('.diary').screenshot({ path: 'test-results/watch-details-diary.png' });

      await me.page.goto('/year');
      const places = me.page.locator('.year-places');
      await expect(places).toContainText('Wo du geschaut hast');
      await expect(places).toContainText('Kino');
      await expect(places).toContainText('Zuhause');
      await me.page.goto('/u/' + me.username + '/diary');

      // Inexact date: "seen in 2021" gets its own year group and stays out of day statistics.
      await plain
        .getByRole('button', { name: 'Datum, Ort und Notiz zu „' + titles.second + '“' })
        .click();
      await dialog.getByRole('button', { name: 'Nur Jahr' }).click();
      await dialog.getByLabel('Jahr').fill('2021');
      await dialog.getByRole('button', { name: 'Speichern' }).click();
      await expect(dialog).toHaveCount(0);
      const inexact = me.page.locator('.diary-month', {
        has: me.page.getByRole('heading', { name: '2021', exact: true }),
      });
      await expect(inexact.locator('.diary-row')).toContainText(titles.second);
      await expect(inexact.locator('.diary-day')).toHaveClass(/is-inexact/);
      const review2021 = await api.get('/api/year-review?year=2021').then((r) => r.json());
      expect(review2021.totals.movieViews).toBe(1);
      expect(review2021.totals.activeDays).toBe(0);
      expect(
        review2021.weekdays.reduce((sum: number, d: { views: number }) => sum + d.views, 0),
      ).toBe(0);

      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
      await other.context.close();
    }
  },
);

test(
  'planned means unseen: reset in the editor, place when logging, poster shortcuts',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(180000);
    const catalog = await request.get('/api/catalog?type=MOVIE&list=popular').then((r) => r.json());
    test.skip(!catalog.configured, 'TMDB not configured');
    const me = await member(browser, request);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    const api = me.page.request;
    try {
      const show = await api.get('/api/catalog/resolve/TV/1396').then((r) => r.json());
      const host = await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json());
      // Clearing viewings is for films; series reset their progress. Places are validated.
      expect(
        (
          await api.post('/api/tracking/' + show.id + '/watches/clear', {
            headers: me.headers,
            data: {},
          })
        ).status(),
      ).toBe(400);
      expect(
        (
          await api.post('/api/tracking/' + host.id + '/watches', {
            headers: me.headers,
            data: { watchedAt: null, idempotencyKey: randomUUID(), place: 'MOON' },
          })
        ).status(),
      ).toBe(400);

      // Poster shortcuts on a recommendation of the title page.
      await me.page.goto('/media/' + host.id);
      const card = me.page.locator('article.card').first();
      // Centred, so the sticky top bar never covers the poster while hovering.
      const hover = async () => {
        await card.evaluate((node) => node.scrollIntoView({ block: 'center' }));
        await card.hover();
      };
      const title = (await card.locator('.card-title').innerText()).trim();
      // Links carry the readable address (`/media/<short id>-<slug>`); the API resolves it.
      const ref = (await card.locator('.card-title a').getAttribute('href'))!.split('/').at(-1)!;
      const { id } = (await api.get('/api/refs/media/' + ref).then((r) => r.json())) as {
        id: string;
      };
      const entry = () => api.get('/api/library/' + id).then((r) => r.json());
      const tracking = () => api.get('/api/tracking/' + id).then((r) => r.json());
      await hover();
      await card.getByRole('button', { name: title + ': Geplant' }).click();
      await expect.poll(async () => (await entry())?.status).toBe('PLANNING');
      await hover();
      await card.screenshot({ path: 'test-results/card-shortcuts.png' });
      await card.getByRole('button', { name: title + ': Gesehen' }).click();
      await expect.poll(async () => (await entry())?.status).toBe('COMPLETED');
      expect((await tracking()).watchCount).toBe(1);

      // "Planned" again: the editor opens with the reset to unseen switched on.
      await hover();
      await card.getByRole('button', { name: title + ': Geplant' }).click();
      const dialog = me.page.getByRole('dialog');
      const notice = dialog.locator('.plan-reset');
      await expect(notice).toContainText('1 Sichtung eingetragen');
      const reset = notice.getByRole('switch', { name: 'Als ungesehen zurücksetzen' });
      await expect(reset).toBeChecked();
      await notice.locator('.switch-row').click();
      await expect(notice).toContainText('bleiben erhalten');
      await notice.locator('.switch-row').click();
      await expect(reset).toBeChecked();
      await notice.screenshot({ path: 'test-results/planned-reset.png' });
      await dialog.getByRole('button', { name: 'Speichern' }).last().click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(async () => (await tracking()).watchCount).toBe(0);
      const planned = await entry();
      expect(planned.status).toBe('PLANNING');
      expect(planned.completedAt).toBeNull();

      // Logging a viewing in the editor takes a private place.
      await hover();
      await card.getByRole('button', { name: title + ' bearbeiten' }).click();
      await dialog.getByRole('button', { name: 'Sichtung hinzufügen' }).click();
      await dialog.locator('.editor-place label', { hasText: 'Kino' }).click();
      await dialog.getByRole('button', { name: 'Speichern' }).last().click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(async () => (await tracking()).events[0]?.place).toBe('CINEMA');
      expect((await entry()).status).toBe('COMPLETED');
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
    }
  },
);
