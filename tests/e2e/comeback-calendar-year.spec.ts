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
  const username = 'comeback_' + randomBytes(5).toString('hex');
  const result = await request.post(identity + '/admin/realms/taleshelf/users', {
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
  const context = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
  const page = await context.newPage();
  const login = await page.goto('/api/auth/login?returnTo=/');
  if (login?.status() === 429) {
    const seconds = Math.min(120, Math.max(1, Number(login.headers()['retry-after']) || 60));
    await new Promise((resolve) => setTimeout(resolve, (seconds + 1) * 1000));
    await page.goto('/api/auth/login?returnTo=/');
  }
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + '/');
  const session = await page.request.get('/api/auth/session').then((r) => r.json());
  return {
    context,
    page,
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
    await request.delete(identity + '/admin/realms/taleshelf/users/' + subject, {
      headers: await admin(request),
    });
});

test(
  '"Where was I?" notes, revocable iCal link and a private year in review',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    for (const path of ['/api/me/watch-tools/comeback', '/api/calendar/feed', '/api/year-review'])
      expect((await request.get(path)).status()).toBe(401);
    expect((await request.get('/api/calendar/ical/' + 'a'.repeat(43) + '.ics')).status()).toBe(404);
    expect((await request.get('/api/calendar/ical/nope.ics')).status()).toBe(404);

    const a = await member(browser, request);
    const b = await member(browser, request);
    const errors: string[] = [];
    a.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const api = a.page.request;
      const headers = a.headers;
      const show = await api.get('/api/catalog/resolve/TV/1396').then((r) => r.json());
      const movie = await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json());
      expect(
        (
          await api.put('/api/library/' + show.id, {
            headers,
            data: { status: 'WATCHING', visibility: 'PRIVATE' },
          })
        ).ok(),
      ).toBeTruthy();
      const season = await api.get('/api/catalog/' + show.id + '/seasons/1').then((r) => r.json());
      const [one, two, three] = season.episodes as { id: string }[];
      const mark = (episodeIds: string[]) =>
        api.post('/api/tracking/' + show.id + '/episodes', {
          headers,
          data: { episodeIds, watched: true, idempotencyKey: randomUUID() },
        });
      expect((await mark([one!.id, two!.id])).ok()).toBeTruthy();

      // Own re-entry state: last dated viewing, furthest and next episode.
      const state = await api.get('/api/me/watch-tools/comeback/' + show.id).then((r) => r.json());
      expect(state.furthest).toEqual({ season: 1, number: 2 });
      expect(state.next).toMatchObject({ season: 1, number: 3 });
      expect(state.pausedDays).toBe(0);
      expect(state.bookmark).toBeNull();
      expect((await api.get('/api/me/watch-tools/comeback/' + movie.id)).status()).toBe(400);
      // Refresher: TMDB descriptions of watched episodes only, oldest first.
      const recap = await api
        .get('/api/me/watch-tools/comeback/' + show.id + '/episodes')
        .then((r) => r.json());
      expect(
        (recap.items as { season: number; number: number }[]).map((item) => [
          item.season,
          item.number,
        ]),
      ).toEqual([
        [1, 1],
        [1, 2],
      ]);
      expect(
        (recap.items as { overview: string }[]).every((item) => item.overview.length > 0),
      ).toBe(true);
      expect(
        (
          await b.page.request
            .get('/api/me/watch-tools/comeback/' + show.id + '/episodes')
            .then((r) => r.json())
        ).items,
      ).toHaveLength(0);

      // Notes need text and CSRF; they are private to the account.
      const url = '/api/me/watch-tools/comeback/' + show.id;
      expect((await api.put(url, { data: { curious: 'x' } })).status()).toBe(403);
      expect((await api.put(url, { headers, data: { recap: '  ' } })).status()).toBe(400);
      const saved = await api
        .put(url, { headers, data: { curious: 'Was hat Walt mit dem Geld vor?' } })
        .then((r) => r.json());
      expect(saved.at).toEqual({ season: 1, number: 2 });
      expect(saved.curious).toBe('Was hat Walt mit dem Geld vor?');
      const foreign = await b.page.request.get(url).then((r) => r.json());
      expect(foreign.bookmark).toBeNull();
      expect((await b.page.request.delete(url, { headers: b.headers })).ok()).toBeTruthy();
      expect((await api.get(url).then((r) => r.json())).bookmark.curious).toBe(
        'Was hat Walt mit dem Geld vor?',
      );

      // A paused series with a known next episode appears on the home page list.
      expect(
        (await api.patch('/api/library/' + show.id, { headers, data: { status: 'ON_HOLD' } })).ok(),
      ).toBeTruthy();
      const list = await api.get('/api/me/watch-tools/comeback').then((r) => r.json());
      expect(list.items).toHaveLength(1);
      expect(list.items[0]).toMatchObject({ status: 'ON_HOLD', hasNotes: true });
      expect(
        (await b.page.request.get('/api/me/watch-tools/comeback').then((r) => r.json())).items,
      ).toHaveLength(0);

      // Series page: full card, edit through the dialog, outdated hint after watching on.
      await a.page.goto('/media/' + show.id);
      const card = a.page.locator('.comeback-card');
      await expect(card.getByRole('heading', { name: 'Wo war ich?', exact: true })).toBeVisible();
      await expect(card.getByText('Was hat Walt mit dem Geld vor?', { exact: true })).toBeVisible();
      await expect(card.getByText('S1 · E3', { exact: true })).toBeVisible();
      await card.getByRole('button', { name: 'Notiz bearbeiten', exact: true }).click();
      await a.page.getByLabel('Das ist passiert').fill('Walt kocht zum ersten Mal mit Jesse.');
      await a.page
        .getByRole('dialog')
        .getByRole('button', { name: 'Speichern', exact: true })
        .click();
      await expect(
        card.getByText('Walt kocht zum ersten Mal mit Jesse.', { exact: true }),
      ).toBeVisible();
      await card.getByRole('button', { name: 'Letzte Folgen auffrischen' }).click();
      const episodes = card.locator('.comeback-episodes li');
      await expect(episodes).toHaveCount(2);
      await expect(episodes.last()).toContainText('S1 · E2');
      await expect(card.locator('.comeback-episodes')).not.toContainText('S1 · E3');
      await card.screenshot({ path: 'test-results/comeback-card.png' });
      expect((await mark([three!.id])).ok()).toBeTruthy();
      await a.page.reload();
      await expect(
        a.page.getByText('Du bist inzwischen bei S1 · E3. Passt die Notiz noch?', { exact: true }),
      ).toBeVisible();
      // Watching on resumes the series (WATCHING, no pause): nothing to get back into.
      expect(
        (await api.get('/api/me/watch-tools/comeback').then((r) => r.json())).items,
      ).toHaveLength(0);
      expect(
        (await api.patch('/api/library/' + show.id, { headers, data: { status: 'ON_HOLD' } })).ok(),
      ).toBeTruthy();
      await a.page.goto('/');
      await expect(
        a.page.getByRole('heading', { name: 'Wieder einsteigen', exact: true }),
      ).toBeVisible();
      await a.page
        .locator('.comeback-panel')
        .screenshot({ path: 'test-results/comeback-home.png' });

      // iCal: shown once, works without cookies, rotation and revocation invalidate old links.
      expect((await api.post('/api/calendar/feed', { data: {} })).status()).toBe(403);
      const first = await api
        .post('/api/calendar/feed', { headers, data: { includeMovies: false } })
        .then((r) => r.json());
      expect(first.url).toMatch(/\/api\/calendar\/ical\/[A-Za-z0-9_-]{43}\.ics$/);
      const feedPath = (link: string) => new URL(link).pathname;
      const ics = await request.get(feedPath(first.url));
      expect(ics.status()).toBe(200);
      expect(ics.headers()['content-type']).toContain('text/calendar');
      const body = await ics.text();
      expect(body.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
      expect(body).toContain('X-WR-CALNAME:Taleshelf · Watch-Kalender');
      const status = await api.get('/api/calendar/feed').then((r) => r.json());
      expect(status).toMatchObject({ active: true, includeMovies: false });
      expect(status.lastUsedAt).toBeTruthy();
      expect(JSON.stringify(status)).not.toContain(feedPath(first.url).slice(-20));
      expect((await b.page.request.get('/api/calendar/feed').then((r) => r.json())).active).toBe(
        false,
      );
      const second = await api
        .post('/api/calendar/feed', { headers, data: {} })
        .then((r) => r.json());
      expect((await request.get(feedPath(first.url))).status()).toBe(404);
      expect((await request.get(feedPath(second.url))).status()).toBe(200);
      expect((await api.delete('/api/calendar/feed', { headers })).ok()).toBeTruthy();
      expect((await request.get(feedPath(second.url))).status()).toBe(404);
      await a.page.goto('/calendar');
      await a.page.getByRole('button', { name: 'Kalender abonnieren', exact: true }).click();
      await a.page
        .getByRole('button', { name: 'Persönlichen Link erstellen', exact: true })
        .click();
      await expect(a.page.getByLabel('Dein Kalenderlink')).toHaveValue(/\/api\/calendar\/ical\//);
      await a.page
        .getByRole('dialog')
        .screenshot({ path: 'test-results/calendar-feed-dialog.png' });
      await a.page.keyboard.press('Escape');

      // Year in review: own dated viewings only; the other account sees its own empty year.
      const review = await api.get('/api/year-review').then((r) => r.json());
      expect(review.totals.episodeViews).toBeGreaterThanOrEqual(3);
      expect(review.totals.shows).toBe(1);
      expect(review.totals.activeDays).toBeGreaterThanOrEqual(1);
      expect(review.topShows[0].media.id).toBe(show.id);
      expect(review.months).toHaveLength(12);
      expect((await api.get('/api/year-review?year=abc')).status()).toBe(400);
      const empty = await b.page.request.get('/api/year-review').then((r) => r.json());
      expect(empty.totals.episodeViews).toBe(0);
      expect(empty.topShows).toHaveLength(0);
      await a.page.goto('/year');
      await expect(
        a.page.getByRole('heading', { name: 'Dein Jahr ' + review.year, exact: true }),
      ).toBeVisible();
      await expect(
        a.page.getByRole('heading', { name: 'Deine Top-Serien', exact: true }),
      ).toBeVisible();
      await a.page.screenshot({ path: 'test-results/year-review-desktop.png', fullPage: true });

      // The same year as an animated story: keyboard, pause, outro and closing via the URL.
      await a.page.getByRole('button', { name: 'Als Geschichte ansehen', exact: true }).click();
      const story = a.page.getByRole('dialog', {
        name: 'Dein Jahr ' + review.year + ' als Geschichte',
      });
      await expect(story).toBeVisible();
      await expect(a.page).toHaveURL(/story=1/);
      await a.page.waitForTimeout(1800);
      await story.screenshot({ path: 'test-results/year-story-1.png' });
      await a.page.keyboard.press('ArrowRight');
      await expect(story.getByText('So viel Zeit hast du geschaut', { exact: true })).toBeVisible();
      await story.getByRole('button', { name: 'Pausieren', exact: true }).click();
      await expect(
        story.getByRole('button', { name: 'Weiter abspielen', exact: true }),
      ).toBeVisible();
      await a.page.waitForTimeout(2600);
      await story.screenshot({ path: 'test-results/year-story-2.png' });
      const replay = story.getByRole('button', { name: 'Nochmal ansehen', exact: true });
      for (let slide = 3; slide < 16 && !(await replay.isVisible()); slide++) {
        await a.page.keyboard.press('ArrowRight');
        await a.page.waitForTimeout(2200);
        await story.screenshot({ path: 'test-results/year-story-' + slide + '.png' });
      }
      await expect(replay).toBeVisible();
      expect(
        await a.page.evaluate(
          (year) => localStorage.getItem('taleshelf:year-story:' + year),
          review.year,
        ),
      ).toBe('seen');
      await a.page.keyboard.press('Escape');
      await expect(story).toHaveCount(0);
      await expect(a.page).not.toHaveURL(/story=1/);

      const dark = a.page.getByRole('button', { name: 'Dunkles Design aktivieren', exact: true });
      if (await dark.isVisible()) await dark.click();
      await a.page.screenshot({ path: 'test-results/year-review-dark.png', fullPage: true });
      await a.page.setViewportSize({ width: 390, height: 844 });
      await a.page.screenshot({ path: 'test-results/year-review-mobile.png', fullPage: true });
      expect(await a.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
        false,
      );
      // Linked story on a phone: full screen and advancing by itself.
      await a.page.goto('/year?story=1');
      const phoneStory = a.page.getByRole('dialog', {
        name: 'Dein Jahr ' + review.year + ' als Geschichte',
      });
      await expect(phoneStory).toBeVisible();
      await a.page.screenshot({ path: 'test-results/year-story-mobile-1.png' });
      await expect(
        phoneStory.getByText('So viel Zeit hast du geschaut', { exact: true }),
      ).toBeVisible({ timeout: 9000 });
      await a.page.waitForTimeout(2600);
      await a.page.screenshot({ path: 'test-results/year-story-mobile-2.png' });
      await a.page.keyboard.press('Escape');
      await a.page.goto('/media/' + show.id);
      await a.page
        .locator('.comeback-card')
        .screenshot({ path: 'test-results/comeback-mobile.png' });
      expect(await a.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
        false,
      );
      await b.page.goto('/year');
      await expect(
        b.page.getByText('Für ' + review.year + ' gibt es noch keine datierten Sichtungen.'),
      ).toBeVisible();
      const availability = await api.get('/api/year-review/availability').then((r) => r.json());
      expect(availability.open).toBe(true);
      // Outside December the page only says when it opens (the API closes itself, unit-tested).
      await b.page.route('**/api/year-review/availability', (route) =>
        route.fulfill({
          json: { open: false, year: review.year, opensOn: review.year + '-12-01' },
        }),
      );
      await b.page.goto('/year');
      await expect(
        b.page.getByRole('heading', { name: 'Dein Jahresrückblick öffnet im Dezember' }),
      ).toBeVisible();
      await expect(b.page.getByText('1. Dezember ' + review.year)).toBeVisible();
      await b.page.getByRole('button', { name: 'Kontomenü' }).click();
      await expect(b.page.getByRole('menuitem', { name: 'Jahresrückblick' })).toHaveCount(0);
      await b.page.keyboard.press('Escape');
      await b.page.screenshot({ path: 'test-results/year-review-closed.png' });
      await b.page.unroute('**/api/year-review/availability');
      expect(errors).toEqual([]);
    } finally {
      await a.context.close();
      await b.context.close();
    }
  },
);
