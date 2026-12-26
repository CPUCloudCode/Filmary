import { expect, test, type Browser, type Page } from './fixtures';
import { localOnly, member, origin, removeSubjects } from './book-accounts';

const support = process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185';
test.use({ actionTimeout: 15000 });
test.beforeAll(localOnly);
test.afterAll(({ request }) => removeSubjects(request));

type Account = Awaited<ReturnType<typeof member>>;
/** A phone, signed in as `account` or as a guest. */
const phone = async (browser: Browser, account?: Account) =>
  browser.newContext({
    baseURL: origin,
    locale: 'de-DE',
    colorScheme: 'dark',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    ...(account ? { storageState: await account.context.storageState() } : {}),
  });
const sticksOut = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > innerWidth);

test('the menu tab leads to every area on phones, for guests and members', async ({
  browser,
  request,
}) => {
  test.setTimeout(150000);
  const me = await member(browser, request);
  const guest = await phone(browser);
  const own = await phone(browser, me);
  try {
    const visitor = await guest.newPage();
    await visitor.goto('/');
    const menu = visitor.locator('.tabbar').getByRole('button', { name: 'Menü' });
    const sheet = visitor.getByRole('dialog', { name: 'Alle Bereiche' });
    // The tab works once the page is interactive.
    await expect(async () => {
      await menu.click({ timeout: 2000 });
      await expect(sheet).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30000 });
    await expect(sheet.getByRole('link', { name: 'Registrieren' })).toBeVisible();
    // Only what works without an account.
    await expect(sheet.getByRole('link', { name: 'Gespeicherte Listen' })).toHaveCount(0);
    await visitor.screenshot({ path: 'test-results/menu-guest.png' });
    await sheet.getByRole('link', { name: 'Support & Ideen' }).click();
    await expect(visitor).toHaveURL(new RegExp('^' + support));
    // The sheet closes when it leads to a page of the app itself.
    await visitor.goto('/');
    await expect(async () => {
      await menu.click({ timeout: 2000 });
      await expect(sheet).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30000 });
    await sheet.getByRole('link', { name: 'Roadmap' }).click();
    await expect(visitor).toHaveURL(/\/roadmap/);
    await expect(sheet).toHaveCount(0);

    const page = await own.newPage();
    await page.goto('/library');
    await expect(page.locator('.notif-bell')).toBeVisible();
    const tab = page.locator('.tabbar').getByRole('button', { name: 'Menü' });
    const mine = page.getByRole('dialog', { name: 'Alle Bereiche' });
    await tab.click();
    await expect(mine.getByRole('link', { name: 'Profil ansehen' })).toHaveAttribute(
      'href',
      '/u/' + me.username,
    );
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'test-results/menu-top.png' });
    // Nothing is cut off or wider than the sheet.
    expect(
      await mine.evaluate((sheet) =>
        [...sheet.querySelectorAll('a span')]
          .filter((label) => label.scrollWidth > label.clientWidth + 1)
          .map((label) => label.textContent),
      ),
    ).toEqual([]);
    await mine.locator('.site-menu-about').scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'test-results/menu-bottom.png' });
    await mine.getByRole('button', { name: 'Hell', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.screenshot({ path: 'test-results/menu-light.png' });
    await mine.getByRole('button', { name: 'Dunkel', exact: true }).click();
    await mine.getByRole('link', { name: 'Gespeicherte Listen' }).click();
    await expect(page.getByRole('heading', { name: 'Gespeicherte Listen' })).toBeVisible();
    await expect(page.locator('.plist-empty')).toContainText('Noch nichts gespeichert');

    // The quick search jumps to the same places.
    await page.getByRole('button', { name: 'Taleshelf durchsuchen' }).click();
    const jump = page.locator('.palette-shortcuts');
    await expect(jump.getByRole('link')).toHaveCount(12);
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'test-results/menu-palette.png' });
    expect(await sticksOut(page)).toBe(false);
    await jump.getByRole('link', { name: 'Listen', exact: true }).click();
    await expect(page).toHaveURL(/type=lists$/);
    // The active kind is completely visible in the row that scrolls sideways.
    await expect(page.locator('.catalog-search-kinds [aria-current="page"]')).toBeInViewport({
      ratio: 1,
    });
  } finally {
    await guest.close();
    await own.close();
    await me.context.close();
  }
});

