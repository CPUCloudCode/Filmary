import { test, expect } from './fixtures';

test(
  'search navigation supports hover, keyboard and dedicated discovery shortcuts',
  { tag: '@tmdb' },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.goto('/search/movies');
    await expect(page.getByRole('heading', { name: 'Filme entdecken', exact: true })).toBeVisible();
    await expect(page.locator('.card-title').first()).toBeVisible({ timeout: 20000 });
    await page.waitForFunction(() =>
      [...document.querySelectorAll<HTMLImageElement>('.media-grid-row .card-cover img')]
        .slice(0, 6)
        .every((img) => img.complete && img.naturalWidth > 0),
    );
    const nav = page.locator('.search-navigation');
    const trigger = nav.getByRole('link', { name: 'Suche', exact: true });
    await trigger.hover();
    const panel = nav.locator('.search-nav-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Filme', exact: false })).toHaveAttribute(
      'href',
      '/search/movies',
    );
    await expect(panel.getByRole('link', { name: /^Bücher/ })).toHaveAttribute('href', '/books');
    await expect(panel.getByRole('link', { name: 'Alle Quellen', exact: true })).toHaveAttribute(
      'href',
      '/books?source=external',
    );
    await page.screenshot({
      path: 'test-results/search-navigation-desktop.png',
      animations: 'disabled',
    });
    await page.mouse.move(10, 300);
    await expect(panel).toBeHidden();
    await trigger.focus();
    await trigger.press('ArrowDown');
    await expect(panel.getByRole('link', { name: 'Gemeinsame Suche', exact: false })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.press('ArrowDown');
    await panel.getByRole('link', { name: 'Bestbewertet', exact: true }).nth(1).click();
    await expect(page).toHaveURL(/\/search\/shows\?list=top_rated$/);
    await expect(page.getByRole('heading', { name: 'Bestbewertet', exact: true })).toBeVisible();
    await expect(page.locator('.card-title').first()).toBeVisible();
  },
);

test(
  'text search combines custom genre and advanced filters, with validated ranges',
  { tag: '@tmdb' },
  async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/search/shows?q=Reacher');
    await expect(
      page
        .locator('.card-title')
        .filter({ hasText: /^Reacher$/ })
        .first(),
    ).toBeVisible({ timeout: 25000 });
    await expect(page.locator('#search-sort')).toBeDisabled();
    await page.getByLabel('Genre', { exact: true }).click();
    await page.getByRole('searchbox', { name: 'Genres durchsuchen' }).fill('Krimi');
    await page.getByRole('checkbox', { name: 'Krimi', exact: true }).check();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/genres=80/);
    await page.getByRole('button', { name: 'Weitere Filter', exact: true }).click();
    const advanced = page.locator('.search-filter-popover');
    await advanced.getByRole('spinbutton', { name: 'Minuten von', exact: true }).fill('80');
    await advanced.getByRole('spinbutton', { name: 'Minuten bis', exact: true }).fill('40');
    await advanced.getByRole('button', { name: 'Filter anwenden', exact: true }).click();
    await expect(advanced.getByRole('alert')).toBeVisible();
    await expect(page).not.toHaveURL(/runtimeMin=/);
    await advanced.getByRole('spinbutton', { name: 'Minuten von', exact: true }).fill('30');
    await advanced.getByRole('spinbutton', { name: 'Minuten bis', exact: true }).fill('70');
    await advanced.getByLabel('Herkunftsland', { exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'Vereinigte Staaten', exact: true }).click();
    const response = page.waitForResponse(
      (item) => item.url().includes('/api/catalog?') && item.url().includes('runtimeMin=30'),
    );
    await advanced.getByRole('button', { name: 'Filter anwenden', exact: true }).click();
    const result = await response;
    expect(result.ok()).toBeTruthy();
    const data = await result.json();
    expect(data.configured).toBe(true);
    expect(data.totalResults).toBeNull();
    expect(data.items.some((item: { title: string }) => item.title === 'Reacher')).toBe(true);
    await expect(advanced).toBeHidden();
    await expect(
      page
        .locator('.card-title')
        .filter({ hasText: /^Reacher$/ })
        .first(),
    ).toBeVisible();
    await page.reload();
    await expect(page.locator('#search-page')).toHaveValue('Reacher');
    await expect(page.getByRole('button', { name: /Filter entfernen: 30/ })).toBeVisible();
    await page.getByRole('button', { name: 'Filter zurücksetzen', exact: true }).click();
    await expect(page).toHaveURL(/\/search\/shows\?q=Reacher$/);
    expect(errors).toEqual([]);
  },
);

