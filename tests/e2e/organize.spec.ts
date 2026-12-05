import {
  publishFixtureProfile,
  test,
  expect,
  type APIRequestContext,
  type Browser,
} from './fixtures';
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
  const username = 'org_' + randomBytes(5).toString('hex');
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
    username,
    displayName: session.user.displayName as string,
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
  'own tags: private labels, filter, rename, merge, bulk and editor',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const me = await member(browser, request);
    const other = await member(browser, request);
    await publishFixtureProfile(me);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const api = me.page.request;
      const headers = me.headers;
      const ids: string[] = [];
      for (const tmdb of [550, 680, 13])
        ids.push((await api.get('/api/catalog/resolve/MOVIE/' + tmdb).then((r) => r.json())).id);
      const [fight, pulp, gump] = ids as [string, string, string];
      for (const id of ids)
        await api.put('/api/library/' + id, {
          headers,
          data: { status: 'PLANNING', visibility: 'PUBLIC' },
        });
      const plan = (id: string, data: unknown) =>
        api.put('/api/library/' + id + '/plan', { headers, data });

      // Validation: CSRF, odd tags, at most ten; duplicates merge, case is normalized.
      expect(
        (await api.put('/api/library/' + fight + '/plan', { data: { tags: ['x'] } })).status(),
      ).toBe(403);
      expect((await plan(fight, { tags: ['#nope'] })).status()).toBe(400);
      expect(
        (await plan(fight, { tags: Array.from({ length: 11 }, (_, i) => 't' + i) })).status(),
      ).toBe(400);
      const tagged = await plan(fight, { tags: ['Mit Lisa', 'mit lisa', 'Kult'] }).then((r) =>
        r.json(),
      );
      expect(tagged.tags).toEqual(['mit lisa', 'kult']);
      await plan(pulp, { tags: ['kult'] });

      // Filter and facets in the own library.
      const kult = await api.get('/api/library?tag=kult').then((r) => r.json());
      expect(kult.items.map((e: { mediaId: string }) => e.mediaId).sort()).toEqual(
        [fight, pulp].sort(),
      );
      const facets = await api.get('/api/library/facets').then((r) => r.json());
      expect(facets.tags).toEqual([
        { name: 'kult', count: 2 },
        { name: 'mit lisa', count: 1 },
      ]);

      // Others never see or filter by tags.
      const theirs = await other.page.request
        .get('/api/users/' + me.username + '/library?tag=kult')
        .then((r) => r.json());
      expect(theirs.items).toHaveLength(3);
      expect(theirs.items.every((e: { tags: string[] }) => e.tags.length === 0)).toBe(true);
      const theirFacets = await other.page.request
        .get('/api/users/' + me.username + '/facets')
        .then((r) => r.json());
      expect(theirFacets.tags).toEqual([]);

      // Bulk add/remove, then rename (merge) and remove across the library.
      const bulk = (data: unknown) => api.post('/api/library/bulk', { headers, data });
      expect(
        await bulk({ mediaIds: ids, action: { kind: 'tag', tag: 'Kult', mode: 'add' } }).then((r) =>
          r.json(),
        ),
      ).toEqual({ updated: 3, skipped: 0 });
      expect((await api.get('/api/library?tag=kult').then((r) => r.json())).total).toBe(3);
      await bulk({ mediaIds: [gump], action: { kind: 'tag', tag: 'kult', mode: 'remove' } });
      expect((await api.get('/api/library?tag=kult').then((r) => r.json())).total).toBe(2);
      expect(
        await api
          .post('/api/library/tags/rename', { headers, data: { from: 'mit lisa', to: 'Kult' } })
          .then((r) => r.json()),
      ).toEqual({ updated: 1 });
      expect((await api.get('/api/library/' + fight).then((r) => r.json())).tags).toEqual(['kult']);
      expect(
        await api
          .post('/api/library/tags/remove', { headers, data: { tag: 'kult' } })
          .then((r) => r.json()),
      ).toEqual({ updated: 2 });
      expect((await api.get('/api/library/facets').then((r) => r.json())).tags).toEqual([]);

      // Browser: add a tag in the editor, filter by it in the sidebar.
      await me.page.goto('/library?status=PLANNING&sort=title');
      await me.page.getByRole('button', { name: /Fight Club bearbeiten/ }).click();
      const input = me.page.getByRole('combobox', { name: 'Tag hinzufügen' });
      await input.fill('Filmabend');
      await input.press('Enter');
      await expect(me.page.locator('.tag-chip')).toHaveText(['#filmabend']);
      await expect
        .poll(async () => (await api.get('/api/library/' + fight).then((r) => r.json())).tags)
        .toEqual(['filmabend']);
      await me.page.locator('.plan-section').scrollIntoViewIfNeeded();
      await me.page.locator('.plan-section').screenshot({ path: 'test-results/tags-editor.png' });
      await me.page.keyboard.press('Escape');
      const nav = me.page.getByRole('navigation', { name: 'Tags' });
      await nav.getByRole('button', { name: /filmabend/ }).click();
      await expect(me.page).toHaveURL(/tag=filmabend/);
      await expect(me.page.locator('.lib-table tbody tr')).toHaveCount(1);
      await expect(me.page.locator('.lib-table .tag-badge')).toHaveText('#filmabend');
      await me.page.screenshot({ path: 'test-results/tags-library.png' });
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
      await other.context.close();
    }
  },
);

