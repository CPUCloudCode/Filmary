import { test, expect, type Locator, type Page } from './fixtures';
import { randomBytes } from 'node:crypto';
import { admin, identity, localOnly, member, origin, removeSubjects } from './book-accounts';

test.use({ actionTimeout: 10000 });
test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

const box = async (target: Locator) => (await target.boundingBox())!;

/** Enough lists for a swiped row that is much wider than a phone. */
const lists = Array.from({ length: 6 }, (_, index) => ({
  id: '00000000-0000-4000-8000-00000000010' + index,
  kind: 'OFFICIAL',
  title: 'Liste ' + index,
  description: '',
  textLanguage: 'de',
  ranked: false,
  tags: ['universe', 'action'],
  count: 12,
  counts: { movies: 10, shows: 2, books: 0 },
  covers: [],
  author: null,
  score: 3,
  commentCount: 2,
  changedAt: new Date().toISOString(),
  progress: { done: 4, started: 1 },
  saved: true,
  reason: 'POPULAR',
}));
/** Swipes the lists while the page itself stays exactly as wide as the phone. */
async function expectSwipedLists(page: Page) {
  const row = page.locator('.plist-home');
  await expect(row.locator('.plist-card')).toHaveCount(6);
  expect(await row.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeGreaterThan(393);
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBe(393);
  await row.locator('.plist-card').last().scrollIntoViewIfNeeded();
  await expect(row.locator('.plist-card').last()).toBeInViewport();
  await page.screenshot({ path: 'test-results/phone-home-lists.png' });
  expect(await width()).toBe(393);
}

test('home of a guest on a phone: the swiped lists do not widen the page', async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: origin,
    locale: 'de-DE',
    viewport: { width: 393, height: 852 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await page.route('**/api/public-lists?*', (route) =>
      route.fulfill({ json: { items: lists, nextPage: null } }),
    );
    await page.goto('/');
    await expectSwipedLists(page);
  } finally {
    await context.close();
  }
});

test('home on a phone: running shows first, the endless feed last', async ({
  browser,
  request,
}) => {
  const me = await member(browser, request);
  const context = await browser.newContext({
    baseURL: origin,
    locale: 'de-DE',
    colorScheme: 'dark',
    viewport: { width: 393, height: 852 },
    hasTouch: true,
    isMobile: true,
    storageState: await me.page.context().storageState(),
  });
  try {
    const page = await context.newPage();
    const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const show = (id: number, behind: number) => ({
      media: {
        id: '00000000-0000-4000-8000-00000000000' + id,
        type: 'TV',
        title: 'Serie ' + id,
        overview: '',
        posterPath: null,
        tmdbId: id,
      },
      episode: { season: 1, number: 27, title: '', airDate: day },
      progress: { watched: 3, total: 40 },
      nextUp: behind ? { season: 1, number: 4, title: '' } : null,
      behind,
    });
    await page.route('**/api/tracking/airing', (route) =>
      route.fulfill({ json: [show(1, 125), show(2, 2), show(3, 0)] }),
    );
    await page.route('**/api/public-lists/home', (route) =>
      route.fulfill({ json: { items: lists } }),
    );
    await page.goto('/');
    const tile = page.locator('.airing-tile').first();
    await expect(tile).toBeVisible();
    // Badge and "+1" share a narrow tile without covering each other.
    const badge = tile.locator('.airing-behind');
    await expect(badge.locator('.airing-behind-count')).toBeVisible();
    await expect(badge.locator('.airing-behind-text')).toBeHidden();
    const [left, right] = [await box(badge), await box(tile.locator('.tile-plus'))];
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);

    // Measured in one go: sections still move while they load.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const feed = document.querySelector('.home-feed')!.getBoundingClientRect();
          const parts = [
            ...document.querySelectorAll('.home-personal > :not(.home-layout), .home-aside > *'),
          ].map((part) => part.getBoundingClientRect());
          return parts.length > 3 && parts.every((part) => part.bottom <= feed.top);
        }),
      )
      .toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(393);
    await expectSwipedLists(page);
    await page.screenshot({ path: 'test-results/phone-home.png', fullPage: true });
  } finally {
    await context.close();
    await me.page.request.post('/api/me/account/delete', {
      headers: me.headers,
      data: { confirm: me.username },
    });
    await me.context.close();
  }
});

