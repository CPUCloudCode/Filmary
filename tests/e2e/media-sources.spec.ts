import { test, expect } from './fixtures';
import { randomBytes } from 'node:crypto';
import { localOnly, member, removeSubjects } from './book-accounts';

test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

test(
  '"based on" links a series to a book through the reviewed proposal flow',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const fan = await member(browser, request);
    const moderator = await member(browser, request, 'admin');
    const stamp = randomBytes(3).toString('hex');
    const title = 'E2E Vorlagenbuch ' + stamp;
    const list = await fan.page.request
      .get('/api/catalog?type=TV&list=popular&page=1')
      .then((response) => response.json());
    const media = list.items[0] as { id: string; title: string };
    const decide = (id: string, reason: string) =>
      moderator.page.request
        .post('/api/moderation/books/contributions/' + id + '/decision', {
          headers: moderator.headers,
          data: { action: 'APPROVE', reason },
        })
        .then((response) => response.json());
    try {
      // A community book as the source.
      const created = await fan.page.request
        .post('/api/books/contributions', {
          headers: fan.headers,
          data: {
            kind: 'CREATE',
            fields: {
              title,
              description: '',
              authors: ['Erika Testerin'],
              subjects: [],
              firstPublishedYear: 2018,
              coverId: null,
            },
            reason: 'E2E-Fixture für die Vorlage',
          },
        })
        .then((response) => response.json());
      const bookId = (await decide(created.id, 'E2E-Fixture freigeben')).bookId as string;
      expect(bookId).toBeTruthy();

      // Proposing the link on the series page.
      const page = fan.page;
      await page.goto('/media/' + media.id + '?tab=source');
      await expect(page.getByRole('heading', { name: 'Basiert auf' })).toBeVisible();
      await page.getByRole('button', { name: /Vorlage (vorschlagen|ändern)/ }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Buch suchen').fill(title);
      const hit = dialog.locator('.source-hits li', { hasText: title });
      await hit.getByRole('button', { name: 'Hinzufügen' }).click();
      await expect(dialog.locator('.source-picked li', { hasText: title })).toBeVisible();
      await dialog.getByLabel('Begründung').fill('Laut Abspann nach dem Roman.');
      await dialog.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText('Dein Vorschlag wird gerade geprüft.')).toBeVisible();

      // Moderation sees it in the queue with the proposed book and publishes it.
      const sources = await page.request
        .get('/api/media-sources/' + media.id)
        .then((response) => response.json());
      const proposalId = sources.own[0].id as string;
      await moderator.page.goto('/books/proposals/' + proposalId);
      await expect(moderator.page.locator('.source-diff')).toContainText(title);
      await expect(moderator.page.getByRole('link', { name: 'Titel öffnen' })).toBeVisible();
      await decide(proposalId, 'Passt, Abspann geprüft.');

      // Published: the tab, the overview and the book page show the link.
      await page.reload();
      await expect(page.locator('.media-sources .source-book', { hasText: title })).toBeVisible();
      await expect(page.getByText('Dein Vorschlag wird gerade geprüft.')).toBeHidden();
      await page.locator('.source-history summary').click();
      await expect(page.locator('.source-history')).toContainText('Vorlage (Film/Serie)');
      await page.goto('/media/' + media.id);
      await expect(page.locator('.source-teaser')).toContainText(title);
      await page.goto('/books/' + bookId);
      await expect(
        page.locator('.book-adaptations a[href*="/shows/' + media.id.slice(0, 8) + '"]').first(),
      ).toBeVisible();

      // An empty catalog search moves on to all sources by itself, unless the catalog was chosen.
      const missing = 'E2E Nicht im Katalog ' + stamp;
      await page.goto('/books?q=' + encodeURIComponent(missing));
      await expect(page).toHaveURL(/source=external&auto=1/);
      await expect(page.getByText('Im Filmary-Katalog gab es keinen Treffer')).toBeVisible();
      await page.goto('/books?source=local&q=' + encodeURIComponent(missing));
      await expect(page.getByText('Keine Bücher gefunden')).toBeVisible();
      await expect(page).toHaveURL(/source=local/);
    } finally {
      // Leave the real series without the fixture book.
      const current = await moderator.page.request
        .get('/api/media-sources/' + media.id)
        .then((response) => response.json());
      if (current.books.length) {
        const removal = await moderator.page.request
          .post('/api/books/contributions', {
            headers: moderator.headers,
            data: { kind: 'MEDIA_SOURCE', mediaId: media.id, books: [], reason: 'E2E aufräumen' },
          })
          .then((response) => response.json());
        await decide(removal.id, 'E2E aufräumen');
      }
      for (const account of [fan, moderator])
        await account.page.request.post('/api/me/account/delete', {
          headers: account.headers,
          data: { confirm: account.username },
        });
      await Promise.all([fan.context.close(), moderator.context.close()]);
    }
  },
);
