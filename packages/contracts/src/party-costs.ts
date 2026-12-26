import { z } from 'zod';
import type { MediaCard, UserRef } from './index.js';
import type { PartyResponse } from './parties.js';

/**
 * Tickets and costs of a cinema visit. Whoever laid out money (the host, or guests the host
 * picked as payers) enters it per person: a ticket, or an extra such as popcorn. Everybody sees
 * their own share and can say they paid; the payer confirms. Taleshelf never moves money.
 */
/** Payers besides the host. */
export const PARTY_PAYERS_MAX = 5;
/** Entries per watch night. */
export const PARTY_COSTS_MAX = 300;
/** One amount, in cents. */
export const PARTY_AMOUNT_MAX = 100_000;
/** Currencies with two decimals, so amounts are always hundredths. */
export const partyCurrencies = [
  'EUR',
  'CHF',
  'GBP',
  'USD',
  'CAD',
  'AUD',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'CZK',
] as const;
export type PartyCurrency = (typeof partyCurrencies)[number];

const username = z.string().regex(/^[a-z][a-z0-9_]{2,23}$/);
/** Someone on the guest list: `u:<username>`, `i:<link guest id>` or `n:<name>`. */
const person = z
  .string()
  .max(44)
  .regex(/^(u:[a-z][a-z0-9_]{2,23}|i:[0-9a-f-]{36}|n:.{1,40})$/);
const amount = z.number().int().min(0).max(PARTY_AMOUNT_MAX);
const label = z.string().trim().max(40);

/** Payer: the same ticket or extra for one or more people; 0 means it is on them. */
export const partyCostInput = z
  .object({
    kind: z.enum(['TICKET', 'EXTRA']),
    /** What an extra is ("Popcorn"); a ticket may be described too ("reduced"). */
    label: label.default(''),
    amount,
    people: z
      .array(person)
      .min(1)
      .max(80)
      .transform((list) => [...new Set(list)]),
    /** Only while nothing has been entered yet. */
    currency: z.enum(partyCurrencies).optional(),
  })
  .strict()
  .refine((value) => value.kind === 'TICKET' || value.label.length > 0, 'Was war es?');
/** Payer: corrects an own entry; a new amount is open again. */
export const partyCostUpdateInput = z
  .object({ label: label.optional(), amount: amount.optional() })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Keine Änderung angegeben.');
/** Payer: some or all own entries were paid (or were not after all). */
export const partySettleInput = z
  .object({ costs: z.array(z.uuid()).min(1).max(50), paid: z.boolean() })
  .strict();
/** Host: the guests (with an account) who may enter what they laid out. */
export const partyPayersInput = z
  .object({
    usernames: z
      .array(username)
      .max(PARTY_PAYERS_MAX)
      .transform((list) => [...new Set(list)]),
  })
  .strict();
/** Payer: how to pay them back, shown to those who owe them. */
export const partyPaymentNoteInput = z.object({ note: z.string().trim().max(120) }).strict();
/** Somebody gets their ticket themselves; payers may say it for others. */
export const partyOwnTicketInput = z
  .object({ person: person.optional(), own: z.boolean() })
  .strict();
/** With an invitation link: say an own share is paid, or that the ticket is taken care of. */
export const inviteCostInput = z.union([partySettleInput, z.object({ own: z.boolean() }).strict()]);

/** REPORTED: the person says they paid, the payer has not confirmed yet. */
export type PartyCostState = 'OPEN' | 'REPORTED' | 'PAID';
export interface PartyCostItem {
  id: string;
  /** Username of whoever laid out the money (`key` of the payer on an invitation link). */
  payer: string;
  kind: 'TICKET' | 'EXTRA';
  label: string;
  /** In cents. */
  amount: number;
  /** Always PAID for free entries and for the payer's own. */
  state: PartyCostState;
}
export interface PartyCostPerson {
  /** `u:<username>`, `i:<link guest id>` or `n:<name>`. */
  key: string;
  name: string;
  avatarUrl: string | null;
  me: boolean;
  /** Null for the host. */
  response: PartyResponse | null;
  /** Gets their ticket themselves. */
  own: boolean;
  items: PartyCostItem[];
}
export interface PartyPayer {
  user: UserRef;
  /** How to pay them back; only for themselves and for those who owe them. */
  note: string;
}
export interface PartyCosts {
  currency: string;
  /** The host and the payers enter costs and see everybody's; guests only see their own. */
  canManage: boolean;
  /** Managers: everyone who may enter costs, the host first. Guests: whom they owe. */
  payers: PartyPayer[];
  /** Managers: the whole guest list. Guests: only themselves. */
  people: PartyCostPerson[];
  /** The viewer reminded those who owe them within the last day. */
  reminded: boolean;
}
/** What someone who answered by name sees on their personal link. */
export interface PartyInviteCosts {
  currency: string;
  own: boolean;
  /** `key` is what `payer` of the items refers to; usernames stay out of the public page. */
  payers: { key: string; name: string; avatarUrl: string | null; note: string }[];
  items: PartyCostItem[];
}
/** A watch night with money still open, for the summary above the list. */
export interface PartyOpenCost {
  partyId: string;
  media: Pick<MediaCard, 'id' | 'title'>;
  season: number | null;
  startsAt: string | null;
  scope: 'upcoming' | 'past';
  currency: string;
  /** What the viewer still has to pay, in cents (not yet reported as paid). */
  owe: number;
  /** What others still owe the viewer, in cents, and how many they are. */
  owed: number;
  debtors: number;
}
export interface PartyOpenCosts {
  items: PartyOpenCost[];
}

/** Reads a typed amount ("12,50", "12.5", "1") as cents; null when it is not one. */
export function parseAmount(value: string): number | null {
  const match = /^(\d{1,4})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return cents <= PARTY_AMOUNT_MAX ? cents : null;
}
/** Sums of a list of entries. */
export function costTotals(items: Pick<PartyCostItem, 'amount' | 'state'>[]) {
  const totals = { total: 0, open: 0, reported: 0 };
  for (const item of items) {
    totals.total += item.amount;
    if (item.state === 'OPEN') totals.open += item.amount;
    if (item.state === 'REPORTED') totals.reported += item.amount;
  }
  return totals;
}
