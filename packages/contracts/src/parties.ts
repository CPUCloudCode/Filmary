import { z } from 'zod';
import type { MediaCard, UserRef } from './index.js';
import type { PartyCosts, PartyInviteCosts } from './party-costs.js';

/**
 * Invitations to watch a title together: a night at home or a cinema visit. Friends with an
 * account answer and may suggest another date; people without an account join by name only.
 * Without a date an invitation is an open suggestion ("watch this with me?") or a date poll with
 * up to six options. A shared link (or personal e-mail links) lets people without an account
 * answer and vote by name; signed-in people join through it with their account.
 */
export const PARTY_GUESTS_MAX = 20;
export const PARTY_OPTIONS_MAX = 6;
/** A poll may grow to this many dates when guests add their own. */
export const PARTY_POLL_MAX = 10;
/** Dates one guest may add to a poll. */
export const PARTY_GUEST_OPTIONS_MAX = 2;
/** People without an account who may answer via link per invitation. */
export const PARTY_INVITEES_MAX = 30;
export const PARTY_MAILS_MAX = 10;
export const partyResponses = ['YES', 'MAYBE', 'NO'] as const;
export type PartyResponse = (typeof partyResponses)[number] | 'PENDING';
export const partyKinds = ['HOME', 'CINEMA'] as const;
export type PartyKind = (typeof partyKinds)[number];
const username = z.string().regex(/^[a-z][a-z0-9_]{2,23}$/);
const guests = z
  .array(username)
  .max(PARTY_GUESTS_MAX)
  .transform((list) => [...new Set(list)]);
/** Free names of people without an account; the first spelling of a name wins. */
const guestNames = z
  .array(z.string().trim().min(1).max(40))
  .max(PARTY_GUESTS_MAX)
  .transform((list) =>
    list.filter(
      (name, index) =>
        list.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === index,
    ),
  );
const startsAt = z.iso.datetime({ offset: true });
/** Poll options: two to six different dates. */
const options = z
  .array(startsAt)
  .min(2)
  .max(PARTY_OPTIONS_MAX)
  .refine(
    (list) => new Set(list.map((value) => Date.parse(value))).size === list.length,
    'Jeder Termin nur einmal.',
  );
const vote = z.enum(partyResponses);
export type PartyVote = z.infer<typeof vote>;
/** Votes per poll option; options not mentioned keep their vote. */
const votes = z
  .record(z.uuid(), vote)
  .refine((value) => Object.keys(value).length <= PARTY_POLL_MAX, 'Zu viele Termine.');
/** An IANA time zone name from the browser (validated on the server). */
const timezone = z
  .string()
  .max(64)
  .regex(/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/);
/** A season of a series; 0 stands for the specials. */
const season = z.number().int().min(0).max(999);
export const partyInput = z
  .object({
    mediaId: z.uuid(),
    /** Series only: one season of it; null: the whole title. */
    season: season.nullable().default(null),
    /** ISO date-time within the next 365 days; null or missing: no date yet. */
    startsAt: startsAt.nullable().default(null),
    /** A date poll instead of one date (startsAt stays null). */
    options: options.optional(),
    kind: z.enum(partyKinds).default('HOME'),
    location: z.string().trim().max(120).default(''),
    note: z.string().trim().max(500).default(''),
    guests: guests.default([]),
    guestNames: guestNames.default([]),
    /** Creates the shared link right away, so nobody needs to be picked yet. */
    link: z.boolean().default(false),
    /** Date polls: guests may add up to two dates each. */
    guestOptions: z.boolean().default(false),
    /** Planned from a watch circle: its members may be invited without being friends. */
    circleId: z.uuid().optional(),
  })
  .strict()
  .refine(
    (value) => value.guests.length + value.guestNames.length > 0 || value.link,
    'Lade mindestens eine Person ein.',
  )
  .refine((value) => !(value.startsAt && value.options), 'Termin oder Umfrage, nicht beides.');
