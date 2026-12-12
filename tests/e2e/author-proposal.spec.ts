import { test, expect } from './fixtures';
import { randomBytes } from 'node:crypto';
import { localOnly, member, removeSubjects } from './book-accounts';

test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

// Author translations only carry a biography; the proposal page once expected book fields there.
test('an author proposal with a translated biography opens for its author and moderation', async ({
  browser,
  request,
}) => {
  test.setTimeout(120000);
  const reader = await member(browser, request);
  const moderator = await member(browser, request, 'admin');
  const stamp = randomBytes(3).toString('hex');
  try {
    const proposal = await reader.page.request
      .post('/api/books/contributions', {
        headers: reader.headers,
        data: {
          kind: 'CREATE',
          fields: {
            title: 'E2E Autorenbuch ' + stamp,
            description: '',
            authors: ['E2E Autorin ' + stamp],
            subjects: [],
            firstPublishedYear: 2024,
            coverId: null,
          },
          reason: 'E2E-Fixture für Autorenvorschläge',
        },
      })
      .then((response) => response.json());
    const approved = await moderator.page.request
      .post('/api/moderation/books/contributions/' + proposal.id + '/decision', {
        headers: moderator.headers,
        data: { action: 'APPROVE', reason: 'E2E-Fixture freigeben' },
      })
      .then((response) => response.json());
    const book = await reader.page.request
      .get('/api/books/' + approved.bookId)
      .then((response) => response.json());
    const authorId = book.authorRefs[0].id as string;

    const edit = await reader.page.request.post('/api/books/contributions', {
      headers: reader.headers,
      data: {
        kind: 'EDIT_AUTHOR',
        authorId,
        fields: {
          bio: 'An English biography for the proposal page check.',
          translations: { de: { bio: 'Eine deutsche Biografie für die Vorschlagsseite.' } },
        },
        reason: 'Offizielle Recherche',
      },
    });
    expect(edit.ok()).toBe(true);
    const { id } = await edit.json();

    for (const account of [reader, moderator]) {
      await account.page.goto('/books/proposals/' + id);
      await expect(account.page.getByText('Diese Seite konnte nicht geladen werden')).toHaveCount(
        0,
      );
      const fields = account.page.locator('.proposal-fields');
      await expect(fields).toContainText('An English biography for the proposal page check.');
      await expect(fields.locator('.diff-translations')).toContainText(
        'Eine deutsche Biografie für die Vorschlagsseite.',
      );
    }

    // An admin's own proposal says so next to the review box.
    const own = await moderator.page.request.post('/api/books/contributions', {
      headers: moderator.headers,
      data: {
        kind: 'EDIT_AUTHOR',
        authorId,
        fields: { bio: 'Eine Biografie aus der Moderation.' },
        reason: 'Offizielle Recherche',
      },
    });
    expect(own.ok()).toBe(true);
    await moderator.page.goto('/books/proposals/' + (await own.json()).id);
    const note = moderator.page.locator('.review-own-note');
    await expect(note).toContainText('Dein eigener Vorschlag');
    await expect(note).toContainText('deine Zustimmung reicht zur Freigabe');
    await note.screenshot({ path: 'test-results/own-proposal-note.png' });
  } finally {
    for (const account of [reader, moderator])
      await account.page.request.post('/api/me/account/delete', {
        headers: account.headers,
        data: { confirm: account.username },
      });
  }
});
