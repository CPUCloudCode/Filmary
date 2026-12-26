import {
  publishFixtureProfile,
  test,
  expect,
  type APIRequestContext,
  type Browser,
} from './fixtures';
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
  const username = 'plan_' + randomBytes(5).toString('hex');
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
    username,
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
  'private priorities and snoozes shape the library, tonight and continue watching',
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
      const [first, second, third] = ids as [string, string, string];
      for (const id of ids)
        expect(
          (
            await api.put('/api/library/' + id, {
              headers,
              data: { status: 'PLANNING', visibility: 'PUBLIC' },
            })
          ).ok(),
        ).toBeTruthy();
      const plan = (id: string, data: unknown) =>
        api.put('/api/library/' + id + '/plan', { headers, data });

      // Validation: CSRF, values, future days only, only own listed titles.
      expect(
        (await api.put('/api/library/' + first + '/plan', { data: { priority: 3 } })).status(),
      ).toBe(403);
      expect((await plan(first, { priority: 5 })).status()).toBe(400);
      expect((await plan(first, { snoozedUntil: '2000-01-01' })).status()).toBe(400);
      expect((await plan(first, { snoozedUntil: '2099-01-01' })).status()).toBe(400);
      const unknown = await api.get('/api/catalog/resolve/MOVIE/603').then((r) => r.json());
      expect((await plan(unknown.id, { priority: 1 })).status()).toBe(404);

      // Priority orders the list and leads "tonight" among plans.
      expect((await plan(third, { priority: 3 })).ok()).toBeTruthy();
      expect((await plan(second, { priority: 2 })).ok()).toBeTruthy();
      const sorted = await api
        .get('/api/library?status=PLANNING&sort=priority')
        .then((r) => r.json());
      expect(sorted.items.slice(0, 3).map((e: { mediaId: string }) => e.mediaId)).toEqual([
        third,
        second,
        first,
      ]);
      expect(sorted.items[0].priority).toBe(3);
      const tonight = await api
        .get('/api/me/watch-tools/tonight?minutes=600&type=MOVIE&mine=false')
        .then((r) => r.json());
      expect(tonight.items[0]).toMatchObject({ media: { id: third }, reason: 'priority' });

      // A snoozed title leaves the list and suggestions until its day, and can come back.
      const day = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
      const snoozed = await plan(third, { snoozedUntil: day }).then((r) => r.json());
      expect(snoozed.snoozedUntil).toBe(day);
      expect(snoozed.priority).toBe(3);
      const visible = await api.get('/api/library?status=PLANNING').then((r) => r.json());
      expect(visible.items.map((e: { mediaId: string }) => e.mediaId)).not.toContain(third);
      const only = await api.get('/api/library?snoozed=only').then((r) => r.json());
      expect(only.items.map((e: { mediaId: string }) => e.mediaId)).toEqual([third]);
      expect((await api.get('/api/library/facets').then((r) => r.json())).snoozed).toBe(1);
      const later = await api
        .get('/api/me/watch-tools/tonight?minutes=600&type=MOVIE&mine=false')
        .then((r) => r.json());
      expect(later.items.map((pick: { media: { id: string } }) => pick.media.id)).not.toContain(
        third,
      );

      // Other people can see the shared entries but never their private plans.
      const theirView = await other.page.request
        .get('/api/users/' + me.username + '/library?status=PLANNING')
        .then((r) => r.json());
      const seen = theirView.items.find((e: { mediaId: string }) => e.mediaId === third);
      expect(seen).toMatchObject({ priority: 0, snoozedUntil: null });

      // Browser: badges, the snoozed filter and the editor section.
      await me.page.goto('/library?status=PLANNING&sort=priority');
      await expect(me.page.locator('.plan-badge.is-p2').first()).toContainText('Bald');
      await me.page.getByLabel('Zurückgestellte anzeigen').first().click();
      await expect(me.page).toHaveURL(/snoozed=only/);
      await expect(me.page.locator('.plan-badge.is-snoozed').first()).toContainText(
        'Zurückgestellt bis',
      );
      await me.page.screenshot({ path: 'test-results/plan-library.png' });
      await me.page.locator('.lib-table .icon-button').first().click();
      const section = me.page.locator('.plan-section');
      await expect(section).toBeVisible();
      // Planning always starts folded; the toggle opens it.
      const toggle = section.getByRole('button', { name: /^Planung/ });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await toggle.click();
      await section.scrollIntoViewIfNeeded();
      await me.page.screenshot({ path: 'test-results/plan-editor.png' });
      // Phones: the four priorities form an even 2 × 2 grid.
      await me.page.setViewportSize({ width: 393, height: 852 });
      await section.scrollIntoViewIfNeeded();
      await section.screenshot({ path: 'test-results/plan-editor-mobile.png' });
      await me.page.setViewportSize({ width: 1280, height: 720 });
      await section.getByRole('button', { name: 'Jetzt zurückholen' }).click();
      await expect(section.getByRole('button', { name: '1 Woche' })).toBeVisible();
      const back = await api.get('/api/library/' + third).then((r) => r.json());
      expect(back.snoozedUntil).toBeNull();

      // Finishing a title ends its snooze.
      await plan(first, { snoozedUntil: day });
      await api.patch('/api/library/' + first, { headers, data: { status: 'COMPLETED' } });
      expect(
        (await api.get('/api/library/' + first).then((r) => r.json())).snoozedUntil,
      ).toBeNull();
      expect((await plan(first, { snoozedUntil: day })).status()).toBe(400);

      // Seen: priority and planned evening are done as well, also when the viewing is logged.
      const evening = new Date(Date.now() - 3_600_000).toISOString();
      await plan(second, { priority: 2, plannedAt: evening });
      const watched = await api.post('/api/tracking/' + second + '/watches', {
        headers,
        data: { watchedAt: null, idempotencyKey: crypto.randomUUID() },
      });
      expect(watched.ok()).toBeTruthy();
      expect(await api.get('/api/library/' + second).then((r) => r.json())).toMatchObject({
        status: 'COMPLETED',
        priority: 0,
        plannedAt: null,
      });
      await me.page.goto('/library?status=COMPLETED');
      await expect(me.page.locator('.lib-title').first()).toBeVisible();
      await expect(me.page.locator('.plan-badge')).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
      await other.context.close();
    }
  },
);

