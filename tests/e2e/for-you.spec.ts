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
  const username = 'fy_' + randomBytes(5).toString('hex');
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

type Reason = { kind: string; seeds?: { id: string; title: string }[] };
type Item = { media: { id: string; title: string }; reasons: Reason[]; seeds: { id: string }[] };

test(
  'for you: explained suggestions, steering and the own rating history',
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
      // Visitors get nothing; signed-in viewers with an empty library get a cold start.
      expect((await request.get('/api/me/for-you')).status()).toBe(401);
      const cold = await api.get('/api/me/for-you').then((r) => r.json());
      expect(cold.coldStart).toBe(true);

      // Inception (27205) and The Dark Knight (155) loved, a weak title rated low.
      const resolve = (id: number) =>
        api
          .get('/api/catalog/resolve/MOVIE/' + id)
          .then((r) => r.json() as Promise<{ id: string }>);
      const inception = (await resolve(27205)).id;
      const knight = (await resolve(155)).id;
      const patch = (id: string, data: unknown) =>
        api.patch('/api/library/' + id, { headers: me.headers, data });
      expect((await patch(inception, { status: 'COMPLETED', rating: 95 })).ok()).toBeTruthy();
      expect((await patch(knight, { status: 'COMPLETED', rating: 92 })).ok()).toBeTruthy();

      const load = async (query = '') =>
        (await api.get('/api/me/for-you' + query).then((r) => r.json())) as {
          items: Item[];
          coldStart: boolean;
          basis: { liked: number };
        };
      // TMDB recommendations of the seeds load on the first visits.
      await expect
        .poll(async () => (await load()).items.length, { timeout: 60000 })
        .toBeGreaterThan(3);
      const page = await load();
      expect(page.coldStart).toBe(false);
      expect(page.basis.liked).toBe(2);
      const ids = page.items.map((item) => item.media.id);
      expect(ids).not.toContain(inception);
      expect(ids).not.toContain(knight);
      for (const item of page.items) expect(item.reasons.length).toBeGreaterThan(0);
      const similar = page.items.find((item) =>
        item.reasons.some((reason) => reason.kind === 'similar'),
      );
      expect(similar).toBeTruthy();
      const shows = await load('?type=TV');
      for (const item of shows.items) expect(item.media.id).not.toBe(similar!.media.id);
      expect((await api.get('/api/me/for-you?type=BOOK')).status()).toBe(400);

      // "Not interested" hides a title until it is restored.
      const target = page.items[0]!;
      expect(
        (
          await api.put('/api/me/for-you/feedback/' + target.media.id, {
            headers: me.headers,
            data: { kind: 'HIDE' },
          })
        ).status(),
      ).toBe(204);
      expect((await load()).items.map((item) => item.media.id)).not.toContain(target.media.id);
      const steering = await api.get('/api/me/for-you/steering').then((r) => r.json());
      expect(steering.hidden[0]).toMatchObject({ kind: 'HIDE', media: { id: target.media.id } });
      await api.delete('/api/me/for-you/feedback/' + target.media.id, { headers: me.headers });
      expect((await load()).items.map((item) => item.media.id)).toContain(target.media.id);

      // "Nothing more because of Inception" removes it as a reason.
      expect(
        (
          await api.put('/api/me/for-you/mutes', {
            headers: me.headers,
            data: { kind: 'SEED', key: inception },
          })
        ).status(),
      ).toBe(204);
      const muted = await load();
      for (const item of muted.items)
        expect(item.seeds.map((seed) => seed.id)).not.toContain(inception);
      expect(
        (
          await api.put('/api/me/for-you/mutes', {
            headers: me.headers,
            data: { kind: 'SEED', key: 'tmdb:MOVIE:28' },
          })
        ).status(),
      ).toBe(400);
      await api.delete('/api/me/for-you/mutes', {
        headers: me.headers,
        data: { kind: 'SEED', key: inception },
      });

      // Browser: the page explains each suggestion and offers steering.
      await me.page.goto('/for-you');
      await expect(me.page.getByRole('heading', { name: 'Für dich', level: 1 })).toBeVisible();
      await expect(me.page.locator('.fy-card').first()).toBeVisible();
      await expect(me.page.locator('.fy-reason').first()).toBeVisible();
      await me.page.screenshot({ path: 'test-results/for-you.png' });
      const first = me.page.locator('.fy-card').first();
      const title = (await first.locator('.fy-title').textContent())!.trim();
      await first.getByRole('button', { name: 'Mehr zu „' + title + '“' }).click();
      await me.page.getByRole('menuitem', { name: 'Heute nicht' }).click();
      await expect(me.page.locator('.fy-title', { hasText: title })).toHaveCount(0);
      await me.page.getByRole('button', { name: /Steuerung/ }).click();
      const dialog = me.page.getByRole('dialog', { name: 'Steuerung' });
      await expect(dialog.getByText(title)).toBeVisible();
      await dialog.screenshot({ path: 'test-results/for-you-steering.png' });
      await dialog.getByRole('button', { name: 'Zurücknehmen' }).first().click();
      await expect(dialog.getByText('Du hast noch nichts ausgeblendet.')).toBeVisible();
      await me.page.keyboard.press('Escape');
      await me.page.getByRole('button', { name: 'Mal was anderes' }).click();
      await expect(me.page.getByText('Gut bewertete Titel aus Genres')).toBeVisible();

      // Rating history: a quick correction stays one entry and shows on the title page.
      expect((await patch(inception, { rating: 90 })).ok()).toBeTruthy();
      const history = await api.get('/api/library/' + inception + '/ratings').then((r) => r.json());
      expect(history.items).toHaveLength(1);
      expect(history.items[0]).toMatchObject({ kind: 'FIRST', rating: 90, previous: null });
      expect((await request.get('/api/library/' + inception + '/ratings')).status()).toBe(401);
      await me.page.goto('/media/' + inception + '?tab=ratings');
      const timeline = me.page.locator('.rating-timeline');
      await expect(timeline).toContainText('Dein Bewertungsverlauf');
      await expect(timeline).toContainText('erste Bewertung');
      await timeline.screenshot({ path: 'test-results/rating-history.png' });
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
    }
  },
);
