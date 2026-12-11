import { expect, publishFixtureProfile, test } from './fixtures';
import { localOnly, member, removeSubjects } from './book-accounts';

test.beforeAll(() => localOnly());
test.afterAll(async ({ request }) => removeSubjects(request));

test(
  'readable title addresses, library selection, notifications and books in discovery',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const me = await member(browser, request);
    const friend = await member(browser, request);
    const errors: string[] = [];
    me.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const api = me.page.request;
      const ids: string[] = [];
      for (const tmdb of [550, 680, 13])
        ids.push((await api.get('/api/catalog/resolve/MOVIE/' + tmdb).then((r) => r.json())).id);
      for (const id of ids)
        await api.put('/api/library/' + id, { headers: me.headers, data: { status: 'PLANNING' } });
      const [fight] = ids as [string];

      // Readable reference: short id plus slug resolves; a full id moves to the readable form.
      const resolved = await api.get('/api/refs/media/' + fight.slice(0, 8) + '-whatever');
      expect(await resolved.json()).toEqual({ id: fight });
      expect((await api.get('/api/refs/media/not-a-ref')).status()).toBe(404);
      await me.page.goto('/media/' + fight);
      await expect(me.page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30000 });
      // Old addresses move to the section of the title: films live under /movies.
      await expect(me.page).toHaveURL(new RegExp('/movies/' + fight.slice(0, 8) + '-[a-z0-9-]+$'));
      await me.page.goto('/shows/' + fight.slice(0, 8));
      await expect(me.page).toHaveURL(new RegExp('/movies/' + fight.slice(0, 8) + '-[a-z0-9-]+$'));

      // Grouped pages walk the status groups; selection mode ends with the bar's close button.
      const grouped = await api
        .get('/api/library?group=status&pageSize=12')
        .then((r) => r.json() as Promise<{ items: { status: string }[]; total: number }>);
      expect(grouped.total).toBe(3);
      await me.page.goto('/library');
      await me.page.getByRole('button', { name: 'Auswählen' }).click();
      const bar = me.page.locator('.bulk-bar');
      await expect(bar).toBeVisible();
      await me.page.locator('.select-check').nth(1).click();
      await expect(bar).toContainText('1 ausgewählt');
      await me.page.screenshot({ path: test.info().outputPath('library-select.png') });
      await bar.getByRole('button', { name: 'Auswahl beenden' }).click();
      await expect(bar).toBeHidden();
      await expect(me.page.locator('.select-check')).toHaveCount(0);

      // A friend request shows up in the bell panel with its answers; notifications can go.
      await publishFixtureProfile(me);
      await publishFixtureProfile(friend);
      const asked = await friend.page.request.put('/api/users/' + me.username + '/friendship', {
        headers: friend.headers,
      });
      expect(asked.ok(), 'friend request HTTP ' + asked.status()).toBe(true);
      await me.page.goto('/library');
      await me.page.getByRole('button', { name: /Benachrichtigungen/ }).click();
      const panel = me.page.locator('.notif-panel');
      await expect(panel.locator('.notif-request-list')).toContainText(friend.username);
      await expect(panel.getByRole('button', { name: /^Annehmen/ }).first()).toBeVisible();
      await me.page.screenshot({ path: test.info().outputPath('bell-requests.png') });
      const notifications = panel.locator('.notif-list .notif');
      const before = await notifications.count();
      expect(before).toBeGreaterThan(0);
      await notifications.first().hover();
      await notifications.first().getByRole('button', { name: 'Benachrichtigung löschen' }).click();
      await expect(notifications).toHaveCount(before - 1);
      // The request itself stays open.
      expect((await api.get('/api/me/notifications/count').then((r) => r.json())).requests).toBe(1);
      await me.page.keyboard.press('Escape');

      // "Discover everything" lists books next to films and series.
      await me.page.goto('/search');
      await expect(me.page.getByRole('link', { name: 'Bücher', exact: true })).toBeVisible();
      await expect(me.page.getByRole('heading', { name: 'Bücher im Trend' })).toBeVisible();
      await me.page.screenshot({ path: test.info().outputPath('search-books.png') });
      expect(errors).toEqual([]);
    } finally {
      await me.context.close();
      await friend.context.close();
    }
  },
);
