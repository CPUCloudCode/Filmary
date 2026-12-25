import { expect, test } from './fixtures';
import { localOnly, member, removeSubjects } from './book-accounts';

test.beforeAll(localOnly);
test.afterAll(({ request }) => removeSubjects(request));

test(
  'a proposed viewing route is reviewed, revised, published, updated and taken down',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(420000);
    const author = await member(browser, request);
    const moderator = await member(browser, request, true);
    const second = await member(browser, request, true);
    const admin = await member(browser, request, 'admin');
    const title = 'Route ' + author.username;
    try {
      const api = author.page.request;
      const { headers } = author;
      const id = async (type: string, tmdb: number) =>
        (await api.get('/api/catalog/resolve/' + type + '/' + tmdb).then((r) => r.json()))
          .id as string;
      const [film, sequel, show] = [
        await id('MOVIE', 603),
        await id('MOVIE', 604),
        await id('TV', 1396),
      ];
      const base = { title, steps: [{ kind: 'movie', mediaId: film }] };
      const post = (data: unknown, withHeaders = headers) =>
        api.post('/api/viewing-routes', { headers: withHeaders, data });

      // Guests read, only members write, and the server checks every step.
      expect((await request.get('/api/viewing-routes')).status()).toBe(200);
      expect((await request.get('/api/viewing-routes/mine')).status()).toBe(401);
      expect((await api.get('/api/viewing-routes/queue')).status()).toBe(403);
      expect((await api.post('/api/viewing-routes', { data: base })).status()).toBe(403);
      expect((await post(base)).status()).toBe(400);
      const step = (data: object) => post({ ...base, steps: [...base.steps, data] });
      expect((await step({ kind: 'movie', mediaId: show })).status()).toBe(400);
      expect((await step({ kind: 'season', mediaId: show, season: 99 })).status()).toBe(400);
      expect(
        (await step({ kind: 'episode', mediaId: show, season: 1, episode: 99 })).status(),
      ).toBe(400);

      // The editor: search, add a film and a series, single out an episode, reorder.
      const page = author.page;
      await page.goto('/routes');
      await expect(page.locator('.route-card', { hasText: 'Andor' })).toBeVisible();
      await page.getByRole('link', { name: 'Route vorschlagen' }).first().click();
      await page.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
      await expect(page.locator('.route-editor .form-error')).toContainText('Namen');
      await page.getByLabel('Name der Route').fill(title);
      const search = page.getByRole('combobox');
      await search.fill('Breaking Bad');
      await page
        .getByRole('option', { name: /^Breaking Bad/ })
        .first()
        .click();
      const steps = page.locator('.route-edit-step');
      await expect(steps).toHaveCount(1);
      await page.getByRole('button', { name: 'Staffel 2 anfügen' }).click();
      await expect(steps).toHaveCount(2);
      await search.fill('Matrix');
      await page
        .getByRole('option', { name: /^Matrix/ })
        .first()
        .click();
      await expect(steps).toHaveCount(3);
      await steps
        .nth(2)
        .getByRole('button', { name: /nach oben$/ })
        .click();
      await expect(steps.nth(1)).toContainText('Matrix');
      await steps.nth(2).getByRole('button', { name: 'Umfang' }).click();
      await page.getByRole('menuitemradio', { name: 'Einzelne Folge' }).click();
      await steps.nth(2).getByRole('button', { name: 'Folge', exact: true }).click();
      await page.getByRole('menuitemradio', { name: 'Folge 3', exact: true }).click();
      await steps.nth(1).getByLabel('Hinweis zu').fill('Hier passt der Film am besten.');
      await page.screenshot({ path: 'test-results/route-editor.png', fullPage: true });
      await page.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
      await expect(page).toHaveURL(/\/routes\/[0-9a-f-]{36}$/);
      await expect(page.locator('.route-status')).toHaveText('In Prüfung');
      await expect(page.locator('.route-timeline > li')).toHaveCount(3);
      const routeId = page.url().split('/').at(-1)!;
      const url = '/api/viewing-routes/' + routeId;
      const mine = await api.get(url).then((r) => r.json());
      expect(mine).toMatchObject({ status: 'PENDING', revision: 1, mine: true, canEdit: true });
      expect(mine.canReview).toBe(false);
      expect(mine.route.steps[2]).toMatchObject({
        kind: 'episode',
        season: 2,
        episode: 3,
        seen: 0,
      });

      // Nobody else sees it, except moderation.
      expect((await request.get(url)).status()).toBe(404);
      expect(
        (await api.get('/api/viewing-routes?q=' + title).then((r) => r.json())).items,
      ).toHaveLength(0);
      const vote = (who: typeof moderator, target: string, data: object) =>
        who.page.request.post('/api/viewing-routes/' + target + '/reviews', {
          headers: who.headers,
          data,
        });
      expect((await vote(author, routeId, { verdict: 'APPROVE', revision: 1 })).status()).toBe(403);
      expect((await vote(moderator, routeId, { verdict: 'REJECT', revision: 1 })).status()).toBe(
        400,
      );

      // Changes requested through the moderation pages, then revised by the author.
      await moderator.page.goto('/moderation/routes');
      await moderator.page.locator('.route-proposal', { hasText: title }).click();
      const review = moderator.page.locator('.route-review');
      await expect(review.getByRole('button', { name: 'Änderungen anfordern' })).toBeDisabled();
      await review.getByLabel('Kommentar').fill('Bitte die Fortsetzung ergänzen.');
      await moderator.page.screenshot({ path: 'test-results/route-review.png', fullPage: true });
      await review.getByRole('button', { name: 'Änderungen anfordern' }).click();
      await expect(moderator.page.locator('.route-status')).toHaveText('Änderungen gewünscht');
      await page.goto('/notifications');
      await expect(
        page.getByText('bittet um Änderungen an deiner Sichtungsroute').first(),
      ).toBeVisible();
      await page.goto('/routes/' + routeId + '/edit');
      await expect(page.locator('.route-state-panel')).toContainText('Fortsetzung');
      await expect(steps).toHaveCount(3);
      await page.getByLabel(/^Beschreibung/).fill('Erst die Serie, dann der Film.');
      await page.getByRole('button', { name: 'Speichern und erneut einreichen' }).click();
      await expect(page.locator('.route-status')).toHaveText('In Prüfung');

      // Two moderators publish; votes for an outdated revision do not count.
      expect((await vote(moderator, routeId, { verdict: 'APPROVE', revision: 1 })).status()).toBe(
        409,
      );
      const first = await vote(moderator, routeId, { verdict: 'APPROVE', revision: 2 });
      expect((await first.json()).status).toBe('PENDING');
      const published = await vote(second, routeId, { verdict: 'APPROVE', revision: 2 });
      expect((await published.json()).status).toBe('APPROVED');
      const open = await request.get(url).then((r) => r.json());
      expect(open).toMatchObject({ status: 'APPROVED', reviews: [], canPropose: false });
      expect(open.route.steps[0].seen).toBeNull();
      const aura = await request
        .get('/api/users/' + author.username + '/aura')
        .then((r) => (r.ok() ? r.json() : null));
      if (aura)
        expect(aura.parts.find((part: { source: string }) => part.source === 'routes').count).toBe(
          1,
        );

      // Progress follows the own viewings.
      await api.put('/api/library/' + open.route.steps[1].media.id, {
        headers,
        data: { status: 'COMPLETED', visibility: 'PRIVATE' },
      });
      await page.goto('/routes');
      const card = page.locator('.route-card', { hasText: title });
      await expect(card.locator('.route-card-progress')).toContainText('1/3');
      await page.screenshot({ path: 'test-results/routes-list.png', fullPage: true });

      // Someone else improves it: the new version supersedes the old one.
      const change = {
        title,
        replacesId: routeId,
        steps: [
          { kind: 'movie', mediaId: film },
          { kind: 'movie', mediaId: sequel },
        ],
      };
      const send = () =>
        moderator.page.request.post('/api/viewing-routes', {
          headers: moderator.headers,
          data: change,
        });
      const next = (await (await send()).json()).id as string;
      const rival = (await (await send()).json()).id as string;
      expect((await vote(moderator, next, { verdict: 'APPROVE', revision: 1 })).status()).toBe(403);
      const updated = await vote(admin, next, { verdict: 'APPROVE', revision: 1 });
      expect(await updated.json()).toMatchObject({ status: 'APPROVED', route: { version: 2 } });
      expect(await request.get(url).then((r) => r.json())).toMatchObject({
        status: 'SUPERSEDED',
        replacedBy: { id: next },
      });
      expect((await vote(admin, rival, { verdict: 'APPROVE', revision: 1 })).status()).toBe(409);
      expect(
        (
          await moderator.page.request.put('/api/viewing-routes/' + rival, {
            headers: moderator.headers,
            data: { title, steps: change.steps, revision: 1 },
          })
        ).ok(),
      ).toBe(true);
      expect(
        await admin.page.request.get('/api/viewing-routes/' + rival).then((r) => r.json()),
      ).toMatchObject({ outdated: false, replaces: { id: next }, route: { version: 3 } });
      expect(
        (
          await moderator.page.request.delete('/api/viewing-routes/' + rival, {
            headers: moderator.headers,
          })
        ).ok(),
      ).toBe(true);

      // Taking a route down needs a reason and hides it from everyone else.
      const archive = (data: object) =>
        admin.page.request.post('/api/viewing-routes/' + next + '/archive', {
          headers: admin.headers,
          data,
        });
      expect((await archive({ reason: 'x' })).status()).toBe(400);
      expect((await (await archive({ reason: 'Testroute' })).json()).status).toBe('ARCHIVED');
      expect((await request.get('/api/viewing-routes/' + next)).status()).toBe(404);

      await page.setViewportSize({ width: 390, height: 844 });
      for (const path of ['/routes', '/routes?tab=mine', '/routes/new', '/routes/' + routeId]) {
        await page.goto(path);
        await expect(page.locator('h1').first()).toBeVisible();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          path,
        ).toBe(false);
      }
      await page.screenshot({ path: 'test-results/route-mobile.png', fullPage: true });
    } finally {
      for (const account of [author, moderator, second, admin]) await account.context.close();
    }
  },
);

