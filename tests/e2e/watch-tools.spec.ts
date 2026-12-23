import { test, expect, type APIRequestContext, type Browser } from './fixtures';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { unzipSync, strFromU8 } from '../../apps/worker/node_modules/fflate/esm/index.mjs';

const origin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
const identity = process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181';
const subjects: string[] = [];
const password = randomBytes(24).toString('hex');
let token = '';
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
  token = (await result.json()).access_token;
  return { Authorization: 'Bearer ' + token };
}
async function member(browser: Browser, request: APIRequestContext) {
  const username = 'watch_' + randomBytes(5).toString('hex');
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
  'private saved filters, tonight picks, sealed theories and independent blind ratings',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(180000);
    expect((await request.get('/api/me/watch-tools/views')).status()).toBe(401);
    expect((await request.get('/api/me/watch-tools/routes/clone-wars')).status()).toBe(401);
    const a = await member(browser, request);
    const b = await member(browser, request);
    const errors: string[] = [];
    a.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const api = a.page.request;
      const headers = a.headers;
      const pilot = await api.get('/api/me/watch-tools/routes/clone-wars');
      expect(pilot.ok()).toBe(true);
      expect((await pilot.json()).steps).toEqual([
        expect.objectContaining({ id: 'attack', seen: 0 }),
        expect.objectContaining({ id: 'cat', seen: 0 }),
        expect.objectContaining({ id: 'enemy', seen: 0 }),
        expect.objectContaining({ id: 'clone-film', seen: 0 }),
      ]);
      const movie = await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json());
      const show = await api.get('/api/catalog/resolve/TV/1396').then((r) => r.json());
      expect(movie.id).toBeTruthy();
      expect(show.id).toBeTruthy();
      const detail = await api.get('/api/catalog/' + movie.id).then((r) => r.json());
      expect(detail.runtimeMinutes).toBeGreaterThan(0);
      for (const id of [movie.id, show.id])
        expect(
          (
            await api.put('/api/library/' + id, {
              headers,
              data: { status: 'PLANNING', visibility: 'PRIVATE' },
            })
          ).ok(),
        ).toBeTruthy();
      expect(
        (
          await api.post('/api/me/watch-tools/views', {
            data: { name: 'blocked', version: 1, filters: {} },
          })
        ).status(),
      ).toBe(403);
      const view = await api
        .post('/api/me/watch-tools/views', {
          headers,
          data: { name: 'Kurze Filme', version: 1, filters: { type: 'MOVIE', maxRuntime: 90 } },
        })
        .then((r) => r.json());
      expect(view.id).toBeTruthy();
      expect((await api.get('/api/me/watch-tools/views').then((r) => r.json())).items).toHaveLength(
        1,
      );
      expect(
        (await b.page.request.get('/api/me/watch-tools/views').then((r) => r.json())).items,
      ).toHaveLength(0);
      expect(
        (
          await b.page.request.delete('/api/me/watch-tools/views/' + view.id, {
            headers: b.headers,
          })
        ).status(),
      ).toBe(404);
      expect(
        (
          await api.post('/api/me/watch-tools/views', {
            headers,
            data: { name: 'bad', version: 1, filters: { arbitrary: true } },
          })
        ).status(),
      ).toBe(400);
      expect(
        (await api.get('/api/library?maxRuntime=10').then((r) => r.json())).items,
      ).toHaveLength(0);
      const tonight = await api
        .get('/api/me/watch-tools/tonight?minutes=180&type=MOVIE')
        .then((r) => r.json());
      expect(tonight.items.map((pick: { media: { id: string } }) => pick.media.id)).toContain(
        movie.id,
      );
      expect(
        tonight.items.every((pick: { minutes: number }) => pick.minutes > 0 && pick.minutes <= 180),
      ).toBe(true);
      expect(
        (await api.get('/api/me/watch-tools/tonight?minutes=10').then((r) => r.json())).items,
      ).toHaveLength(0);
      expect(
        (
          await api
            .get('/api/me/watch-tools/tonight?minutes=180&exclude=' + movie.id + '&type=MOVIE')
            .then((r) => r.json())
        ).items,
      ).toHaveLength(0);
      const season = await api.get('/api/catalog/' + show.id + '/seasons/1').then((r) => r.json());
      const [one, two, three] = season.episodes as { id: string }[];
      expect(one && two && three).toBeTruthy();
      const mark = (episodeIds: string[], watched = true) =>
        api.post('/api/tracking/' + show.id + '/episodes', {
          headers,
          data: { episodeIds, watched, idempotencyKey: randomUUID() },
        });
      expect((await mark([one!.id])).ok()).toBeTruthy();
      const payload = {
        sourceEpisodeId: one!.id,
        targetEpisodeId: two!.id,
        body: 'Meine private Vermutung: alles hängt zusammen.',
      };
      expect(
        (
          await api.post('/api/me/watch-tools/capsules/' + show.id, { headers, data: payload })
        ).ok(),
      ).toBeTruthy();
      let capsule = (await api.get('/api/me/watch-tools/capsules/' + show.id).then((r) => r.json()))
        .items[0];
      expect(capsule.body).toBeUndefined();
      expect(capsule.ready).toBe(false);
      expect(
        (
          await api.post('/api/me/watch-tools/capsules/' + capsule.id + '/open', {
            headers,
            data: {},
          })
        ).status(),
      ).toBe(409);
      expect(
        (
          await b.page.request.post('/api/me/watch-tools/capsules/' + capsule.id + '/open', {
            headers: b.headers,
            data: {},
          })
        ).status(),
      ).toBe(404);
      expect(
        (await b.page.request.get('/api/me/watch-tools/capsules/' + show.id).then((r) => r.json()))
          .items,
      ).toHaveLength(0);
      expect(
        (
          await api.patch('/api/me/watch-tools/capsules/' + capsule.id, {
            headers,
            data: { body: 'rewritten' },
          })
        ).status(),
      ).toBe(404);
      // A later watched episode must not unlock an earlier, still unseen target.
      expect((await mark([three!.id])).ok()).toBeTruthy();
      expect(
        (await api.get('/api/me/watch-tools/capsules/' + show.id).then((r) => r.json())).items[0]
          .body,
      ).toBeUndefined();
      expect(
        (await api.patch('/api/me/preferences', { headers, data: { blindRatings: true } })).ok(),
      ).toBeTruthy();
      expect(
        (await api.get('/api/catalog/' + movie.id).then((r) => r.json())).communityRating,
      ).toBeNull();
      expect(
        (await b.page.request.get('/api/catalog/' + movie.id).then((r) => r.json()))
          .communityRating,
      ).toBeGreaterThan(0);
      expect(
        (await api.patch('/api/library/' + movie.id, { headers, data: { rating: 80 } })).ok(),
      ).toBeTruthy();
      expect(
        (await api.get('/api/catalog/' + movie.id).then((r) => r.json())).communityRating,
      ).toBeGreaterThan(0);
      expect(
        (
          await api.put('/api/tracking/' + show.id + '/episodes/' + one!.id + '/rating', {
            headers,
            data: { rating: 75 },
          })
        ).ok(),
      ).toBeTruthy();
      const blindSeason = await api
        .get('/api/catalog/' + show.id + '/seasons/1')
        .then((r) => r.json());
      expect(blindSeason.episodes[0].communityRating).toBeGreaterThan(0);
      expect(blindSeason.episodes[1].communityRating).toBeNull();
      await a.page.goto('/library?type=MOVIE&maxRuntime=180');
      await a.page.getByRole('button', { name: 'Diese Filter speichern', exact: true }).click();
      await a.page.getByLabel('Name der Ansicht').fill('Mein Filmabend');
      await a.page
        .getByRole('dialog')
        .getByRole('button', { name: 'Speichern', exact: true })
        .click();
      await expect(
        a.page.getByRole('button', { name: 'Mein Filmabend', exact: true }),
      ).toBeVisible();
      // A filter column taller than the window scrolls on its own instead of being cut off.
      const viewport = a.page.viewportSize();
      await a.page.setViewportSize({ width: 1280, height: 520 });
      const side = a.page.locator('.library-side');
      await side.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      await expect(side.locator(':scope > :visible').last()).toBeInViewport();
      if (viewport) await a.page.setViewportSize(viewport);
      await a.page.reload();
      await a.page.getByRole('button', { name: 'Kurze Filme', exact: true }).click();
      await expect(a.page).toHaveURL(/maxRuntime=90/);
      await a.page.goto('/');
      await expect(
        a.page.getByRole('heading', { name: 'Heute schauen', exact: true }),
      ).toBeVisible();
      await expect(a.page.locator('.tonight-picks li').first()).toBeVisible();
      await a.page.getByRole('button', { name: 'Heute überspringen', exact: true }).first().click();
      await expect(a.page.locator('.tonight-picks li')).toHaveCount(0);
      await a.context.addCookies([{ name: 'taleshelf_locale', value: 'en', url: origin }]);
      await a.page.reload();
      await expect(
        a.page.getByRole('heading', { name: 'Watch tonight', exact: true }),
      ).toBeVisible();
      await expect(a.page.locator('.tonight-picks li')).toHaveCount(0);
      await a.context.addCookies([{ name: 'taleshelf_locale', value: 'de', url: origin }]);
      await a.page.reload();
      await a.page
        .getByRole('button', { name: 'Übersprungene wieder zeigen', exact: true })
        .click();
      await expect(a.page.locator('.tonight-picks li')).toHaveCount(1);
      // The filters stay one row instead of stacking next to the heading.
      const filterTops = await a.page
        .locator('.watch-budget > *')
        .evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().top)));
      expect(new Set(filterTops).size).toBe(1);
      // Viewing routes: explanation behind the info button, progress per route card.
      await a.page.getByRole('button', { name: 'Was sind Sichtungsrouten?', exact: true }).click();
      await expect(a.page.getByText(/kuratierte Reihenfolge über Filme/)).toBeVisible();
      await a.page.keyboard.press('Escape');
      const andor = a.page.locator('.route-card', { hasText: 'Andor' });
      await expect(andor.locator('.route-card-progress')).toContainText('0/3');
      await a.page
        .locator('.viewing-routes')
        .screenshot({ path: 'test-results/viewing-routes-cards.png' });
      await andor.click();
      const routeDialog = a.page.getByRole('dialog', { name: 'Andor → Rogue One' });
      await expect(routeDialog.locator('.route-timeline > li')).toHaveCount(4);
      await expect(routeDialog.locator('.route-timeline > li.is-next')).toHaveCount(1);
      await routeDialog.screenshot({ path: 'test-results/viewing-routes-dialog.png' });
      await a.page.keyboard.press('Escape');
      await a.page
        .locator('.watch-tonight')
        .screenshot({ path: 'test-results/watch-tonight-card.png' });
      await a.page.screenshot({ path: 'test-results/watch-tonight-desktop.png', fullPage: true });
      const dark = a.page.getByRole('button', { name: 'Dunkles Design aktivieren', exact: true });
      if (await dark.isVisible()) await dark.click();
      await a.page.screenshot({ path: 'test-results/watch-tonight-dark.png', fullPage: true });
      await a.page.setViewportSize({ width: 390, height: 844 });
      // The text above the filters is as tall as its content, without a gap below it.
      const intro = await a.page
        .locator('.watch-tonight > .watch-tool-heading > div')
        .first()
        .boundingBox();
      expect(intro!.height).toBeLessThan(160);
      await a.page.screenshot({ path: 'test-results/watch-tonight-mobile.png', fullPage: true });
      expect(await a.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
        false,
      );
      await a.page.goto('/media/' + show.id + '?tab=capsules');
      await expect(a.page.getByText('Versiegelt bis S1 · E2', { exact: true })).toBeVisible();
      expect((await mark([two!.id])).ok()).toBeTruthy();
      await a.page.reload();
      await a.page.getByRole('button', { name: 'Zeitkapsel öffnen', exact: true }).click();
      await expect(a.page.getByText(payload.body, { exact: true })).toBeVisible();
      capsule = (await api.get('/api/me/watch-tools/capsules/' + show.id).then((r) => r.json()))
        .items[0];
      expect(capsule.body).toBe(payload.body);
      await a.page.screenshot({ path: 'test-results/theory-capsule-mobile.png', fullPage: true });
      // Create a second capsule through the actual dialog, without disclosing future titles.
      await a.page.getByRole('button', { name: 'Vermutung festhalten', exact: true }).click();
      await a.page.getByLabel('Nach welcher gesehenen Folge?').click();
      await a.page.getByRole('menuitemradio', { name: 'S1 · E3', exact: true }).click();
      await a.page.getByLabel('Nach welcher späteren Folge öffnen?').click();
      await a.page.getByRole('menuitemradio', { name: 'S1 · E4', exact: true }).click();
      await a.page.getByLabel('Deine Vermutung').fill('Eine neue versiegelte Theorie.');
      await a.page.getByRole('button', { name: 'Zeitkapsel versiegeln', exact: true }).click();
      await expect(a.page.getByText('Versiegelt bis S1 · E4', { exact: true })).toBeVisible();
      await expect(a.page.getByText('Eine neue versiegelte Theorie.', { exact: true })).toHaveCount(
        0,
      );
      await a.page.setViewportSize({ width: 1280, height: 900 });
      await a.page.goto('/settings?section=lists');
      const blind = a.page.getByLabel('Erst meine Meinung bilden');
      await expect(blind).toBeChecked();
      await a.page
        .locator('.blind-settings')
        .screenshot({ path: 'test-results/blind-settings.png' });
      // This long journey can exhaust the per-session API budget (180 requests a minute);
      // a 429 answer is no result, so polling outlasts the window instead of failing.
      const blindRatings = async () => {
        const response = await api.get('/api/auth/session');
        return response.ok() ? (await response.json()).user?.blindRatings : undefined;
      };
      await blind.uncheck();
      await expect(blind).toBeEnabled();
      await expect.poll(blindRatings, { timeout: 70_000 }).toBe(false);
      await blind.check();
      await expect.poll(blindRatings, { timeout: 70_000 }).toBe(true);
      // New private records, including unopened text and episode references, remain portable.
      const exportRequest = () => api.post('/api/me/transfers/export', { headers, data: {} });
      let requested = await exportRequest();
      // This long scenario shares the real per-address budget with earlier files.
      // Honour its Retry-After rather than interpreting a 429 as an export job.
      if (requested.status() === 429) {
        const seconds = Math.min(
          120,
          Math.max(1, Number(requested.headers()['retry-after']) || 60),
        );
        await new Promise((resolve) => setTimeout(resolve, (seconds + 1) * 1000));
        requested = await exportRequest();
      }
      expect(requested.status()).toBe(202);
      const job = await requested.json();
      await expect
        .poll(
          async () => {
            const response = await api.get('/api/me/transfers');
            expect(response.ok(), await response.text()).toBeTruthy();
            return (await response.json()).items.find((item: { id: string }) => item.id === job.id)
              ?.status;
          },
          { timeout: 30000 },
        )
        .toBe('COMPLETED');
      const download = await api.get('/api/me/transfers/' + job.id + '/download');
      const archive = unzipSync(await download.body());
      const exported = JSON.parse(strFromU8(archive['taleshelf.json']!)).data;
      expect(exported.SavedLibraryView).toHaveLength(2);
      expect(exported.TheoryCapsule).toHaveLength(2);
      expect(
        exported.TheoryCapsule.some(
          (item: { body: string }) => item.body === 'Eine neue versiegelte Theorie.',
        ),
      ).toBe(true);
      expect(
        exported.Episode.some(
          (item: { number: number; seasonNumber: number }) =>
            item.number === 4 && item.seasonNumber === 1,
        ),
      ).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await a.context.close();
      await b.context.close();
    }
  },
);