export const partyUpdateInput = z
  .object({
    /** A new date (guests' suggestions are cleared); null makes it an open suggestion again. */
    startsAt: startsAt.nullable().optional(),
    /** Series only: another season, null for the whole title. */
    season: season.nullable().optional(),
    kind: z.enum(partyKinds).optional(),
    location: z.string().trim().max(120).optional(),
    note: z.string().trim().max(500).optional(),
    /** Friends to invite additionally. */
    addGuests: guests.optional(),
    /** Guests to take off the list (they are told nothing). */
    removeGuests: guests.optional(),
    /** Replaces the people without an account. */
    guestNames: guestNames.optional(),
    /** The account behind one of these names; it takes over the place and any costs. */
    nameAccount: z
      .object({ name: z.string().min(1).max(40), username })
      .strict()
      .optional(),
    /** Replaces the poll options of an invitation without a date (votes on kept dates stay);
     *  an empty list ends the poll without a date. */
    options: z
      .union([
        z.tuple([]),
        // Keeping dates guests added may take a poll past the host's six.
        z
          .array(startsAt)
          .min(2)
          .max(PARTY_POLL_MAX)
          .refine(
            (list) => new Set(list.map((value) => Date.parse(value))).size === list.length,
            'Jeder Termin nur einmal.',
          ),
      ])
      .optional(),
    guestOptions: z.boolean().optional(),
    /** Shared link: switch on, make a new one (the old stops working) or switch off. */
    link: z.enum(['on', 'renew', 'off']).optional(),
    /** Link guests to take off the list. */
    removeInvitees: z.array(z.uuid()).max(PARTY_INVITEES_MAX).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Keine Änderung angegeben.')
  .refine((value) => !(value.startsAt && value.options), 'Termin oder Umfrage, nicht beides.')
  .refine((value) => !(value.nameAccount && value.guestNames), 'Name oder Konto, nicht beides.');
/** Guest: an answer, a suggestion for another date (null withdraws it), or both. */
export const partyResponseInput = z
  .object({
    response: z.enum(partyResponses).optional(),
    proposedAt: startsAt.nullable().optional(),
    votes: votes.optional(),
    /** A further poll date, when the host allows it; the guest votes yes for it. */
    addOption: startsAt.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.response !== undefined ||
      value.proposedAt !== undefined ||
      value.votes !== undefined ||
      value.addOption !== undefined,
    'Keine Antwort angegeben.',
  );
/**
 * A signed-in person answering through a link: they join with their account. With a personal
 * link, the earlier answer by name moves to the account.
 */
export const partyJoinInput = z
  .object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    response: z.enum(partyResponses).optional(),
    votes: votes.optional(),
    addOption: startsAt.optional(),
  })
  .strict();
/** Host: the account (a friend or somebody already on the list) behind a link guest. */
export const partyInviteeAccountInput = z.object({ username }).strict();
/** Host: personal links by e-mail; addresses are used for sending only and never stored. */
export const partyMailInput = z
  .object({
    invites: z
      .array(
        z.object({ name: z.string().trim().min(1).max(40), email: z.email().max(254) }).strict(),
      )
      .min(1)
      .max(PARTY_MAILS_MAX),
  })
  .strict();
/** Someone without an account answering via a link; the name is needed on the shared link. */
export const inviteAnswerInput = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    response: z.enum(partyResponses).optional(),
    proposedAt: startsAt.nullable().optional(),
    votes: votes.optional(),
    addOption: startsAt.optional(),
    /**
     * Reminders and changes by e-mail: an address asks for a confirmation mail first, null
     * stops the mails. Only on a personal link (or with the first answer on the shared link).
     */
    email: z.email().max(254).nullable().optional(),
    /** The guest's time zone, for the dates in those mails. */
    timezone: timezone.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.response !== undefined ||
      value.proposedAt !== undefined ||
      value.votes !== undefined ||
      value.addOption !== undefined ||
      value.email !== undefined,
    'Keine Antwort angegeben.',
  );
/** Confirming or stopping a link guest's mails with the signed link from such a mail. */
export const inviteMailActionInput = z
  .object({
    invitee: z.uuid(),
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    action: z.enum(['confirm', 'stop']),
  })
  .strict();
export interface InviteMailActionResult {
  action: 'confirm' | 'stop';
  /** False when the link is outdated (address changed, night over); nothing happened. */
  ok: boolean;
  title: string | null;
}
export const partyListInput = z
  .object({
    /** upcoming: open suggestions and dates from a few hours ago on; past: older dates. */
    scope: z.enum(['upcoming', 'past']).default('upcoming'),
    media: z.uuid().optional(),
  })
  .strict();
