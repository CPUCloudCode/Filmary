import { expect, publishFixtureProfile, test } from './fixtures';
import { localOnly, member, origin, removeSubjects } from './book-accounts';
import type { PartyInviteView, WatchPartyItem } from '../../packages/contracts/src';

test.use({ actionTimeout: 20000 });
test.beforeAll(localOnly);
test.afterAll(({ request }) => removeSubjects(request));

type Member = Awaited<ReturnType<typeof member>>;
const evening = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(20, 0, 0, 0);
  return date.toISOString();
};

test(
  'invitation links use the account and guests by name can become accounts',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(240000);
    const host = await member(browser, request);
    const friend = await member(browser, request);
    const stranger = await member(browser, request);
    const late = await member(browser, request);
    const errors: string[] = [];
    for (const person of [host, friend, stranger, late])
      person.page.on('pageerror', (error) => errors.push(error.message));
    const post = (person: Member, path: string, data: unknown = {}) =>
      person.page.request.post('/api' + path, { headers: person.headers, data });
    const byLink = (token: string, data: Record<string, unknown>) =>
      request.post(origin + '/api/invites/' + token + '/response', { headers: { origin }, data });
    try {
      // Everyone else keeps the private profile of a new account.
      await publishFixtureProfile(friend);
      const asked = await host.page.request.put('/api/users/' + friend.username + '/friendship', {
        headers: host.headers,
      });
      expect(asked.ok()).toBeTruthy();
      const accepted = await friend.page.request.patch(
        '/api/users/' + host.username + '/friendship',
        { headers: friend.headers },
      );
      expect(accepted.ok()).toBeTruthy();
      const movie = (
        await host.page.request.get('/api/catalog/resolve/MOVIE/13').then((r) => r.json())
      ).id;
      const party = (await post(host, '/parties', {
        mediaId: movie,
        startsAt: evening(3),
        guestNames: ['Tante Ute'],
        link: true,
      }).then((r) => r.json())) as WatchPartyItem;
      const read = (person: Member = host) =>
        person.page.request
          .get('/api/parties/' + party.id)
          .then((r) => r.json()) as Promise<WatchPartyItem>;
      const shared = new URL(party.inviteUrl!).pathname;
      const token = shared.split('/').pop()!;

      // Signed in without being a friend: the link answers with the account, no name needed.
      const { page } = stranger;
      await page.goto(shared);
      const form = page.locator('.invite-form');
      await expect(form.getByText('Du antwortest als')).toBeVisible();
      await expect(form.getByLabel('Dein Name')).toHaveCount(0);
      await expect(page.locator('.invite-mail')).toHaveCount(0);
      await page.screenshot({ path: 'test-results/invite-account.png', fullPage: true });
      await form.getByRole('button', { name: 'Bin dabei', exact: true }).click();
      await form.getByRole('button', { name: 'Antwort senden' }).click();
      await expect(page).toHaveURL(origin + '/parties#party-' + party.id);
      await expect(page.locator('#party-' + party.id)).toBeVisible();
      expect(await read()).toMatchObject({
        guests: [{ user: { username: stranger.username }, response: 'YES' }],
        invitees: [],
      });
      const notices = await host.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(notices.items[0]).toMatchObject({
        actor: { username: stranger.username },
        party: { id: party.id, event: 'RESPONSE' },
      });
      // Back on the link, the night is in the app and cannot be answered a second time.
      await page.goto(shared);
      await expect(page.getByText('Du bist mit deinem Taleshelf-Konto eingeladen.')).toBeVisible();
      await expect(form).toHaveCount(0);

      // Someone answers by name first and takes the answer into the account afterwards.
      await late.page.goto(shared);
      await late.page.getByRole('button', { name: 'Mit einem Namen antworten' }).click();
      await late.page.getByLabel('Dein Name').fill('Kim');
      await late.page.getByRole('button', { name: 'Vielleicht', exact: true }).click();
      await late.page.getByRole('button', { name: 'Antwort senden' }).click();
      await expect(late.page.locator('.invite-personal')).toBeVisible();
      const personal = new URL(late.page.url()).pathname.split('/').pop()!;
      expect(personal).not.toBe(token);
      expect((await read()).invitees).toMatchObject([{ name: 'Kim', response: 'MAYBE' }]);
      await late.page.goto(shared);
      await expect(late.page.getByText('Deine bisherige Antwort als „Kim“')).toBeVisible();
      await late.page.screenshot({ path: 'test-results/invite-take-over.png', fullPage: true });
      await late.page.getByRole('button', { name: 'Antwort senden' }).click();
      await expect(late.page).toHaveURL(origin + '/parties#party-' + party.id);
      const taken = await read();
      expect(taken.invitees).toEqual([]);
      expect(taken.guests).toHaveLength(2);
      expect(taken.guests.find((guest) => guest.user.username === late.username)?.response).toBe(
        'MAYBE',
      );
      expect((await request.get(origin + '/api/invites/' + personal)).status()).toBe(404);

      // Signed out, the page offers the sign-in that leads back to the invitation.
      const visitor = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
      const guest = await visitor.newPage();
      await guest.goto(shared);
      await expect(guest.locator('.invite-sign-in a')).toHaveAttribute(
        'href',
        '/api/auth/login?returnTo=' + encodeURIComponent(shared),
      );
      await guest.getByLabel('Dein Name').fill('Oma Inge');
      await guest.getByRole('button', { name: 'Bin dabei', exact: true }).click();
      await guest.getByRole('button', { name: 'Antwort senden' }).click();
      await expect(guest.locator('.invite-personal')).toBeVisible();
      await visitor.close();

      // The host links a guest by name to a friend; the answer stays.
      await host.page.goto('/parties');
      const card = host.page.locator('#party-' + party.id);
      await card.getByRole('button', { name: 'Oma Inge mit einem Konto verknüpfen' }).click();
      let dialog = host.page.getByRole('dialog', { name: 'Wer ist Oma Inge?' });
      await dialog.locator('label', { hasText: '@' + friend.username }).click();
      await host.page.screenshot({ path: 'test-results/party-link-account.png' });
      await dialog.getByRole('button', { name: 'Verknüpfen' }).click();
      await expect(dialog).toHaveCount(0);
      const linked = await read(friend);
      expect(linked).toMatchObject({ myResponse: 'YES', invitees: [] });
      const invited = await friend.page.request.get('/api/me/notifications').then((r) => r.json());
      expect(invited.items[0]).toMatchObject({ party: { id: party.id, event: 'INVITE' } });
      // A typed name that turns out to be somebody on the list already just goes.
      await card.getByRole('button', { name: 'Tante Ute mit einem Konto verknüpfen' }).click();
      dialog = host.page.getByRole('dialog', { name: 'Wer ist Tante Ute?' });
      await dialog.locator('label', { hasText: 'Steht schon auf der Gästeliste' }).first().click();
      await dialog.getByRole('button', { name: 'Verknüpfen' }).click();
      await expect(dialog).toHaveCount(0);
      expect(await read()).toMatchObject({ guestNames: [], guests: [{}, {}, {}] });
      // Editing lists every account guest, so guests who are no friends stay (or can be removed).
      await card.getByRole('button', { name: 'Bearbeiten' }).click();
      const chips = host.page.getByRole('dialog').locator('.companion-chip');
      await expect(chips).toHaveCount(3);
      await card.page().keyboard.press('Escape');
      await card.screenshot({ path: 'test-results/party-accounts-card.png' });

      // A poll: votes and own dates move to the account; the account's own answer wins.
      const poll = (await post(host, '/parties', {
        mediaId: movie,
        options: [evening(4), evening(5)],
        guestOptions: true,
        guests: [friend.username],
        link: true,
      }).then((r) => r.json())) as WatchPartyItem;
      const pollToken = poll.inviteUrl!.split('/').pop()!;
      const [first, second] = poll.options;
      const named = (await byLink(pollToken, {
        name: 'Fred',
        votes: { [first!.id]: 'NO', [second!.id]: 'YES' },
        addOption: evening(6),
      }).then((r) => r.json())) as PartyInviteView;
      await post(friend, '/parties/' + poll.id + '/response', { votes: { [first!.id]: 'YES' } });
      const joined = (await post(friend, '/parties/join', { token: named.personalToken }).then(
        (r) => r.json(),
      )) as WatchPartyItem;
      expect(joined.invitees).toEqual([]);
      expect(joined.guests).toHaveLength(1);
      expect(joined.options.map((option) => option.mine)).toEqual(['YES', 'YES', 'YES']);
      expect(joined.options[2]!.addedBy).toBe(joined.guests[0]!.user.displayName);

      // Limits: CSRF, unknown links, the own link, other people's lists and non-friends.
      const other = (await byLink(pollToken, { name: 'Max', votes: { [first!.id]: 'YES' } }).then(
        (r) => r.json(),
      )) as PartyInviteView;
      const max = (
        (await host.page.request
          .get('/api/parties/' + poll.id)
          .then((r) => r.json())) as WatchPartyItem
      ).invitees[0]!;
      const link = '/parties/' + poll.id + '/invitees/' + max.id + '/account';
      const status = async (response: ReturnType<typeof post>) => (await response).status();
      expect(
        await status(
          late.page.request.post('/api/parties/join', {
            headers: { origin },
            data: { token: pollToken, response: 'YES' },
          }),
        ),
      ).toBe(403);
      expect(await status(post(late, '/parties/join', { token: 'x'.repeat(43) }))).toBe(404);
      expect(await status(post(host, '/parties/join', { token: pollToken }))).toBe(400);
      expect(await status(post(friend, link, { username: friend.username }))).toBe(403);
      expect(await status(post(host, link, { username: stranger.username }))).toBe(400);
      // With a block, the link offers no account and does not let the account in.
      const blocked = await host.page.request.put('/api/users/' + late.username + '/block', {
        headers: host.headers,
      });
      expect(blocked.ok()).toBeTruthy();
      expect(
        await late.page.request.get('/api/invites/' + pollToken).then((r) => r.json()),
      ).toMatchObject({ viewer: null, account: null, partyId: null });
      expect(await status(post(late, '/parties/join', { token: other.personalToken }))).toBe(403);
      expect(errors).toEqual([]);
    } finally {
      for (const person of [host, friend, stranger, late]) await person.context.close();
    }
  },
);
