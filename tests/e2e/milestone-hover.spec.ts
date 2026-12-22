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
  const username = 'mh_' + randomBytes(5).toString('hex');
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

test('milestones: moving the mouse from badge to badge keeps the new card open', async ({
  browser,
  request,
}) => {
  test.setTimeout(120000);
  const me = await member(browser, request);
  const errors: string[] = [];
  me.page.on('pageerror', (error) => errors.push(error.message));
  try {
    await me.page.goto('/u/' + me.username + '/milestones');
    const badges = me.page.locator('.ms-trigger');
    await expect(badges.nth(2)).toBeVisible();
    // A click focuses the page; focus events made the next card close right after opening.
    await me.page.locator('h1').first().click();
    const cards = me.page.locator('.ms-card');
    for (const index of [0, 1, 2, 1]) {
      await badges.nth(index).hover();
      const name = (await badges.nth(index).getAttribute('aria-label'))!.split(' – ')[0]!;
      await expect(cards).toHaveCount(1);
      await expect(cards.first()).toContainText(name);
      // Still open once the previous card has closed and returned its focus.
      await me.page.waitForTimeout(500);
      await expect(cards).toHaveCount(1);
      await expect(cards.first()).toContainText(name);
    }
    await me.page.mouse.move(5, 5);
    await expect(cards).toHaveCount(0);
    // Phones: the badge beside the profile name opens its card inside the viewport (below the
    // badge, not beside it). One list earns the first badge.
    const list = await me.page.request.post('/api/lists', {
      headers: me.headers,
      data: { name: 'E2E Meilenstein' },
    });
    expect(list.ok()).toBe(true);
    await me.page.setViewportSize({ width: 393, height: 852 });
    await me.page.goto('/u/' + me.username);
    const badge = me.page.locator('.profile-badge').first();
    await expect(badge).toBeVisible();
    await badge.click();
    await expect(cards).toHaveCount(1);
    const card = (await cards.first().boundingBox())!;
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(393);
    await me.page.screenshot({ path: 'test-results/milestone-card-mobile.png' });
    await me.page.keyboard.press('Escape');
    // The footer stacks its groups with two even link columns; credits are centred.
    await me.page.locator('.footer').scrollIntoViewIfNeeded();
    await me.page.locator('.footer').screenshot({ path: 'test-results/footer-mobile.png' });
    expect(errors).toEqual([]);
  } finally {
    await me.context.close();
  }
});
