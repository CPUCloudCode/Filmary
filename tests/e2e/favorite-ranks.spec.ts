import { test, expect, publishFixtureProfile } from './fixtures';
import { localOnly, member, removeSubjects } from './book-accounts';

test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

test(
  'favourites show places on request and the profile layout is saved',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(120000);
    const reader = await member(browser, request);
    const { page, headers } = reader;
    try {
      const catalog = await page.request
        .get('/api/catalog?type=MOVIE&list=popular')
        .then((response) => response.json());
      test.skip(!catalog.configured || catalog.items.length < 12, 'TMDB is not configured');
      await publishFixtureProfile(reader);
      for (const movie of catalog.items.slice(0, 12))
        expect(
          (
            await page.request.put('/api/library/' + movie.id, {
              headers,
              data: { status: 'COMPLETED', favorite: true },
            })
          ).ok(),
        ).toBe(true);

      await page.goto('/u/' + reader.username + '/favorites');
      const toggle = page.getByRole('switch', { name: 'Platzierungen zeigen' });
      await expect(toggle).not.toBeChecked();
      await expect(page.locator('.card-rank')).toHaveCount(0);
      await toggle.check();
      const ranks = page.locator('.fav-ranked .media-grid .card-rank');
      await expect(ranks).toHaveCount(12);
      await expect(ranks.first()).toHaveText('#1');
      await expect(ranks.nth(11)).toHaveText('#12');
      // Stored with the profile, so it survives a reload (and shows for visitors).
      await expect
        .poll(() =>
          page.request
            .get('/api/auth/session')
            .then((response) => response.json())
            .then((session) => session.user.favoritesLayout.ranked),
        )
        .toBe(true);
      await page.reload();
      await expect(page.getByRole('switch', { name: 'Platzierungen zeigen' })).toBeChecked();
      const visitor = await browser.newContext({ locale: 'de-DE' });
      try {
        const visitorPage = await visitor.newPage();
        await visitorPage.goto(page.url());
        const visitorRanks = visitorPage.locator('.fav-ranked .media-grid .card-rank');
        await expect(visitorRanks).toHaveCount(12);
        await expect(visitorRanks.first()).toHaveText('#1');
        await expect(visitorRanks.nth(11)).toHaveText('#12');
        await expect(visitorPage.getByRole('switch', { name: 'Platzierungen zeigen' })).toHaveCount(
          0,
        );
        await expect(visitorPage.locator('.profile-identity-meta .private-tag')).toHaveText(
          'Öffentlich',
        );
        await expect(visitorPage.locator('.profile-tabs a').nth(1)).toHaveText('Shelf');
        await expect(visitorPage.locator('.profile-tabs a').nth(2)).toHaveText('Filme & Serien');
        await expect(visitorPage.locator('.profile-tabs a').nth(3)).toHaveText('Bücher');
      } finally {
        await visitor.close();
      }
      // Arranging hides the places; the drag handles carry the position instead.
      await page.getByRole('button', { name: 'Favoriten bearbeiten' }).click();
      await expect(page.locator('.card-rank')).toHaveCount(0);
      // Edit mode also removes favourites once saved; the library entry stays.
      const first = catalog.items[0] as { id: string; title: string };
      await page
        .getByRole('button', { name: first.title + ' aus den Favoriten entfernen', exact: true })
        .click();
      await expect(page.locator('.sort-item')).toHaveCount(11);
      const stored = await page.request.get('/api/library/' + first.id).then((r) => r.json());
      expect(stored.favorite).toBe(true);
      await page.getByRole('button', { name: 'Speichern' }).click();
      await expect(page.getByRole('button', { name: 'Favoriten bearbeiten' })).toBeVisible();
      const entry = await page.request.get('/api/library/' + first.id).then((r) => r.json());
      expect(entry).toMatchObject({ status: 'COMPLETED', favorite: false });
      // Phones: the arrange button shrinks to its icon and sits beside the switch.
      await page.setViewportSize({ width: 393, height: 852 });
      const arrange = page.getByRole('button', { name: 'Favoriten bearbeiten' });
      const switchBox = (await page.locator('.fav-rank-toggle').boundingBox())!;
      const arrangeBox = (await arrange.boundingBox())!;
      expect(arrangeBox.x).toBeGreaterThanOrEqual(switchBox.x + switchBox.width);
      expect(arrangeBox.x + arrangeBox.width).toBeLessThanOrEqual(393);
      await page
        .locator('.fav-toolbar')
        .screenshot({ path: 'test-results/fav-toolbar-mobile.png' });
      await page.setViewportSize({ width: 1280, height: 720 });

      // The overview layout from the settings keeps the ranking switch.
      const saved = await page.request.patch('/api/me/preferences', {
        headers,
        data: {
          favoritesLayout: {
            blocks: [
              { id: 'books', visible: true },
              { id: 'movies', visible: false },
            ],
            ranked: true,
          },
        },
      });
      expect(saved.ok()).toBe(true);
      const layout = (await saved.json()).favoritesLayout;
      expect(layout.ranked).toBe(true);
      expect(layout.blocks.slice(0, 2)).toEqual([
        { id: 'books', visible: true },
        { id: 'movies', visible: false },
      ]);
    } finally {
      await page.request.post('/api/me/account/delete', {
        headers: reader.headers,
        data: { confirm: reader.username },
      });
    }
  },
);
