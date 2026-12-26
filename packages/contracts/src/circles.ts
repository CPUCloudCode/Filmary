import { z } from 'zod';
import type { MediaCard, UserRef } from './index.js';

/**
 * Watch circles (F04): a private group of friends proposes titles, votes on them independently
 * ("yes", "maybe", "not tonight") and turns the joint pick into a watch night. A circle never
 * reveals anything of its members' libraries; every tracking write stays in one's own account.
 */
export const CIRCLE_MEMBERS_MAX = 20;
export const CIRCLE_CANDIDATES_MAX = 60;
/** Circles one person may belong to (joined or invited). */
export const CIRCLES_PER_USER_MAX = 30;
export const CIRCLE_PROVIDERS_MAX = 12;
export const circleRoles = ['OWNER', 'ADMIN', 'MEMBER'] as const;
export type CircleRole = (typeof circleRoles)[number];
/** Series a circle follows together at the same time. */
export const CIRCLE_SERIES_MAX = 10;
/** People who may vote through one circle link without an account. */
export const CIRCLE_GUESTS_MAX = 30;
/** Longest a circle link stays valid. */
export const CIRCLE_LINK_DAYS_MAX = 30;
export const CIRCLE_SUGGESTIONS_MAX = 12;
export const circleVotes = ['YES', 'MAYBE', 'NO'] as const;
export type CircleVote = (typeof circleVotes)[number];

const username = z.string().regex(/^[a-z][a-z0-9_]{2,23}$/);
const usernames = z
  .array(username)
  .max(CIRCLE_MEMBERS_MAX)
  .transform((list) => [...new Set(list)]);
const budget = z.number().int().min(30).max(600).nullable();
const region = z
  .string()
  .regex(/^[A-Z]{2}$/)
  .nullable();
const providerIds = z
  .array(z.number().int().positive())
  .max(CIRCLE_PROVIDERS_MAX)
  .transform((list) => [...new Set(list)]);

export const circleInput = z
  .object({
    name: z.string().trim().min(1).max(60),
    description: z.string().trim().max(300).default(''),
    /** Minutes a session may take; null: no budget. */
    budgetMinutes: budget.default(null),
    /** Country and services the circle watches with; candidates show availability there. */
    region: region.default(null),
    providerIds: providerIds.default([]),
    /** Friends to invite right away. */
    invite: usernames.default([]),
  })
  .strict();
export const circleUpdateInput = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    description: z.string().trim().max(300).optional(),
    budgetMinutes: budget.optional(),
    region: region.optional(),
    providerIds: providerIds.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Keine Änderung angegeben.');
export const circleInviteInput = z
  .object({
    usernames: z
      .array(username)
      .min(1)
      .max(CIRCLE_MEMBERS_MAX)
      .transform((list) => [...new Set(list)]),
  })
  .strict();
export const circleRoleInput = z.object({ role: z.enum(['ADMIN', 'MEMBER']) }).strict();
export const circleCandidateInput = z
  .object({ mediaId: z.uuid(), note: z.string().trim().max(200).default('') })
  .strict();