test('daily reminder: opt-in, hour and calendar switch', async ({ browser, request }) => {
  test.setTimeout(180000);
  const me = await member(browser, request);
  try {
    const api = me.page.request;
    const settings = await api.get('/api/me/notifications/settings').then((r) => r.json());
    expect(settings.settings.DAILY_EPISODES).toEqual({ app: false, email: false });
    expect(settings.digestHour).toBe(8);
    const hour = (data: unknown, withCsrf = true) =>
      api.put('/api/me/notifications/settings/digest', {
        headers: withCsrf ? me.headers : { Origin: origin },
        data,
      });
    expect((await hour({ hour: 7 }, false)).status()).toBe(403);
    expect((await hour({ hour: 24 })).status()).toBe(400);
    expect((await hour({ hour: 19 }).then((r) => r.json())).digestHour).toBe(19);
    // The daily reminder may also go out by e-mail (opt-in, see the social spec).
    const saved = await api
      .put('/api/me/notifications/settings', {
        headers: me.headers,
        data: { ...settings.settings, DAILY_EPISODES: { app: true, email: true } },
      })
      .then((r) => r.json());
    expect(saved.settings.DAILY_EPISODES).toEqual({ app: true, email: true });
    await api.put('/api/me/notifications/settings', {
      headers: me.headers,
      data: { ...settings.settings },
    });

    await me.page.goto('/calendar');
    await me.page.getByRole('button', { name: 'Tägliche Erinnerung' }).click();
    const dialog = me.page.getByRole('dialog', { name: 'Tägliche Erinnerung' });
    await dialog.getByRole('switch', { name: /Täglich an neue Folgen erinnern/ }).check();
    await expect(dialog.getByText('Uhrzeit', { exact: true })).toBeVisible();
    await expect
      .poll(
        async () =>
          (await api.get('/api/me/notifications/settings').then((r) => r.json())).settings
            .DAILY_EPISODES.app,
      )
      .toBe(true);
    await dialog.screenshot({ path: 'test-results/digest-dialog.png' });
    await me.page.keyboard.press('Escape');
    await expect(me.page.getByRole('button', { name: /Erinnerung um 19/ })).toBeVisible();
  } finally {
    await me.context.close();
  }
});

