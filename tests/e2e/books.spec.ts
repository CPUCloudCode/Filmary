import {
  test,
  expect,
  importReviewed,
  publishFixtureProfile,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
} from './fixtures';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const origin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
const identity = process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181';
const subjects: string[] = [];
const contexts: BrowserContext[] = [];
async function admin(request: APIRequestContext) {
  const result = await request.post(identity + '/realms/master/protocol/openid-connect/token', {
    form: {
      client_id: 'admin-cli',
      grant_type: 'password',
      username: process.env.KEYCLOAK_ADMIN ?? '',
      password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? '',
    },
  });
  expect(result.ok()).toBeTruthy();
  return { Authorization: 'Bearer ' + (await result.json()).access_token };
}
async function member(
  browser: Browser,
  request: APIRequestContext,
  /** true: moderator; 'admin': admin (one admin approval publishes a book proposal). */
  moderator: boolean | 'admin' = false,
) {
  const username = 'books_' + randomBytes(5).toString('hex');
  const password = randomBytes(24).toString('hex');
  const headers = await admin(request);
  const created = await request.post(identity + '/admin/realms/taleshelf/users', {
    headers,
    data: {
      username,
      email: username + '@example.test',
      emailVerified: true,
      enabled: true,
      credentials: [{ type: 'password', value: password, temporary: false }],
    },
  });
  expect(created.status()).toBe(201);
  const subject = created.headers().location!.split('/').at(-1)!;
  subjects.push(subject);
  await mkdir('test-results', { recursive: true });
  const previous = JSON.parse(
    await readFile('test-results/identity-subjects.json', 'utf8').catch(() => '[]'),
  ) as string[];
  await writeFile(
    'test-results/identity-subjects.json',
    JSON.stringify([...new Set([...previous, subject])]),
  );
  if (moderator) {
    const role = await request.get(
      identity + '/admin/realms/taleshelf/roles/' + (moderator === 'admin' ? 'admin' : 'moderator'),
      {
        headers,
      },
    );
    expect(role.ok()).toBeTruthy();
    expect(
      (
        await request.post(
          identity + '/admin/realms/taleshelf/users/' + subject + '/role-mappings/realm',
          { headers, data: [await role.json()] },
        )
      ).ok(),
    ).toBeTruthy();
  }
  const context = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
  contexts.push(context);
  const page = await context.newPage();
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await page.goto('/api/auth/login?returnTo=/settings');
    if (response?.status() !== 429) break;
    await new Promise((resolve) => setTimeout(resolve, 61000));
  }
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + '/settings');
  const session = await page.request.get('/api/auth/session').then((response) => response.json());
  return {
    page,
    username,
    headers: { Origin: origin, 'x-csrf-token': session.csrfToken as string },
  };
}
test.beforeAll(() => {
  if (
    ![origin, identity].every((url) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname))
  )
    throw new Error('Local book fixtures only.');
});
test.afterAll(async ({ request }) => {
  await mkdir('test-results', { recursive: true });
  const previous = JSON.parse(
    await readFile('test-results/identity-subjects.json', 'utf8').catch(() => '[]'),
  ) as string[];
  await writeFile(
    'test-results/identity-subjects.json',
    JSON.stringify([...new Set([...previous, ...subjects])]),
  );
  for (const subject of subjects)
    await request.delete(identity + '/admin/realms/taleshelf/users/' + subject, {
      headers: await admin(request),
    });
});

