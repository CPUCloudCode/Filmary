import { publishFixtureProfile, test, expect } from './fixtures';
import { randomBytes } from 'node:crypto';
import { localOnly, member, removeSubjects } from './book-accounts';

test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

test(
  'profile statistics: own layout, book statistics, comparisons and privacy',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const reader = await member(browser, request);
    const visitor = await member(browser, request);
    const moderator = await member(browser, request, 'admin');
    await publishFixtureProfile(reader);
    const stamp = randomBytes(3).toString('hex');
    try {
      const { page, headers, username } = reader;
      // Films with scores (real TMDB titles).
      for (const [tmdb, rating] of [
        [13, 90],
        [550, 70],
      ] as const) {
        const id = (
          await page.request.get('/api/catalog/resolve/MOVIE/' + tmdb).then((r) => r.json())
        ).id as string;
        expect(
          (
            await page.request.put('/api/library/' + id, {
              headers,
              data: { status: 'COMPLETED', rating, visibility: 'PUBLIC' },
            })
          ).ok(),
        ).toBe(true);
      }
      // One public and one private finished book.
      const books: string[] = [];
      for (const [title, pages] of [
        ['E2E Statistikbuch A ' + stamp, 320],
        ['E2E Statistikbuch B ' + stamp, 180],
      ] as const) {
        const proposal = await page.request
          .post('/api/books/contributions', {
            headers,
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
              reason: 'E2E-Fixture für die Statistik',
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
        expect(
          (
            await page.request.put('/api/books/' + approved.bookId + '/library', {
              headers,
              data: {
                revision: null,
                status: 'COMPLETED',
                totalPages: pages,
                rating: pages > 200 ? 80 : 60,
                completedAt: new Date().toISOString().slice(0, 10),
                visibility: pages > 200 ? 'PUBLIC' : 'PRIVATE',
              },
            })
          ).ok(),
        ).toBe(true);
      }

      // Book statistics follow the audience: the visitor never counts the private book.
      const own = await page.request
        .get('/api/users/' + username + '/book-stats')
        .then((r) => r.json());
      expect(own).toMatchObject({ total: 2, completed: 2, pages: 500, rated: 2, thisYear: 2 });
      expect(own.yearly[0]).toMatchObject({ books: 2, pages: 500 });
      expect(own.authors[0]).toMatchObject({ name: 'Erika Testerin', count: 2 });
      expect(own.longest).toMatchObject({ pages: 320 });
      const seen = await visitor.page.request
        .get('/api/users/' + username + '/book-stats')
        .then((r) => r.json());
      expect(seen).toMatchObject({ total: 1, completed: 1, pages: 320 });
      expect(seen.yearly[0]).toMatchObject({ books: 1, pages: 320 });
      // Comparisons: one row per figure with a value, never other people's values.
      const ranking = await page.request
        .get('/api/users/' + username + '/ranking')
        .then((r) => r.json());
      const metrics = ranking.ranks.map((item: { metric: string }) => item.metric);
      expect(metrics).toEqual(expect.arrayContaining(['rated', 'books']));
      for (const item of ranking.ranks)
        expect(item.below === null || (item.below >= 0 && item.below <= 99)).toBe(true);
      expect(Object.keys(ranking)).toEqual(['ranks', 'updatedAt']);
      // Films compare against TMDB and come with their reach.
      const stats = await page.request
        .get('/api/users/' + username + '/stats')
        .then((r) => r.json());
      expect(stats.communityDetail.compared).toBe(2);
      expect(stats.reach.blockbuster).toBe(2);

      // The own statistics: films, series and books summarised, then the board.
      await page.setViewportSize({ width: 1360, height: 1000 });
      await page.goto('/u/' + username + '/stats');
      await expect(page.locator('.summary-strip .summary-seg')).toHaveCount(3);
      await expect(page.locator('.kpi-grid').first()).toBeVisible();
      await expect(page.locator('#ranking-title')).toBeVisible();
      await expect(page.locator('#community-title')).toBeVisible();
      await page.getByLabel('Name des Bereichs').fill('Meine Monatsstatistik');
      await page.getByRole('button', { name: 'Linke Seite' }).click();
      await page.getByRole('menuitemradio').nth(1).click();
      await page.getByRole('button', { name: 'Rechte Seite' }).click();
      await page.getByRole('menuitemradio').nth(2).click();
      await page.getByRole('button', { name: 'Bereich anlegen' }).click();
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Meine Monatsstatistik' })).toBeVisible();
      await page.screenshot({ path: 'test-results/profile-stats.png', fullPage: true });

      const availability = await page.request
        .get('/api/year-review/availability')
        .then((r) => r.json());
      if (availability.open) {
        // The film marks above have no dates, so this is a reading-only story.
        await page.goto('/year?story=1');
        const story = page.getByRole('dialog', { name: /Jahr .* als Geschichte/ });
        await expect(story).toBeVisible();
        await story.getByRole('button', { name: 'Pausieren' }).click();
        await story.getByRole('button', { name: 'Nächster Teil' }).click();
        await expect(story.getByRole('heading', { name: '2 Bücher' })).toBeVisible();
        await expect(story.getByText('500 Seiten')).toBeVisible();
        await page.goto('/u/' + username + '/stats');
      }

      // Customise: hide the activity, show the scores wide, recolour films, books on the overview.
      await page.getByRole('button', { name: 'Anpassen' }).click();
      const dialog = page.getByRole('dialog', { name: 'Statistik anpassen' });
      await dialog.getByRole('switch', { name: 'Aktivität anzeigen' }).click();
      await dialog.getByRole('button', { name: 'Deine Wertungen über die ganze Breite' }).click();
      await dialog
        .getByRole('radiogroup', { name: 'Filme' })
        .getByRole('radio', { name: 'Grün' })
        .click();
      await dialog.locator('.type-chip.seg-book').click();
      // The page previews the draft behind the dialog.
      await expect(page.locator('#activity-title')).toHaveCount(0);
      await dialog.screenshot({ path: 'test-results/profile-stats-editor.png' });
      await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
      await expect(dialog).toBeHidden();
      const profile = await page.request.get('/api/users/' + username).then((r) => r.json());
      expect(profile.statsLayout.overview).toEqual(['TV', 'MOVIE', 'BOOK']);
      expect(profile.statsLayout.colors.MOVIE).toBe('green');
      expect(
        profile.statsLayout.widgets.find((item: { id: string }) => item.id === 'activity'),
      ).toMatchObject({ visible: false });
      expect(
        profile.statsLayout.widgets.find((item: { id: string }) => item.id === 'scores'),
      ).toMatchObject({ wide: true });

      // Others see the owner's layout: no activity panel, three summaries on the overview.
      await visitor.page.setViewportSize({ width: 1360, height: 1000 });
      await visitor.page.goto('/u/' + username + '/stats');
      await expect(visitor.page.locator('#scores-title')).toBeVisible();
      await expect(visitor.page.locator('#activity-title')).toHaveCount(0);
      await expect(visitor.page.getByRole('button', { name: 'Anpassen' })).toHaveCount(0);
      await expect(
        visitor.page.getByRole('heading', { name: 'Eigene Statistikbereiche' }),
      ).toHaveCount(0);
      await expect(visitor.page.locator('#criteria-title')).toHaveCount(0);
      await visitor.page.goto('/u/' + username);
      await expect(visitor.page.locator('.summary-strip .summary-seg')).toHaveCount(3);
      await visitor.page
        .locator('.summary-strip')
        .screenshot({ path: 'test-results/profile-overview-summary.png' });

      // Books can be switched off entirely in the settings.
      await page.goto('/settings?section=appearance');
      const section = page.locator('section', { has: page.locator('#stats-layout-title') });
      await section.getByRole('switch', { name: /Bücher in der Statistik/ }).click();
      await page.locator('.save-bar').getByRole('button', { name: 'Speichern' }).click();
      await expect
        .poll(async () =>
          page.request
            .get('/api/users/' + username)
            .then((r) => r.json())
            .then((value) => value.statsLayout.books),
        )
        .toBe(false);
      await page.goto('/u/' + username + '/stats');
      await expect(page.locator('.summary-strip .summary-seg')).toHaveCount(2);
      await expect(
        page.locator('.stats-toolbar').getByRole('link', { name: 'Bücher', exact: true }),
      ).toHaveCount(0);
    } finally {
      for (const account of [reader, visitor, moderator])
        await account.page.request.post('/api/me/account/delete', {
          headers: account.headers,
          data: { confirm: account.username },
        });
      await Promise.all([
        reader.context.close(),
        visitor.context.close(),
        moderator.context.close(),
      ]);
    }
  },
);
