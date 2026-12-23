import { test, expect } from './fixtures';
import { localOnly, member, removeSubjects } from './book-accounts';
import {
  traktSettingsInput,
  type TraktConnectionInfo,
  type TraktRunInfo,
} from '../../packages/contracts/src/sync';

test.beforeAll(localOnly);
test.afterAll(async ({ request }) => removeSubjects(request));

/**
 * Trakt sync card with a simulated connected account (no live Trakt account, no personal data
 * leaves the machine): rules, interval, preview, run, and the single "connected" message.
 */
test('Trakt sync: directions, interval, preview and run in the card', async ({
  browser,
  request,
}) => {
  test.setTimeout(120000);
  const user = await member(browser, request);
  user.page.setDefaultTimeout(10000);
  try {
    let settings = traktSettingsInput.parse({
      mode: 'IMPORT',
      schedule: 'MANUAL',
      syncHistory: true,
      syncRatings: true,
      syncWatchlist: true,
      syncFavorites: true,
    });
    const runId = '22222222-2222-4222-8222-222222222222';
    const taskId = '33333333-3333-4333-8333-333333333333';
    await user.page.route(/\/api\/me\/trakt\/conflicts\?/, (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: taskId,
              title: 'Testfilm mit zwei Bewertungen',
              type: 'MOVIE',
              fields: [
                { field: 'rating', local: 60, remote: 90, sources: ['TALESHELF', 'REMOTE'] },
              ],
            },
          ],
          next: null,
        },
      }),
    );
    let run: TraktRunInfo | null = null;
    let lastSyncAt: string | null = null;
    const puts: unknown[] = [];
    await user.page.route(/\/api\/me\/trakt(?:\/(preview|sync|cancel))?$/, async (route) => {
      const path = new URL(route.request().url()).pathname;
      const method = route.request().method();
      if (method === 'PUT') {
        puts.push(route.request().postDataJSON());
        settings = traktSettingsInput.parse(route.request().postDataJSON());
      }
      if (path.endsWith('/preview'))
        run = {
          id: runId,
          status: 'PREVIEW',
          automatic: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          total: 3,
          processed: 0,
          failed: 0,
          error: null,
          transferId: null,
          summary: {
            imported: 4,
            updated: 1,
            pushed: 0,
            skipped: 0,
            conflicts: 1,
            removals: 0,
            unchanged: 12,
            historyIn: 37,
            historyOut: 0,
            historyInexact: 0,
            extras: {
              episodeRatingsIn: 0,
              episodeRatingsOut: 0,
              episodeRatingsRemoved: 0,
              episodeRatingConflicts: 0,
              episodeRatingsSkipped: 2,
              listsPaired: 1,
              listsCreatedHere: 1,
              listsCreatedThere: 0,
              listItemsIn: 5,
              listItemsOut: 0,
              listItemsRemoved: 0,
              listConflicts: 0,
              listItemsSkipped: 0,
            },
          },
          samples: [
            {
              title: 'Testfilm mit zwei Bewertungen',
              type: 'MOVIE',
              status: 'CONFLICT',
              fields: [],
              conflicts: ['rating'],
              local: { rating: 60, favorite: false, watchlist: false },
              remote: { rating: 90, favorite: false, watchlist: false },
              nextLocal: { rating: 60, favorite: false, watchlist: false },
              nextRemote: { rating: 90, favorite: false, watchlist: false },
              reason: null,
            },
          ],
        };
      if (path.endsWith('/sync')) {
        expect(route.request().postDataJSON()).toEqual({
          runId,
          resolutions: [{ taskId, fields: { rating: 'REMOTE' } }],
        });
        run = { ...run!, status: 'COMPLETED', processed: 3, transferId: runId };
        lastSyncAt = new Date().toISOString();
      }
      const body: TraktConnectionInfo = {
        available: true,
        connected: true,
        username: 'test-viewer',
        lastImportAt: null,
        lastTransferId: null,
        settings,
        syncing: false,
        needsReauth: false,
        lastSyncAt,
        lastSyncStatus: lastSyncAt ? 'PARTIAL' : null,
        lastSyncSummary: null,
        lastError: null,
        nextSyncAt: null,
        run,
      };
      return route.fulfill({ json: body });
    });
    // Back from Trakt: a short message only; the card says "Connected" itself.
    await user.page.goto('/settings?section=connections&trakt=connected');
    const card = user.page.locator('section[aria-labelledby="trakt-title"]');
    await expect(user.page.getByText('Trakt-Konto verbunden.')).toBeVisible();
    await expect(user.page).not.toHaveURL(/trakt=connected/);
    await expect(card.locator('.notice')).toHaveCount(0);
    await expect(card.locator('.hc-status')).toHaveText('Verbunden');
    await expect(card.getByRole('link', { name: '@test-viewer' })).toHaveAttribute(
      'href',
      'https://trakt.tv/users/test-viewer',
    );
    await expect(card).toContainText('Noch nicht abgeglichen');

    // Rules: per-kind direction, conflict rule, automatic every 12 hours.
    await expect(card.getByRole('switch', { name: 'Verlauf (Sichtungen)' })).toBeChecked();
    await card.getByRole('button', { name: 'Richtung für Bewertungen', exact: true }).click();
    await user.page
      .getByRole('menuitemradio', { name: 'In beide Richtungen', exact: true })
      .click();
    await expect(card.getByRole('button', { name: 'Vorschau erstellen' })).toBeDisabled();
    await card.getByRole('switch', { name: 'Favoriten', exact: true }).click();
    // Own lists and episode ratings are data kinds of their own, no extra approval at Trakt.
    await card.getByRole('switch', { name: 'Eigene Listen', exact: true }).click();
    await card.getByRole('button', { name: 'Richtung für Eigene Listen', exact: true }).click();
    await user.page.getByRole('menuitemradio', { name: 'Trakt → Taleshelf', exact: true }).click();
    await expect(card.getByRole('button', { name: 'Listen bei TMDB freigeben' })).toHaveCount(0);
    await card.getByText('Automatisch', { exact: true }).click();
    await expect(card.getByRole('radio', { name: /^Automatisch/ })).toBeChecked();
    await card.getByRole('button', { name: 'Abstand', exact: true }).click();
    await user.page.getByRole('menuitemradio', { name: 'Alle 12 Stunden', exact: true }).click();
    const saveBar = user.page.locator('.save-bar');
    await saveBar.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(saveBar).toHaveCount(0);
    expect(puts.at(-1)).toMatchObject({
      ratingsDirection: 'TWO_WAY',
      syncFavorites: false,
      syncLists: true,
      listsDirection: 'IMPORT',
      syncEpisodeRatings: false,
      schedule: 'AUTO',
      intervalHours: 12,
    });

    // Preview in the card, then run it.
    await card.getByRole('button', { name: 'Vorschau erstellen' }).click();
    await expect(card.getByText('Bereit zur Prüfung')).toBeVisible();
    await expect(card.locator('.tmdb-summary').first()).toContainText('Sichtungen von Trakt');
    await expect(card.locator('.tmdb-summary').first()).toContainText('37');
    const extras = card.locator('dl[aria-label="Listen und Folgenbewertungen"]');
    await expect(extras).toContainText('Listeneinträge übernommen');
    await expect(extras).toContainText('Listen in Taleshelf angelegt');
    await expect(extras).toContainText('Folgenbewertungen ohne gesehene Folge');
    await expect(extras).not.toContainText('Folgenbewertungen gesendet');
    await card.getByText('Beispiele und Konflikte').click();
    await expect(card).toContainText('Konflikt: bleibt auf beiden Seiten unverändert');
    await card.getByRole('button', { name: 'Testfilm mit zwei Bewertungen · Bewertungen' }).click();
    await user.page.getByRole('menuitemradio', { name: 'Stand von Trakt übernehmen' }).click();
    await user.page.screenshot({ path: 'test-results/trakt-sync-preview.png', fullPage: true });
    await card.getByRole('button', { name: 'Abgleich ausführen' }).click();
    await expect(card.getByText('Abgeschlossen')).toBeVisible();
    await expect(
      card.getByRole('link', { name: /Übernommene Sichtungen unter „Daten“/ }),
    ).toBeVisible();
    await expect(card).toContainText('mit offenen Punkten');

    await user.page.setViewportSize({ width: 390, height: 844 });
    expect(
      await user.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await user.page.screenshot({ path: 'test-results/trakt-sync-mobile.png', fullPage: true });
  } finally {
    await user.context.close();
  }
});
