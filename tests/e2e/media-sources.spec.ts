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
    const original = await moderator.page.request
      .get('/api/media-sources/' + media.id)
      .then((response) => response.json());
    const comic = 'E2E Comic ' + stamp;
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
      await dialog.getByRole('button', { name: 'Weitere Vorlage hinzufügen' }).click();
      await dialog.getByLabel('Titel der Vorlage').fill(comic);
      await dialog.getByLabel('Quellennachweis').fill('E2E Quellenbeleg aus dem Abspann');
      await dialog.getByLabel('Begründung').fill('Laut Abspann nach dem Roman.');
      await dialog.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText('Dein Vorschlag wird gerade geprüft.')).toBeVisible();

      // Moderation sees it in the queue with the proposed book and publishes it.
      const sources = await page.request
        .get('/api/media-sources/' + media.id)
        .then((response) => response.json());
      const proposalId = sources.own[0].id as string;
      const warningsPath = '/api/media-sources/' + media.id + '/warnings';
      expect(
        (
          await page.request.put(warningsPath, {
            headers: fan.headers,
            data: [{ topic: 'Testhinweis', source: 'Testreferenz' }],
          })
        ).status(),
      ).toBe(403);
      expect(
        (
          await moderator.page.request.put(warningsPath, {
            headers: moderator.headers,
            data: [...original.warnings, { topic: 'Hinweis ' + stamp, source: 'E2E-Katalogbeleg' }],
          })
        ).ok(),
      ).toBeTruthy();
      await moderator.page.goto('/books/proposals/' + proposalId);
      await expect(moderator.page.locator('.source-diff')).toContainText(title);
      await expect(moderator.page.locator('.source-diff')).toContainText(comic);
      await expect(moderator.page.getByRole('link', { name: 'Titel öffnen' })).toBeVisible();
      await decide(proposalId, 'Passt, Abspann geprüft.');

      // Published: the tab, the overview and the book page show the link.
      await page.reload();
      await expect(page.locator('.media-sources .source-book', { hasText: title })).toBeVisible();
      await expect(page.locator('.media-sources')).toContainText(comic);
      await page.getByText('Inhaltshinweise', { exact: true }).click();
      await expect(page.locator('#warnings')).toContainText('Hinweis ' + stamp);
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
      await expect(page.getByText('Im TaleShelf-Katalog gab es keinen Treffer')).toBeVisible();
      await page.goto('/books?source=local&q=' + encodeURIComponent(missing));
      await expect(page.getByText('Keine Bücher gefunden')).toBeVisible();
      await expect(page).toHaveURL(/source=local/);
    } finally {
      // Leave the real series without the fixture book.
      const current = await moderator.page.request
        .get('/api/media-sources/' + media.id)
        .then((response) => response.json());
      if (current.warnings?.some((item: { topic: string }) => item.topic === 'Hinweis ' + stamp))
        await moderator.page.request.put('/api/media-sources/' + media.id + '/warnings', {
          headers: moderator.headers,
          data: original.warnings,
        });
      if (
        current.books.some((book: { title: string }) => book.title === title) ||
        current.other.some((source: { title: string }) => source.title === comic)
      ) {
        const removal = await moderator.page.request
          .post('/api/books/contributions', {
            headers: moderator.headers,
            data: {
              kind: 'MEDIA_SOURCE',
              mediaId: media.id,
              books: original.books.map((book: { id: string }) => book.id),
              other: original.other,
              reason: 'E2E aufräumen',
            },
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

test('book duplicate preview protects overlapping library entries and merges disjoint ones', async ({
  browser,
  request,
}) => {
  const reader = await member(browser, request);
  const admin = await member(browser, request, 'admin');
  const title = 'E2E Dublette ' + randomBytes(5).toString('hex');
  // Identical title and author are refused at creation, so the duplicate differs in spelling.
  const create = async (title: string) => {
    const submission = await reader.page.request.post('/api/books/contributions', {
      headers: reader.headers,
      data: {
        kind: 'CREATE',
        reason: 'E2E-Dublette prüfen',
        fields: {
          title,
          description: '',
          authors: ['Erika Testerin'],
          subjects: [],
          firstPublishedYear: 2020,
          coverId: null,
        },
      },
    });
    expect(submission.ok()).toBeTruthy();
    const { id } = await submission.json();
    const decision = await admin.page.request.post(
      '/api/moderation/books/contributions/' + id + '/decision',
      {
        headers: admin.headers,
        data: { action: 'APPROVE', reason: 'E2E-Dublette freigeben' },
      },
    );
    expect(decision.ok()).toBeTruthy();
    return (await decision.json()).bookId as string;
  };
  try {
    const sourceId = await create(title + ': Roman');
    const targetId = await create(title);
    const readerApi = reader.page.request;
    const editorApi = admin.page.request;
    const path = '/api/moderation/books/duplicates';
    const query = '?' + new URLSearchParams({ sourceId, targetId });
    expect((await readerApi.get(path + query)).status()).toBe(403);
    const add = (id: string) =>
      readerApi.put('/api/books/' + id + '/library', {
        headers: reader.headers,
        data: { revision: null, status: 'READING', rating: 80, notes: 'Privater Test' },
      });
    expect((await add(sourceId)).ok()).toBe(true);
    const preview = await editorApi.get(path + query).then((response) => response.json());
    expect(preview).toMatchObject({ readings: 1, conflicts: [] });
    expect(preview.replaced).toContain('title');
    const body = {
      sourceId,
      targetId,
      sourceRevision: preview.source.revision,
      targetRevision: preview.target.revision,
      reason: 'Zwei E2E-Einträge desselben Werks.',
    };
    const overlap = await add(targetId);
    expect(overlap.ok()).toBe(true);
    const entry = await overlap.json();
    const apply = () => editorApi.post(path, { headers: admin.headers, data: body });
    expect((await apply()).status()).toBe(409);
    expect(
      (
        await readerApi.delete('/api/books/' + targetId + '/library?revision=' + entry.revision, {
          headers: reader.headers,
        })
      ).ok(),
    ).toBeTruthy();
    const merged = await apply();
    expect(merged.ok(), await merged.text()).toBe(true);
    const redirect = await readerApi
      .get('/api/refs/books/' + sourceId)
      .then((response) => response.json());
    expect(redirect.id).toBe(targetId);
    const reading = await readerApi
      .get('/api/books/' + targetId + '/library')
      .then((response) => response.json());
    expect(reading).toMatchObject({ rating: 80, notes: 'Privater Test' });
  } finally {
    for (const account of [reader, admin]) {
      await account.page.request.post('/api/me/account/delete', {
        headers: account.headers,
        data: { confirm: account.username },
      });
      await account.context.close();
    }
  }
});

test('clear book duplicates merge automatically, loose ones only show up for admins', async ({
  browser,
  request,
}) => {
  const reader = await member(browser, request);
  const admin = await member(browser, request, 'admin');
  const tag = randomBytes(5).toString('hex');
  const create = async (title: string) => {
    const submission = await reader.page.request.post('/api/books/contributions', {
      headers: reader.headers,
      data: {
        kind: 'CREATE',
        reason: 'E2E-Dublette automatisch',
        fields: {
          title,
          description: '',
          authors: ['Erika Testerin ' + tag],
          subjects: [],
          firstPublishedYear: 2021,
          coverId: null,
        },
      },
    });
    expect(submission.ok()).toBeTruthy();
    const { id } = await submission.json();
    const decision = await admin.page.request.post(
      '/api/moderation/books/contributions/' + id + '/decision',
      { headers: admin.headers, data: { action: 'APPROVE', reason: 'E2E-Dublette freigeben' } },
    );
    expect(decision.ok()).toBeTruthy();
    return (await decision.json()).bookId as string;
  };
  try {
    // Only punctuation differs: the same book. A colon part makes it a different one.
    const original = await create('E2E Auto ' + tag);
    const copy = await create('E2E-Auto ' + tag);
    const sequel = await create('E2E Auto ' + tag + ': Fortsetzung');
    expect(
      (
        await reader.page.request.put('/api/books/' + copy + '/library', {
          headers: reader.headers,
          data: { revision: null, status: 'READING', rating: 70, notes: '' },
        })
      ).ok(),
    ).toBeTruthy();
    const path = '/api/moderation/books/duplicates';
    expect((await reader.page.request.get(path + '/candidates')).status()).toBe(403);
    type Candidate = {
      source: { id: string };
      target: { id: string };
      exact: boolean;
      conflicts: string[];
    };
    const mine = async () =>
      (
        (await admin.page.request.get(path + '/candidates').then((r) => r.json()))
          .items as Candidate[]
      ).filter((item) => [original, copy, sequel].includes(item.source.id));
    const before = await mine();
    // The used copy stays; the unused original goes.
    expect(before).toContainEqual(
      expect.objectContaining({
        source: expect.objectContaining({ id: original }),
        target: expect.objectContaining({ id: copy }),
        exact: true,
        conflicts: [],
      }),
    );
    expect(before.some((item) => !item.exact && item.conflicts.length > 0)).toBeTruthy();

    const scan = await admin.page.request.post(path + '/scan', { headers: admin.headers });
    expect(scan.ok()).toBeTruthy();
    expect((await scan.json()).merged).toBeGreaterThanOrEqual(1);
    const redirect = await reader.page.request
      .get('/api/refs/books/' + original)
      .then((r) => r.json());
    expect(redirect.id).toBe(copy);
    const sequelRef = await reader.page.request
      .get('/api/refs/books/' + sequel)
      .then((r) => r.json());
    expect(sequelRef.id).toBe(sequel);
    const after = await mine();
    expect(after.some((item) => item.source.id === original)).toBeFalsy();
    expect(
      after.some((item) => item.source.id === sequel || item.target.id === sequel),
    ).toBeTruthy();
  } finally {
    for (const account of [reader, admin]) {
      await account.page.request.post('/api/me/account/delete', {
        headers: account.headers,
        data: { confirm: account.username },
      });
      await account.context.close();
    }
  }
});