test('profile on a phone: bio and numbers first, then shelf and favorites, the activity last', async ({
  browser,
  request,
}) => {
  const me = await member(browser, request);
  const context = await browser.newContext({
    baseURL: origin,
    locale: 'de-DE',
    colorScheme: 'dark',
    viewport: { width: 393, height: 852 },
    hasTouch: true,
    isMobile: true,
    storageState: await me.page.context().storageState(),
  });
  try {
    const page = await context.newPage();
    await page.goto('/u/' + me.username);
    await expect(page.locator('.profile-activity')).toBeVisible();
    const order = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.profile-side > *, .profile-main > *')]
          .map((part) => ({
            top: part.getBoundingClientRect().top,
            name:
              ['bio-panel', 'favorites', 'history', 'activity'].find((name) =>
                part.classList.contains('profile-' + name),
              ) ??
              (part.matches('.shelf-preview')
                ? 'shelf'
                : part.matches('[aria-labelledby="genre-overview-title"]')
                  ? 'genres'
                  : 'numbers'),
          }))
          .sort((a, b) => a.top - b.top)
          .map((part) => part.name)
          .filter((name, index, all) => name !== all[index - 1]),
      );
    await expect
      .poll(order)
      .toEqual(['bio-panel', 'numbers', 'genres', 'history', 'shelf', 'favorites', 'activity']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(393);
    await page.screenshot({ path: 'test-results/phone-profile.png', fullPage: true });
    // Two columns stay as they are.
    await page.setViewportSize({ width: 1280, height: 900 });
    const [side, main] = [
      await box(page.locator('.profile-side')),
      await box(page.locator('.profile-main')),
    ];
    expect(side.x + side.width).toBeLessThan(main.x);
  } finally {
    await context.close();
    await me.context.close();
  }
});

test('the second step of a sign-in shows the picture, only on a known device', async ({
  browser,
  request,
}) => {
  // The device only remembers someone who chose to stay signed in.
  const me = await member(browser, request, false, true);
  const other = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
  try {
    const page = me.page;
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const paint = canvas.getContext('2d')!;
      paint.fillStyle = '#d97706';
      paint.fillRect(0, 0, 128, 128);
      return canvas.toDataURL('image/png').split(',')[1]!;
    });
    const upload = await page.request.put('/api/me/images/avatar', {
      headers: { ...me.headers, 'content-type': 'image/png' },
      data: Buffer.from(png, 'base64'),
    });
    expect(upload.ok(), await upload.text()).toBeTruthy();
    // The picture of a private profile stays private everywhere else.
    const hidden = await page.request.patch('/api/me/preferences', {
      headers: me.headers,
      data: { visibility: 'PRIVATE' },
    });
    expect(hidden.ok(), await hidden.text()).toBeTruthy();

    const password = randomBytes(24).toString('hex');
    const headers = await admin(request);
    const realm = identity + '/admin/realms/taleshelf/users';
    const [user] = (await (
      await request.get(realm + '?exact=true&username=' + me.username, { headers })
    ).json()) as { id: string }[];
    const changed = await request.put(realm + '/' + user!.id, {
      headers,
      data: {
        credentials: [
          { type: 'password', value: password, temporary: false },
          {
            type: 'otp',
            userLabel: 'E2E',
            secretData: JSON.stringify({ value: randomBytes(10).toString('hex') }),
            credentialData: JSON.stringify({
              subType: 'totp',
              digits: 6,
              counter: 0,
              period: 30,
              algorithm: 'HmacSHA1',
            }),
          },
        ],
      },
    });
    expect(changed.ok(), await changed.text()).toBeTruthy();

    // Signed out: the session is gone, the device is still known.
    await page.request.post('/api/auth/logout', { headers: me.headers });
    await page.context().clearCookies({ name: /^(?!taleshelf_device$)/ });
    for (const [visitor, name, known] of [
      [page, me.username, true],
      [page, me.username + '@example.test', true],
      [await other.newPage(), me.username, false],
    ] as const) {
      const asked = visitor.waitForRequest((request) =>
        request.url().includes('/api/auth/device-avatar'),
      );
      await visitor.goto('/api/auth/login');
      await visitor.locator('#username').fill(name);
      await visitor.locator('#password').fill(password);
      await visitor.locator('#kc-login').click();
      await expect(visitor.locator('#otp')).toBeVisible();
      await expect(visitor.locator('label[for=otp]')).toHaveText(
        'Code aus deiner Authenticator-App',
      );
      const url = (await asked).url();
      expect(url).not.toContain(me.username);
      // Asked again directly: the browser itself hides a refused picture from the page.
      expect((await visitor.request.get(url)).status()).toBe(known ? 200 : 404);
      await expect(visitor.locator('.rl-user-avatar img')).toHaveCount(known ? 1 : 0);
      if (known) {
        const picture = visitor.locator('.rl-user-avatar img');
        await expect(visitor.locator('.rl-user-avatar')).toHaveText('');
        expect(await box(picture)).toEqual(await box(visitor.locator('.rl-user-avatar')));
        await visitor.screenshot({ path: 'test-results/sign-in-picture.png' });
      } else {
        await expect(visitor.locator('.rl-user-avatar')).toHaveText('B');
      }
      await visitor.context().clearCookies({ name: /^(AUTH_|KC_|KEYCLOAK_)/ });
    }
  } finally {
    await other.close();
    await me.context.close();
  }
});

