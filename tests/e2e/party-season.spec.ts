import { expect, test } from './fixtures';
import { localOnly, member, origin, removeSubjects } from './book-accounts';
import type { MediaDetail, WatchPartyItem } from '../../packages/contracts/src';

test.use({ actionTimeout: 10000 });
test.beforeAll(localOnly);
test.afterAll(({ request }) => removeSubjects(request));

test(
  'a watch night for a series names the season',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(180000);
    const host = await member(browser, request);
    const { page, headers } = host;
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const read = <T>(path: string) =>
      page.request.get('/api' + path).then((response) => response.json()) as Promise<T>;
    const send = (method: 'post' | 'patch', path: string, data: object) =>
      page.request[method]('/api' + path, { headers, data });
    try {
      // "Dark" has three seasons; the first one is seen, so the second one is next.
      const show = await read<{ id: string }>('/catalog/resolve/TV/70523');
      const detail = await read<MediaDetail>('/catalog/' + show.id);
      expect(detail.seasons.map((season) => season.number)).toEqual(
        expect.arrayContaining([1, 2, 3]),
      );
      const first = await read<{ episodes: { id: string }[] }>(
        '/catalog/' + show.id + '/seasons/1',
      );
      await page.request.put('/api/library/' + show.id, { headers, data: { status: 'WATCHING' } });
      const seen = await send('post', '/tracking/' + show.id + '/episodes', {
        episodeIds: first.episodes.map((episode) => episode.id),
        watched: true,
        idempotencyKey: crypto.randomUUID(),
      });
      expect(seen.ok(), await seen.text()).toBe(true);

      await page.setViewportSize({ width: 393, height: 852 });
      await page.goto('/media/' + show.id);
      await page.getByRole('button', { name: 'Watch-Abend planen' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Zum Schauen einladen' });
      const field = dialog.locator('#party-season');
      await expect(field).toHaveText('Ganze Serie');
      await field.click();
      await page.screenshot({ path: 'test-results/party-season-options.png' });
      await page.getByRole('menuitemradio', { name: 'Staffel 2 · bei dir als Nächstes' }).click();
      await page.screenshot({ path: 'test-results/party-season-dialog.png' });
      await dialog.getByRole('checkbox', { name: /Einladungslink/ }).check();
      await dialog.getByRole('button', { name: 'Einladung erstellen' }).click();
      await expect(dialog).toHaveCount(0);

      const { items } = await read<{ items: WatchPartyItem[] }>('/parties?scope=upcoming');
      const party = items[0]!;
      expect(party).toMatchObject({ season: 2, media: { id: show.id } });
      await page.goto('/parties');
      const card = page.locator('#party-' + party.id);
      await expect(card.locator('.party-season')).toHaveText('Staffel 2');
      await card.screenshot({ path: 'test-results/party-season-card.png' });

      // The invitation page and its calendar file say it too, in the language of the guest.
      const token = party.inviteUrl!.split('/').pop()!;
      const guest = await browser.newContext({ baseURL: origin, locale: 'en-US' });
      const visitor = await guest.newPage();
      await visitor.goto('/invite/' + token);
      await expect(visitor.getByRole('heading', { level: 1 })).toContainText('Season 2');
      await visitor.screenshot({ path: 'test-results/party-season-invite.png' });
      const ics = await visitor.request.get('/api/invites/' + token + '/ics', {
        headers: { 'accept-language': 'en-US,en;q=0.9' },
      });
      expect(await ics.text()).toContain('Season 2');
      await guest.close();

      // Editing picks another season or the whole series again.
      await card.getByRole('button', { name: 'Bearbeiten' }).click();
      const editor = page.getByRole('dialog', { name: 'Watch-Abend bearbeiten' });
      const chosen = editor.locator('#party-season');
      await expect(chosen).toContainText('Staffel 2');
      await chosen.click();
      await page.getByRole('menuitemradio', { name: 'Staffel 3' }).click();
      await editor.getByRole('button', { name: 'Speichern' }).click();
      await expect(card.locator('.party-season')).toHaveText('Staffel 3');
      expect((await send('patch', '/parties/' + party.id, { season: null })).ok()).toBe(true);
      expect((await read<WatchPartyItem>('/parties/' + party.id)).season).toBeNull();

      // Seasons that do not exist are refused, and films have none.
      expect((await send('patch', '/parties/' + party.id, { season: 99 })).status()).toBe(400);
      const movie = await read<{ id: string }>('/catalog/resolve/MOVIE/13');
      const night = { mediaId: movie.id, link: true };
      expect((await send('post', '/parties', { ...night, season: 1 })).status()).toBe(400);
      await page.goto('/media/' + movie.id);
      await page.getByRole('button', { name: 'Watch-Abend planen' }).first().click();
      await expect(dialog.getByText('Wer ist dabei?')).toBeVisible();
      await expect(dialog.getByText('Was schaut ihr?')).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await host.context.close();
    }
  },
);