test(
  'waiting for full seasons: private series switch, notice type and editor',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(180000);
    const me = await member(browser, request);
    const other = await member(browser, request);
    await publishFixtureProfile(me);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const api = me.page.request;
      const headers = me.headers;
      const show = await api.get('/api/catalog/resolve/TV/1396').then((r) => r.json());
      const movie = await api.get('/api/catalog/resolve/MOVIE/550').then((r) => r.json());
      for (const id of [show.id, movie.id])
        await api.put('/api/library/' + id, {
          headers,
          data: { status: 'PLANNING', visibility: 'PUBLIC' },
        });
      expect(
        (
          await api.put('/api/library/' + movie.id + '/plan', {
            headers,
            data: { bingeWait: true },
          })
        ).status(),
      ).toBe(400);
      const saved = await api
        .put('/api/library/' + show.id + '/plan', { headers, data: { bingeWait: true } })
        .then((r) => r.json());
      expect(saved.bingeWait).toBe(true);
      // A full PUT of the entry keeps the plan.
      await api.put('/api/library/' + show.id, { headers, data: { status: 'WATCHING' } });
      expect((await api.get('/api/library/' + show.id).then((r) => r.json())).bingeWait).toBe(true);
      // Breaking Bad has ended: nothing is held back, the series stays in "continue watching".
      await api.get('/api/catalog/' + show.id + '/seasons/1');
      const cont = await api.get('/api/tracking/continue?type=TV').then((r) => r.text());
      expect(cont).toContain(show.id);
      // Private towards others.
      const theirs = await other.page.request
        .get('/api/users/' + me.username + '/library')
        .then((r) => r.json());
      expect(theirs.items.find((e: { mediaId: string }) => e.mediaId === show.id).bingeWait).toBe(
        false,
      );
      // The notice type is app-only and on by default.
      const prefs = await api.get('/api/me/notifications/settings').then((r) => r.json());
      expect(JSON.stringify(prefs)).toContain('SEASON_COMPLETE');

      await me.page.goto('/library?status=WATCHING');
      await expect(me.page.locator('.plan-badge.is-wait').first()).toContainText(
        'Wartet aufs Staffelende',
      );
      await me.page.locator('.lib-table .icon-button').first().click();
      // Planning starts folded.
      const planning = me.page.getByRole('button', { name: /^Planung/ });
      await expect(planning).toHaveAttribute('aria-expanded', 'false');
      await planning.click();
      const toggle = me.page.getByRole('switch', { name: 'Auf ganze Staffeln warten' });
      await expect(toggle).toBeChecked();
      await toggle.scrollIntoViewIfNeeded();
      await me.page.screenshot({ path: 'test-results/plan-wait.png' });
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      expect((await api.get('/api/library/' + show.id).then((r) => r.json())).bingeWait).toBe(
        false,
      );
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
      await other.context.close();
    }
  },
);

