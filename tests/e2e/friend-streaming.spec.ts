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
  const username = 'fs_' + randomBytes(5).toString('hex');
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
  await publishFixtureProfile({
    page,
    headers: { Origin: origin, 'x-csrf-token': session.csrfToken as string },
  });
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
    await request.delete(identity + '/admin/realms/taleshelf/users/' + subject, {
      headers: await admin(request),
    });
});

test(
  'friends who can watch a title with their own subscriptions',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const catalog = await request.get('/api/catalog?type=MOVIE&list=popular').then((r) => r.json());
    test.skip(!catalog.configured, 'TMDB not configured');
    const me = await member(browser, request);
    const friend = await member(browser, request);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    try {
      expect(
        (
          await me.page.request.put('/api/users/' + friend.username + '/friendship', {
            headers: me.headers,
          })
        ).ok(),
      ).toBeTruthy();
      expect(
        (
          await friend.page.request.patch('/api/users/' + me.username + '/friendship', {
            headers: friend.headers,
          })
        ).ok(),
      ).toBeTruthy();

      // A title with a subscription offer in the default country.
      let mediaId = '';
      let provider: { id: number; name: string } | undefined;
      for (const tmdb of [27205, 155, 550, 603, 680, 13, 157336]) {
        const { id } = await me.page.request
          .get('/api/catalog/resolve/MOVIE/' + tmdb)
          .then((r) => r.json());
        const detail = await me.page.request.get('/api/catalog/' + id).then((r) => r.json());
        provider = detail.providers?.flatrate?.[0];
        if (provider) {
          mediaId = id;
          break;
        }
      }
      test.skip(!provider, 'No subscription offer found for the test titles');
      const subscribe = (who: typeof me, ids: number[]) =>
        who.page.request.put('/api/me/streaming', {
          headers: who.headers,
          data: { subscriptions: ids.map((providerId) => ({ providerId })) },
        });

      // New accounts share their subscriptions with friends by default.
      const settings = await subscribe(friend, [provider!.id]).then((r) => r.json());
      expect(settings.visibility).toBe('FOLLOWERS');
      const path = '/api/me/streaming/friends/' + mediaId;
      expect((await request.get(path)).status()).toBe(401);
      expect((await me.page.request.get('/api/me/streaming/friends/nope')).status()).toBe(400);
      const first = await me.page.request.get(path).then((r) => r.json());
      expect(first.items).toHaveLength(1);
      expect(first.items[0]).toMatchObject({
        user: { username: friend.username },
        providers: [{ id: provider!.id, shared: false }],
      });
      // Prices and end dates never leave the account.
      expect(JSON.stringify(first)).not.toContain('priceCents');

      // Both on the same service: marked as shared.
      expect((await subscribe(me, [provider!.id])).ok()).toBeTruthy();
      const both = await me.page.request.get(path).then((r) => r.json());
      expect(both.items[0].providers[0].shared).toBe(true);

      // "Only me" hides them; invalid values are rejected.
      const visibility = (value: string) =>
        friend.page.request.put('/api/me/streaming/visibility', {
          headers: friend.headers,
          data: { visibility: value },
        });
      expect((await visibility('PUBLIC')).status()).toBe(400);
      expect((await visibility('PRIVATE')).ok()).toBeTruthy();
      expect((await me.page.request.get(path).then((r) => r.json())).items).toEqual([]);
      expect((await visibility('FOLLOWERS')).ok()).toBeTruthy();

      // Browser: the title page names the friend and the shared service.
      await me.page.goto('/media/' + mediaId);
      const trigger = me.page.locator('.friend-streaming');
      await expect(trigger).toContainText('Bei 1 Freund:in');
      await trigger.hover();
      const card = me.page
        .locator('.streaming-card')
        .filter({ hasText: 'Bei Freund:innen im Abo' });
      await expect(card).toBeVisible();
      await expect(card).toContainText(friend.username);
      await expect(card).toContainText('Beide');
      await card.screenshot({ path: 'test-results/friend-streaming.png' });

      // Settings: the friend sees and can change the choice.
      await friend.page.goto('/settings?section=streaming');
      await expect(friend.page.locator('#streaming-visibility')).toContainText('Freund:innen');
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
      await friend.context.close();
    }
  },
);
