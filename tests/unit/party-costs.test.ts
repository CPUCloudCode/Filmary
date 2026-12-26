import { describe, expect, it } from 'vitest';
import {
  costTotals,
  inviteCostInput,
  parseAmount,
  partyCostInput,
  partyOwnTicketInput,
  partyPayersInput,
  type UserRef,
} from '../../packages/contracts/src/index.js';
import {
  costsView,
  inviteCostsView,
  mayManage,
  type CostParty,
} from '../../apps/api/src/parties/cost-view.js';

const ref = (username: string): UserRef =>
  ({ username, displayName: username.toUpperCase(), avatarUrl: null }) as UserRef;
const cost = (id: string, values: Partial<CostParty['costs'][number]>) => ({
  id,
  payerId: 'h',
  kind: 'TICKET',
  label: '',
  amount: 1250,
  debtorUserId: null,
  debtorInviteeId: null,
  debtorName: null,
  reportedAt: null,
  paidAt: null,
  ...values,
});
const guests = ['anna', 'ben', 'cleo'].map((name) => ({
  userId: name[0]!,
  response: 'YES',
  user: ref(name),
}));
const night: CostParty = {
  hostId: 'h',
  kind: 'CINEMA',
  currency: 'EUR',
  guestNames: ['Ute'],
  invitees: [{ id: 'link', name: 'Kim', response: 'YES' }],
  payers: [
    { userId: 'h', note: 'PayPal host', remindedAt: null },
    { userId: 'b', note: 'cash to ben', remindedAt: new Date() },
  ],
  costs: [
    cost('own', { debtorUserId: 'h' }),
    cost('anna', { debtorUserId: 'a', reportedAt: new Date() }),
    cost('popcorn', {
      payerId: 'b',
      kind: 'EXTRA',
      label: 'Popcorn',
      amount: 850,
      debtorUserId: 'a',
    }),
    cost('ben', { debtorUserId: 'b', paidAt: new Date() }),
    cost('cleo', { payerId: null, kind: 'OWN', amount: 0, debtorUserId: 'c' }),
    cost('ute', { debtorName: 'Ute', amount: 0 }),
    cost('kim', { debtorInviteeId: 'link' }),
  ],
};
const view = (viewer: string, party = night) => costsView(party, ref('host'), guests, viewer);
const person = (viewer: string, key: string) =>
  view(viewer)?.people.find((entry) => entry.key === key);

describe('tickets and costs', () => {
  it('reads typed amounts as cents', () => {
    expect(['12,50', '12.5', ' 8 ', '0', '1000'].map(parseAmount)).toEqual([
      1250, 1250, 800, 0, 100000,
    ]);
    for (const wrong of ['', '-1', '12,505', '1.234,50', 'zehn', '1000,01'])
      expect(parseAmount(wrong)).toBeNull();
  });
  it('checks entries', () => {
    const ticket = { kind: 'TICKET', amount: 1250, people: ['u:anna', 'n:Tante Ute', 'u:anna'] };
    expect(partyCostInput.parse(ticket)).toMatchObject({
      label: '',
      people: ['u:anna', 'n:Tante Ute'],
    });
    for (const wrong of [
      { ...ticket, people: [] },
      { ...ticket, people: ['anna'] },
      { ...ticket, amount: -1 },
      { ...ticket, amount: 12.5 },
      { ...ticket, amount: 100001 },
      { ...ticket, currency: 'JPY' },
      // An extra says what it was.
      { ...ticket, kind: 'EXTRA' },
    ])
      expect(partyCostInput.safeParse(wrong).success).toBe(false);
    expect(partyPayersInput.safeParse({ usernames: ['a1b', 'b1c', 'c1d'] }).success).toBe(true);
    expect(partyOwnTicketInput.safeParse({ own: true, person: 'x:1' }).success).toBe(false);
    expect(inviteCostInput.safeParse({ own: true, paid: true }).success).toBe(false);
  });
  it('shows host and payers everybody and guests only their own share', () => {
    expect([mayManage(night, 'h'), mayManage(night, 'b'), mayManage(night, 'a')]).toEqual([
      true,
      true,
      false,
    ]);
    expect(view('h')?.people.map((entry) => entry.key)).toEqual([
      'u:host',
      'u:anna',
      'u:ben',
      'u:cleo',
      'i:link',
      'n:Ute',
    ]);
    const anna = view('a')!;
    expect(anna.canManage).toBe(false);
    expect(anna.people.map((entry) => entry.key)).toEqual(['u:anna']);
    expect(anna.people[0]!.items.map((item) => [item.payer, item.amount, item.state])).toEqual([
      ['host', 1250, 'REPORTED'],
      ['ben', 850, 'OPEN'],
    ]);
    // Only those who owe somebody see how to pay them.
    expect(anna.payers.map((payer) => payer.note)).toEqual(['PayPal host', 'cash to ben']);
    expect(view('h')!.payers.map((payer) => payer.note)).toEqual(['PayPal host', '']);
    expect(view('c')!.payers).toEqual([]);
    expect([view('b')!.reminded, view('h')!.reminded]).toEqual([true, false]);
  });
  it('knows what is settled', () => {
    expect(person('h', 'u:host')!.items[0]!.state).toBe('PAID');
    expect(person('h', 'u:ben')!.items[0]!.state).toBe('PAID');
    expect(person('h', 'n:Ute')!.items[0]!.state).toBe('PAID');
    expect(person('h', 'u:cleo')).toMatchObject({ own: true, items: [] });
    expect(costTotals(person('h', 'u:anna')!.items)).toEqual({
      total: 2100,
      open: 850,
      reported: 1250,
    });
  });
  it('stays out of nights at home unless something was entered', () => {
    expect(view('h', { ...night, kind: 'HOME', costs: [] })).toBeNull();
    expect(view('h', { ...night, kind: 'HOME' })).not.toBeNull();
  });
  it('leaves out payers the viewer cannot see', () => {
    const blocked = costsView(night, ref('host'), [guests[0]!], 'a')!;
    expect(blocked.people[0]!.items.map((item) => item.payer)).toEqual(['host']);
  });
  it('gives link guests their own share without usernames', () => {
    const users = new Map([
      ['h', ref('host')],
      ['b', ref('ben')],
    ]);
    expect(inviteCostsView(night, users, 'link')).toEqual({
      currency: 'EUR',
      own: false,
      payers: [{ key: '0', name: 'HOST', avatarUrl: null, note: 'PayPal host' }],
      items: [{ id: 'kim', payer: '0', kind: 'TICKET', label: '', amount: 1250, state: 'OPEN' }],
    });
    expect(inviteCostsView({ ...night, costs: [] }, users, 'link')).toMatchObject({ items: [] });
  });
});
