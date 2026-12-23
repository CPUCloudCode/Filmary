import { test, expect } from './fixtures';
import { localOnly, member, origin, removeSubjects } from './book-accounts';

test.use({ actionTimeout: 10000 });
test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

for (const [name, viewport] of [
  ['phone', { width: 393, height: 780 }],
  ['desktop', { width: 1280, height: 800 }],
] as const)
  test(`settings: one save bar follows along and saves every changed section (${name})`, async ({
    browser,
    request,
  }) => {
    const me = await member(browser, request);
    const context = await browser.newContext({
      baseURL: origin,
      locale: 'de-DE',
      colorScheme: 'dark',
      viewport,
      storageState: await me.page.context().storageState(),
    });
    try {
      const page = await context.newPage();
      const user = () =>
        page.request.get('/api/auth/session').then(async (r) => (await r.json()).user);
      await page.goto('/settings');
      const bar = page.locator('.save-bar');
      const save = bar.getByRole('button', { name: 'Speichern', exact: true });
      const displayName = page.getByLabel('Anzeigename', { exact: true });
      await expect(displayName).toBeVisible();
      await expect(bar).toHaveCount(0);

      // In view right away, without scrolling, and above the tab bar on phones.
      await displayName.fill('Neuer Name');
      await expect(save).toBeInViewport({ ratio: 1 });
      await expect(bar).toContainText('Profil');
      const tabs = page.locator('.tabbar');
      if (await tabs.isVisible()) {
        const [own, below] = [(await bar.boundingBox())!, (await tabs.boundingBox())!];
        expect(own.y + own.height).toBeLessThanOrEqual(below.y);
      }
      await page.screenshot({
        path: `test-results/settings-save-${name}.png`,
        animations: 'disabled',
      });

      // Discarding restores the stored value; typing it back also ends the change.
      await bar.getByRole('button', { name: 'Verwerfen' }).click();
      await expect(displayName).not.toHaveValue('Neuer Name');
      await expect(bar).toHaveCount(0);

      // A wrong value stays on screen with its message and nothing is lost.
      const handle = page.locator('#username');
      const stored = await handle.inputValue();
      await handle.fill('x');
      await save.click();
      await expect(handle).toBeFocused();
      await expect(handle).toHaveAttribute('aria-invalid', 'true');
      await expect(bar).toBeVisible();
      await handle.fill(stored);
      await expect(bar).toHaveCount(0);

      // Enter still saves from a text field.
      await displayName.fill('Neuer Name');
      await displayName.press('Enter');
      await expect(bar).toHaveCount(0);
      expect((await user()).displayName).toBe('Neuer Name');

      // Another tab asks before unsaved changes are lost.
      const tab = (label: string) =>
        page.locator('.settings-nav').getByRole('button', { name: label, exact: true });
      await displayName.fill('Noch nicht fertig');
      await tab('Darstellung').click();
      const question = page.getByRole('dialog');
      await expect(question).toContainText('Änderungen verwerfen?');
      await question.getByRole('button', { name: 'Abbrechen' }).click();
      await expect(displayName).toHaveValue('Noch nicht fertig');
      await tab('Darstellung').click();
      await question.getByRole('button', { name: 'Verwerfen' }).click();
      await expect(page).toHaveURL(/section=appearance/);
      await expect(bar).toHaveCount(0);

      // Two sections, one button.
      const stats = page.locator('section', { has: page.locator('#stats-layout-title') });
      const favorites = page.locator('section', { has: page.locator('#fav-layout-title') });
      await stats.getByRole('switch', { name: /Bücher in der Statistik/ }).click();
      await favorites.getByRole('switch').first().click();
      await expect(save).toBeInViewport({ ratio: 1 });
      await save.click();
      await expect(bar).toHaveCount(0);
      const after = await user();
      expect(after.statsLayout.books).toBe(false);
      expect(after.favoritesLayout.blocks[0].visible).toBe(false);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);
    } finally {
      await context.close();
      await me.context.close();
    }
  });
