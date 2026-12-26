import { expect, publishFixtureProfile, test, type Page } from './fixtures';
import { localOnly, member, removeSubjects } from './book-accounts';
import { publicPrivacy, type MediaCard, type ProfileShelf } from '../../packages/contracts/src';

test.use({ actionTimeout: 20000 });
test.beforeAll(localOnly);
test.afterAll(({ request }) => removeSubjects(request));

const support = process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185';
const pick = async (page: Page, title: string) => {
  const dialog = page.getByRole('dialog', { name: 'Deine vier Filme' });
  await dialog.getByRole('searchbox').fill(title);
  await expect(dialog.getByRole('heading', { name: 'Treffer' })).toBeVisible();
  await dialog
    .locator('.shelf-picker-grid')
    .getByRole('button', { name: title + ' auswählen', exact: true })
    .first()
    .click();
};
const noSidewaysScroll = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(0);

test(
  'the shelf holds four titles that others take out, turn over and report',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const owner = await member(browser, request);
    const visitor = await member(browser, request);
    const staff = await member(browser, request, 'admin');
    const { page } = owner;
    const address = '/u/' + owner.username + '/shelf';
    const shelfFor = (who: typeof owner) =>
      who.page.request.get('/api/users/' + owner.username + '/shelf');
    const boardsFor = async (who: typeof owner) =>
      ((await (await shelfFor(who)).json()) as ProfileShelf).boards;
    const put = (board: string, items: object[]) =>
      page.request.put('/api/me/shelf/' + board, { headers: owner.headers, data: { items } });
    try {
      await publishFixtureProfile(owner);
      await publishFixtureProfile(visitor);
      const { items: catalog } = (await page.request
        .get('/api/catalog?type=MOVIE&list=popular&page=1')
        .then((response) => response.json())) as { items: MediaCard[] };
      // Titles whose name is unique, so that searching for them finds the right one.
      const films = catalog
        .filter(
          (film) =>
            film.posterPath && catalog.filter(({ title }) => title === film.title).length < 2,
        )
        .slice(0, 5);
      expect(films).toHaveLength(5);
      const [first, second, third, fourth, fifth] = films as [
        MediaCard,
        MediaCard,
        MediaCard,
        MediaCard,
        MediaCard,
      ];
      const track = (film: MediaCard, data: object) =>
        page.request.put('/api/library/' + film.id, {
          headers: owner.headers,
          data: { status: 'COMPLETED', ...data },
        });
      expect((await track(first, { favorite: true, rating: 90 })).ok()).toBe(true);

      // Favourites are the first suggestions; others already see three titles.
      await page.goto(address);
      await expect(page.locator('.profile-tabs a').nth(1)).toHaveText('Shelf');
      const board = page.getByRole('region', { name: 'Shelf: Filme' });
      await board.getByRole('button', { name: 'Filme bearbeiten' }).click();
      const editor = page.getByRole('dialog', { name: 'Deine vier Filme' });
      await editor.getByRole('button', { name: first.title + ' auswählen', exact: true }).click();
      await pick(page, second.title);
      await pick(page, third.title);
      await editor.getByRole('button', { name: 'Speichern' }).click();
      await expect(page.getByText('Gespeichert. Noch 1 Platz frei.')).toBeVisible();
      await expect(board.getByRole('button', { name: /vom Shelf nehmen/ })).toHaveCount(3);
      await visitor.page.goto(address);
      await expect(
        visitor.page.locator('.shelf-spot').getByRole('button', { name: /vom Shelf nehmen/ }),
      ).toHaveCount(3);
      // Free places and empty boards are only for the owner.
      await expect(visitor.page.locator('.shelf-spot')).toHaveCount(3);
      await expect(visitor.page.getByRole('region', { name: /^Shelf:/ })).toHaveCount(1);
      await visitor.page.screenshot({ path: 'test-results/shelf-three.png' });

      // The fourth completes the board, and its text follows right away.
      await board.getByRole('button', { name: 'Freier Platz: Titel auswählen' }).click();
      await pick(page, fourth.title);
      await editor.getByLabel('Warum steht ' + fourth.title).fill('Weil am Ende alles gut wird.');
      await editor.getByLabel('Enthält Spoiler').check();
      // A fifth one only comes in for another.
      await editor.getByRole('button', { name: 'Titel austauschen' }).click();
      await pick(page, fifth.title);
      await expect(editor.getByText('Wer muss für ' + fifth.title + ' gehen?')).toBeVisible();
      await page.screenshot({ path: 'test-results/shelf-swap.png' });
      await editor.getByRole('button', { name: second.title + ' weicht' }).click();
      // Leaving with changes asks first.
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Weiter bearbeiten' }).click();
      await editor.getByRole('button', { name: 'Speichern' }).click();
      await expect(page.getByText('Dein Brett steht.')).toBeVisible();
      const titles = (boards: ProfileShelf['boards']) =>
        boards.map(({ items }) =>
          items.map(({ title }) => (title.kind === 'media' ? title.media.title : title.book.title)),
        );
      const order = [first.title, fifth.title, third.title, fourth.title];
      expect(titles(await boardsFor(visitor))).toEqual([order]);
      await page.screenshot({ path: 'test-results/shelf-own.png', fullPage: true });

      // The server keeps to four, to the right kind and to one place per title.
      const ids = films.map(({ id }) => ({ id }));
      expect((await put('MOVIE', ids)).status()).toBe(400);
      expect((await put('MOVIE', [ids[0]!, ids[0]!])).status()).toBe(400);
      expect((await put('TV', ids.slice(0, 1))).status()).toBe(404);
      expect((await put('GAME', [])).status()).toBe(400);
      expect(
        (await page.request.put('/api/me/shelf/MOVIE', { data: { items: [] } })).status(),
      ).toBe(403);

      // Others find it in the overview and take a title out.
      const reader = visitor.page;
      await reader.goto('/u/' + owner.username);
      const preview = reader.locator('.shelf-preview');
      await expect(preview.getByRole('link', { name: first.title })).toBeVisible();
      await preview.screenshot({ path: 'test-results/shelf-preview.png' });
      // On a phone, four covers fill the board to the same margin on both sides, in every design.
      const desktop = reader.viewportSize()!;
      await reader.setViewportSize({ width: 393, height: 852 });
      for (const style of ['glow', 'wood', 'glass', 'retro', 'cinema']) {
        const margins = await preview.locator('.shelf-preview-boards').evaluate((boards, value) => {
          boards.setAttribute('data-style', value);
          const [row, covers] = [boards.querySelector('ul')!, boards.querySelectorAll('li')];
          const side = (node: Element) => node.getBoundingClientRect();
          return [
            covers.length,
            Math.round(side(covers[0]!).left - side(row).left),
            Math.round(side(row).right - side(covers[3]!).right),
          ];
        }, style);
        expect(margins, style).toEqual([4, 14, 14]);
      }
      await preview.screenshot({ path: 'test-results/shelf-preview-phone.png' });
      await reader.setViewportSize(desktop);
      await preview.getByRole('link', { name: first.title }).click();
      const stage = (title: string) => reader.getByRole('dialog', { name: title, exact: true });
      await expect(stage(first.title)).toBeVisible();
      await reader.waitForTimeout(800);
      await reader.screenshot({ path: 'test-results/shelf-hand.png' });
      const turn = reader.getByRole('button', { name: 'Umdrehen' });
      // The side that faces away is out of reach for keys and screen readers.
      const back = reader.locator('.shelf-stage .is-back');
      await expect(back).toHaveAttribute('inert');
      await turn.click();
      await expect(back).not.toHaveAttribute('inert');
      await expect(stage(first.title).getByText('Steht hier ganz ohne Worte.')).toBeVisible();
      await expect(stage(first.title).getByText('Bewertung: 90')).toBeVisible();
      await expect(stage(first.title).getByRole('link', { name: 'Zur Titelseite' })).toBeVisible();
      // Keys go through the board, in a circle.
      await reader.keyboard.press('ArrowLeft');
      await expect(stage(fourth.title)).toBeVisible();
      await expect(turn).toHaveAttribute('aria-pressed', 'false');
      await reader.locator('.shelf-look').click();
      await expect(stage(fourth.title).getByText('Der Text enthält Spoiler.')).toBeVisible();
      await expect(reader.getByText('Weil am Ende alles gut wird.')).toHaveCount(0);
      await reader.waitForTimeout(800);
      await reader.locator('.shelf-note-spoiler').getByRole('button').click();
      await expect(reader.getByText('Weil am Ende alles gut wird.')).toBeVisible();
      await reader.screenshot({ path: 'test-results/shelf-back.png' });

      // A report goes to the moderation, which hides the text and leaves the title.
      await stage(fourth.title).getByRole('button', { name: 'Text melden' }).click();
      const report = reader.getByRole('dialog', { name: 'Inhalt melden' });
      await report.getByRole('radio').first().check();
      await report.getByRole('button', { name: 'Meldung senden' }).click();
      await expect(reader.getByText('Danke! Die Moderation prüft deine Meldung.')).toBeVisible();
      await reader.keyboard.press('Escape');
      await expect(stage(fourth.title)).toHaveCount(0);
      // Back on the board, the focus is at the title that was in hand.
      await expect(
        reader.getByRole('button', { name: fourth.title + ' vom Shelf nehmen, mit Text' }),
      ).toBeFocused();
      const ticket = (
        await reader.request.get(support + '/api/support/tickets').then((r) => r.json())
      ).items?.find((item: { title: string }) => item.title.includes('@' + owner.username));
      await staff.page.goto(support + '/api/auth/login?returnTo=/staff');
      await expect(staff.page).toHaveURL(support + '/staff');
      const desk = await staff.page.request
        .get(support + '/api/auth/session')
        .then((r) => r.json());
      const queue = await staff.page.request
        .get(support + '/api/staff/tickets?kind=REPORT')
        .then((r) => r.json());
      const row = queue.items.find((item: { title: string }) =>
        item.title.includes('@' + owner.username),
      );
      expect(row ?? ticket).toBeTruthy();
      const detail = await staff.page.request
        .get(support + '/api/support/tickets/' + row.id)
        .then((r) => r.json());
      expect(detail.target.text).toBe('Weil am Ende alles gut wird.');
      expect(detail.target.href).toMatch(new RegExp(address + '\\?item='));
      const resolved = await staff.page.request.post(
        support + '/api/staff/tickets/' + row.id + '/resolve',
        {
          headers: { Origin: support, 'x-csrf-token': desk.csrfToken },
          data: { action: 'remove', note: 'E2E Text im Shelf ausgeblendet.' },
        },
      );
      expect(resolved.ok(), await resolved.text()).toBe(true);
      expect((await boardsFor(visitor))[0]!.items[3]).toMatchObject({ note: '', spoiler: false });
      expect((await boardsFor(owner))[0]!.items[3]).toMatchObject({ noteHidden: true });

      // Phone: four in a row, and swiping takes the next one.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(address);
      await expect(board.getByRole('button', { name: /vom Shelf nehmen/ })).toHaveCount(4);
      await noSidewaysScroll(page);
      await page.screenshot({ path: 'test-results/shelf-phone.png', fullPage: true });
      await board.getByRole('button', { name: fourth.title + ' vom Shelf' }).click();
      await page.getByRole('button', { name: 'Umdrehen' }).click();
      await expect(page.getByText('Die Moderation hat diesen Text ausgeblendet.')).toBeVisible();
      await page.waitForTimeout(800);
      await page.screenshot({ path: 'test-results/shelf-phone-back.png' });
      const hand = (title: string) => page.getByRole('dialog', { name: title, exact: true });
      const touch = await owner.context.newCDPSession(page);
      const swipe = async (from: number, to: number) => {
        const at = (x: number) => ({ touchPoints: [{ x, y: 400 }] });
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', ...at(from) });
        for (const part of [0.3, 0.6, 1])
          await touch.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            ...at(from + (to - from) * part),
          });
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      await swipe(120, 300);
      await expect(hand(third.title)).toBeVisible();
      await swipe(300, 120);
      await expect(hand(fourth.title)).toBeVisible();
      // Without motion it only fades, and still goes back.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.keyboard.press('Escape');
      await expect(hand(fourth.title)).toHaveCount(0);
      await board.getByRole('button', { name: fourth.title + ' vom Shelf' }).click();
      await page.getByRole('button', { name: 'Umdrehen' }).click();
      await page.getByRole('button', { name: 'Text ändern' }).click();
      await expect(editor.getByLabel('Warum steht ' + fourth.title)).toBeVisible();
      await editor.getByRole('button', { name: 'Schließen' }).first().click();

      // A title that is private in the library is only missing for others.
      expect((await track(first, { visibility: 'PRIVATE' })).ok()).toBe(true);
      expect(titles(await boardsFor(visitor))).toEqual([order.slice(1)]);
      expect((await boardsFor(owner))[0]!.restricted).toEqual([first.title]);
      await page.reload();
      await expect(board.getByText('Nicht alle sehen ' + first.title)).toBeVisible();
      expect((await track(first, { visibility: 'PUBLIC' })).ok()).toBe(true);
      expect(titles(await boardsFor(visitor))).toEqual([order]);

      // The design applies at once and for everyone; the settings offer the same choice.
      await page.setViewportSize({ width: 1280, height: 900 });
      await expect(page.locator('.shelf > .shelf-boards')).toHaveAttribute('data-style', 'glow');
      await page.getByRole('button', { name: 'Design', exact: true }).click();
      const designs = page.getByRole('dialog', { name: 'Design deines Shelfs' });
      await expect(designs.getByRole('radio', { name: 'Farblicht' })).toBeChecked();
      await designs.getByText('Kino', { exact: true }).click();
      await expect(page.getByText('Design gespeichert')).toBeVisible();
      await page.screenshot({ path: 'test-results/shelf-designs.png' });
      await page.keyboard.press('Escape');
      await expect(page.locator('.shelf > .shelf-boards')).toHaveAttribute('data-style', 'cinema');
      await page.goto('/settings?section=appearance');
      const choice = page.getByRole('radiogroup', { name: 'Design deines Shelfs' });
      await expect(choice.getByRole('radio', { name: 'Kino' })).toBeChecked();
      await choice.getByText('Holz', { exact: true }).click();
      await expect(choice.getByRole('radio', { name: 'Holz' })).toBeChecked();
      await expect(page.getByText('Design gespeichert')).toBeVisible();
      await reader.goto(address);
      await expect(reader.locator('.shelf > .shelf-boards')).toHaveAttribute('data-style', 'wood');
      const unknown = await page.request.patch('/api/me/preferences', {
        headers: owner.headers,
        data: { shelfStyle: 'marble' },
      });
      expect(unknown.status()).toBe(400);
      await page.goto(address);

      // The shelf follows the visibility of the favourites.
      const hidden = await page.request.patch('/api/me/preferences', {
        headers: owner.headers,
        data: { privacy: { ...publicPrivacy, favorites: 'PRIVATE' } },
      });
      expect(hidden.ok()).toBe(true);
      expect((await shelfFor(visitor)).ok()).toBe(false);
      await page.reload();
      await expect(page.getByText('Nur du siehst dein Shelf')).toBeVisible();
      await reader.goto(address);
      await expect(reader.locator('.shelf-plank')).toHaveCount(0);
    } finally {
      for (const account of [owner, visitor, staff]) await account.context.close();
    }
  },
);
