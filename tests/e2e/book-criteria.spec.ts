import { test, expect, publishFixtureProfile } from './fixtures';
import { randomBytes } from 'node:crypto';
import { localOnly, member, removeSubjects } from './book-accounts';

test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

test('books rate by criteria; the overall score can follow them and asks before replacing', async ({
  browser,
  request,
}) => {
  test.setTimeout(240000);
  const reader = await member(browser, request);
  await publishFixtureProfile(reader);
  const visitor = await member(browser, request);
  const moderator = await member(browser, request, 'admin');
  const stamp = randomBytes(3).toString('hex');
  try {
    const books: string[] = [];
    for (const title of ['E2E Kriterienbuch A ' + stamp, 'E2E Kriterienbuch B ' + stamp]) {
      const proposal = await reader.page.request
        .post('/api/books/contributions', {
          headers: reader.headers,
          data: {
            kind: 'CREATE',
            fields: {
              title,
              description: '',
              authors: ['Erika Testerin'],
              subjects: [],
              firstPublishedYear: 2024,
              coverId: null,
            },
            reason: 'E2E-Fixture für Kriterien',
          },
        })
        .then((response) => response.json());
      const approved = await moderator.page.request
        .post('/api/moderation/books/contributions/' + proposal.id + '/decision', {
          headers: moderator.headers,
          data: { action: 'APPROVE', reason: 'E2E-Fixture freigeben' },
        })
        .then((response) => response.json());
      books.push(approved.bookId as string);
    }
    const [first, second] = books as [string, string];
    const { page, headers } = reader;
    const own = (id: string) =>
      page.request.get('/api/books/' + id + '/library').then((response) => response.json());
    const put = (id: string, data: Record<string, unknown>) =>
      page.request.put('/api/books/' + id + '/library', { headers, data });

    // Books have their own set; film criteria are rejected.
    expect(
      (await put(first, { revision: null, rating: 70, criteria: { acting: 50 } })).status(),
    ).toBe(400);
    expect(
      (
        await put(first, {
          revision: null,
          status: 'COMPLETED',
          rating: 70,
          completedAt: new Date().toISOString().slice(0, 10),
          criteria: { writing: 80 },
        })
      ).ok(),
    ).toBe(true);
    const saved = await own(first);
    expect(saved).toMatchObject({ rating: 70, criteria: { writing: 80 } });
    // Saving without criteria keeps them (other save paths such as "+10 pages").
    expect(
      (
        await put(first, {
          revision: saved.revision,
          rating: 70,
          status: 'COMPLETED',
          completedAt: saved.completedAt,
        })
      ).ok(),
    ).toBe(true);
    expect((await own(first)).criteria).toEqual({ writing: 80 });
    // Never part of what others see.
    const shelf = await visitor.page.request.get(
      '/api/books/users/' + reader.username + '/library',
    );
    expect(shelf.ok()).toBe(true);
    expect(JSON.stringify(await shelf.json())).not.toContain('criteria');

    // Switch on the automatic score in the editor; an existing score is only replaced on request.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto('/books/' + first);
    await page.locator('.book-entry-panel').getByRole('button', { name: 'Bearbeiten' }).click();
    const editor = page.locator('.book-editor[role="dialog"]');
    await expect(editor.getByRole('button', { name: /Nach Kriterien bewerten/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(editor.getByLabel('Schauspiel', { exact: true })).toHaveCount(0);
    const auto = editor.getByRole('switch', { name: /Gesamtwertung automatisch/ });
    await auto.check();
    await expect
      .poll(async () =>
        page.request
          .get('/api/auth/session')
          .then((response) => response.json())
          .then((session) => session.user.criteriaAutoScore),
      )
      .toBe(true);
    await editor.getByLabel('Nachwirkung', { exact: true }).fill('100');
    await expect(editor.locator('.criteria-suggestion')).toContainText(
      'Mittel aus 2 Kriterien: 90',
    );
    // An existing score does not follow live.
    await expect(editor.locator('#book-score')).toHaveValue('70');
    await editor
      .locator('.criteria-editor')
      .screenshot({ path: 'test-results/book-criteria-editor.png' });
    await editor.getByRole('button', { name: 'Speichern', exact: true }).first().click();
    const ask = page.getByRole('dialog', { name: 'Neue Gesamtwertung übernehmen?' });
    await expect(ask).toContainText('Aus deinen Kriterien ergibt sich 90, gespeichert ist 70.');
    await ask.screenshot({ path: 'test-results/book-criteria-confirm.png' });
    await ask.getByRole('button', { name: '90 übernehmen' }).click();
    await expect(editor).toBeHidden();
    expect(await own(first)).toMatchObject({ rating: 90, criteria: { writing: 80, impact: 100 } });

    // Keeping the score stores the new criteria all the same.
    await page.locator('.book-entry-panel').getByRole('button', { name: 'Bearbeiten' }).click();
    await editor.getByLabel('Nachwirkung', { exact: true }).fill('40');
    await editor.getByRole('button', { name: 'Speichern', exact: true }).first().click();
    await ask.getByRole('button', { name: '90 behalten' }).click();
    await expect(editor).toBeHidden();
    expect(await own(first)).toMatchObject({ rating: 90, criteria: { writing: 80, impact: 40 } });

    // Without a score yet, it follows the criteria live and saves without asking.
    await page.goto('/books/' + second);
    await page
      .locator('.book-entry-panel')
      .getByRole('button', { name: 'Zur Lesebibliothek' })
      .click();
    await editor.getByRole('button', { name: /Nach Kriterien bewerten/ }).click();
    await editor.getByLabel('Handlung', { exact: true }).fill('70');
    await expect(editor.locator('#book-score')).toHaveValue('70');
    await editor.getByLabel('Figuren', { exact: true }).fill('90');
    await expect(editor.locator('#book-score')).toHaveValue('80');
    await expect(editor.locator('.criteria-suggestion')).toContainText(
      'Entspricht deiner Gesamtwertung',
    );
    await editor.getByRole('button', { name: 'Speichern', exact: true }).first().click();
    await expect(editor).toBeHidden();
    await expect(ask).toHaveCount(0);
    expect(await own(second)).toMatchObject({
      rating: 80,
      criteria: { story: 70, characters: 90 },
    });

    // The switch also sits in the scoring settings.
    await page.goto('/settings?section=lists');
    const setting = page.locator('#score-title').locator('xpath=ancestor::section[1]');
    await expect(setting.getByRole('switch', { name: /Gesamtwertung automatisch/ })).toBeChecked();

    // Book criteria feed their own insights, separate from films and shows.
    const insights = await page.request
      .get('/api/library/criteria?type=BOOK')
      .then((response) => response.json());
    expect(insights).toMatchObject({ type: 'BOOK', titles: 2 });
    expect(
      insights.items.find((item: { criterion: string }) => item.criterion === 'writing'),
    ).toMatchObject({ titles: 1, average: 80 });
    const films = await page.request
      .get('/api/library/criteria?type=MOVIE')
      .then((response) => response.json());
    expect(films.titles).toBe(0);
    await page.goto('/u/' + reader.username + '/stats?type=BOOK');
    const panel = page.locator('.criteria-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Sprache & Stil');
    await panel.screenshot({ path: 'test-results/book-criteria-insights.png' });

    // A finished book lands in the year review, also as its only content.
    const year = new Date().getFullYear();
    const review = await page.request
      .get('/api/year-review?year=' + year)
      .then((response) => response.json());
    expect(review.years).toContain(year);
    expect(review.books).toMatchObject({ finished: 1, rated: 1, meanScore: 90 });
    expect(review.books.top[0]).toMatchObject({ id: first, rating: 90 });
    await page.goto('/year?year=' + year);
    const read = page.locator('.year-books');
    await expect(read).toBeVisible();
    await expect(read).toContainText('Bücher beendet');
    await expect(read.getByRole('link', { name: /E2E Kriterienbuch A/ })).toHaveAttribute(
      'href',
      new RegExp(`^/books/${first.slice(0, 8)}-e2e-kriterienbuch-a`),
    );
    await read.screenshot({ path: 'test-results/year-review-books.png' });
  } finally {
    for (const account of [reader, visitor, moderator])
      await account.page.request.post('/api/me/account/delete', {
        headers: account.headers,
        data: { confirm: account.username },
      });
    await Promise.all([reader.context.close(), visitor.context.close(), moderator.context.close()]);
  }
});
