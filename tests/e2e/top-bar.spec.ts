import { test, expect, type Page } from './fixtures';

/** Distance by which the last visible top-bar control passes the bar's content edge. */
function overflow(page: Page) {
  return page.evaluate(() => {
    const inner = document.querySelector('.topnav-inner')!;
    const end =
      inner.getBoundingClientRect().right - parseFloat(getComputedStyle(inner).paddingRight);
    const visible = [...document.querySelectorAll('.topnav-actions > *')].filter(
      (element) => element.getBoundingClientRect().width > 0,
    );
    return Math.round(visible.at(-1)!.getBoundingClientRect().right - end);
  });
}

for (const locale of ['de-DE', 'fr-FR']) {
  test(`the top bar steps down instead of cutting off controls (${locale})`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ locale });
    try {
      const page = await context.newPage();
      await page.goto('/');
      for (const width of [1600, 1262, 1080, 980, 900, 861]) {
        await page.setViewportSize({ width, height: 800 });
        await expect
          .poll(() => overflow(page), { message: `${locale} at ${width}px` })
          .toBeLessThanOrEqual(0);
      }
      // The way in stays reachable at every step.
      await expect(page.locator('.topnav .login-link')).toBeVisible();
    } finally {
      await context.close();
    }
  });
}

test(
  'a menu closed by clicking elsewhere leaves the see-through bar',
  { tag: '@tmdb' },
  async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    const catalog = await page.request.get('/api/catalog?type=MOVIE').then((r) => r.json());
    await page.goto('/movies/' + catalog.items[0].id);
    await expect(page.locator('.detail-banner')).toBeVisible();
    const solid = () =>
      page.evaluate(() => getComputedStyle(document.querySelector('.topnav')!, '::after').opacity);
    await page.mouse.move(700, 700);
    await expect.poll(solid).toBe('0');
    await page.locator('.topnav .language-button').click();
    await expect(page.locator('.language-menu')).toBeVisible();
    await page.mouse.click(700, 700);
    await expect(page.locator('.language-menu')).toBeHidden();
    await expect.poll(solid).toBe('0');
    // With the keyboard, focus returns to the button and the bar stays solid around it.
    await page.locator('.topnav .language-button').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(page.locator('.topnav .language-button')).toBeFocused();
    await expect.poll(solid).toBe('1');
  },
);
