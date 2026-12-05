import { z } from 'zod';
import type { MediaCard, UserRef } from './index.js';

/**
 * Invitations to watch a title together: a night at home or a cinema visit. Friends with an
 * account answer and may suggest another date; people without an account join by name only.
 * Without a date an invitation is an open suggestion ("watch this with me?") or a date poll with
 * up to six options. A shared link (or personal e-mail links) lets people without an account
 * answer and vote by name.
 */
export const PARTY_GUESTS_MAX = 20;
export const PARTY_OPTIONS_MAX = 6;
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
  .refine((value) => Object.keys(value).length <= PARTY_OPTIONS_MAX, 'Zu viele Termine.');
export const partyInput = z
  .object({
    mediaId: z.uuid(),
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
    kind: z.enum(partyKinds).optional(),
    location: z.string().trim().max(120).optional(),
    note: z.string().trim().max(500).optional(),
    /** Friends to invite additionally. */
    addGuests: guests.optional(),
    /** Guests to take off the list (they are told nothing). */
    removeGuests: guests.optional(),
    /** Replaces the people without an account. */
    guestNames: guestNames.optional(),
    /** Replaces the poll options of an invitation without a date (votes on kept dates stay);
     *  an empty list ends the poll without a date. */
    options: z.union([z.tuple([]), options]).optional(),
    /** Shared link: switch on, make a new one (the old stops working) or switch off. */
    link: z.enum(['on', 'renew', 'off']).optional(),
    /** Link guests to take off the list. */
    removeInvitees: z.array(z.uuid()).max(PARTY_INVITEES_MAX).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Keine Änderung angegeben.')
  .refine((value) => !(value.startsAt && value.options), 'Termin oder Umfrage, nicht beides.');
/** Guest: an answer, a suggestion for another date (null withdraws it), or both. */
export const partyResponseInput = z
  .object({
    response: z.enum(partyResponses).optional(),
    proposedAt: startsAt.nullable().optional(),
    votes: votes.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.response !== undefined || value.proposedAt !== undefined || value.votes !== undefined,
    'Keine Antwort angegeben.',
  );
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
  })
  .strict()
  .refine(
    (value) =>
      value.response !== undefined || value.proposedAt !== undefined || value.votes !== undefined,
    'Keine Antwort angegeben.',
  );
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
}
/** What a link shows: no names of other guests, only how many answered what. */
export interface PartyInviteView {
  media: MediaCard;
  host: { displayName: string; avatarUrl: string | null };
  kind: PartyKind;
  startsAt: string | null;
  location: string;
  note: string;
  cancelled: boolean;
  /** Over (started more than a few hours ago): answers are closed. */
  past: boolean;
  counts: Record<PartyResponse, number>;
  options: { id: string; startsAt: string; yes: number; maybe: number; no: number }[];
  /** The own answer on a personal link; null on the shared link. */
  me: {
    name: string;
    response: PartyResponse;
    proposedAt: string | null;
    votes: Record<string, PartyVote>;
  } | null;
  /** Signed-in visitors who are the host or an invited friend see it in the app instead. */
  viewer: 'HOST' | 'GUEST' | null;
  /** Personal link, returned once when an answer on the shared link created it. */
  personalToken?: string;
}
export interface WatchPartyPage {
  items: WatchPartyItem[];
}