test('support portal on a phone: the account menu fits, dialog forms have spacing', async ({
  browser,
  request,
}) => {
  const support = process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185';
  const me = await member(browser, request, 'admin');
  const context = await browser.newContext({
    baseURL: support,
    locale: 'de-DE',
    colorScheme: 'dark',
    // Lower than the menu, like a phone browser with its address bar and buttons.
    viewport: { width: 393, height: 480 },
    hasTouch: true,
    isMobile: true,
    storageState: await me.page.context().storageState(),
  });
  try {
    const page = await context.newPage();
    await page.goto('/api/auth/login?returnTo=/staff/team');
    await expect(page).toHaveURL(support + '/staff/team');
    await page.getByRole('button', { name: 'Konto', exact: true }).tap();
    const menu = page.locator('.sp-user-menu');
    await expect(menu).toBeVisible();
    const frame = await box(menu);
    expect(frame.y).toBeGreaterThanOrEqual(0);
    expect(frame.y + frame.height).toBeLessThanOrEqual(480);
    const logout = menu.getByRole('menuitem', { name: 'Abmelden' });
    await logout.scrollIntoViewIfNeeded();
    await expect(logout).toBeInViewport({ ratio: 1 });
    // Appearance: one row, and the current choice is still announced.
    const choices = menu.getByRole('menuitemradio');
    expect((await box(choices.nth(0))).y).toBe((await box(choices.nth(2))).y);
    await expect(menu.getByRole('menuitemradio', { name: 'Wie System' })).toBeChecked();
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 393, height: 780 });
    await page.getByRole('button', { name: 'Mitglied hinzufügen' }).tap();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Taleshelf-Benutzername').fill('Nobody_here_404');
    const search = dialog.getByRole('button', { name: 'Konto suchen' });
    await search.tap();
    const missing = dialog.getByRole('alert');
    await expect(missing).toContainText('Es gibt kein Konto mit diesem Benutzernamen.');
    const [hint, button, alert] = [
      await box(dialog.locator('.sp-field-hint')),
      await box(search),
      await box(missing),
    ];
    expect(button.y - (hint.y + hint.height)).toBeGreaterThanOrEqual(12);
    expect(alert.y - (button.y + button.height)).toBeGreaterThanOrEqual(12);
    // Capital letters and a leading @ do not matter.
    await dialog.getByLabel('Taleshelf-Benutzername').fill('@' + me.username.toUpperCase());
    await search.tap();
    await expect(dialog.locator('.sp-team-row')).toContainText('@' + me.username);
  } finally {
    await context.close();
    await me.context.close();
  }
});
