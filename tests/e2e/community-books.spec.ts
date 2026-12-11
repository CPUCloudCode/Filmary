import { test, expect } from './fixtures';
import { randomBytes } from 'node:crypto';
import { localOnly, member, removeSubjects } from './book-accounts';

test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

test('book communities: founded from a book, own banner, focus filter and book page', async ({
  browser,
  request,
}) => {
  test.setTimeout(180000);
  const reader = await member(browser, request, 'admin');
  const stamp = randomBytes(3).toString('hex');
  const title = 'E2E Leserunde ' + stamp;
  const slug = 'e2e_books_' + stamp;
  const page = reader.page;
  // A community book (the admin's own proposal is published by one approval).
  const proposal = await page.request
    .post('/api/books/contributions', {
      headers: reader.headers,
      data: {
        kind: 'CREATE',
        fields: {
          title,
          description: '',
          authors: ['Erika Testerin'],
          subjects: [],
          firstPublishedYear: 2019,
          coverId: null,
        },
        reason: 'E2E-Fixture für Buch-Communities',
      },
    })
    .then((response) => response.json());
  const bookId = (
    await page.request
      .post('/api/moderation/books/contributions/' + proposal.id + '/decision', {
        headers: reader.headers,
        data: { action: 'APPROVE', reason: 'E2E-Fixture freigeben' },
      })
      .then((response) => response.json())
  ).bookId as string;
  expect(bookId).toBeTruthy();
  try {
    // Founding from the book: topic "books" and the book are preset.
    await page.goto('/community/create?book=' + bookId);
    await expect(page.locator('.ref-picker .ref-chip', { hasText: title })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Bücher', exact: true })).toBeChecked();
    await page.locator('#channel-name').fill('E2E Leserunde');
    await page.locator('#channel-slug').fill(slug);
    await page.getByRole('button', { name: 'Gründen', exact: true }).click();
    await expect(page).toHaveURL(new RegExp('/community/c/' + slug + '$'));
    const created = await page.request
      .get('/api/community/channels/' + slug)
      .then((response) => response.json());
    expect(created.focus).toBe('BOOKS');
    expect(created.references[0]).toMatchObject({ kind: 'book', book: { id: bookId, title } });

    // Banners must be wide; the page shows them with the title below.
    const picture = (width: number, height: number) =>
      page.evaluate(
        ([w, h]) => {
          const canvas = document.createElement('canvas');
          canvas.width = w!;
          canvas.height = h!;
          const context = canvas.getContext('2d')!;
          context.fillStyle = '#f4f4f4';
          context.fillRect(0, 0, w!, h!);
          return canvas.toDataURL('image/png').split(',')[1]!;
        },
        [width, height],
      );
    const putBanner = async (width: number, height: number) =>
      page.request.put('/api/community/channels/' + slug + '/banner', {
        headers: { ...reader.headers, 'content-type': 'image/png' },
        data: Buffer.from(await picture(width, height), 'base64'),
      });
    expect((await putBanner(400, 400)).status()).toBe(400);
    const withBanner = await putBanner(1200, 300);
    expect(withBanner.ok()).toBeTruthy();
    const bannerUrl = (await withBanner.json()).banner as string;
    expect(bannerUrl.startsWith('/api/community/channels/' + slug + '/banner?v=')).toBeTruthy();
    expect((await request.get(bannerUrl)).headers()['content-type']).toBe('image/png');
    await page.reload();
    const banner = page.locator('.channel-banner img');
    await expect(banner).toBeVisible();
    const bannerBox = (await page.locator('.channel-banner').boundingBox())!;
    const headingBox = (await page.locator('.channel-title h1').boundingBox())!;
    expect(headingBox.y).toBeGreaterThanOrEqual(bannerBox.y + bannerBox.height);
    // Every control in the action row has the same height.
    const heights = await page
      .locator('.channel-actions > *')
      .evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().height)));
    expect(new Set(heights).size).toBe(1);

    // A thread about the book.
    const post = await page.request.post('/api/community/posts', {
      headers: reader.headers,
      data: {
        community: slug,
        title: 'Wie weit seid ihr?',
        references: [{ kind: 'book', id: bookId }],
      },
    });
    expect(post.ok()).toBeTruthy();
    const posts = await page.request
      .get('/api/community/posts?sort=new&book=' + bookId)
      .then((response) => response.json());
    expect(posts.items[0].references[0]).toMatchObject({ kind: 'book', book: { id: bookId } });

    // The directory filters by topic.
    await page.goto('/community/channels?focus=books&q=' + slug);
    await expect(page.locator('.channel-list', { hasText: 'c/' + slug })).toBeVisible();
    const films = await page.request
      .get('/api/community/channels?focus=screen&q=' + slug)
      .then((response) => response.json());
    expect(films.items).toHaveLength(0);

    // The book page lists the community and the thread.
    await page.goto('/books/' + bookId);
    await expect(page.locator('.media-communities', { hasText: 'c/' + slug })).toBeVisible();
    await expect(
      page.locator('.forum-discussions', { hasText: 'Wie weit seid ihr?' }),
    ).toBeVisible();
  } finally {
    await page.request.delete('/api/community/channels/' + slug, {
      headers: reader.headers,
      data: { confirm: slug },
    });
    await reader.context.close();
  }
});