test(
  'books backend: real catalog, OIDC/CSRF, reading progress, review privacy and moderation',
  { tag: '@openlibrary' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    expect((await request.get('/api/books/library')).status()).toBe(401);
    expect(
      (await request.post('/api/books/import', { data: { workId: 'OL82563W' } })).status(),
    ).toBe(401);
    expect((await request.get('/api/books/search?q=**&source=openlibrary')).status()).toBe(400);
    const owner = await member(browser, request);
    const moderator = await member(browser, request, 'admin');
    try {
      await publishFixtureProfile(owner);
      const api = owner.page.request;
      expect(
        (
          await api.post('/api/books/import', {
            headers: { Origin: origin },
            data: { workId: 'OL82563W' },
          })
        ).status(),
      ).toBe(403);
      expect((await api.get('/api/moderation/books/contributions')).status()).toBe(403);
      const external = await api.get(
        '/api/books/search?q=Harry%20Potter%20und%20der%20Stein%20der%20Weisen&source=openlibrary&language=de',
      );
      expect(external.ok(), await external.text()).toBeTruthy();
      const candidates = await external.json();
      const selected = candidates.items.find(
        (row: { openLibraryId: string }) => row.openLibraryId === 'OL82563W',
      );
      expect(selected.preferredEdition.openLibraryId).toBeTruthy();
      expect(selected.preferredEdition.coverUrl).toContain('https://covers.openlibrary.org/b/id/');
      const imported = await api.post('/api/books/import', {
        headers: owner.headers,
        data: { workId: 'OL82563W', editionId: selected.preferredEdition.openLibraryId },
      });
      expect(imported.ok(), await imported.text()).toBeTruthy();
      const book = await imported.json();
      const repeated = await api
        .post('/api/books/import', {
          headers: owner.headers,
          data: { workId: 'OL82563W', editionId: selected.preferredEdition.openLibraryId },
        })
        .then((response) => response.json());
      expect(repeated.id).toBe(book.id);
      expect(repeated.revision).toBe(book.revision);
      expect(book.editions.length).toBeGreaterThan(0);
      expect(book.authors.length).toBeGreaterThan(0);
      const local = await api
        .get('/api/books/search?q=Harry%20Potter%20und%20der%20Stein%20der%20Weisen&language=de')
        .then((response) => response.json());
      expect(
        local.items.some(
          (item: { bookId: string; preferredEdition: { title: string } | null }) =>
            item.bookId === book.id && item.preferredEdition?.title.includes('Stein der Weisen'),
        ),
      ).toBeTruthy();
      const entryInput = {
        revision: null,
        editionId: book.editions[0].id,
        status: 'READING',
        pagesRead: 80,
        totalPages: 300,
        rating: 90,
        notes: 'Private book note',
        // Explicitly private: a published review stays hidden while its entry is private.
        visibility: 'PRIVATE',
      };
      const saved = await api.put('/api/books/' + book.id + '/library', {
        headers: owner.headers,
        data: entryInput,
      });
      expect(saved.ok(), await saved.text()).toBeTruthy();
      const entry = await saved.json();
      expect(entry.visibility).toBe('PRIVATE');
      expect(entry.progressPercent).toBe(27);
      expect(
        (
          await api.put('/api/books/' + book.id + '/library', {
            headers: owner.headers,
            data: entryInput,
          })
        ).status(),
      ).toBe(409);
      const reviewResponse = await api.put('/api/books/' + book.id + '/review', {
        headers: owner.headers,
        data: {
          revision: null,
          title: 'Bücher-Backend-Test',
          body: 'Eine Rezension zum Prüfen der neuen Backend-Grenzen. '.repeat(3),
          published: true,
          visibility: 'PUBLIC',
        },
      });
      expect(reviewResponse.ok(), await reviewResponse.text()).toBeTruthy();
      const review = await reviewResponse.json();
      expect((await request.get('/api/books/reviews/' + review.id)).status()).toBe(404);
      expect(
        (
          await api.put('/api/books/' + book.id + '/library', {
            headers: owner.headers,
            data: { ...entryInput, revision: entry.revision, visibility: 'PUBLIC' },
          })
        ).ok(),
      ).toBeTruthy();
      expect((await request.get('/api/books/reviews/' + review.id)).ok()).toBeTruthy();
      const shared = await request
        .get('/api/books/users/' + owner.username + '/library')
        .then((response) => response.json());
      expect(shared.items[0].notes).toBeUndefined();
      expect(JSON.stringify(shared)).not.toContain('Private book note');
      const proposalResponse = await api.post('/api/books/contributions', {
        headers: owner.headers,
        data: {
          kind: 'EDIT_WORK',
          bookId: book.id,
          baseRevision: book.revision,
          fields: { description: 'Test proposal, deliberately rejected.' },
          reason: 'API workflow test; reject without modifying real metadata.',
        },
      });
      expect(proposalResponse.status()).toBe(201);
      const proposal = await proposalResponse.json();
      expect(proposal.status).toBe('PENDING');
      const rejected = await moderator.page.request.post(
        '/api/moderation/books/contributions/' + proposal.id + '/decision',
        {
          headers: moderator.headers,
          data: { action: 'REJECT', reason: 'Test proposal; keep original metadata.' },
        },
      );
      expect(rejected.ok(), await rejected.text()).toBeTruthy();
      expect((await rejected.json()).status).toBe('REJECTED');
      const exported = await api.get('/api/books/export').then((response) => response.json());
      expect(exported.entries[0].notes).toBe('Private book note');
      expect(exported.reviews).toHaveLength(1);
      expect(exported.contributions).toHaveLength(1);
      expect(
        (
          await api.delete('/api/books/' + book.id + '/review?revision=' + review.revision, {
            headers: owner.headers,
          })
        ).status(),
      ).toBe(204);
      expect((await request.get('/api/books/reviews/' + review.id)).status()).toBe(404);
    } finally {
      try {
        for (const account of [owner, moderator])
          expect(
            (
              await account.page.request.post('/api/me/account/delete', {
                headers: account.headers,
                data: { confirm: account.username },
              })
            ).ok(),
          ).toBeTruthy();
      } finally {
        // Close contexts while their test's tracing fixture is still active.
        await Promise.all(contexts.map((context) => context.close()));
      }
    }
  },
);