test(
  'year in review: image card and revocable reduced share link',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const me = await member(browser, request);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const api = me.page.request;
      const headers = me.headers;
      const today = new Date().toISOString().slice(0, 10);
      const open = (await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json())).id;
      const hidden = (await api.get('/api/catalog/resolve/MOVIE/680').then((r) => r.json())).id;
      await api.put('/api/library/' + open, {
        headers,
        data: { status: 'COMPLETED', rating: 90, visibility: 'PUBLIC' },
      });
      await api.put('/api/library/' + hidden, {
        headers,
        data: { status: 'COMPLETED', rating: 80, visibility: 'PRIVATE' },
      });
      for (const id of [open, hidden])
        expect(
          (
            await api.post('/api/tracking/' + id + '/watches', {
              headers,
              data: { watchedAt: today, idempotencyKey: randomUUID() },
            })
          ).ok(),
        ).toBeTruthy();
      const year = Number(today.slice(0, 4));

      // Creating needs CSRF; the status starts empty; creating twice keeps one link.
      expect(
        (await api.get('/api/year-review/share?year=' + year).then((r) => r.json())).token,
      ).toBe(null);
      expect((await api.post('/api/year-review/share', { data: { year } })).status()).toBe(403);
      const created = await api
        .post('/api/year-review/share', { headers, data: { year } })
        .then((r) => r.json());
      expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const again = await api
        .post('/api/year-review/share', { headers, data: { year } })
        .then((r) => r.json());
      expect(again.token).toBe(created.token);

      // Anyone with the link: reduced view, public titles only, no ratings.
      const shared = await request.get(origin + '/api/year-review/shared/' + created.token);
      expect(shared.status()).toBe(200);
      const body = await shared.json();
      expect(body.owner.username).toBe(me.username);
      expect(body.totals.movieViews).toBe(2);
      expect(body.topMovies.map((t: { media: { id: string } }) => t.media.id)).toEqual([open]);
      expect(JSON.stringify(body)).not.toContain('"rating"');
      expect(body).not.toHaveProperty('first');
      expect(body).not.toHaveProperty('busiestDay');
      expect((await request.get(origin + '/api/year-review/shared/abc')).status()).toBe(404);

      // Browser: the share dialog renders the image card and shows the link.
      await me.page.goto('/year');
      await me.page.getByRole('button', { name: 'Teilen', exact: true }).click();
      const dialog = me.page.getByRole('dialog', { name: 'Dein Jahr ' + year + ' teilen' });
      await expect(dialog.getByRole('img', { name: /Teilbare Karte/ })).toBeVisible();
      await expect(dialog.getByLabel('Link zu deinem Jahresrückblick')).toHaveValue(
        origin + '/year/shared/' + created.token,
      );
      await dialog.screenshot({ path: 'test-results/year-share-dialog.png' });
      await me.page.keyboard.press('Escape');

      // The public page works without an account.
      const guest = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
      const visitor = await guest.newPage();
      await visitor.goto('/year/shared/' + created.token);
      await expect(
        visitor.getByRole('heading', {
          name: 'Das Jahr ' + year + ' von ' + me.displayName,
          exact: true,
        }),
      ).toBeVisible();
      await expect(visitor.getByRole('heading', { name: 'Top-Filme' })).toBeVisible();
      const poster = visitor.locator('.year-title-poster img').first();
      await poster.scrollIntoViewIfNeeded();
      await expect
        .poll(() => poster.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBeGreaterThan(0);
      await visitor.screenshot({ path: 'test-results/year-shared-page.png', fullPage: true });

      // Revoking ends the link at once.
      expect((await api.delete('/api/year-review/share?year=' + year, { headers })).status()).toBe(
        204,
      );
      expect(
        (await request.get(origin + '/api/year-review/shared/' + created.token)).status(),
      ).toBe(404);
      await visitor.reload();
      await expect(visitor.getByText('Dieser Link ist nicht (mehr) gültig')).toBeVisible();
      await guest.close();
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
    }
  },
);
