import { test, expect } from './fixtures';
import { localOnly, member, removeSubjects } from './book-accounts';

test.use({ actionTimeout: 10000 });
test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

/** Drawn choices whose native input is invisible: container markup → the input inside. */
const hidden = [
  '<div class="visibility-switch"><label class="is-on is-public"><input type="radio" checked></label></div>',
  '<label class="choice-card"><input type="radio" checked></label>',
  '<div class="place-picker"><label><input type="radio" checked></label></div>',
  '<label class="hc-option"><input type="radio" checked></label>',
  '<label class="flair-option"><input type="radio" checked></label>',
  '<label class="channel-icon-option"><input type="radio" checked></label>',
  '<div class="accent-swatches"><label class="accent-swatch"><input type="radio" checked></label></div>',
  '<label class="focus-option"><input type="checkbox" checked></label>',
  '<label class="select-check"><input type="checkbox" checked></label>',
  '<label class="switch-row"><input type="checkbox" role="switch" checked></label>',
  '<label class="transfer-source-card"><input type="radio" checked></label>',
];

test('choices side by side keep their look while they are locked for saving', async ({
  browser,
  request,
}) => {
  const me = await member(browser, request);
  try {
    const page = me.page;
    await page.goto('/settings?section=privacy');
    const picker = page.getByRole('radiogroup', { name: 'Sichtbarkeit', exact: true });
    const chosen = picker.locator('label').nth(0);
    await chosen.click();
    // The plain look: hovering an open choice lightens its text.
    await page.mouse.move(0, 0);
    const look = () =>
      chosen.evaluate((label) => {
        const style = getComputedStyle(label);
        return { color: style.color, background: style.backgroundColor, border: style.borderColor };
      });
    const before = await look();

    // Hold the request, so the locked state stays on screen.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/me/preferences', async (route) => {
      await held;
      await route.continue();
    });
    await page.getByRole('button', { name: 'Änderungen speichern', exact: true }).click();
    const input = chosen.locator('input');
    await expect(input).toBeDisabled();
    await chosen.hover();
    await page.screenshot({ path: 'test-results/visibility-switch-saving.png' });
    await expect(input).toHaveCSS('opacity', '0');
    expect(await look()).toEqual(before);
    release();
    await expect(input).toBeEnabled();

    // Every other drawn choice follows the same rule.
    const visible = await page.evaluate((markup) => {
      const box = document.createElement('div');
      box.innerHTML = markup.join('');
      box.querySelectorAll('input').forEach((item) => (item.disabled = true));
      document.body.append(box);
      const found = [...box.querySelectorAll('input')].flatMap((item, index) =>
        getComputedStyle(item).opacity === '0' ? [] : [markup[index]!],
      );
      box.remove();
      return found;
    }, hidden);
    expect(visible).toEqual([]);
  } finally {
    await me.page.request.post('/api/me/account/delete', {
      headers: me.headers,
      data: { confirm: me.username },
    });
    await me.context.close();
  }
});