export const circleCandidateUpdateInput = z
  .object({
    /** Watched or set aside (true), or back to the open candidates (false). */
    done: z.boolean().optional(),
    note: z.string().trim().max(200).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Keine Änderung angegeben.');
/** Own vote on a candidate; null takes it back. */
export const circleVoteInput = z.object({ vote: z.enum(circleVotes).nullable() }).strict();

/** Follow a series together; the circle keeps one shared position. */
export const circleSeriesInput = z.object({ mediaId: z.uuid() }).strict();
/** The episode the circle watched together last; 0/0 is "not started". */
export const circleSeriesPositionInput = z
  .object({
    season: z.number().int().min(0).max(500),
    episode: z.number().int().min(0).max(5000),
  })
  .strict()
  .refine((value) => (value.season === 0) === (value.episode === 0), 'Ungültige Folge.');
/** Opt-ins of the own membership. */
export const circleMembershipInput = z
  .object({
    /** Planned titles (not private ones) may feed the circle's automatic suggestions. */
    shareWatchlist: z.boolean().optional(),
    /** Own streaming services may be taken over as the circle's services. */
    shareServices: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Keine Änderung angegeben.');
/** A link that lets people without an account (or outside the circle) vote by name. */
export const circleLinkInput = z
  .object({ days: z.number().int().min(1).max(CIRCLE_LINK_DAYS_MAX).default(7) })
  .strict();
const guestName = z.string().trim().min(1).max(40);
/** Votes through a circle link; the shared link needs a name, a personal link does not. */
export const circleGuestVoteInput = z
  .object({
    name: guestName.optional(),
    votes: z
      .record(z.uuid(), z.enum(circleVotes).nullable())
      .refine((value) => Object.keys(value).length <= 60, 'Zu viele Stimmen.'),
  })
  .strict();

/** Why a candidate ranks where it does, in plain terms. */
export type CircleReason =
  | 'ALL_YES'
  | 'NO_OBJECTION'
  | 'MAJORITY'
  | 'OBJECTION'
  | 'WAITING'
  | 'OVER_BUDGET'
  | 'AVAILABLE'
  | 'NOT_AVAILABLE';
export interface CircleProvider {
  id: number;
  name: string;
  logoPath: string | null;
}
export interface CircleMemberItem {
  user: UserRef;
  role: CircleRole;
  /** False while the invitation is open. */
  joined: boolean;
}
export interface CircleCandidateItem {
  id: string;
  media: MediaCard;
  /** Null when the person left the circle. */
  addedBy: UserRef | null;
  note: string;
  createdAt: string;
  done: boolean;
  myVote: CircleVote | null;
  /**
   * Everybody's votes, only once the viewer voted on this candidate themselves (so votes stay
   * independent); null before that.
   */
  votes: {
    yes: number;
    maybe: number;
    no: number;
    /** Joined members who have not voted yet. */
    missing: number;
    voters: { user: UserRef; vote: CircleVote }[];
    /** People who voted through the circle link, by the name they gave. */
    guests: { name: string; vote: CircleVote }[];
  } | null;
  /** Movie runtime or typical episode length in minutes, if known. */
  runtimeMinutes: number | null;
  overBudget: boolean;
  /** The circle's services that offer it (flat rate or free) in the circle's country. */
  providers: CircleProvider[];
  /** Reasons for the ranking; vote-based ones only once the viewer voted. */
  reasons: CircleReason[];
  canEdit: boolean;
}
export interface CircleSession {
  id: string;
  startsAt: string | null;
  cancelled: boolean;
  media: { id: string; title: string };
  /** The season they watch (0: specials); null: the whole title. */
  season: number | null;
}
/** A series the circle watches together, with the shared position. */
export interface CircleSeriesItem {
  id: string;
  media: MediaCard;
  /** Last episode watched together; null before the first one. */
  position: { season: number; episode: number; title: string } | null;
  /** The next aired regular episode after the position, if any. */
  next: { season: number; episode: number; title: string; airDate: string | null } | null;
  /** Aired regular episodes up to and including the position, and in total. */
  watched: number;
  aired: number;
  /** Own progress in the series (own data, never shown to others). */
  mine: number;
  updatedBy: UserRef | null;
  updatedAt: string;
  canEdit: boolean;
}
/** A title from the members' shared watchlists; who planned it is never revealed. */
export interface CircleSuggestion {
  media: MediaCard;
  /** On how many shared watchlists it is. */
  lists: number;
  providers: CircleProvider[];
}
export interface CircleSuggestionPage {
  /** Joined members who share their watchlist (the viewer included). */
  sharing: number;
  items: CircleSuggestion[];
}
/** The circle link as members see it. */
export interface CircleLinkInfo {
  token: string;
  expiresAt: string;
  guests: number;
}
/** What a circle link shows: no member names, votes only after one's own. */
export interface CircleLinkView {
  circle: { name: string; description: string };
  /** Who shared the link. */
  sharedBy: { displayName: string; avatarUrl: string | null };
  expiresAt: string;
  /** Set on a personal link: the name the guest votes under. */
  guest: { name: string } | null;
  candidates: {
    id: string;
    media: MediaCard;
    note: string;
    myVote: CircleVote | null;
    /** Counts of all votes (members and guests), only once the guest voted on it. */
    votes: { yes: number; maybe: number; no: number } | null;
  }[];
  /** Returned once, after the first vote on the shared link: the guest's own link. */
  personalToken?: string;
}
export interface WatchCircleSummary {
  id: string;
  name: string;
  description: string;
  role: CircleRole;
  joined: boolean;
  /** Who invited the viewer, while the invitation is open. */
  invitedBy: UserRef | null;
  members: UserRef[];
  memberCount: number;
  openCandidates: number;
  /** Open candidates without the viewer's vote. */
  unvoted: number;
  nextSession: CircleSession | null;
}
export interface WatchCircleDetail {
  id: string;
  name: string;
  description: string;
  role: CircleRole;
  budgetMinutes: number | null;
  region: string | null;
  providers: CircleProvider[];
  members: CircleMemberItem[];
  /** Open candidates, best first. */
  candidates: CircleCandidateItem[];
  /** Ids of the joint pick: up to three open candidates nobody objected to. */
  pick: string[];
  /** Watched or set aside, newest first (at most 20). */
  done: CircleCandidateItem[];
  /** Watch nights planned from this circle that the viewer takes part in. */
  sessions: CircleSession[];
  /** Series the circle follows together. */
  series: CircleSeriesItem[];
  /** Own opt-ins: planned titles for suggestions, services for the circle. */
  sharing: { watchlist: boolean; services: boolean };
  /** The active vote link; only for those who manage the circle. */
  link: CircleLinkInfo | null;
  canManage: boolean;
}
export interface WatchCirclePage {
  items: WatchCircleSummary[];
}
