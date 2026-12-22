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
  const username = 'taste_' + randomBytes(5).toString('hex');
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
    await request.delete(identity + '/admin/realms/taleshelf/users/' + subject, {
      headers: await admin(request),
    });
});

test(
  'taste comparison, subscription value check and app-only streaming notices',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const a = await member(browser, request);
    const b = await member(browser, request);
    await Promise.all([a, b].map(publishFixtureProfile));
    const errors: string[] = [];
    a.page.on('pageerror', (error) => errors.push(error.message));
    try {
      expect((await request.get('/api/users/' + b.username + '/compare')).status()).toBe(401);
      expect((await a.page.request.get('/api/users/' + a.username + '/compare')).status()).toBe(
        400,
      );
      const tmdb = [550, 680, 13, 155, 27205, 603, 238, 278, 424, 122, 157336, 769];
      const ids: string[] = [];
      for (const id of tmdb)
        ids.push(
          (await a.page.request.get('/api/catalog/resolve/MOVIE/' + id).then((r) => r.json())).id,
        );
      const rate = async (who: typeof a, id: string, rating: number, visibility = 'PUBLIC') =>
        expect(
          (
            await who.page.request.put('/api/library/' + id, {
              headers: who.headers,
              data: { status: 'COMPLETED', rating, visibility },
            })
          ).ok(),
        ).toBeTruthy();
      // Same order of preference; the other person scores ten points more strictly.
      for (const [index, id] of ids.slice(0, 11).entries()) {
        await rate(a, id, 40 + index * 5);
        await rate(b, id, 30 + index * 5);
      }
      await rate(b, ids[11]!, 96);
      const compare = await a.page.request
        .get('/api/users/' + b.username + '/compare')
        .then((r) => r.json());
      expect(compare.sharedRated).toBe(11);
      expect(compare.match).toBe(100);
      expect(compare.offset).toBe(-10);
      expect(compare.forYou.map((item: { media: { id: string } }) => item.media.id)).toEqual([
        ids[11],
      ]);
      // Titles the other person hides are not compared.
      await rate(b, ids[0]!, 30, 'PRIVATE');
      const hidden = await a.page.request
        .get('/api/users/' + b.username + '/compare')
        .then((r) => r.json());
      expect(hidden.sharedRated).toBe(10);
      await a.page.goto('/u/' + b.username + '/compare');
      await expect(
        a.page.getByRole('heading', { name: 'Du und ' + b.displayName, exact: true }),
      ).toBeVisible();
      await expect(a.page.getByText('100%', { exact: true })).toBeVisible();
      await expect(a.page.getByText('Seelenverwandte', { exact: true })).toBeVisible();
      await a.page.screenshot({ path: 'test-results/compare-desktop.png', fullPage: true });
      await a.page.setViewportSize({ width: 390, height: 844 });
      await a.page.reload();
      await expect(a.page.getByText('100%', { exact: true })).toBeVisible();
      await a.page.screenshot({ path: 'test-results/compare-mobile.png', fullPage: true });
      expect(await a.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
        false,
      );
      await a.page.setViewportSize({ width: 1280, height: 900 });

      // Subscription value: price needs a currency; the report lists the active subscription.
      const providers = await a.page.request
        .get('/api/me/streaming/providers')
        .then((r) => r.json());
      const service = providers.items.find(
        (item: { kind: string }) => item.kind === 'subscription',
      );
      expect(service).toBeTruthy();
      expect(
        (
          await a.page.request.put('/api/me/streaming', {
            headers: a.headers,
            data: { subscriptions: [{ providerId: service.id, priceCents: 999 }] },
          })
        ).status(),
      ).toBe(400);
      const saved = await a.page.request
        .put('/api/me/streaming', {
          headers: a.headers,
          data: { subscriptions: [{ providerId: service.id, priceCents: 1299, currency: 'EUR' }] },
        })
        .then((r) => r.json());
      expect(saved.subscriptions[0]).toMatchObject({ priceCents: 1299, currency: 'EUR' });
      const value = await a.page.request.get('/api/me/streaming/value').then((r) => r.json());
      expect(value.days).toBe(30);
      expect(value.services).toHaveLength(1);
      expect(value.services[0]).toMatchObject({ priceCents: 1299, currency: 'EUR' });
      expect(['great', 'ok', 'low', 'unused']).toContain(value.services[0].verdict);
      await a.page.goto('/settings?section=streaming');
      await expect(
        a.page.getByRole('heading', { name: 'Lohnt sich dein Abo?', exact: true }),
      ).toBeVisible();
      await expect(a.page.getByLabel('Monatspreis')).toHaveValue('12.99');
      await a.page
        .locator('.settings-section', { has: a.page.locator('#value-title') })
        .screenshot({ path: 'test-results/subscription-value.png' });

      // "Now in your subscription" is app-only: e-mail stays off even if requested.
      const preferences = await a.page.request
        .get('/api/me/notifications/settings')
        .then((r) => r.json());
      expect(preferences.settings.NOW_STREAMING).toEqual({ app: true, email: false });
      const stored = await a.page.request
        .put('/api/me/notifications/settings', {
          headers: a.headers,
          data: { ...preferences.settings, NOW_STREAMING: { app: true, email: true } },
        })
        .then((r) => r.json());
      expect(stored.settings.NOW_STREAMING.email).toBe(false);
      await a.page.goto('/settings?section=notifications');
      await expect(a.page.getByText('Jetzt in deinem Abo', { exact: true })).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await a.context.close();
      await b.context.close();
    }
  },
);