test(
  'books frontend: find, track pages, keep notes private and draft a review',
  { tag: '@openlibrary' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const reader = await member(browser, request);
    try {
      await publishFixtureProfile(reader);
      const { page } = reader;
      // Importing is covered above; the UI starts from a book that is already in the catalogue.
      const candidates = await page.request
        .get(
          '/api/books/search?q=Harry%20Potter%20und%20der%20Stein%20der%20Weisen&source=openlibrary&language=de',
        )
        .then((response) => response.json());
      const selected = candidates.items.find(
        (row: { openLibraryId: string }) => row.openLibraryId === 'OL82563W',
      );
      const imported = await page.request.post('/api/books/import', {
        headers: reader.headers,
        data: { workId: 'OL82563W', editionId: selected.preferredEdition.openLibraryId },
      });
      expect(imported.ok(), await imported.text()).toBeTruthy();
      const book = await imported.json();

      // German UI: search and detail show the German edition title, the work title stays visible.
      await page.goto('/books?q=' + encodeURIComponent('Stein der Weisen'));
      await expect(page.getByRole('heading', { level: 1, name: 'Bücher' })).toBeVisible();
      await page
        .getByRole('heading', { level: 3 })
        .getByRole('link', { name: 'Harry Potter und der Stein der Weisen' })
        .click();
      await expect(page).toHaveURL(new RegExp('/books/' + book.id.slice(0, 8) + '(-[a-z0-9-]+)?$'));
      await expect(
        page.getByRole('heading', { level: 1, name: 'Harry Potter und der Stein der Weisen' }),
      ).toBeVisible();
      await expect(page.getByText(book.title, { exact: true })).toBeVisible();

      await page.locator('.book-entry-panel').getByRole('button', { name: 'Bearbeiten' }).click();
      const editor = page.getByRole('dialog');
      await editor.getByLabel('Seiten gesamt').fill('300');
      await editor.getByLabel('Gelesene Seiten').fill('60');
      await editor.getByLabel('Notizen').fill('Nur für mich');
      await editor.getByRole('button', { name: 'Speichern' }).last().click();
      await expect(editor).toBeHidden();
      await expect(page.getByText('60 von 300 Seiten')).toBeVisible();
      await expect(page.locator('.book-status-choice.is-on')).toContainText('Lese ich');
      await page.getByRole('button', { name: '+10 Seiten' }).click();
      await expect(page.getByText('70 von 300 Seiten')).toBeVisible();

      await page.goto('/books/library?status=READING');
      await expect(
        page.locator('.lib-table a.lib-title[href^="/books/' + book.id.slice(0, 8) + '"]'),
      ).toBeVisible();
      await expect(page.locator('.lib-table').first()).toContainText('70/300');

      // Entries start public: the public shelf shows the book, never the private notes.
      const shared = await request
        .get('/api/books/users/' + reader.username + '/library')
        .then((response) => response.json());
      expect(shared.items ?? []).toHaveLength(1);
      expect(JSON.stringify(shared)).not.toContain('Nur für mich');

      await page.goto('/books/' + book.id + '?tab=reviews');
      await page.getByRole('button', { name: 'Rezension schreiben' }).click();
      await page.getByLabel('Überschrift').fill('Ein Entwurf');
      await page.getByLabel('Rezension', { exact: true }).fill('Noch nicht fertig.');
      await page.getByRole('button', { name: 'Speichern' }).click();
      await expect(page.getByText('Entwurf', { exact: true })).toBeVisible();
      const own = await page.request
        .get('/api/books/' + book.id + '/review')
        .then((response) => response.json());
      expect(own.published).toBe(false);
      expect(own.visibility).toBe('PRIVATE');
    } finally {
      try {
        expect(
          (
            await reader.page.request.post('/api/me/account/delete', {
              headers: reader.headers,
              data: { confirm: reader.username },
            })
          ).ok(),
        ).toBeTruthy();
      } finally {
        await Promise.all(contexts.map((context) => context.close()));
      }
    }
  },
);