test(
  'bulk editing: select a range, change status, priority, list and remove',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(180000);
    const me = await member(browser, request);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const api = me.page.request;
      const headers = me.headers;
      const ids: string[] = [];
      for (const tmdb of [550, 680, 13, 155])
        ids.push((await api.get('/api/catalog/resolve/MOVIE/' + tmdb).then((r) => r.json())).id);
      for (const id of ids)
        await api.put('/api/library/' + id, { headers, data: { status: 'PLANNING' } });
      const bulk = (data: unknown) => api.post('/api/library/bulk', { headers, data });
      // CSRF and validation.
      expect(
        (
          await api.post('/api/library/bulk', {
            data: { mediaIds: ids, action: { kind: 'remove' } },
          })
        ).status(),
      ).toBe(403);
      expect((await bulk({ mediaIds: ids, action: { kind: 'nope' } })).status()).toBe(400);
      // Unknown titles are skipped, not created.
      const outsider = (await api.get('/api/catalog/resolve/MOVIE/603').then((r) => r.json())).id;
      const priority = await bulk({
        mediaIds: [ids[0], outsider],
        action: { kind: 'priority', priority: 3 },
      }).then((r) => r.json());
      expect(priority).toEqual({ updated: 1, skipped: 1 });
      expect(await api.get('/api/library/' + outsider).then((r) => r.json())).toBeNull();
      const list = await api
        .post('/api/lists', { headers, data: { name: 'Sammel-Test' } })
        .then((r) => r.json());

      // Browser: select mode, shift-click range, status change through the bar.
      await me.page.goto('/library?status=PLANNING&sort=title');
      await me.page.getByRole('button', { name: 'Auswählen' }).click();
      const boxes = me.page.locator('.lib-table .col-select input');
      await expect(boxes).toHaveCount(4);
      await boxes.nth(0).click();
      await boxes.nth(2).click({ modifiers: ['Shift'] });
      await expect(me.page.locator('.bulk-count')).toHaveText('3 ausgewählt');
      await expect(boxes.nth(2)).toBeChecked();
      await expect(boxes.nth(3)).not.toBeChecked();
      await me.page.screenshot({ path: 'test-results/bulk-bar.png' });
      await me.page.locator('.bulk-bar').getByRole('button', { name: 'Zur Liste' }).click();
      await me.page.getByRole('menuitem', { name: 'Sammel-Test' }).click();
      await expect(me.page.locator('.bulk-count')).toHaveText('0 ausgewählt');
      const summaries = await api.get('/api/lists').then((r) => r.json());
      expect(
        summaries.items.find((item: { id: string; count: number }) => item.id === list.id).count,
      ).toBe(3);

      await me.page.locator('.lib-group-select').first().check();
      await expect(me.page.locator('.bulk-count')).toHaveText('4 ausgewählt');
      await me.page.locator('.bulk-bar').getByRole('button', { name: 'Status' }).click();
      await me.page.getByRole('menuitem', { name: 'Pausiert' }).click();
      await expect
        .poll(
          async () => (await api.get('/api/library?status=ON_HOLD').then((r) => r.json())).total,
        )
        .toBe(4);
      // The filtered "planned" view is empty now.
      await expect(me.page.locator('.lib-table')).toHaveCount(0);

      // Removing asks first.
      await me.page.goto('/library?status=ON_HOLD');
      await me.page.getByRole('button', { name: 'Auswählen' }).click();
      await me.page.locator('.lib-group-select').first().check();
      await me.page.locator('.bulk-bar').getByRole('button', { name: 'Entfernen' }).click();
      await expect(me.page.getByRole('dialog')).toContainText(
        '4 Titel aus der Bibliothek entfernen?',
      );
      await me.page.getByRole('dialog').getByRole('button', { name: 'Entfernen' }).click();
      await expect
        .poll(async () => (await api.get('/api/library').then((r) => r.json())).total)
        .toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
    }
  },
);
