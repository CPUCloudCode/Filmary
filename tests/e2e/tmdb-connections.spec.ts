import { test, expect } from './fixtures';
import { localOnly, member, removeSubjects } from './book-accounts';
import { tmdbSettingsInput, type TmdbRunInfo } from '../../packages/contracts/src/tmdb';
const tmdbRoutes = /\/api\/tmdb(?:\/[^?]*)?(?:\?.*)?$/;

test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

test('TMDB settings, CSRF protection, failed callback and design attribution', async ({
  browser,
  request,
}) => {
  test.setTimeout(120000);
  expect((await request.get('/api/tmdb')).status()).toBe(401);
  const user = await member(browser, request);
  user.page.setDefaultTimeout(10000);
  try {
    const data = await user.page.request.get('/api/tmdb');
    expect(data.ok()).toBe(true);
    const info = await data.json();
    expect(info.connected).toBe(false);
    expect(Object.keys(info)).not.toContain('sessionToken');
    expect((await user.page.request.post('/api/tmdb/connect')).status()).toBe(403);
    await user.page.goto('/settings?section=connections');
    const section = user.page.getByRole('region', { name: 'TMDB', exact: true });
    await expect(section.getByRole('heading', { name: 'TMDB', exact: true })).toBeVisible();
    if (info.available) {
      await expect(section.getByRole('button', { name: 'Mit TMDB verbinden' })).toBeVisible();
      const start = await user.page.request.post('/api/tmdb/connect', { headers: user.headers });
      expect(start.ok()).toBe(true);
      const url = new URL((await start.json()).url);
      expect(url.origin).toBe('https://www.themoviedb.org');
      expect(url.pathname.startsWith('/authenticate/')).toBe(true);
      const callback = new URL(url.searchParams.get('redirect_to')!);
      expect(callback.pathname).toBe('/api/tmdb/callback');
      expect(callback.searchParams.get('state')?.length).toBe(43);
    } else
      await expect(
        section.getByText('Die TMDB-Verbindung ist auf diesem Server nicht eingerichtet.'),
      ).toBeVisible();
    // TMDB v4 list approval: CSRF, connection required, session-bound callback.
    expect((await user.page.request.post('/api/tmdb/lists/connect')).status()).toBe(403);
    expect(
      (await user.page.request.post('/api/tmdb/lists/connect', { headers: user.headers })).status(),
    ).toBe(info.available ? 404 : 503);
    expect(
      (await user.page.request.delete('/api/tmdb/lists', { headers: user.headers })).status(),
    ).toBe(404);
    expect(info.listAccess).toBe(false);
    await user.page.goto('/api/tmdb/lists/callback?state=invalid');
    await expect(user.page).toHaveURL(/section=connections&tmdbLists=expired$/);
    await expect(
      section.getByRole('status').filter({ hasText: 'Die Freigabe-Anfrage ist abgelaufen' }),
    ).toBeVisible();
    await user.page.goto(
      '/api/tmdb/callback?state=invalid&approved=true&request_token=substituted',
    );
    await expect(user.page).toHaveURL(/section=connections&tmdb=expired$/);
    await expect(
      section.getByRole('status').filter({ hasText: 'Die Verbindungsanfrage ist abgelaufen' }),
    ).toBeVisible();
    const credit = user.page.locator('.footer-design');
    await expect(credit).toHaveText('Designed von Yoolink');
    await expect(credit.getByRole('link', { name: 'Yoolink' })).toHaveAttribute(
      'href',
      'https://yoolink.de',
    );
    await user.page.screenshot({ path: 'test-results/tmdb-settings-desktop.png', fullPage: true });
    await user.page.setViewportSize({ width: 390, height: 844 });
    await expect(section.getByRole('heading', { name: 'TMDB', exact: true })).toBeVisible();
    expect(
      await user.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await user.page.screenshot({ path: 'test-results/tmdb-settings-mobile.png', fullPage: true });
    // Exercise connected controls without creating a live TMDB account or transmitting personal data.
    let settings = tmdbSettingsInput.parse({
      mode: 'TWO_WAY',
      schedule: 'MANUAL',
      syncRatings: true,
      syncFavorites: true,
      syncWatchlist: true,
    });
    let run: TmdbRunInfo | null = null;
    let syncRequests = 0;
    let listAccess = false;
    const runId = '11111111-1111-4111-8111-111111111111';
    const taskId = '22222222-2222-4222-8222-222222222222';
    await user.page.route(tmdbRoutes, async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/conflicts'))
        return route.fulfill({
          json: {
            items: [
              {
                id: taskId,
                title: 'Testfilm mit unterschiedlichen Bewertungen',
                type: 'MOVIE',
                fields: [{ field: 'rating', local: 80, remote: 90, sources: ['TALESHELF'] }],
              },
            ],
            next: null,
          },
        });
      if (path.endsWith('/lists/connect')) {
        listAccess = true;
        return route.fulfill({
          json: { url: '/settings?section=connections&tmdbLists=connected' },
        });
      }
      if (route.request().method() === 'DELETE' && path.endsWith('/lists')) {
        listAccess = false;
        settings = { ...settings, syncLists: false };
      }
      if (route.request().method() === 'PUT' && path.endsWith('/badge')) {
        settings = { ...settings, showBadge: route.request().postDataJSON().showBadge };
      } else if (route.request().method() === 'PUT') {
        settings = tmdbSettingsInput.parse(route.request().postDataJSON());
        run = null;
      }
      if (path.endsWith('/preview'))
        run = {
          id: runId,
          status: 'PREVIEW',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          total: 957,
          processed: 2,
          failed: 0,
          error: null,
          summary: {
            imported: 20,
            updated: 10,
            pushed: 900,
            conflicts: 2,
            reviews: 1,
            removals: 0,
            skipped: 0,
            unchanged: 57,
            byType: {
              MOVIE: { imported: 15, updated: 10, pushed: 640 },
              TV: { imported: 5, updated: 0, pushed: 260 },
            },
            extras: {
              episodeRatingsIn: 3,
              episodeRatingsOut: 12,
              episodeRatingsRemoved: 0,
              episodeRatingConflicts: 1,
              episodeRatingsSkipped: 0,
              listsPaired: 2,
              listsCreatedHere: 0,
              listsCreatedThere: 1,
              listItemsIn: 0,
              listItemsOut: 7,
              listItemsRemoved: 0,
              listConflicts: 0,
              listItemsSkipped: 0,
            },
          },
          samples: [
            {
              title: 'Testfilm mit unterschiedlichen Bewertungen',
              type: 'MOVIE',
              status: 'CONFLICT',
              fields: [],
              conflicts: ['rating'],
              local: { rating: 80, favorite: false, watchlist: false },
              remote: { rating: 90, favorite: false, watchlist: false },
              nextLocal: { rating: 80, favorite: false, watchlist: false },
              nextRemote: { rating: 90, favorite: false, watchlist: false },
              reason: null,
            },
          ],
        };
      if (path.endsWith('/sync')) {
        expect(route.request().postDataJSON()).toEqual({
          runId,
          resolutions: [{ taskId, fields: { rating: 'TALESHELF' } }],
        });
        syncRequests++;
        run = { ...run!, status: 'RUNNING' };
      }
      if (path.endsWith('/cancel')) run = { ...run!, status: 'CANCELLED' };
      return route.fulfill({
        json: {
          ...info,
          available: true,
          connected: true,
          username: 'test-reader',
          needsReauth: false,
          listAccess,
          settings,
          run,
          syncing: run?.status === 'RUNNING',
        },
      });
    });
    await user.page.goto('/settings?section=connections');
    // Connected cards start collapsed; the choice is remembered on this device.
    const toggle = section.getByRole('button', { name: 'TMDB ausklappen', exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(section.getByRole('button', { name: 'Vorschau erstellen' })).toBeHidden();
    await user.page.screenshot({ path: 'test-results/connections-collapsed.png', fullPage: true });
    await toggle.click();
    await expect(
      section.getByRole('button', { name: 'TMDB einklappen', exact: true }),
    ).toHaveAttribute('aria-expanded', 'true');
    await user.page.reload();
    await expect(section.getByRole('button', { name: 'Vorschau erstellen' })).toBeVisible();
    await expect(section.getByRole('switch', { name: 'Bewertungen', exact: true })).toBeChecked();
    await section.getByRole('switch', { name: 'Bewertungen', exact: true }).click();
    await expect(section.getByRole('button', { name: 'Vorschau erstellen' })).toBeDisabled();
    await expect(section.getByRole('button', { name: 'Speichern', exact: true })).toBeEnabled();
    await section.getByRole('switch', { name: 'Bewertungen', exact: true }).click();
    await section
      .getByRole('switch', { name: 'TMDB-Abzeichen auf meinem Profil anzeigen', exact: true })
      .click();
    await section.getByRole('button', { name: 'Richtung für Bewertungen', exact: true }).click();
    await user.page.getByRole('menuitemradio', { name: 'Taleshelf → TMDB', exact: true }).click();
    await section.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(section.getByRole('button', { name: 'Speichern', exact: true })).toBeDisabled();
    expect(settings.ratingsDirection).toBe('EXPORT');
    expect(settings.showBadge).toBe(true);
    await expect(section.locator('.service-badge.is-tmdb')).toBeVisible();
    await section
      .getByRole('switch', { name: 'Eigene öffentliche TMDB-Rezensionen importieren', exact: true })
      .click();
    await expect(
      section.getByRole('button', { name: 'Sprache der TMDB-Rezensionen', exact: true }),
    ).toBeVisible();
    await expect(
      section.getByRole('switch', {
        name: 'Unveränderte importierte Entwürfe aktualisieren',
        exact: true,
      }),
    ).toBeVisible();
    await section.getByRole('button', { name: 'Speichern', exact: true }).click();
    // Episode ratings and own lists are data kinds of their own; lists need the v4 approval.
    await section.getByRole('switch', { name: 'Folgenbewertungen', exact: true }).click();
    await expect(
      section.getByRole('button', { name: 'Richtung für Folgenbewertungen', exact: true }),
    ).toBeVisible();
    await expect(section.getByRole('button', { name: 'Listen bei TMDB freigeben' })).toHaveCount(0);
    await section.getByRole('switch', { name: 'Eigene Listen', exact: true }).click();
    await expect(section.getByText(/zusätzliche Freigabe/)).toBeVisible();
    await section.getByRole('button', { name: 'Listen bei TMDB freigeben' }).click();
    // Pending changes are saved before leaving for TMDB; the mocked approval returns at once.
    await expect(user.page.getByText('Listen bei TMDB freigegeben')).toBeVisible();
    expect(settings).toMatchObject({ syncEpisodeRatings: true, syncLists: true });
    await expect(section.getByText('Listen-Freigabe aktiv', { exact: true })).toBeVisible();
    await section.getByRole('button', { name: 'Freigabe widerrufen' }).click();
    await user.page
      .getByRole('dialog')
      .getByRole('button', { name: 'Freigabe widerrufen' })
      .click();
    await expect(user.page.getByText('Listen-Freigabe widerrufen', { exact: true })).toBeVisible();
    await expect(
      section.getByRole('switch', { name: 'Eigene Listen', exact: true }),
    ).not.toBeChecked();
    expect(listAccess).toBe(false);
    await expect(section.getByRole('button', { name: 'Vorschau erstellen' })).toBeEnabled();
    await section.getByRole('button', { name: 'Vorschau erstellen' }).click();
    await expect(section.getByRole('button', { name: 'Vorschau anwenden' })).toBeVisible();
    expect(syncRequests).toBe(0);
    const pushed = section.locator('.tmdb-summary > div').filter({ hasText: 'Zu TMDB' });
    await expect(pushed).toContainText('900');
    await expect(pushed.locator('.tmdb-split')).toHaveText('Filme 640 · Serien 260');
    await expect(section.locator('.tmdb-summary')).not.toContainText('Hardcover');
    await expect(
      section.getByText(/^57 Titel ohne Änderung\. Unverändert bleiben Titel.*Gesehen-Status/),
    ).toBeVisible();
    const extras = section.locator('dl[aria-label="Listen und Folgenbewertungen"]');
    await expect(extras).toContainText('12');
    await expect(extras).toContainText('Listen bei TMDB angelegt');
    await expect(extras).not.toContainText('Listeneinträge übernommen');
    await expect(section.getByText(/^Abweichungen bleiben unverändert/)).toBeVisible();
    await section.locator('.tmdb-run').screenshot({ path: 'test-results/tmdb-preview-split.png' });
    await section
      .getByRole('switch', { name: 'TMDB-Abzeichen auf meinem Profil anzeigen', exact: true })
      .click();
    await expect(section.getByRole('button', { name: 'Vorschau anwenden' })).toBeEnabled();
    await expect(section.locator('.service-badge.is-tmdb')).toHaveCount(0);
    await section
      .getByRole('switch', { name: 'TMDB-Abzeichen auf meinem Profil anzeigen', exact: true })
      .click();
    await expect(section.locator('.service-badge.is-tmdb')).toBeVisible();
    await expect(section.getByRole('button', { name: 'Vorschau anwenden' })).toBeEnabled();
    await section.getByText('Beispiele und Konflikte', { exact: true }).click();
    await expect(
      section.getByText('Testfilm mit unterschiedlichen Bewertungen', { exact: true }),
    ).toBeVisible();
    expect(
      await user.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await user.page.evaluate(() => window.scrollTo(0, 0));
    await user.page.screenshot({ path: 'test-results/tmdb-connected-mobile.png', fullPage: true });
    await section
      .getByRole('button', { name: 'Testfilm mit unterschiedlichen Bewertungen · Bewertungen' })
      .click();
    await user.page.getByRole('menuitemradio', { name: 'Stand von Taleshelf übernehmen' }).click();
    await section.getByRole('button', { name: 'Vorschau anwenden' }).click();
    await expect(
      section
        .getByRole('region', { name: 'Deine Abgleich-Vorschau' })
        .getByText('Abgleich läuft', { exact: true }),
    ).toBeVisible();
    expect(syncRequests).toBe(1);
    await expect(section.getByRole('switch', { name: 'Bewertungen', exact: true })).toBeDisabled();
    await section.getByRole('button', { name: 'Abgleich beenden' }).click();
    // A stopped sync leaves the card; the settings are usable again.
    await expect(section.locator('.tmdb-run')).toHaveCount(0);
    await expect(section.getByRole('switch', { name: 'Bewertungen', exact: true })).toBeEnabled();
    await user.page.setViewportSize({ width: 1440, height: 1000 });
    await user.page.evaluate(() => window.scrollTo(0, 0));
    await user.page.screenshot({ path: 'test-results/tmdb-connected-desktop.png', fullPage: true });
  } finally {
    await user.page.unroute(tmdbRoutes);
    expect(
      (
        await user.page.request.post('/api/me/account/delete', {
          headers: user.headers,
          data: { confirm: user.username },
        })
      ).ok(),
    ).toBe(true);
    await user.context.close();
  }
});
