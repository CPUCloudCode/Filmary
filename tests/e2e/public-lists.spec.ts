import { expect, publishFixtureProfile, test, type Page } from './fixtures';
import { localOnly, member, removeSubjects } from './book-accounts';

// A missing control fails at once instead of using up the time of the whole run.
test.use({ actionTimeout: 20000 });
test.beforeAll(localOnly);
test.afterAll(({ request }) => removeSubjects(request));

const support = process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185';
type Account = Awaited<ReturnType<typeof member>>;
const send = (who: Account, method: 'post' | 'put' | 'patch' | 'delete', path: string, data = {}) =>
  who.page.request[method]('/api' + path, { headers: who.headers, data });
/** Notices that reach a tab over its live connection. */
async function listen(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const target = window as unknown as { notices: number };
        target.notices = 0;
        const source = new EventSource('/api/me/notifications/stream');
        source.addEventListener('notice', () => (target.notices += 1));
        source.addEventListener('ready', () => resolve());
      }),
  );
  return () => page.evaluate(() => (window as unknown as { notices: number }).notices);
}

test('the bell counts new notices at once, without a click or reload', async ({
  browser,
  request,
}) => {
  test.setTimeout(120000);
  const me = await member(browser, request);
  const friend = await member(browser, request);
  try {
    await publishFixtureProfile(me);
    await publishFixtureProfile(friend);
    expect((await request.get('/api/me/notifications/stream')).status()).toBe(401);
    const live = me.page.waitForResponse((response) =>
      response.url().endsWith('/api/me/notifications/stream'),
    );
    await me.page.goto('/');
    expect((await live).status()).toBe(200);
    const badge = me.page.locator('.notif-badge');
    await expect(me.page.locator('.notif-bell')).toBeVisible();
    await expect(badge).toHaveCount(0);
    const heard = await listen(friend.page);

    // Well below the interval of the fallback poll.
    const ask = '/users/' + me.username + '/friendship';
    expect((await send(friend, 'put', ask)).ok()).toBe(true);
    await expect(badge).toHaveText('1', { timeout: 5000 });
    await me.page.screenshot({ path: 'test-results/live-bell.png' });

    // A request that is taken back disappears from the bell, too.
    expect((await send(friend, 'delete', ask)).ok()).toBe(true);
    await expect(badge).toHaveCount(0, { timeout: 5000 });

    // Declining stays quiet: the person who asked hears nothing about it.
    expect((await send(friend, 'put', ask)).ok()).toBe(true);
    await expect(badge).toHaveText('1', { timeout: 5000 });
    await friend.page.waitForTimeout(500);
    const before = await heard();
    expect((await send(me, 'delete', '/users/' + friend.username + '/friendship')).ok()).toBe(true);
    await expect(badge).toHaveCount(0, { timeout: 5000 });
    await friend.page.waitForTimeout(500);
    expect(await heard()).toBe(before);
  } finally {
    for (const account of [me, friend]) await account.context.close();
  }
});