test(
  'a list becomes the draft of a route: ranked ones at once, others chosen and sorted',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(420000);
    const author = await member(browser, request);
    const admin = await member(browser, request, 'admin');
    let published: string | null = null;
    try {
      const { page, headers } = author;
      const api = page.request;
      const id = async (type: string, tmdb: number) =>
        (await api.get('/api/catalog/resolve/' + type + '/' + tmdb).then((r) => r.json()))
          .id as string;
      const [film, sequel, show] = [
        await id('MOVIE', 603),
        await id('MOVIE', 604),
        await id('TV', 1396),
      ];
      const post = (who: typeof author, path: string, data: object) =>
        who.page.request.post('/api' + path, { headers: who.headers, data }).then((r) => r.json());

      // An own list, newest film first, and a ranked one that is published.
      const own = 'Abende ' + author.username;
      const list = await post(author, '/lists', {
        name: own,
        private: true,
      });
      for (const mediaId of [sequel, show, film])
        expect(
          (
            await api.put('/api/lists/membership/' + mediaId, {
              headers,
              data: { listIds: [list.id] },
            })
          ).ok(),
        ).toBe(true);
      const ranked = 'Ranked ' + author.username;
      const { proposalId } = await post(author, '/public-lists', {
        language: 'en',
        texts: { en: { title: ranked } },
        kind: 'COMMUNITY',
        ranked: true,
        items: [sequel, film].map((mediaId) => ({ kind: 'media', id: mediaId })),
      });
      published = (
        await post(admin, '/public-lists/proposals/' + proposalId + '/reviews', {
          verdict: 'APPROVE',
          revision: 1,
        })
      ).listId;

      const steps = page.locator('.route-edit-step');
      const names = steps.locator('strong');
      const dialog = page.getByRole('dialog');
      const pick = (option: string, value: string) =>
        dialog
          .getByRole('button', { name: option, exact: true })
          .click()
          .then(() => page.getByRole('menuitemradio', { name: value, exact: true }).click());

      // From the page of a ranked list: its order is the draft, and the name comes along.
      await page.goto('/lists/' + published);
      await page.getByRole('link', { name: 'Route daraus erstellen' }).click();
      await expect(names).toHaveText(['Matrix Reloaded', 'Matrix']);
      await expect(dialog).toHaveCount(0);
      const name = page.getByLabel('Name der Route');
      await expect(name).toHaveValue(ranked);

      // The own list is chosen from. By release, seasons and films alternate.
      await page.getByRole('button', { name: 'Aus Liste übernehmen' }).click();
      await dialog.getByRole('button', { name: own }).click();
      const titles = dialog.locator('.route-import-titles li');
      await expect(titles).toHaveCount(3);
      await expect(titles.locator('strong')).toHaveText([
        'Matrix',
        'Matrix Reloaded',
        'Breaking Bad',
      ]);
      // Both films are part of the draft already.
      await expect(dialog.getByRole('button', { name: '5 Schritte übernehmen' })).toBeEnabled();
      await page.screenshot({ path: 'test-results/route-import.png' });
      await pick('Serien', 'Nur die erste Staffel');
      await expect(dialog.getByRole('button', { name: '1 Schritt übernehmen' })).toBeEnabled();
      await titles.filter({ hasText: 'Breaking Bad' }).getByRole('checkbox').uncheck();
      await expect(dialog.getByText('Alles davon ist schon in der Route.')).toBeVisible();
      await titles.filter({ hasText: 'Breaking Bad' }).getByRole('checkbox').check();
      await pick('Serien', 'Alle Staffeln');
      await dialog.getByRole('button', { name: '5 Schritte übernehmen' }).click();
      await expect(steps).toHaveCount(7);
      await expect(name).toHaveValue(ranked);

      // Sorted by number, folded open for the details, removed one by one.
      await steps.nth(1).locator('.position-input').fill('1');
      await steps.nth(1).locator('.position-input').press('Enter');
      await expect(names.first()).toHaveText('Matrix');
      await steps.nth(6).getByRole('button', { name: 'Breaking Bad entfernen' }).click();
      await expect(steps).toHaveCount(6);
      await expect(steps.nth(2)).toContainText('Staffel 1');
      await steps.nth(2).getByRole('button', { name: 'Breaking Bad bearbeiten' }).click();
      await steps.nth(2).getByLabel('Optionaler Schritt').check();
      await steps.nth(2).getByRole('button', { name: 'Breaking Bad bearbeiten' }).click();
      await expect(steps.nth(2)).toContainText('Staffel 1 · Optionaler Schritt');
      await page.screenshot({ path: 'test-results/route-from-list.png', fullPage: true });

      // On a phone, from the own list in the library.
      await page.setViewportSize({ width: 390, height: 844 });
      const fits = async () =>
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
          false,
        );
      await fits();
      // Long details end in an ellipsis instead of running under the buttons.
      const row = steps.nth(2);
      const text = (await row.locator('.route-edit-toggle small').boundingBox())!;
      const tools = (await row.locator('.route-edit-tools').boundingBox())!;
      expect(text.x + text.width).toBeLessThanOrEqual(tools.x);
      await page.screenshot({ path: 'test-results/route-from-list-phone.png', fullPage: true });
      await page.getByRole('button', { name: 'Alle entfernen' }).click();
      await dialog.getByRole('button', { name: 'Alle entfernen' }).click();
      await expect(steps).toHaveCount(0);
      await page.getByRole('button', { name: 'Aus Liste übernehmen' }).click();
      await dialog.getByRole('button', { name: 'Community' }).click();
      await dialog.getByLabel('Listen durchsuchen').fill(author.username);
      await expect(dialog.locator('.route-lists li')).toHaveCount(1);
      await page.screenshot({ path: 'test-results/route-lists-phone.png' });
      await dialog.locator('.route-lists button').click();
      await expect(steps).toHaveCount(2);
      await steps.nth(0).getByRole('button', { name: 'Matrix Reloaded nach unten' }).click();
      await page.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
      await expect(page).toHaveURL(/\/routes\/[0-9a-f-]{36}$/);
      await expect(page.locator('.route-timeline > li')).toHaveCount(2);
      await expect(page.locator('.route-timeline > li').first()).toContainText('Matrix');

      await page.goto('/routes/new?from=own:' + list.id);
      await expect(dialog.getByRole('heading', { name: own })).toBeVisible();
      await expect(dialog.getByRole('button', { name: '7 Schritte übernehmen' })).toBeEnabled();
      await page.screenshot({
        path: 'test-results/route-import-phone.png',
        animations: 'disabled',
      });
      await fits();
      // Somebody else's private list stays closed.
      const other = await admin.page.request.get('/api/lists/' + list.id);
      expect(other.status()).toBe(404);
    } finally {
      if (published)
        await admin.page.request.post('/api/public-lists/' + published + '/archive', {
          headers: admin.headers,
          data: { reason: 'Testliste' },
        });
      for (const account of [author, admin]) await account.context.close();
    }
  },
);
