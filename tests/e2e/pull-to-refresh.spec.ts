import { test, expect, type Page } from './fixtures';
import { localOnly, member, origin, removeSubjects } from './book-accounts';

test.use({ actionTimeout: 10000 });
test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

const phone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const app = phone + ' TaleshelfApp/0.1.0 (ios; direct)';

/** One finger from a point to another, in small steps like a real one. */
async function drag(
  page: Page,
  from: [number, number],
  to: [number, number],
  before = async () => {},
) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, points: { x: number; y: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: points });
  await send('touchStart', [{ x: from[0], y: from[1] }]);
  for (let step = 1; step <= 12; step++)
    await send('touchMove', [
      {
        x: from[0] + ((to[0] - from[0]) * step) / 12,
        y: from[1] + ((to[1] - from[1]) * step) / 12,
      },
    ]);
  await before();
  await send('touchEnd', []);
  await cdp.detach();
}

test('pulling down in the phone app loads the page data again', async ({ browser, request }) => {
  test.setTimeout(90000);
  const me = await member(browser, request);
  const state = await me.context.storageState();
  const open = (userAgent: string) =>
    browser.newContext({
      baseURL: origin,
      locale: 'de-DE',
      colorScheme: 'dark',
      viewport: { width: 393, height: 852 },
      hasTouch: true,
      isMobile: true,
      userAgent,
      storageState: state,
    });
  const inApp = await open(app);
  const inBrowser = await open(phone);
  try {
    const page = await inApp.newPage();
    let loads = 0;
    let hold: Promise<void> | null = null;
    await page.route('**/api/tracking/airing', async (route) => {
      loads += 1;
      await hold;
      await route.fulfill({ json: [] });
    });
    await page.goto('/');
    await expect(page.getByText('Keine laufende Serie mit bekanntem Termin')).toBeVisible();
    // Not 'networkidle': the live connection for notices stays open.
    await page.waitForLoadState('load');
    await expect.poll(() => loads).toBe(1);
    await page.evaluate(() => ((window as unknown as { kept: boolean }).kept = true));
    const indicator = page.locator('.pull-indicator');
    const quiet = async (before: number) => {
      await page.waitForTimeout(700);
      expect(loads).toBe(before);
      await expect(indicator).toHaveCSS('opacity', '0');
    };

    // Too short, sideways, or somewhere down the page: nothing is loaded.
    await drag(page, [200, 200], [200, 260]);
    await quiet(1);
    await drag(page, [60, 200], [330, 240]);
    await quiet(1);
    await page.evaluate(() => window.scrollTo(0, 400));
    await drag(page, [200, 300], [200, 420]);
    await quiet(1);
    await page.evaluate(() => window.scrollTo(0, 0));

    // Far enough: the arrow comes down, then the spinner stays until the answer is there.
    let release = () => {};
    hold = new Promise<void>((resolve) => (release = resolve));
    await drag(page, [200, 200], [200, 420], async () => {
      await expect(indicator).toHaveCSS('opacity', '1');
      await page.screenshot({ path: 'test-results/pull-arrow.png' });
    });
    await expect(indicator).toHaveAttribute('data-refreshing', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'Wird aktualisiert' })).toHaveCount(1);
    await expect.poll(() => loads).toBe(2);
    await page.waitForTimeout(700);
    await expect(indicator).toHaveAttribute('data-refreshing', 'true');
    await page.screenshot({ path: 'test-results/pull-spinner.png' });
    release();
    await expect(indicator).not.toHaveAttribute('data-refreshing');
    await expect(indicator).toHaveCSS('opacity', '0');
    // The page itself was not loaded again.
    expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);

    // Without a connection there is a message, and the content stays.
    await inApp.setOffline(true);
    await drag(page, [200, 200], [200, 420]);
    await expect(page.getByText('Aktualisieren hat nicht geklappt')).toBeVisible();
    await expect(page.getByText('Keine laufende Serie mit bekanntem Termin')).toBeVisible();
    await inApp.setOffline(false);

    // Unsaved input is not put at risk.
    await page.goto('/settings?section=profile');
    const bio = page.locator('#main textarea').first();
    await bio.fill('Noch nicht gespeichert');
    await bio.blur();
    await page.evaluate(() => window.scrollTo(0, 0));
    await drag(page, [200, 90], [200, 330]);
    await expect(indicator).toHaveCSS('opacity', '0');
    await expect(indicator).not.toHaveAttribute('data-refreshing');
    await expect(bio).toHaveValue('Noch nicht gespeichert');

    // A normal browser has its own gesture.
    const site = await inBrowser.newPage();
    await site.goto('/');
    await expect(site.locator('.tabbar')).toBeVisible();
    await expect(site.locator('.pull-indicator')).toHaveCount(0);
  } finally {
    await inApp.close();
    await inBrowser.close();
    await me.page.request.post('/api/me/account/delete', {
      headers: me.headers,
      data: { confirm: me.username },
    });
    await me.context.close();
  }
});
