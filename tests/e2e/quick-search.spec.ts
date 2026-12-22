import { test, expect, publishFixtureProfile } from './fixtures';
import { localOnly, member, removeSubjects } from './book-accounts';

test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

test('quick search finds films, people and members in one request and narrows by scope', async ({
  browser,
  request,
}) => {
  test.setTimeout(120000);
  const person = await member(browser, request);
  const other = await member(browser, request);
  try {
    await publishFixtureProfile(other);
    const page = person.page;
    await page.setViewportSize({ width: 1360, height: 1000 });
    await page.goto('/');
    const searches: string[] = [];
    page.on('request', (sent) => {
      const url = new URL(sent.url());
      if (url.pathname.startsWith('/api/search/quick')) searches.push(url.search);
    });

    // The shortcut works once the page is interactive; the account menu appears only after that.
    await expect(page.getByRole('button', { name: 'Kontomenü' })).toBeVisible();
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog');
    const input = dialog.getByRole('combobox', { name: 'Taleshelf durchsuchen' });
    // Slow runners need several seconds to open the dialog.
    await expect(input).toBeFocused({ timeout: 15000 });
    await expect(dialog).toContainText('Springe direkt zu');

    // One request: films and series on the left, people beside them (same TMDB search).
    const tmdb = await page.request
      .get('/api/search/quick?q=spielberg')
      .then((response) => response.json());
    await input.fill('Spielberg');
    if (tmdb.tmdb === 'ok') {
      await expect(dialog.locator('.palette-results.is-split')).toBeVisible();
      const people = dialog.locator('.palette-group').filter({ hasText: 'Personen' });
      await expect(people.locator('.palette-option').first()).toContainText('Steven Spielberg');
      await expect(
        dialog.locator('.palette-group').filter({ hasText: 'Filme & Serien' }),
      ).toHaveCount(1);
      // A searched name leads with people: the first row and the keyboard start there.
      if (tmdb.lead === 'people')
        await expect(dialog.locator('.palette-option[aria-selected="true"]')).toContainText(
          'Steven Spielberg',
        );
    }
    await expect.poll(() => searches.filter((query) => query.includes('Spielberg')).length).toBe(1);

    // A scope shows more of one group and leaves out the others.
    await dialog.getByRole('button', { name: 'Personen', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Personen', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    if (tmdb.tmdb === 'ok') await expect(dialog.locator('.palette-group')).toHaveCount(1);
    await dialog.getByRole('button', { name: 'Alle', exact: true }).click();

    // "@handle" searches members only, without TMDB.
    const members = await page.request
      .get(
        '/api/search/quick?' + new URLSearchParams({ q: '@' + other.username, scope: 'members' }),
      )
      .then((response) => response.json());
    expect(members.tmdb).toBe('skipped');
    expect(members.titles).toEqual([]);
    await input.fill('@' + other.username);
    const hit = dialog
      .locator('.palette-option.is-member')
      .filter({ hasText: '@' + other.username });
    await expect(hit).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp('/u/' + other.username + '$'));

    // The opened result is offered again next time (only on this device).
    await page.keyboard.press('Control+k');
    await expect(dialog.locator('.palette-option').first()).toContainText('@' + other.username, {
      timeout: 15000,
    });
    await dialog.getByRole('button', { name: 'Leeren' }).click();
    await expect(dialog.locator('.palette-option')).toHaveCount(0);
  } finally {
    await Promise.all([person, other].map((item) => item.context.close()));
  }
});