test(
  'Goodreads CSV: book preview, confirmed import, private draft and conditional undo',
  { tag: '@openlibrary' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const reader = await member(browser, request);
    const page = reader.page;
    const api = page.request;
    try {
      const imported = await api.post('/api/books/import', {
        headers: reader.headers,
        data: { isbn: '9780545010221' },
      });
      expect(imported.ok()).toBeTruthy();
      const book = await imported.json();
      const path = '/api/books/' + book.id;
      const csv =
        'Book Id,Title,Author,ISBN,ISBN13,My Rating,Number of Pages,Date Read,Date Added,Bookshelves,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count\r\n' +
        '1,"Harry Potter and the Deathly Hallows (Harry Potter, #7)",J.K. Rowling,"=""0545010225""","=""9780545010221""",4,784,2020/02/29,2020/01/01,book-club,read,My Goodreads draft,true,My private note,2';
      await page.goto('/settings?section=data');
      await page.getByRole('radio', { name: 'Goodreads', exact: true }).check();
      await expect(page.getByRole('link', { name: 'goodreads.com/review/import' })).toHaveAttribute(
        'href',
        'https://www.goodreads.com/review/import',
      );
      await page.locator('input[type=file]').setInputFiles({
        name: 'goodreads_library_export.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(csv),
      });
      await page.getByRole('button', { name: 'Vorschau vorbereiten', exact: true }).click();
      await expect(page.getByText('Bereit zur Prüfung', { exact: true })).toBeVisible({
        timeout: 120000,
      });
      expect((await api.get(path + '/library')).status()).toBe(404);
      await page.getByLabel('Nur offene Zuordnungen zeigen').uncheck();
      await expect(page.locator('.transfer-row')).toContainText('Gelesen');
      await expect(page.locator('.transfer-row')).toContainText('Rezensionsentwurf');
      await importReviewed(page, 1);
      await expect(page.getByText('Abgeschlossen', { exact: true })).toBeVisible({
        timeout: 60000,
      });
      const entry = await api.get(path + '/library').then((r) => r.json());
      expect(entry).toMatchObject({
        status: 'COMPLETED',
        rating: 80,
        pagesRead: 784,
        totalPages: 784,
        rereadCount: 1,
        completedAt: '2020-02-29',
        notes: 'My private note',
        notesVisibility: 'PRIVATE',
        visibility: 'PRIVATE',
      });
      expect(await api.get(path + '/review').then((r) => r.json())).toMatchObject({
        body: 'My Goodreads draft',
        spoiler: true,
        published: false,
        visibility: 'PRIVATE',
      });
      const lists = await api.get('/api/books/lists').then((r) => r.json());
      expect(lists.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'book-club', count: 1, visibility: 'PRIVATE' }),
        ]),
      );
      await page.getByText('Import zurücknehmen', { exact: true }).click();
      await page.getByRole('button', { name: 'Rücknahme bestätigen', exact: true }).click();
      await expect(page.getByText('Zurückgenommen', { exact: true })).toBeVisible({
        timeout: 60000,
      });
      expect((await api.get(path + '/library')).status()).toBe(404);
      expect((await api.get(path + '/review')).status()).toBe(404);
      expect((await api.get('/api/books/lists').then((r) => r.json())).items).toHaveLength(0);
    } finally {
      try {
        expect(
          (
            await api.post('/api/me/account/delete', {
              headers: reader.headers,
              data: { confirm: reader.username },
            })
          ).ok(),
        ).toBeTruthy();
      } finally {
        await Promise.all(contexts.map((context) => context.close()));
      }
    }
  },
);