test(
  'global search includes films, shows, people and members and preserves the query between pages',
  { tag: '@tmdb' },
  async ({ page }) => {
    await page.goto('/search?q=Tom');
    for (const heading of ['Filme', 'Serien', 'Personen', 'Mitglieder']) {
      await expect(
        page.locator('.catalog-discovery').getByRole('heading', { name: heading, exact: true }),
      ).toBeVisible();
    }
    await expect(page.locator('.person-result').first()).toBeVisible({ timeout: 20000 });
    const kinds = page.locator('.catalog-search-kinds');
    await kinds.getByRole('link', { name: 'Filme', exact: true }).click();
    await expect(page).toHaveURL(/\/search\/movies\?q=Tom$/);
    await expect(page.locator('#search-page')).toHaveValue('Tom');
    await page.goBack();
    await expect(page).toHaveURL(/\/search\?q=Tom$/);
    await kinds.getByRole('link', { name: 'Serien', exact: true }).click();
    await expect(page).toHaveURL(/\/search\/shows\?q=Tom$/);
    await page.locator('#search-page').fill('Reacher');
    await expect(page).toHaveURL(/q=Reacher/);
    await expect(
      page
        .locator('.card-title')
        .filter({ hasText: /^Reacher$/ })
        .first(),
    ).toBeVisible();
  },
);

test(
  'discovery and advanced filters fit desktop and mobile in both themes',
  { tag: '@tmdb' },
  async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.goto('/search/movies');
    await expect(page.locator('.card-title').first()).toBeVisible({ timeout: 20000 });
    await page.waitForFunction(() =>
      [...document.querySelectorAll<HTMLImageElement>('.media-grid-row .card-cover img')]
        .slice(0, 6)
        .every((img) => img.complete && img.naturalWidth > 0),
    );
    await page.screenshot({ path: 'test-results/search-desktop-dark.png', animations: 'disabled' });
    await page.getByRole('button', { name: 'Weitere Filter', exact: true }).click();
    await expect(page.locator('.search-filter-popover')).toBeVisible();
    await page.screenshot({
      path: 'test-results/search-filters-desktop-dark.png',
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Helles Design aktivieren', exact: true }).click();
    await page.getByRole('button', { name: 'Weitere Filter', exact: true }).click();
    await page.screenshot({
      path: 'test-results/search-filters-desktop-light.png',
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'test-results/search-mobile-light.png', animations: 'disabled' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.getByRole('button', { name: 'Weitere Filter', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Weitere Filter', exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Herkunftsland', { exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'Deutschland', exact: true }).click();
    await expect(dialog.getByLabel('Herkunftsland', { exact: true })).toContainText('Deutschland');
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: 'test-results/search-filters-mobile-light.png',
      animations: 'disabled',
    });
    const handle = await dialog.locator('.dialog-handle').boundingBox();
    expect(handle).not.toBeNull();
    await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + 150, { steps: 10 });
    await page.mouse.up();
    await expect(dialog).toBeHidden();
    await expect(page).not.toHaveURL(/country=/);
    await page.getByRole('button', { name: 'Dunkles Design aktivieren', exact: true }).click();
    await page.getByRole('button', { name: 'Weitere Filter', exact: true }).click();
    await page.screenshot({
      path: 'test-results/search-filters-mobile-dark.png',
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  },
);

test(
  'filtered empty pages can load further results and malformed ranges are rejected by the API',
  { tag: '@tmdb' },
  async ({ page, request }) => {
    expect((await request.get('/api/catalog?type=MOVIE&yearFrom=2025&yearTo=2020')).status()).toBe(
      400,
    );
    expect((await request.get('/api/catalog?type=TV&genres=18&excludedGenres=18')).status()).toBe(
      400,
    );
    const real = await (await request.get('/api/catalog?type=MOVIE&q=Inception')).json();
    test.skip(!real.configured, 'TMDB is not configured');
    expect(real.items.length).toBeGreaterThan(0);
    await page.route('**/api/catalog?*', async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get('q') !== 'pagination-fixture') return route.continue();
      const pageNumber = Number(url.searchParams.get('page'));
      await route.fulfill({
        json: {
          configured: true,
          page: pageNumber,
          totalPages: 2,
          totalResults: null,
          items: pageNumber === 1 ? [] : [real.items[0]],
        },
      });
    });
    await page.goto('/search/movies?q=pagination-fixture&year=2010');
    await expect(page.getByRole('button', { name: 'Mehr laden', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Mehr laden', exact: true }).click();
    await expect(page.locator('.card-title').first()).toHaveText(real.items[0].title);
    await expect(page.getByRole('button', { name: 'Mehr laden', exact: true })).toBeHidden();
  },
);