test(
  'lists are proposed, reviewed, published, tracked, discussed and changed',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(420000);
    const author = await member(browser, request);
    const reader = await member(browser, request);
    const moderator = await member(browser, request, true);
    const second = await member(browser, request, true);
    const admin = await member(browser, request, 'admin');
    // The same list in German, the language of these browsers, and in English.
    const saga = 'Saga ' + author.username;
    const universe = 'Universe ' + author.username;
    const favourites = 'Favourites ' + author.username;
    const created: string[] = [];
    try {
      const { page } = author;
      // Confirmed, the link or reload goes on as usual, without a second question.
      const other = await author.context.newPage();
      const prompts: string[] = [];
      other.on('dialog', (dialog) => {
        prompts.push(dialog.type());
        void dialog.accept();
      });
      await other.goto('/lists/new');
      const draft = other.getByLabel('Name der Liste');
      const discard = other.getByRole('dialog').getByRole('button', { name: 'Verwerfen' });
      await draft.fill('Entwurf');
      await other.keyboard.press('Control+r');
      await Promise.all([other.waitForEvent('load'), discard.click()]);
      await expect(draft).toHaveValue('');
      await draft.fill('Entwurf');
      await other.locator('.avatar-button').click();
      await other.getByRole('menuitem', { name: 'Einstellungen' }).click();
      await discard.click();
      await expect(other).toHaveURL(/\/settings/);
      expect(prompts).toEqual([]);
      await other.close();
      const resolve = async (tmdb: number) =>
        (await page.request.get('/api/catalog/resolve/MOVIE/' + tmdb).then((r) => r.json()))
          .id as string;
      const [first, sequel, third, fourth] = [
        await resolve(603),
        await resolve(604),
        await resolve(605),
        await resolve(550),
      ];
      const entries = (...ids: string[]) => ids.map((id) => ({ kind: 'media', id }));
      const read = (who: Account, path: string) =>
        who.page.request.get('/api/public-lists' + path).then((r) => r.json());
      const vote = (who: Account, id: string, data: object) =>
        send(who, 'post', '/public-lists/proposals/' + id + '/reviews', data);
      const wording = (en: string, more = {}, language = 'en') => ({
        language,
        texts: { en: { title: en }, ...more },
      });
      const base = { ...wording(universe), kind: 'OFFICIAL', items: entries(first, sequel) };

      // Guests read, members write, moderation decides.
      expect((await request.get('/api/public-lists')).status()).toBe(200);
      expect((await request.get('/api/public-lists/proposals/mine')).status()).toBe(401);
      expect((await page.request.get('/api/public-lists/proposals/queue')).status()).toBe(403);
      expect((await page.request.post('/api/public-lists', { data: base })).status()).toBe(403);
      for (const wrong of [
        { items: entries(first, '00000000-0000-4000-8000-000000000000') },
        { language: 'de' },
        { language: 'de', texts: { de: { title: saga } } },
      ])
        expect((await send(author, 'post', '/public-lists', { ...base, ...wrong })).status()).toBe(
          400,
        );

      // An official list through the editor.
      await page.goto('/search?type=lists');
      await page.getByRole('link', { name: 'Liste veröffentlichen' }).click();
      await page.getByRole('radio', { name: /^Offizielle Liste/ }).check();
      await page.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
      const error = page.locator('.plist-editor .form-error');
      const name = page.getByLabel('Name der Liste');
      const languages = page.getByRole('group', { name: 'Sprachen' });
      await expect(error).toContainText('Auf Deutsch fehlt ein Name');
      await name.fill(saga);
      // What was typed follows the original language; then English is missing.
      const original = page.locator('.plist-texts .field-select');
      await expect(original).toHaveText('Deutsch');
      await original.click();
      await page.getByRole('menuitemradio', { name: 'Französisch' }).click();
      await expect(languages.getByRole('button').first()).toContainText('FranzösischOriginal');
      await expect(name).toHaveValue(saga);
      await original.click();
      await page.getByRole('menuitemradio', { name: 'Deutsch' }).click();
      await expect(name).toHaveValue(saga);
      await page.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
      await expect(error).toContainText('Auf Englisch fehlt ein Name');
      await expect(languages.getByRole('button', { name: 'Englisch' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await name.fill(universe);
      // Leaving asks in the app: with F5, on links and in menus. Nothing is lost by staying.
      const native: string[] = [];
      page.on('dialog', (dialog) => {
        native.push(dialog.type());
        void dialog.accept();
      });
      const question = page.getByRole('dialog', { name: 'Entwurf verwerfen?' });
      const stay = question.getByRole('button', { name: 'Weiter bearbeiten' });
      await page.keyboard.press('F5');
      await page.screenshot({ path: 'test-results/list-leave.png' });
      await stay.click();
      await expect(question).toHaveCount(0);
      await page.getByRole('link', { name: 'Kalender', exact: true }).first().click();
      await stay.click();
      await page.getByRole('link', { name: 'Zurück', exact: true }).click();
      await stay.click();
      await expect(page).toHaveURL(/\/lists\/new$/);
      await expect(name).toHaveValue(universe);
      const search = page.getByRole('combobox');
      const rows = page.locator('.plist-edit-row');
      await search.fill('Matrix');
      const matches = page.getByRole('option').filter({ hasText: /Film/ });
      await matches.nth(0).click();
      await matches.nth(1).click();
      await matches.nth(2).click();
      await expect(rows).toHaveCount(3);
      await expect(page.getByRole('option').first()).toContainText('schon auf der Liste');
      const last = await rows.nth(2).locator('strong').innerText();
      await rows.nth(2).locator('.plist-edit-position').fill('1');
      await rows.nth(2).locator('.plist-edit-position').press('Enter');
      await expect(rows.nth(0)).toContainText(last);
      expect((await rows.nth(0).locator('.plist-edit-position').boundingBox())!.width).toBeLessThan(
        60,
      );
      await page.screenshot({ path: 'test-results/list-editor.png', fullPage: true });
      expect(native).toEqual([]);
      await page.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
      await expect(page).toHaveURL(/\/lists\/proposals\/[0-9a-f-]{36}$/);
      await expect(page.locator('.route-status')).toHaveText('In Prüfung');
      const proposal = page.url().split('/').at(-1)!;
      const detail = await read(author, '/proposals/' + proposal);
      expect(detail).toMatchObject({
        title: saga,
        content: {
          language: 'de',
          texts: { de: { title: saga }, en: { title: universe } },
        },
        status: 'PENDING',
        mine: true,
        canReview: false,
        listId: null,
      });
      const titles = detail.content.items.map((item: { media: { id: string } }) => item.media.id);
      expect(titles).toHaveLength(3);

      // Only its author and moderation see it; it also is a ticket in the staff panel.
      expect(
        (await reader.page.request.get('/api/public-lists/proposals/' + proposal)).status(),
      ).toBe(404);
      const staff = await browser.newContext({
        baseURL: support,
        locale: 'de-DE',
        colorScheme: 'dark',
        storageState: await admin.page.context().storageState(),
      });
      try {
        const panel = await staff.newPage();
        await panel.goto('/api/auth/login?returnTo=/staff/tickets');
        await expect(panel).toHaveURL(support + '/staff/tickets');
        const ticket = panel.getByText(saga).first();
        await expect(ticket).toBeVisible();
        await ticket.click();
        await expect(panel.getByText('Listenvorschlag').first()).toBeVisible();
        await expect(panel.getByText('Englisch: ' + universe).first()).toBeVisible();
        await panel.screenshot({ path: 'test-results/list-ticket.png', fullPage: true });
      } finally {
        await staff.close();
      }

      // Changes requested on the moderation page, revised, then approved by two moderators.
      await moderator.page.goto('/moderation/lists');
      await moderator.page.locator('.route-proposal', { hasText: saga }).click();
      await expect(moderator.page.locator('.plist-wording li')).toHaveText([
        /^Deutsch\s*Original.*Saga /s,
        /^Englisch.*Universe /s,
      ]);
      const review = moderator.page.locator('.route-review');
      await expect(review.getByRole('button', { name: 'Ablehnen' })).toBeDisabled();
      await review.getByLabel('Kommentar').fill('Bitte beschreiben, was dazugehört.');
      await moderator.page.screenshot({ path: 'test-results/list-review.png', fullPage: true });
      const badge = page.locator('.notif-badge');
      await review.getByRole('button', { name: 'Änderungen anfordern' }).click();
      await expect(moderator.page.locator('.route-status')).toHaveText('Änderungen gewünscht');
      await expect(badge).toHaveText('1', { timeout: 5000 });
      await page.goto('/lists/proposals/' + proposal + '/edit');
      await expect(page.locator('.route-state-panel')).toContainText('was dazugehört');
      await page.getByLabel(/^Beschreibung/).fill('Alle Filme der Reihe.');
      await page.getByRole('button', { name: 'Speichern und erneut einreichen' }).click();
      await expect(error).toHaveText('Ergänze die Beschreibung auch auf Englisch.');
      await expect(name).toHaveValue(universe);
      await page.getByLabel(/^Beschreibung/).fill('All films of the series.');
      await page.locator('.plist-texts').screenshot({ path: 'test-results/list-texts.png' });
      await page.getByRole('button', { name: 'Speichern und erneut einreichen' }).click();
      await expect(page.locator('.route-status')).toHaveText('In Prüfung');
      expect((await vote(author, proposal, { verdict: 'APPROVE', revision: 2 })).status()).toBe(
        403,
      );
      expect((await vote(moderator, proposal, { verdict: 'APPROVE', revision: 1 })).status()).toBe(
        409,
      );
      const one = await vote(moderator, proposal, { verdict: 'APPROVE', revision: 2 });
      expect(await one.json()).toMatchObject({ status: 'PENDING' });
      const two = await vote(second, proposal, { verdict: 'APPROVE', revision: 2 });
      const listId = (await two.json()).listId as string;
      expect(listId).toBeTruthy();
      created.push(listId);
      // The name is taken in every language.
      for (const taken of [
        wording(universe.toUpperCase()),
        wording('Something else', { fr: { title: saga } }),
      ])
        expect((await send(reader, 'post', '/public-lists', { ...base, ...taken })).status()).toBe(
          409,
        );

      // A reader finds it by its English name, sees the German one, plans it and marks it as seen.
      const open = reader.page;
      await open.goto('/search?type=lists&q=' + encodeURIComponent(universe));
      const card = open.locator('.plist-card', { hasText: saga });
      await expect(card).toContainText('0 % gesehen');
      await open.screenshot({ path: 'test-results/list-search.png', fullPage: true });
      await send(reader, 'put', '/library/' + titles[0], {
        status: 'COMPLETED',
        visibility: 'PRIVATE',
      });
      await card.click();
      const progress = open.locator('.plist-progress');
      await expect(progress).toContainText('33 % gesehen');
      await progress.getByRole('button', { name: '2 Titel planen' }).click();
      const cards = open.locator('.plist-grid .card');
      await expect(cards.locator('.card-status.tone-planning')).toHaveCount(2);
      await expect(progress).toContainText('33 % gesehen');
      await open.screenshot({ path: 'test-results/list-detail.png', fullPage: true });
      await open.getByRole('button', { name: 'Offen', exact: true }).click();
      await expect(cards).toHaveCount(2);
      // The covers are those of the search: preview beside them, shortcuts and the editor on them.
      await cards.first().hover();
      await expect(cards.first().locator('.card-pop')).toBeVisible();
      await expect(cards.first().locator('.pop-overview')).not.toBeEmpty();
      await expect(cards.first().locator('.community-score')).toContainText('%');
      await open.screenshot({ path: 'test-results/list-hover.png' });
      await cards.first().locator('.card-action.tone-completed').click();
      await expect(progress).toContainText('67 % gesehen');
      await expect(cards).toHaveCount(1);
      await progress.getByRole('button', { name: 'Alle als gesehen markieren' }).click();
      await open
        .getByRole('dialog')
        .or(open.getByRole('alertdialog'))
        .getByRole('button', { name: 'Alle als gesehen markieren' })
        .click();
      await expect(progress).toContainText('100 % gesehen');
      await expect(progress).toContainText('Alles geschafft');

      // Votes and comments below the list.
      await open.locator('.plist-engage').getByRole('button').first().click();
      await expect.poll(async () => (await read(reader, '/' + listId)).score).toBe(1);
      const { postId } = await read(reader, '/' + listId);
      expect(
        (
          await send(reader, 'post', '/community/posts/' + postId + '/comments', {
            body: 'Der zweite Teil gehört unbedingt dazu.',
          })
        ).ok(),
      ).toBe(true);
      await open.reload();
      await expect(open.getByText('Der zweite Teil gehört unbedingt dazu.')).toBeVisible();
      expect(await read(reader, '/' + listId)).toMatchObject({ commentCount: 1, myVote: 1 });
      expect(
        (await request.get('/api/public-lists/' + listId).then((r) => r.json())).progress,
      ).toBe(null);
      // The thread belongs to the list: nobody edits or deletes it on its own.
      expect((await send(author, 'delete', '/community/posts/' + postId)).ok()).toBe(false);

      // Anyone proposes changes to official lists; one admin decides. A rival is outdated then.
      const { version } = await read(reader, '/' + listId);
      const change = (who: Account, ...ids: string[]) =>
        send(who, 'post', '/public-lists', {
          language: 'de',
          texts: {
            de: { title: saga, description: 'Alle Filme der Reihe.' },
            en: { title: universe, description: 'All films of the series.' },
          },
          kind: 'OFFICIAL',
          base: { listId, version },
          items: entries(...ids),
        }).then((r) => r.json());
      const extended = (await change(reader, ...titles, fourth)).proposalId as string;
      const rival = (await change(author, ...titles.slice(0, 2))).proposalId as string;
      await admin.page.goto('/lists/proposals/' + extended);
      await expect(admin.page.locator('.plist-diff')).toContainText('1 Titel neu dabei');
      await admin.page.screenshot({ path: 'test-results/list-change.png', fullPage: true });
      await admin.page.getByRole('button', { name: 'Freigeben' }).click();
      await expect(admin.page.locator('.route-status')).toHaveText('Veröffentlicht');
      expect(await read(reader, '/' + listId)).toMatchObject({ count: 4, version: version + 1 });
      expect((await vote(admin, rival, { verdict: 'APPROVE', revision: 1 })).status()).toBe(409);
      expect((await read(author, '/proposals/' + rival)).outdated).toBe(true);
      expect((await send(author, 'delete', '/public-lists/proposals/' + rival)).ok()).toBe(true);

      // Anyone adds a missing language later. Until then the English version stands in.
      const french = 'Série ' + author.username;
      const cookies = (value: string) =>
        reader.context.addCookies([
          { name: 'taleshelf_locale', value, url: new URL(open.url()).origin },
        ]);
      await cookies('fr');
      await open.goto('/lists/' + listId);
      await expect(open.locator('h1')).toHaveText(universe);
      await expect(open.locator('.plist-head')).not.toContainText('allemand');
      await open.getByRole('link', { name: 'Ajouter une traduction' }).click();
      await expect(open.getByRole('button', { name: 'français' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await open.getByLabel('Nom de la liste').fill(french);
      await open.screenshot({ path: 'test-results/list-translate.png', fullPage: true });
      await open.locator('.route-edit-submit button[type=submit]').click();
      await expect(open).toHaveURL(/\/lists\/proposals\/[0-9a-f-]{36}$/);
      const translation = open.url().split('/').at(-1)!;
      await admin.page.goto('/lists/proposals/' + translation);
      await expect(admin.page.locator('.plist-diff li')).toHaveText([
        'Französisch · Übersetzung ergänzt',
      ]);
      await admin.page.screenshot({ path: 'test-results/list-translation.png', fullPage: true });
      await admin.page.getByRole('button', { name: 'Freigeben' }).click();
      await expect(admin.page.locator('.route-status')).toHaveText('Veröffentlicht');
      await open.goto('/lists/' + listId);
      await expect(open.locator('h1')).toHaveText(french);
      await expect(open.locator('.plist-untranslated')).toHaveCount(0);
      // The thread and the notice speak the language of the reader, too.
      const thread = (who: Account) =>
        who.page.request.get('/api/community/posts/' + postId).then((r) => r.json());
      expect(await thread(reader)).toMatchObject({
        title: french,
        body: 'All films of the series.',
      });
      expect(await thread(author)).toMatchObject({ title: saga, body: 'Alle Filme der Reihe.' });
      const notices = await open.request.get('/api/me/notifications').then((r) => r.json());
      expect(notices.items[0].publishedList).toMatchObject({ title: french, event: 'PUBLISHED' });
      await cookies('de');

      // An own list: published from the library, later updated directly.
      const own = await send(author, 'post', '/lists', { name: favourites, private: true }).then(
        (r) => r.json(),
      );
      for (const id of [first, sequel])
        await send(author, 'put', '/lists/' + own.id + '/items/' + id);
      expect(
        (
          await reader.page.request.get('/api/public-lists/publication?kind=media&id=' + own.id)
        ).status(),
      ).toBe(404);
      await page.goto('/library?list=' + own.id);
      await page.getByRole('link', { name: 'Veröffentlichen' }).click();
      await expect(rows).toHaveCount(2);
      await expect(name).toHaveValue(favourites);
      await languages.getByRole('button', { name: 'Englisch' }).click();
      await name.fill(favourites + ' EN');
      await page.getByRole('button', { name: 'Zur Prüfung einreichen' }).click();
      await expect(page).toHaveURL(/\/lists\/proposals\//);
      const mine = page.url().split('/').at(-1)!;
      const approved = await vote(admin, mine, { verdict: 'APPROVE', revision: 1 });
      const ownList = (await approved.json()).listId as string;
      created.push(ownList);
      await send(author, 'put', '/lists/' + own.id + '/items/' + third);
      await page.goto('/library?list=' + own.id);
      await page.getByRole('link', { name: 'Veröffentlichung aktualisieren' }).click();
      await expect(rows).toHaveCount(3);
      await page.getByRole('button', { name: 'Speichern', exact: true }).click();
      await expect(page).toHaveURL(new RegExp('/lists/' + ownList + '$'));
      await expect(page.locator('.plist-grid .card')).toHaveCount(3);
      // Nobody else changes it, and a new name needs a review again.
      const foreign = {
        ...wording(favourites + ' EN', { de: { title: favourites } }, 'de'),
        kind: 'COMMUNITY',
        items: entries(first, sequel),
      };
      const current = { listId: ownList, version: 2 };
      expect(
        (await send(reader, 'post', '/public-lists', { ...foreign, base: current })).status(),
      ).toBe(404);
      expect((await send(reader, 'delete', '/public-lists/' + ownList)).ok()).toBe(false);
      const renamed = await send(author, 'post', '/public-lists', {
        ...foreign,
        ...wording(favourites + ' EN', { de: { title: favourites + ' 2' } }, 'de'),
        base: current,
      }).then((r) => r.json());
      expect(renamed.proposalId).toBeTruthy();
      expect((await read(reader, '/' + ownList)).title).toBe(favourites);

      // Phones: nothing sticks out.
      await page.emulateMedia({ colorScheme: 'light' });
      await page.goto('/search?type=lists');
      await expect(page.locator('.plist-card').first()).toBeVisible();
      await page.screenshot({ path: 'test-results/list-light-search.png', fullPage: true });
      await page.goto('/lists/' + listId);
      await expect(page.locator('.plist-grid .card').first()).toBeVisible();
      await page.screenshot({ path: 'test-results/list-light-detail.png', fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
      for (const path of [
        '/search?type=lists',
        '/lists/' + listId,
        '/lists/new',
        '/lists/new?list=' + listId + '&lang=it',
        '/lists/mine',
        '/lists/proposals/' + mine,
      ]) {
        await page.goto(path);
        await expect(page.locator('h1').first()).toBeVisible();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          path,
        ).toBe(false);
        await page.screenshot({
          path: 'test-results/list-mobile' + path.replace(/[^a-z]+/g, '-').slice(0, 24) + '.png',
          fullPage: true,
        });
      }

      // The author withdraws, moderation takes down with a reason; both vanish with their thread.
      expect((await send(author, 'delete', '/public-lists/' + ownList)).ok()).toBe(true);
      expect((await request.get('/api/public-lists/' + ownList)).status()).toBe(404);
      const archive = (reason: string) =>
        send(moderator, 'post', '/public-lists/' + listId + '/archive', { reason });
      expect((await archive('x')).status()).toBe(400);
      expect((await archive('Testliste entfernen')).ok()).toBe(true);
      expect((await request.get('/api/public-lists/' + listId)).status()).toBe(404);
      for (const path of ['', '/comments'])
        expect(
          (await reader.page.request.get('/api/community/posts/' + postId + path)).status(),
        ).toBe(404);
    } finally {
      // Published lists outlive the accounts of this run.
      for (const id of created)
        await send(admin, 'post', '/public-lists/' + id + '/archive', { reason: 'E2E-Fixture' });
      for (const account of [author, reader, moderator, second, admin])
        await account.context.close();
    }
  },
);