export interface WatchPartyGuestItem {
  user: UserRef;
  response: PartyResponse;
  /** The guest's suggestion for another date. */
  proposedAt: string | null;
}
/** One date of a poll with everybody's votes (names only for people without an account). */
export interface WatchPartyOptionItem {
  id: string;
  startsAt: string;
  /** Own vote as a guest; null for the host or when not voted yet. */
  mine: PartyVote | null;
  votes: { name: string; avatarUrl: string | null; response: PartyVote }[];
  /** Name of the guest who added this date; null for the host's dates. */
  addedBy: string | null;
}
/** Someone without an account who answered via a link or was invited by e-mail. */
export interface WatchPartyInviteeItem {
  id: string;
  name: string;
  response: PartyResponse;
  proposedAt: string | null;
  viaMail: boolean;
}
export interface WatchPartyItem {
  id: string;
  media: MediaCard;
  /** The season they watch (0: specials); null: the whole title. */
  season: number | null;
  host: UserRef;
  kind: PartyKind;
  /** Null: no date yet (an open suggestion). */
  startsAt: string | null;
  location: string;
  note: string;
  cancelled: boolean;
  isHost: boolean;
  /** Own answer as a guest; null for the host. */
  myResponse: PartyResponse | null;
  /** Own suggestion for another date as a guest. */
  myProposal: string | null;
  guests: WatchPartyGuestItem[];
  /** People without an account (names only). */
  guestNames: string[];
  /** Date poll of an invitation without a date; empty otherwise. */
  options: WatchPartyOptionItem[];
  /** People without an account who answered via a link. */
  invitees: WatchPartyInviteeItem[];
  /** Host only: the shared link, null while switched off. */
  inviteUrl: string | null;
  /** Host only: personal links can be sent by e-mail (mail delivery configured). */
  canMail: boolean;
  /** Guests may add dates to the poll. */
  guestOptions: boolean;
  /** Whether the viewer may still add a date to the poll. */
  canAddOption: boolean;
  /** The host's time zone, to show the host's local time next to the viewer's. */
  hostTimezone: string;
  /** Tickets and costs of a cinema visit; null for a night at home without any. */
  costs: PartyCosts | null;
}
/** What a link shows: no names of other guests, only how many answered what. */
export interface PartyInviteView {
  media: MediaCard;
  /** The season they watch (0: specials); null: the whole title. */
  season: number | null;
  host: { displayName: string; avatarUrl: string | null };
  kind: PartyKind;
  startsAt: string | null;
  location: string;
  note: string;
  cancelled: boolean;
  /** Over (started more than a few hours ago): answers are closed. */
  past: boolean;
  counts: Record<PartyResponse, number>;
  options: {
    id: string;
    startsAt: string;
    yes: number;
    maybe: number;
    no: number;
    /** Added by a guest rather than the host. */
    byGuest: boolean;
  }[];
  /** Guests may add dates to the poll. */
  guestOptions: boolean;
  /** Whether this link guest may still add a date (or a first answer may bring one). */
  canAddOption: boolean;
  /** The host's time zone, shown next to the visitor's own when they differ. */
  hostTimezone: string;
  /** Reminders and changes by e-mail can be requested (mail delivery configured). */
  canMail: boolean;
  /** The own answer on a personal link; null on the shared link. */
  me: {
    name: string;
    response: PartyResponse;
    proposedAt: string | null;
    votes: Record<string, PartyVote>;
    /** Masked address for reminders and changes; `confirmed` once the link in the mail was used. */
    email: { address: string; confirmed: boolean } | null;
  } | null;
  /** Personal link: the own share of tickets and costs; null when there is nothing to show. */
  costs: PartyInviteCosts | null;
  /** Signed-in visitors who are the host or an invited friend see it in the app instead. */
  viewer: 'HOST' | 'GUEST' | null;
  /** The watch night in the app, only for its host and its account guests. */
  partyId: string | null;
  /** The signed-in account an answer would use; null when signed out, the host or not possible. */
  account: { displayName: string; avatarUrl: string | null } | null;
  /** Personal link, returned once when an answer on the shared link created it. */
  personalToken?: string;
}
export interface WatchPartyPage {
  items: WatchPartyItem[];
}
