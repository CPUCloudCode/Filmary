import type { APIResponse, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { localOnly, member, origin, removeSubjects } from './book-accounts';
import type { PartyInviteView, PartyOpenCosts, WatchPartyItem } from '../../packages/contracts/src';

test.use({ actionTimeout: 10000 });
test.beforeAll(localOnly);
test.afterAll(({ request }) => removeSubjects(request));

type Member = Awaited<ReturnType<typeof member>>;
const json = async <T>(response: Promise<APIResponse>) => {
  const answer = await response;
  expect(answer.ok(), await answer.text()).toBe(true);
  return (await answer.json()) as T;
};
const get = <T>(person: Member, path: string) => json<T>(person.page.request.get('/api' + path));
const send = (
  person: Member,
  method: 'post' | 'put' | 'patch' | 'delete',
  path: string,
  data = {},
) => person.page.request[method]('/api' + path, { headers: person.headers, data });
/** A cinema visit tomorrow; the given people join through its link with their account. */
async function cinema(host: Member, guests: Member[], names: string[] = []) {
  const movie = await get<{ id: string }>(host, '/catalog/resolve/MOVIE/13');
  const party = await json<WatchPartyItem>(
    send(host, 'post', '/parties', {
      mediaId: movie.id,
      kind: 'CINEMA',
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      guestNames: names,
      link: true,
    }),
  );
  const token = party.inviteUrl!.split('/').pop()!;
  for (const guest of guests)
    await json(send(guest, 'post', '/parties/join', { token, response: 'YES' }));
  return { id: party.id, path: '/parties/' + party.id, token };
}
const events = async (person: Member) =>
  (await get<{ items: { party: { event: string } | null }[] }>(person, '/me/notifications')).items
    .map((item) => item.party?.event)
    .filter(Boolean);
const shot = (page: Page, id: string, name: string) =>
  page
    .locator('#party-' + id)
    .screenshot({ path: 'test-results/party-costs-' + name + '.png', animations: 'disabled' });

test(
  'payers enter tickets, guests see their share and report it as paid',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(120000);
    const host = await member(browser, request);
    const payer = await member(browser, request);
    const guest = await member(browser, request);
    const errors: string[] = [];
    for (const person of [host, payer, guest])
      person.page.on('pageerror', (error) => errors.push(error.message));
    try {
      const party = await cinema(host, [payer, guest], ['Tante Ute']);
      const { page } = host;
      await page.setViewportSize({ width: 393, height: 852 });
      await page.goto('/parties');
      const card = page.locator('#party-' + party.id);
      const panel = card.getByRole('region', { name: 'Tickets & Kosten' });
      await shot(page, party.id, 'start');

      // The host bought the tickets: everybody who is coming is already selected.
      await panel.getByRole('button', { name: 'Eintragen' }).click();
      const dialog = page.getByRole('dialog', { name: 'Was hast du bezahlt?' });
      await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(4);
      await dialog.getByLabel('Preis pro Person').fill('12,50');
      await dialog.getByLabel('Wie bekommst du das Geld?').fill('PayPal @host oder bar');
      await page.screenshot({
        path: 'test-results/party-costs-dialog.png',
        animations: 'disabled',
      });
      await dialog.getByRole('button', { name: /^Für 4 Personen eintragen · 50,00/ }).click();
      await expect(dialog).toHaveCount(0);
      await expect(panel.getByText('37,50 € offen von 3 Personen')).toBeVisible();
      await expect(panel.getByText('4 von 4 haben ein Ticket')).toBeVisible();

      // Aunt Ute paid in cash.
      await panel.getByRole('checkbox', { name: 'Ticket für Tante Ute ist bezahlt' }).check();
      await expect(panel.getByText('25,00 € offen von 2 Personen')).toBeVisible();

      // A second person laid out money as well and enters it themselves.
      await panel.getByRole('button', { name: 'Wer legt Geld aus?' }).click();
      const payers = page.getByRole('dialog', { name: 'Wer legt Geld aus?' });
      await payers.getByRole('checkbox', { name: payer.username }).check();
      await payers.getByRole('button', { name: 'Speichern' }).click();
      await expect(payers).toHaveCount(0);
      expect(await events(payer)).toEqual(['PAYER', 'COSTS']);
      await payer.page.goto('/parties');
      const second = payer.page.locator('#party-' + party.id);
      await second.getByRole('button', { name: 'Eintragen' }).click();
      const extra = payer.page.getByRole('dialog', { name: 'Was hast du bezahlt?' });
      await extra.getByRole('button', { name: 'Extra', exact: true }).click();
      await extra.getByLabel('Was war es?').fill('Popcorn');
      await extra.getByLabel('Preis pro Person').fill('8.5');
      await extra.getByRole('checkbox', { name: guest.username }).check();
      await extra.getByRole('button', { name: /^Für 1 Person eintragen/ }).click();
      await expect(second.getByText('8,50 € offen von 1 Person')).toBeVisible();
      await payer.page.setViewportSize({ width: 1280, height: 900 });
      await shot(payer.page, party.id, 'payer');

      // The guest sees both shares, how to pay, and nobody else's amounts.
      await guest.page.setViewportSize({ width: 393, height: 852 });
      await guest.page.goto('/parties');
      await expect(guest.page.locator('.cost-overview')).toContainText('Du zahlst noch 21,00 €');
      const own = guest.page.locator('#party-' + party.id);
      await expect(own.locator('.cost-bill')).toHaveCount(2);
      await expect(own).toContainText('PayPal @host oder bar');
      await expect(own.locator('.party-costs')).not.toContainText('Tante Ute');
      await guest.page.screenshot({
        path: 'test-results/party-costs-guest.png',
        animations: 'disabled',
        fullPage: true,
      });
      await own
        .locator('.cost-bill')
        .filter({ hasText: 'Popcorn' })
        .getByRole('button', { name: 'Habe ich bezahlt' })
        .click();
      await expect(own.getByText('bestätigt es noch')).toBeVisible();

      // The payer is told and confirms with one click.
      expect((await events(payer))[0]).toBe('PAID');
      await payer.page.reload();
      await expect(second.getByText('meldet: bezahlt')).toBeVisible();
      await second.getByRole('button', { name: 'Zahlung bestätigen' }).click();
      await expect(second.getByText('Alle haben bezahlt')).toBeVisible();

      // The host reminds whoever is left, once a day.
      await page.reload();
      await panel.getByRole('button', { name: 'Erinnern' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Erinnern' }).click();
      await expect(panel.getByRole('button', { name: 'Heute erinnert' })).toBeDisabled();
      expect((await events(guest))[0]).toBe('REMIND');
      expect((await send(host, 'post', party.path + '/costs/remind')).status()).toBe(429);
      await page.screenshot({
        path: 'test-results/party-costs-host.png',
        animations: 'disabled',
        fullPage: true,
      });

      // A wrong amount is corrected, and the entry can go.
      await panel
        .getByRole('button', { name: new RegExp('^Ticket für ' + guest.username + ' ändern') })
        .click();
      const edit = page.getByRole('dialog', { name: /^Ticket für/ });
      await expect(edit.getByLabel('Preis')).toHaveValue('12,50');
      await edit.getByLabel('Preis').fill('9');
      await page.screenshot({ path: 'test-results/party-costs-edit.png', animations: 'disabled' });
      await edit.getByRole('button', { name: 'Speichern' }).click();
      await expect(panel.getByText('21,50 € offen von 2 Personen')).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      for (const person of [host, payer, guest]) await person.context.close();
    }
  },
);

test(
  'costs stay private and with the right people',
  { tag: '@tmdb' },
  async ({ browser, request }) => {
    test.setTimeout(120000);
    const host = await member(browser, request);
    const guest = await member(browser, request);
    const other = await member(browser, request);
    const outsider = await member(browser, request);
    const byLink = (token: string, path: string, data: object) =>
      request.post(origin + '/api/invites/' + token + path, { headers: { origin }, data });
    try {
      const party = await cinema(host, [guest, other], ['Ute']);
      const costs = party.path + '/costs';
      const read = (person: Member = host) => get<WatchPartyItem>(person, party.path);
      const items = async (key: string) =>
        (await read()).costs!.people.find((person) => person.key === key)?.items ?? [];
      const kim = await json<PartyInviteView>(
        byLink(party.token, '/response', { name: 'Kim', response: 'YES' }),
      );
      const personal = kim.personalToken!;
      const link = 'i:' + (await read()).invitees[0]!.id;
      const ticket = { kind: 'TICKET', amount: 1250, people: ['u:' + guest.username] };

      // Guests cannot enter anything, outsiders see nothing, strangers are not on the list.
      expect((await send(guest, 'post', costs, ticket)).status()).toBe(403);
      expect((await send(outsider, 'post', costs, ticket)).status()).toBe(404);
      const stranger = { ...ticket, people: ['u:' + outsider.username] };
      expect((await send(host, 'post', costs, stranger)).status()).toBe(400);
      expect(
        (
          await send(guest, 'put', party.path + '/payers', { usernames: [guest.username] })
        ).status(),
      ).toBe(403);

      // Somebody gets their ticket themselves; a ticket from the host replaces that.
      await json(send(other, 'put', party.path + '/own-ticket', { own: true }));
      expect(
        (
          await send(other, 'put', party.path + '/own-ticket', { own: true, person: link })
        ).status(),
      ).toBe(403);
      expect((await read()).costs!.people.find((p) => p.key === 'u:' + other.username)?.own).toBe(
        true,
      );
      await json(
        send(host, 'post', costs, {
          ...ticket,
          currency: 'CHF',
          people: [guest.username, other.username].map((name) => 'u:' + name).concat(link, 'n:Ute'),
        }),
      );
      const after = (await read()).costs!;
      expect(after.currency).toBe('CHF');
      expect(after.people.some((person) => person.own)).toBe(false);
      expect((await send(host, 'post', costs, { ...ticket, currency: 'EUR' })).status()).toBe(400);

      // Everybody only reaches their own share.
      const [theirs] = await items('u:' + other.username);
      expect((await read(guest)).costs!.people).toHaveLength(1);
      const paid = { costs: [theirs!.id], paid: true };
      expect((await send(guest, 'post', costs + '/report', paid)).status()).toBe(404);
      expect((await send(guest, 'post', costs + '/settle', paid)).status()).toBe(403);
      expect((await byLink(personal, '/costs', paid)).status()).toBe(404);

      // A second payer cannot touch the host's entries; the host may clear theirs.
      await json(send(host, 'put', party.path + '/payers', { usernames: [other.username] }));
      expect((await send(other, 'post', costs + '/settle', paid)).status()).toBe(404);
      expect((await send(other, 'delete', costs + '/' + theirs!.id)).status()).toBe(403);
      await json(
        send(other, 'post', costs, { kind: 'EXTRA', label: 'Cola', amount: 400, people: [link] }),
      );
      const cola = (await items(link)).find((item) => item.kind === 'EXTRA')!;
      await json(send(host, 'delete', costs + '/' + cola.id));

      // The link guest sees the share on their page and reports it; the shared link does not work.
      expect((await byLink(party.token, '/costs', { own: true })).status()).toBe(403);
      const context = await browser.newContext({ baseURL: origin, locale: 'de-DE' });
      const visitor = await context.newPage();
      await visitor.setViewportSize({ width: 393, height: 852 });
      await visitor.goto('/invite/' + personal);
      const share = visitor.getByRole('region', { name: 'Dein Anteil' });
      await expect(share).toContainText('12,50');
      await visitor.screenshot({
        path: 'test-results/party-costs-invite.png',
        animations: 'disabled',
        fullPage: true,
      });
      await share.getByRole('button', { name: 'Habe ich bezahlt' }).click();
      await expect(share.getByText('bestätigt es noch')).toBeVisible();
      await context.close();
      expect((await events(host))[0]).toBe('PAID');

      // Linked to an account, the entries move along; nobody leaves the list with open money.
      await json(
        send(host, 'post', party.path + '/invitees/' + link.slice(2) + '/account', {
          username: guest.username,
        }),
      );
      expect(await items('u:' + guest.username)).toHaveLength(2);
      await json(
        send(host, 'patch', party.path, { nameAccount: { name: 'Ute', username: other.username } }),
      );
      expect(await items('u:' + other.username)).toHaveLength(2);
      expect((await read()).guestNames).toEqual([]);
      expect(
        (await send(host, 'patch', party.path, { removeGuests: [guest.username] })).status(),
      ).toBe(400);

      // The summary: what is owed to the host and what the guest still has to pay.
      const summary = await get<PartyOpenCosts>(host, '/party-costs');
      expect(summary.items).toMatchObject([
        { partyId: party.id, owe: 0, owed: 5000, debtors: 2, currency: 'CHF' },
      ]);
      expect((await get<PartyOpenCosts>(guest, '/party-costs')).items[0]).toMatchObject({
        owe: 1250,
        owed: 0,
      });
      expect((await get<PartyOpenCosts>(outsider, '/party-costs')).items).toEqual([]);

      // Called off: the money still has to be settled, so the night stays on the list.
      await json(send(host, 'post', party.path + '/cancel'));
      const list = await get<{ items: WatchPartyItem[] }>(guest, '/parties?scope=upcoming');
      expect(list.items.map((item) => item.id)).toContain(party.id);
    } finally {
      for (const person of [host, guest, other, outsider]) await person.context.close();
    }
  },
);