test(
  'official lists are saved, found and suggested on the home page',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const reader = await member(browser, request);
    const admin = await member(browser, request, 'admin');
    const name = 'Neo Saga ' + admin.username;
    const own = await phone(browser, reader);
    const guest = await phone(browser);
    let listId = '';
    const send = (who: Account, method: 'post' | 'put' | 'delete', path: string, data = {}) =>
      who.page.request[method]('/api' + path, { headers: who.headers, data });
    const read = (path: string) =>
      reader.page.request.get('/api/public-lists' + path).then((r) => r.json());
    try {
      const ids = await Promise.all(
        [603, 604, 605].map((id) =>
          admin.page.request
            .get('/api/catalog/resolve/MOVIE/' + id)
            .then((r) => r.json())
            .then((media) => media.id as string),
        ),
      );
      const { proposalId } = await send(admin, 'post', '/public-lists', {
        language: 'en',
        texts: { en: { title: name } },
        kind: 'OFFICIAL',
        items: ids.map((id) => ({ kind: 'media', id })),
      }).then((r) => r.json());
      const decision = await send(
        admin,
        'post',
        '/public-lists/proposals/' + proposalId + '/reviews',
        {
          verdict: 'APPROVE',
          revision: 1,
        },
      );
      listId = (await decision.json()).listId;

      // Saving needs an account and the CSRF token, and is private.
      for (const path of ['/home', '/saved'])
        expect((await request.get('/api/public-lists' + path)).status()).toBe(401);
      expect((await request.put('/api/public-lists/' + listId + '/save')).ok()).toBe(false);
      expect(
        (await reader.page.request.put('/api/public-lists/' + listId + '/save')).status(),
      ).toBe(403);
      const unknown = '/public-lists/00000000-0000-4000-8000-000000000000/save';
      expect((await send(reader, 'put', unknown)).status()).toBe(404);

      const page = await own.newPage();
      await page.goto('/lists/' + listId);
      const save = page.locator('.plist-engage').getByRole('button', { name: 'Speichern' });
      await save.click();
      await expect(
        page.locator('.plist-engage').getByRole('button', { name: 'Gespeichert' }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => (await read('/' + listId)).saved).toBe(true);
      expect((await send(reader, 'put', '/public-lists/' + listId + '/save')).ok()).toBe(true);
      expect((await read('/saved')).items).toHaveLength(1);
      expect((await request.get('/api/public-lists/' + listId).then((r) => r.json())).saved).toBe(
        false,
      );
      await page.goto('/search?type=lists&group=saved');
      await expect(page.locator('.plist-card')).toContainText(name);
      await page.screenshot({ path: 'test-results/lists-saved.png' });

      // The home page starts with it and shows the progress.
      await send(reader, 'put', '/library/' + ids[0], {
        status: 'COMPLETED',
        visibility: 'PRIVATE',
      });
      await page.goto('/');
      const row = page.locator('.plist-home');
      await expect(row.locator('.plist-card').first()).toContainText(name);
      await expect(row.locator('.plist-card').first()).toContainText('33 % gesehen');
      await expect(row.locator('.plist-reason').first()).toHaveText('Gespeichert');
      await row.scrollIntoViewIfNeeded();
      await page.waitForTimeout(600);
      await page.screenshot({ path: 'test-results/home-lists-phone.png' });
      expect(await sticksOut(page)).toBe(false);
      await reader.page.setViewportSize({ width: 1360, height: 900 });
      await reader.page.goto('/');
      await expect(reader.page.locator('.plist-home .plist-card').first()).toContainText(name);
      await reader.page.locator('.plist-home').scrollIntoViewIfNeeded();
      await reader.page.waitForTimeout(600);
      await reader.page.screenshot({ path: 'test-results/home-lists-desktop.png' });
      // The activity below keeps its distance.
      const cards = (await reader.page.locator('.plist-home').boundingBox())!;
      const below = (await reader.page.locator('.home-layout').boundingBox())!;
      expect(below.y - cards.y - cards.height).toBeGreaterThanOrEqual(24);

      // Without the bookmark it stays as a started one, and a finished list is no suggestion.
      await send(reader, 'delete', '/public-lists/' + listId + '/save');
      const suggestion = async () =>
        (await read('/home')).items.find((item: { id: string }) => item.id === listId);
      expect(await suggestion()).toMatchObject({ reason: 'STARTED', saved: false });
      for (const id of ids)
        await send(reader, 'put', '/library/' + id, { status: 'COMPLETED', visibility: 'PRIVATE' });
      expect(await suggestion()).toBeUndefined();

      // The quick search finds it by name.
      await page.getByRole('button', { name: 'Taleshelf durchsuchen' }).click();
      await page.getByRole('combobox').fill(name);
      const hit = page.locator('.palette-option.is-list').filter({ hasText: name });
      await expect(hit).toContainText('Offizielle Liste · 3 Titel');
      await page.screenshot({ path: 'test-results/palette-lists.png' });
      await hit.click();
      await expect(page).toHaveURL(new RegExp('/lists/' + listId + '$'));

      // Guests get official lists and trending books besides films and series.
      const visitor = await guest.newPage();
      await visitor.goto('/');
      await expect(visitor.getByRole('heading', { name: 'Offizielle Listen' })).toBeVisible();
      await expect(visitor.locator('.plist-reason')).toHaveCount(0);
      await visitor.waitForTimeout(1500);
      await visitor.screenshot({ path: 'test-results/home-guest-phone.png', fullPage: true });
      expect(await sticksOut(visitor)).toBe(false);
      const wide = await browser.newPage({ viewport: { width: 1360, height: 900 } });
      await wide.goto(origin + '/');
      await expect(wide.locator('.plist-home .plist-card').first()).toBeVisible();
      await wide.waitForTimeout(1500);
      await wide.screenshot({ path: 'test-results/home-guest-desktop.png', fullPage: true });
      await wide.close();
    } finally {
      // Official lists outlive the accounts of this run.
      if (listId)
        await send(admin, 'post', '/public-lists/' + listId + '/archive', {
          reason: 'E2E-Fixture',
        });
      for (const context of [own, guest, reader.context, admin.context]) await context.close();
    }
  },
);
