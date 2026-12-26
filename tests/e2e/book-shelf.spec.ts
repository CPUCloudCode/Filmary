import { publishFixtureProfile, test, expect } from './fixtures';
import { randomBytes } from 'node:crypto';
import { localOnly, member, removeSubjects } from './book-accounts';

test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

test('the books tab works like the film library: statuses, goals, lists and privacy', async ({
  browser,
  request,
}) => {
  test.setTimeout(240000);
  const reader = await member(browser, request);
  const visitor = await member(browser, request);
  const moderator = await member(browser, request, 'admin');
  await publishFixtureProfile(reader);
  const stamp = randomBytes(3).toString('hex');
  try {
    // Two community books through the normal proposal flow.
    const books: string[] = [];
    for (const [title, pages] of [
      ['E2E Quellenbuch Regal A ' + stamp, 300],
      ['E2E Quellenbuch Regal B ' + stamp, 200],
    ] as const) {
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
            edition: {
              fields: {
                title: title + ' Ausgabe',
                language: 'ger',
                publishers: [],
                publishDate: null,
                pageCount: pages,
                format: null,
                coverId: null,
              },
              isbns: [],
            },
            reason: 'E2E-Fixture für das Bücherregal',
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
    const today = new Date().toISOString().slice(0, 10);
    const year = today.slice(0, 4);
    const put = (bookId: string, data: Record<string, unknown>) =>
      reader.page.request.put('/api/books/' + bookId + '/library', {
        headers: reader.headers,
        data: { revision: null, ...data },
      });
    expect(
      (await put(books[0]!, { status: 'READING', pagesRead: 120, totalPages: 300 })).ok(),
    ).toBe(true);
    const editionId = await reader.page.request
      .get('/api/books/' + books[1])
      .then((response) => response.json())
      .then((book) => book.editions[0].id as string);
    expect(
      (
        await put(books[1]!, {
          editionId,
          status: 'COMPLETED',
          totalPages: 200,
          favorite: true,
          rating: 90,
          startedAt: year + '-01-02',
          completedAt: today,
          // New entries are public by default (capped by profile and library settings).
          visibility: 'PRIVATE',
        })
      ).ok(),
    ).toBe(true);
    const facets = await reader.page.request
      .get('/api/books/library/facets')
      .then((response) => response.json());
    expect(facets).toMatchObject({ total: 2, favorites: 1 });
    // The shelf shows the chosen edition, not the work behind it.
    const placed = await reader.page.request.put('/api/me/shelf/BOOK', {
      headers: reader.headers,
      data: { items: [{ id: books[1] }] },
    });
    expect(placed.ok()).toBe(true);
    await reader.page.goto('/u/' + reader.username + '/shelf');
    await expect(reader.page.getByRole('region', { name: 'Shelf: Bücher' })).toContainText(
      'E2E Quellenbuch Regal B ' + stamp + ' Ausgabe',
    );
    // A goal counts finished books inside its period.
    const goal = await reader.page.request
      .post('/api/books/goals', {
        headers: reader.headers,
        data: {
          title: 'Leseziel ' + year,
          metric: 'BOOKS',
          target: 2,
          startDate: year + '-01-01',
          endDate: year + '-12-31',
        },
      })
      .then((response) => response.json());
    expect(goal).toMatchObject({ progress: 1, target: 2, percent: 50, visibility: 'PRIVATE' });
    const pages = await reader.page.request
      .post('/api/books/goals', {
        headers: reader.headers,
        data: {
          title: 'Seiten ' + year,
          metric: 'PAGES',
          target: 1000,
          startDate: year + '-01-01',
          endDate: year + '-12-31',
        },
      })
      .then((response) => response.json());
    expect(pages.progress).toBe(200);
    // A private list with one book.
    const list = await reader.page.request
      .post('/api/books/lists', {
        headers: reader.headers,
        data: { name: 'Sommer ' + stamp, description: 'Für den Urlaub' },
      })
      .then((response) => response.json());
    expect(
      (
        await reader.page.request.put('/api/books/lists/' + list.id + '/books/' + books[0], {
          headers: reader.headers,
          data: {},
        })
      ).ok(),
    ).toBe(true);
    expect((await visitor.page.request.get('/api/books/lists/' + list.id)).status()).toBe(404);

    // Own books tab: status navigation with counts, goal card, lists, grid toggle.
    const page = reader.page;
    await page.goto('/u/' + reader.username + '/books');
    const side = page.locator('.library-side');
    await expect(side.getByRole('button', { name: /Lese ich\s*1/ })).toBeVisible();
    await expect(side.getByRole('button', { name: /Gelesen\s*1/ })).toBeVisible();
    await expect(page.locator('.goal-card').filter({ hasText: 'Leseziel' })).toContainText('1 / 2');
    await expect(page.locator('.goal-card').filter({ hasText: 'Seiten' })).toContainText(
      '200 / 1.000',
    );
    await expect(page.locator('.lib-group-title').first()).toContainText('Lese ich');
    await expect(page.locator('.lib-table').first()).toContainText('120/300');
    await page.screenshot({ path: 'test-results/book-shelf-list.png', fullPage: true });
    await page.getByRole('button', { name: 'Rasteransicht' }).click();
    await expect(page.locator('.book-lib-grid').first()).toBeVisible();
    // The favourite carries its heart on the cover, the other book does not.
    await expect(page.locator('.book-lib-grid .lib-tile-heart')).toHaveCount(1);
    await expect(
      page.locator('.book-lib-grid .lib-tile').filter({ hasText: 'Regal B ' + stamp }),
    ).toContainText('90');
    await page.screenshot({ path: 'test-results/book-shelf-grid.png', fullPage: true });
    await side.getByRole('button', { name: new RegExp('Sommer ' + stamp) }).click();
    await expect(page.locator('.book-list-view')).toContainText('Regal A ' + stamp);
    await page.screenshot({ path: 'test-results/book-shelf-list-view.png', fullPage: true });
    // A new edition takes every field an existing one has.
    await page.goto('/books/' + books[0] + '/edit?tab=editions');
    await page.getByRole('button', { name: 'Ausgabe ergänzen' }).click();
    const fresh = page.locator('.edit-edition.is-new');
    await fresh.getByLabel('Format').fill('Taschenbuch');
    await fresh.getByLabel('Untertitel').fill('Neu bebildert');
    await fresh.getByLabel('Beschreibung dieser Ausgabe').fill('Mit einem neuen Nachwort.');
    await expect(fresh.locator('.cover-field')).toBeVisible();
    await page.screenshot({ path: 'test-results/book-new-edition.png', fullPage: true });
    await page.getByRole('button', { name: 'Zur Prüfung einreichen' }).first().click();
    await page.getByLabel('Begründung').fill('Die Taschenbuchausgabe fehlt noch.');
    await page.getByRole('dialog').getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
    await expect
      .poll(async () => {
        const mine = await page.request
          .get('/api/books/contributions/mine')
          .then((response) => response.json());
        return mine.items.find((item: { kind: string }) => item.kind === 'EDIT_BOOK')?.payload
          .newEditions[0]?.fields;
      })
      .toMatchObject({
        subtitle: 'Neu bebildert',
        format: 'Taschenbuch',
        description: 'Mit einem neuen Nachwort.',
      });
    // Others see the public entry only: no private book, favourite, goal or list.
    expect(
      await visitor.page.request
        .get('/api/books/users/' + reader.username + '/library/facets')
        .then((response) => response.json()),
    ).toMatchObject({ total: 1, favorites: 0 });
    await visitor.page.goto('/u/' + reader.username + '/books');
    await expect(visitor.page.locator('.library-side')).toBeVisible();
    await expect(visitor.page.locator('.lib-table')).toContainText('Regal A ' + stamp);
    await expect(visitor.page.locator('main')).not.toContainText('Regal B ' + stamp);
    await expect(visitor.page.locator('main')).not.toContainText('Sommer ' + stamp);
    await expect(visitor.page.locator('.goal-card')).toHaveCount(0);

    // Bulk editing: CSRF, validation, and books without an own entry are skipped, never added.
    const edit = (bookIds: string[], action: unknown, headers = reader.headers) =>
      page.request.post('/api/books/library/bulk-edit', { headers, data: { bookIds, action } });
    expect((await edit(books, { kind: 'remove' }, {} as typeof reader.headers)).status()).toBe(403);
    expect((await edit(books, { kind: 'nope' })).status()).toBe(400);
    const foreign = await visitor.page.request.post('/api/books/library/bulk-edit', {
      headers: visitor.headers,
      data: { bookIds: books, action: { kind: 'visibility', visibility: 'PRIVATE' } },
    });
    expect(await foreign.json()).toEqual({ updated: 0, skipped: 2 });

    // One private and one public book become public together; the visitor then sees both.
    await page.goto('/books/library');
    await page.getByRole('button', { name: 'Listenansicht' }).click();
    await expect(page.locator('.lib-table [aria-label="Nur ich"]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Auswählen', exact: true }).click();
    const boxes = page.locator('.lib-table .col-select input');
    await expect(boxes).toHaveCount(2);
    await boxes.nth(0).click();
    await boxes.nth(1).click({ modifiers: ['Shift'] });
    const bar = page.locator('.bulk-bar');
    await expect(bar.locator('.bulk-count')).toHaveText('2 ausgewählt');
    await page.screenshot({ path: 'test-results/book-bulk-bar.png' });
    // Phone: every button is on screen, and the bar floats above the tab bar.
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 393, height: 852 });
    const tabs = (await page.locator('.tabbar').boundingBox())!;
    await expect
      .poll(async () => {
        const area = (await bar.boundingBox())!;
        return area.y + area.height <= tabs.y;
      })
      .toBe(true);
    for (const button of [
      ...(await page.locator('.library-toolbar-actions :is(a, button)').all()),
      ...(await bar.locator('button').all()),
    ]) {
      const area = (await button.boundingBox())!;
      expect(area.x).toBeGreaterThanOrEqual(0);
      expect(area.x + area.width).toBeLessThanOrEqual(393);
    }
    await page.screenshot({ path: 'test-results/phone-book-bulk.png' });
    await page.setViewportSize(desktop);
    await bar.getByRole('button', { name: 'Sichtbarkeit' }).click();
    await page.getByRole('menuitem', { name: 'Öffentlich' }).click();
    await expect(page.getByText('1 Buch geändert · 1 unverändert')).toBeVisible();
    await expect(bar.locator('.bulk-count')).toHaveText('0 ausgewählt');
    await expect(page.locator('.lib-table [aria-label="Nur ich"]')).toHaveCount(0);
    const seen = () =>
      visitor.page.request
        .get('/api/books/users/' + reader.username + '/library/facets')
        .then((response) => response.json());
    expect(await seen()).toMatchObject({ total: 2, favorites: 1 });
    expect(
      await visitor.page.request
        .get('/api/users/' + reader.username + '/book-stats')
        .then((response) => response.json()),
    ).toMatchObject({ completed: 1 });

    // The list keeps the book it already has and gets the other one; the status keeps the rest.
    await page.locator('.lib-group-select').first().click();
    await page.locator('.lib-group-select').nth(1).click();
    await bar.getByRole('button', { name: 'Zur Liste' }).click();
    await page.getByRole('menuitem', { name: 'Sommer ' + stamp }).click();
    await expect(page.getByText('1 Buch geändert · 1 unverändert').first()).toBeVisible();
    await expect(bar.locator('.bulk-count')).toHaveText('0 ausgewählt');
    const filled = await page.request
      .get('/api/books/lists/' + list.id)
      .then((response) => response.json());
    expect(filled.items.map((item: { book: { id: string } }) => item.book.id)).toEqual(books);
    expect(
      await (await edit(books, { kind: 'status', status: 'COMPLETED', date: today })).json(),
    ).toEqual({ updated: 1, skipped: 1 });

    // Another order has no status groups: the whole shelf is selected at once. Removing asks first.
    await page.goto('/books/library?sort=title');
    await page.getByRole('button', { name: 'Rasteransicht' }).click();
    await page.getByRole('button', { name: 'Auswählen', exact: true }).click();
    await page.locator('.lib-group-select').click();
    await expect(bar.locator('.bulk-count')).toHaveText('2 ausgewählt');
    await page.keyboard.press('Escape');
    await expect(bar).toHaveCount(0);
    await page.getByRole('button', { name: 'Auswählen', exact: true }).click();
    // While selecting, the cover selects instead of opening the book.
    await page.locator('.book-lib-grid .lib-tile-cover a').first().click();
    await expect(bar.locator('.bulk-count')).toHaveText('1 ausgewählt');
    await bar.getByRole('button', { name: 'Entfernen' }).click();
    const question = page.getByRole('dialog');
    await expect(question).toContainText('1 Buch aus der Bibliothek entfernen?');
    await question.getByRole('button', { name: 'Entfernen' }).click();
    await expect.poll(async () => (await seen()).total).toBe(1);

    // Hardcover: the settings offer the connection; connecting starts OAuth with PKCE.
    await page.goto('/settings?section=connections');
    await expect(page.getByRole('heading', { name: 'Hardcover' })).toBeVisible();
    const info = await page.request.get('/api/books/hardcover').then((response) => response.json());
    if (info.available) {
      const start = await page.request.get('/api/books/hardcover/connect', { maxRedirects: 0 });
      expect(start.status()).toBe(302);
      const target = new URL(start.headers().location!);
      expect(target.origin + target.pathname).toBe('https://hardcover.app/oauth2/authorize');
      expect(target.searchParams.get('code_challenge_method')).toBe('S256');
      expect(target.searchParams.get('redirect_uri')).toContain('/api/books/hardcover/callback');
      expect(target.searchParams.get('scope')).toContain('read:library');
      // A callback with a foreign or unknown state never connects anything.
      const forged = await page.request.get(
        '/api/books/hardcover/callback?code=x&state=forged&iss=https://api.hardcover.app',
        { maxRedirects: 0 },
      );
      expect(forged.headers().location).toContain('hardcover=expired');
    }
    await page.screenshot({ path: 'test-results/book-hardcover-settings.png', fullPage: true });
  } finally {
    for (const account of [reader, visitor, moderator])
      await account.page.request.post('/api/me/account/delete', {
        headers: account.headers,
        data: { confirm: account.username },
      });
    await Promise.all([reader.context.close(), visitor.context.close(), moderator.context.close()]);
  }
});
