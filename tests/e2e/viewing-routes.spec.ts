import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from './fixtures';
import { localOnly, member, removeSubjects } from './book-accounts';

test.beforeAll(localOnly);
test.afterAll(({ request }) => removeSubjects(request));

/** Opens the texts of a language in the editor. */
const language = (page: Page, name: string) =>
  page.locator('.plist-languages button', { hasText: name }).click();
/** Searches a title in one of the two searches of the editor and takes the first match. */
async function pickTitle(page: Page, search: 'Ziel' | 'Schritt', title: string) {
  await page.getByRole('combobox', { name: search + ' suchen' }).fill(title);
  await page
    .getByRole('option', { name: new RegExp('^' + title) })
    .first()
    .click();
}
const inEnglish = (title: string) => title + ' (EN)';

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
      const [film, sequel, finale, show] = [
        await id('MOVIE', 603),
        await id('MOVIE', 604),
        await id('MOVIE', 605),
        await id('TV', 1396),
      ];
      const wording = {
        language: 'de',
        texts: { de: { title }, en: { title: inEnglish(title) } },
      };
      const base = {
        ...wording,
        goal: { mediaId: finale },
        steps: [{ kind: 'movie', mediaId: film }],
      };
      const post = (data: unknown, withHeaders = headers) =>
        api.post('/api/viewing-routes', { headers: withHeaders, data });

      // Guests read, only members write, and the server checks every step.
      expect((await request.get('/api/viewing-routes')).status()).toBe(200);
      expect((await request.get('/api/viewing-routes/mine')).status()).toBe(401);
      expect((await api.get('/api/viewing-routes/queue')).status()).toBe(403);
      expect((await api.post('/api/viewing-routes', { data: base })).status()).toBe(403);
      expect((await post({ ...base, steps: [] })).status()).toBe(400);
      // Every route leads to one title of the catalog, which is not a step as well.
      for (const goal of [
        undefined,
        { mediaId: film },
        { mediaId: finale, season: 1 },
        { mediaId: show, season: 99 },
        { mediaId: '00000000-0000-4000-8000-000000000000' },
      ])
        expect((await post({ ...base, goal })).status(), JSON.stringify(goal)).toBe(400);
      const step = (data: object) => post({ ...base, steps: [...base.steps, data] });
      expect((await step({ kind: 'movie', mediaId: show })).status()).toBe(400);
      expect((await step({ kind: 'season', mediaId: show, season: 99 })).status()).toBe(400);
      expect(
        (await step({ kind: 'episode', mediaId: show, season: 1, episode: 99 })).status(),
      ).toBe(400);
      // A series is a step as a whole or in parts.
      const whole = { kind: 'series', mediaId: show };
      expect((await step({ kind: 'series', mediaId: sequel })).status()).toBe(400);
      expect(
        (
          await post({ ...base, steps: [whole, { kind: 'season', mediaId: show, season: 1 }] })
        ).status(),
      ).toBe(400);
      // English is required for names and notes.
      const two = [...base.steps, { kind: 'movie', mediaId: sequel }];
      expect((await post({ ...base, texts: { de: { title } }, steps: two })).status()).toBe(400);
      expect(
        (
          await post({ ...base, steps: [base.steps[0], { ...two[1], notes: { de: 'x' } }] })
        ).status(),
      ).toBe(400);

      // The editor: pick the goal, search, add a film and a series, single out an episode, reorder.
      const page = author.page;
      await page.goto('/routes');
      await expect(page.locator('.route-card', { hasText: 'Andor' })).toBeVisible();
      await page.getByRole('link', { name: 'Route vorschlagen' }).first().click();
      await page.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
      const problem = page.locator('.route-editor .form-error');
      await expect(problem).toContainText('wohin die Route führt');
      await page.screenshot({ path: 'test-results/route-goal.png', fullPage: true });
      await pickTitle(page, 'Ziel', 'Matrix Revolutions');
      await expect(page.locator('.route-goal-name')).toContainText('Matrix Revolutions');
      await expect(problem).toContainText('Auf Deutsch fehlt');
      await page.getByLabel('Name der Route').fill(title);
      await pickTitle(page, 'Schritt', 'Breaking Bad');
      const steps = page.locator('.route-edit-step');
      await expect(steps).toHaveCount(1);
      await page.getByRole('button', { name: 'Staffel 2 anfügen' }).click();
      await expect(steps).toHaveCount(2);
      await pickTitle(page, 'Schritt', 'Matrix');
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
      // A missing English name opens its tab, a missing English note its step.
      const submit = page.getByRole('button', { name: 'Zur Prüfung einreichen' });
      const note = steps.nth(1).getByLabel('Hinweis zu');
      await note.fill('Hier passt der Film am besten.');
      // One field per note, in the language that is open above.
      await language(page, 'Englisch');
      await expect(note).toHaveCount(1);
      await expect(note).toHaveValue('');
      await expect(steps.nth(1)).toContainText('Original: Hier passt der Film am besten.');
      await language(page, 'Deutsch');
      await expect(note).toHaveValue('Hier passt der Film am besten.');
      // The whole series replaces its seasons, it does not join them.
      await steps.nth(0).getByRole('button', { name: 'Umfang' }).click();
      await page.getByRole('menuitemradio', { name: 'Ganze Serie' }).click();
      await expect(steps.nth(0)).toContainText('Ganze Serie');
      await expect(steps.nth(2)).toContainText('Schon in der ganzen Serie enthalten.');
      await page.screenshot({ path: 'test-results/route-whole-series.png', fullPage: true });
      await steps.nth(0).getByRole('button', { name: 'Umfang' }).click();
      await page.getByRole('menuitemradio', { name: 'Ganze Staffel' }).click();
      await expect(steps.nth(2)).not.toContainText('Schon in der ganzen Serie');
      await steps
        .nth(1)
        .getByRole('button', { name: /bearbeiten$/ })
        .click();
      await submit.click();
      await expect(problem).toContainText('Auf Englisch fehlt');
      await page.getByLabel('Name der Route').fill(inEnglish(title));
      await expect(problem).toContainText('Hinweis zu Matrix auch auf Englisch');
      await submit.click();
      await steps
        .nth(1)
        .getByLabel('Hinweis zu Matrix (Englisch)')
        .fill('The film fits best here.');
      await expect(problem).toHaveCount(0);
      await page.screenshot({ path: 'test-results/route-editor.png', fullPage: true });
      await submit.click();
      await expect(page).toHaveURL(/\/routes\/[0-9a-f-]{36}$/);
      await expect(page.locator('.route-status')).toHaveText('In Prüfung');
      const stops = page.locator('.route-timeline > li');
      await expect(stops).toHaveCount(4);
      await expect(stops.last()).toContainText('Matrix Revolutions');
      await expect(stops.last()).toContainText('Ziel');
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

      // Both languages are stored, and everyone reads their own.
      expect(mine.wording.texts.en.title).toBe(inEnglish(title));
      const read = (code: string) =>
        api.get(url, { headers: { 'Accept-Language': code } }).then((r) => r.json());
      expect((await read('fr')).route).toMatchObject({
        title: inEnglish(title),
        textLanguage: 'en',
      });
      expect((await read('fr')).route.steps[1].note).toBe('The film fits best here.');
      expect((await read('de')).route.steps[1].note).toBe('Hier passt der Film am besten.');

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
      // Moderation reads every language of the texts and notes.
      await expect(moderator.page.locator('.plist-wording li')).toHaveCount(2);
      await expect(moderator.page.locator('.plist-wording')).toContainText(inEnglish(title));
      await expect(moderator.page.locator('.route-note-languages li')).toHaveCount(2);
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
      await language(page, 'Englisch');
      await page.getByLabel(/^Beschreibung/).fill('First the series, then the film.');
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
      await expect(card.locator('.route-card-goal')).toContainText('Matrix Revolutions');
      await page.screenshot({ path: 'test-results/routes-list.png', fullPage: true });

      // The page of the goal says what to watch first, the pages of the steps name the route.
      const goalPage = '/movies/' + finale;
      await page.goto(goalPage);
      const before = page.getByRole('region', { name: 'Das solltest du vorher sehen' });
      await expect(before.locator('.route-card', { hasText: title })).toContainText('1/3');
      await page.screenshot({ path: 'test-results/title-routes.png', fullPage: true });
      const proposal = before.getByRole('link', { name: 'Route vorschlagen' });
      await proposal.click();
      await expect(page.locator('.route-goal-name')).toContainText('Matrix Revolutions');
      await expect(page.locator('.route-goal')).toContainText(title);
      await page.goto('/movies/' + film);
      await expect(
        page.locator('.title-passing').getByRole('link', { name: title }),
      ).toHaveAttribute('href', '/routes/' + routeId);

      // Anyone adds a missing translation from the page of the route, as a new version.
      await moderator.page.goto('/routes/new?replaces=' + routeId + '&lang=fr');
      const name = moderator.page.getByLabel('Name der Route');
      await expect(name).toHaveValue('');
      await expect(name).toHaveAttribute('lang', 'fr');
      await name.fill('Parcours');
      const step2 = moderator.page.locator('.route-edit-step').nth(1);
      await step2.getByRole('button', { name: /bearbeiten$/ }).click();
      await step2.getByLabel('(Französisch)').fill('Le film va bien ici.');
      await moderator.page.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
      const changes = moderator.page.locator('.route-changes');
      await expect(changes).toContainText('Französisch · Übersetzung ergänzt');
      await expect(changes).toContainText('1 Hinweis geändert');
      await moderator.page.screenshot({
        path: 'test-results/route-translation.png',
        fullPage: true,
      });
      const translation = moderator.page.url().split('/').at(-1)!;
      expect(
        (
          await moderator.page.request.delete('/api/viewing-routes/' + translation, {
            headers: moderator.headers,
          })
        ).ok(),
      ).toBe(true);

      // Someone else improves it: the new version supersedes the old one.
      const change = {
        ...base,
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
            data: { ...base, steps: change.steps, revision: 1 },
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

      // With every step seen, the goal is up next.
      await api.put('/api/library/' + sequel, {
        headers,
        data: { status: 'COMPLETED', visibility: 'PRIVATE' },
      });
      await page.goto(goalPage);
      await expect(before).toContainText('Bereit für Matrix Revolutions');
      await page.goto('/routes/' + next);
      await expect(stops.last()).toHaveClass(/is-next/);
      await page.screenshot({ path: 'test-results/route-ready.png', fullPage: true });

      // Taking a route down needs a reason and hides it from everyone else.
      const archive = (data: object) =>
        admin.page.request.post('/api/viewing-routes/' + next + '/archive', {
          headers: admin.headers,
          data,
        });
      expect((await archive({ reason: 'x' })).status()).toBe(400);
      expect((await (await archive({ reason: 'Testroute' })).json()).status).toBe('ARCHIVED');
      expect((await request.get('/api/viewing-routes/' + next)).status()).toBe(404);
      expect(
        (await api.get('/api/viewing-routes/title/' + finale).then((r) => r.json())).leading.map(
          (route: { id: string }) => route.id,
        ),
      ).not.toContain(next);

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
      await pick('Serien', 'Ganze Serie als ein Schritt');
      await expect(dialog.getByRole('button', { name: '1 Schritt übernehmen' })).toBeEnabled();
      await pick('Serien', 'Jede Staffel einzeln');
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
      // The title of the list that is picked as the goal is no longer a step.
      await pickTitle(page, 'Ziel', 'Matrix Reloaded');
      await expect(names).toHaveText(['Matrix']);
      await language(page, 'Englisch');
      await name.fill(inEnglish(ranked));
      await page.screenshot({ path: 'test-results/route-texts-phone.png', fullPage: true });
      await page.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
      await expect(page).toHaveURL(/\/routes\/[0-9a-f-]{36}$/);
      await expect(page.locator('.route-timeline > li')).toHaveCount(2);
      await expect(page.locator('.route-timeline > li').first()).toContainText('Matrix');
      await expect(page.locator('.route-timeline > li.is-goal')).toContainText('Matrix Reloaded');

      // The page of a title names the published lists it is on.
      const listed = (query: string) => request.get('/api/public-lists/title' + query);
      expect((await listed('')).status()).toBe(400);
      expect((await listed('?media=' + film + '&book=' + film)).status()).toBe(400);
      expect(await (await listed('?book=' + film)).json()).toMatchObject({ total: 0, items: [] });
      await page.goto('/movies/' + film);
      const lists = page.getByRole('region', { name: 'In Listen' });
      await expect(lists).toBeVisible();
      const all = lists.getByRole('button', { name: /^Alle \d+ ansehen$/ });
      if (await all.count()) await all.click();
      await expect(lists.locator('.plist-card', { hasText: ranked })).toBeVisible();
      await page.screenshot({ path: 'test-results/title-lists-phone.png', fullPage: true });
      await fits();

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

test(
  'a whole series is one step that counts its episodes',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    const author = await member(browser, request);
    try {
      const { page, headers } = author;
      const api = page.request;
      const id = async (type: string, tmdb: number) =>
        (await api.get('/api/catalog/resolve/' + type + '/' + tmdb).then((r) => r.json()))
          .id as string;
      const [film, show] = [await id('MOVIE', 603), await id('TV', 1396)];
      const title = 'Serie ' + author.username;
      const created = await api.post('/api/viewing-routes', {
        headers,
        data: {
          language: 'de',
          texts: { de: { title }, en: { title: inEnglish(title) } },
          goal: { mediaId: film },
          steps: [{ kind: 'series', mediaId: show }],
        },
      });
      const route = (await created.json()).id as string;
      const step = async () =>
        (await api.get('/api/viewing-routes/' + route).then((r) => r.json())).route.steps[0];
      const fresh = await step();
      expect(fresh).toMatchObject({ kind: 'series', season: null, episode: null, seen: 0 });
      expect(fresh.total).toBeGreaterThan(50);

      const { episodes } = await api
        .get('/api/catalog/' + show + '/seasons/1')
        .then((r) => r.json());
      const marked = await api.post('/api/tracking/' + show + '/episodes', {
        headers,
        data: {
          episodeIds: episodes.slice(0, 2).map((episode: { id: string }) => episode.id),
          watched: true,
          idempotencyKey: randomUUID(),
        },
      });
      expect(marked.ok()).toBe(true);
      expect(await step()).toMatchObject({ seen: 2, total: fresh.total });
      await page.goto('/routes/' + route);
      const stop = page.locator('.route-timeline > li').first();
      await expect(stop).toContainText('Ganze Serie');
      await expect(stop.getByRole('link', { name: 'Breaking Bad' }).first()).toHaveAttribute(
        'href',
        /\?tab=episodes$/,
      );
      await page.screenshot({ path: 'test-results/route-series-step.png', fullPage: true });
      // Reading it back for editing keeps the whole series.
      await page.goto('/routes/' + route + '/edit');
      await expect(page.locator('.route-edit-step')).toContainText('Ganze Serie');

      // A series marked as finished is seen.
      const finished = await api.put('/api/library/' + show, {
        headers,
        data: { status: 'COMPLETED', visibility: 'PRIVATE' },
      });
      expect(finished.ok()).toBe(true);
      expect(await step()).toMatchObject({ seen: fresh.total, total: fresh.total });
    } finally {
      await author.context.close();
    }
  },
);
