import { test, expect, type Locator } from './fixtures';
import { identity, localOnly, member, removeSubjects } from './book-accounts';

test.use({ actionTimeout: 10000 });
test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

const removeMember = async (me: Awaited<ReturnType<typeof member>>) => {
  await me.page.request.post('/api/me/account/delete', {
    headers: me.headers,
    data: { confirm: me.username },
  });
  await me.page.context().close();
};

/** The start of the element is on screen, below the top bar. */
const inView = (target: Locator) =>
  expect
    .poll(
      () =>
        target.evaluate((element) => {
          const { top } = element.getBoundingClientRect();
          return top >= 0 && top < window.innerHeight * 0.6;
        }),
      { timeout: 30000 },
    )
    .toBe(true);

test('the library counts titles; sign-in methods show their marks', async ({
  browser,
  request,
}) => {
  const me = await member(browser, request);
  try {
    const page = me.page;
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/library');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // The number alone: who sees the titles depends on profile, section and entry.
    await expect(page.locator('.page-header')).toContainText('0 Titel');
    await expect(page.locator('.page-header')).not.toContainText('sichtbar');

    await page.goto('/settings?section=account');
    const methods = page.getByRole('region', { name: 'Verknüpfte Anmeldemethoden' });
    await expect(methods.locator('.session-icon img')).toHaveCount(3);
    expect(
      await methods
        .locator('.session-icon img')
        .evaluateAll((images) =>
          images.every((image) => (image as HTMLImageElement).naturalWidth > 0),
        ),
    ).toBe(true);
    await methods.screenshot({ path: 'test-results/sign-in-methods.png' });
  } finally {
    await removeMember(me);
  }
});

// The API takes archives only with a configured TMDB key.
test('the page follows an import @tmdb', async ({ browser, request }) => {
  test.setTimeout(120000);
  const me = await member(browser, request);
  try {
    const page = me.page;
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/settings?section=data');
    const section = page.locator('.transfer-section').first();
    await section.locator('input[type=file]').setInputFiles({
      name: 'taleshelf.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          format: 'taleshelf',
          version: 1,
          data: { profile: { accent: 'green', favoritesLayout: { blocks: [], ranked: true } } },
        }),
      ),
    });
    await section.getByRole('button', { name: 'Vorschau vorbereiten' }).click();
    const job = section.locator('.transfer-job');
    const confirm = job.getByRole('button', {
      name: 'Archivbereiche wiederherstellen',
      exact: true,
    });
    await expect(confirm).toBeVisible({ timeout: 45000 });
    await inView(job);
    await confirm.click();
    // Finished: the job moved below the form, and the page went along.
    await expect(job.locator('.transfer-state')).toHaveClass(/is-done/, { timeout: 45000 });
    await inView(job);
    await page.screenshot({ path: 'test-results/import-finished.png' });
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);

    // Opening the page later does not jump to the old import.
    await page.goto('/library');
    await page.goto('/settings?section=data');
    await expect(job).toBeAttached();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  } finally {
    await removeMember(me);
  }
});

test('the sign-up page keeps the picture in view and shows that it is sending', async ({
  browser,
}) => {
  const context = await browser.newContext({
    locale: 'de-DE',
    viewport: { width: 1440, height: 800 },
  });
  const page = await context.newPage();
  try {
    await page.goto('/api/auth/login');
    await page.waitForURL(identity + '/**');
    await page.locator('#kc-registration a').click();
    await page.locator('#kc-register-form').waitFor();
    const headline = page.locator('.rl-headline');
    await expect(headline).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.rl-badges')).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: 'test-results/sign-up.png' });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(headline).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.rl-badges')).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: 'test-results/sign-up-scrolled.png' });

    // Stopped after the page's own handling: no account comes into being.
    await page.evaluate(() => {
      const counter = window as unknown as { sent: number };
      counter.sent = 0;
      window.addEventListener('submit', (event) => {
        if (!event.defaultPrevented) counter.sent += 1;
        event.preventDefault();
      });
      document
        .querySelectorAll('#kc-register-form input')
        .forEach((input) => input.removeAttribute('required'));
    });
    const button = page.locator('#kc-register-form [type=submit]');
    await button.click();
    await expect(button).toHaveClass(/is-loading/);
    await expect(page.locator('#kc-register-form')).toHaveAttribute('aria-busy', 'true');
    await button.click();
    await page.screenshot({ path: 'test-results/sign-up-sending.png' });
    const sent = await page.evaluate(() => (window as unknown as { sent: number }).sent);
    expect(sent).toBe(1);
  } finally {
    await context.close();
  }
});
