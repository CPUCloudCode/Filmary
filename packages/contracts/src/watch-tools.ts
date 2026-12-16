import { z } from 'zod';
import type { MediaCard, WatchProvider } from './index.js';

/** A versioned, private view, not a static list of title IDs. */
/** Own private tags: lowercase labels, letters/digits first, max. 32 characters. */
export const TAG_MAX_LENGTH = 32;
export const TAGS_PER_ENTRY = 10;
export const libraryTag = z
  .string()
  .transform((value) => value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase())
  .pipe(
    z
      .string()
      .min(1)
      .max(TAG_MAX_LENGTH)
      .regex(/^[\p{L}\p{N}][\p{L}\p{N} _.&'+-]*$/u, 'Ungültiger Tag.'),
  );
/** Watching together: up to 20 friends (usernames) and 20 free names per title. */
export const COMPANIONS_MAX = 20;
export const companionName = z
  .string()
  .transform((value) => value.normalize('NFC').trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1).max(40));
/** Library filter "with": `@username` for a friend, otherwise a free name. */
export const companionFilter = z
  .string()
  .trim()
  .min(1)
  .max(41)
  .refine((value) => !value.startsWith('@') || /^@[a-z][a-z0-9_]{2,23}$/.test(value));
export const savedLibraryFilters = z
  .object({
    status: z
      .enum(['PLANNING', 'WATCHING', 'COMPLETED', 'ON_HOLD', 'DROPPED', 'REWATCHING'])
      .optional(),
    type: z.enum(['MOVIE', 'TV']).optional(),
    q: z.string().trim().max(120).optional(),
    genre: z
      .string()
      .regex(/^tmdb:(MOVIE|TV):[0-9]{1,9}(,tmdb:(MOVIE|TV):[0-9]{1,9}){0,3}$/)
      .optional(),
    favorite: z.literal('true').optional(),
    sort: z
      .enum([
        'updated',
        'added',
        'title',
        'rating',
        'release',
        'community',
        'favorite',
        'priority',
        'completed',
        'popularity',
      ])
      .optional(),
    /** Release years (inclusive), as strings like the URL parameters. */
    yearFrom: z
      .string()
      .regex(/^(18[7-9][0-9]|19[0-9]{2}|20[0-9]{2}|2100)$/)
      .optional(),
    yearTo: z
      .string()
      .regex(/^(18[7-9][0-9]|19[0-9]{2}|20[0-9]{2}|2100)$/)
      .optional(),
    /** Own rating at least this (1–100) or `unrated`. */
    rating: z
      .string()
      .regex(/^(unrated|[1-9][0-9]?|100)$/)
      .optional(),
    /** TMDB average at least this (1–100). */
    communityMin: z
      .string()
      .regex(/^([1-9][0-9]?|100)$/)
      .optional(),
    progress: z.enum(['unstarted', 'started']).optional(),
    /** Own library: only snoozed titles (they are left out otherwise). */
    snoozed: z.literal('only').optional(),
    /** Own library: one own tag. */
    tag: libraryTag.optional(),
    /** Own library: titles to watch with a friend (`@username`) or a named person. */
    with: companionFilter.optional(),
    maxRuntime: z.coerce.number().int().min(1).max(600).optional(),
    /** Rule, not a snapshot: follows the current active subscriptions. */
    subscribed: z.literal('true').optional(),
  })
  .strict();
/** Private planning: 0 none, 1 someday, 2 soon, 3 next. */
export const planPriorities = [0, 1, 2, 3] as const;
export type PlanPriority = (typeof planPriorities)[number];
/** Statuses that can be snoozed: everything still to be watched. */
export const snoozableStatuses = ['PLANNING', 'WATCHING', 'REWATCHING', 'ON_HOLD'] as const;
export const SNOOZE_MAX_DAYS = 730;
/** Friends (usernames) and free names who watch along; replaces the previous ones. */
export const companionsInput = z
  .object({
    friends: z
      .array(z.string().regex(/^[a-z][a-z0-9_]{2,23}$/))
      .max(COMPANIONS_MAX)
      .transform((list) => [...new Set(list)]),
    names: z
      .array(companionName)
      .max(COMPANIONS_MAX)
      // The first spelling of a name wins.
      .transform((list) =>
        list.filter(
          (name, index) =>
            list.findIndex((other) => other.toLocaleLowerCase() === name.toLocaleLowerCase()) ===
            index,
        ),
      ),
  })
  .strict();
export const planInput = z
  .object({
    priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
    /** Local day (YYYY-MM-DD) after today; null ends the snooze. */
    snoozedUntil: z.iso.date().nullable().optional(),
    /** Series: wait until the current season has fully aired. */
    bingeWait: z.boolean().optional(),
    /** Own calendar: when to watch it (date-time); null takes it off the calendar. */
    plannedAt: z.iso.datetime({ offset: true }).nullable().optional(),
    /** Own private tags; replaces the previous ones (duplicates are merged). */
    tags: z
      .array(libraryTag)
      .max(TAGS_PER_ENTRY * 2)
      .transform((list) => [...new Set(list)])
      .pipe(z.array(z.string()).max(TAGS_PER_ENTRY, 'Höchstens 10 Tags pro Titel.'))
      .optional(),
    /** People to watch with; replaces the previous ones. Friends by username. */
    companions: companionsInput.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Keine Änderung angegeben.');
export type PlanInput = z.infer<typeof planInput>;
export const savedViewInput = z
  .object({
    name: z.string().trim().min(1).max(60),
    version: z.literal(1),
    filters: savedLibraryFilters,
  })
  .strict();
export interface SavedLibraryView extends z.infer<typeof savedViewInput> {
  id: string;
}
export const tonightInput = z
  .object({
    minutes: z.coerce.number().int().min(10).max(600).default(90),
    type: z.enum(['MOVIE', 'TV']).optional(),
    exclude: z
      .string()
      .max(3699)
      .transform((value) => value.split(','))
      .pipe(z.array(z.uuid()).max(100))
      .optional(),
    /** Only titles included in one of the own active streaming subscriptions. */
    mine: z.enum(['true', 'false']).optional(),
    mode: z.enum(['double', 'discover']).optional(),
  })
  .strict();
export interface TonightPick {
  media: MediaCard;
  minutes: number;
  episode: { id: string; season: number; number: number } | null;
  /** priority: a plan marked "next" (priority 3). */
  reason: 'continue' | 'planned' | 'priority';
  /** Matching own subscriptions when the subscription filter was applied. */
  streaming?: WatchProvider[];
}
export interface TonightResult {
  items: TonightPick[];
  incomplete: boolean;
  /** True when the subscription filter was applied (the user has active subscriptions). */
  mine?: boolean;
  program?: {
    minutes: number;
    breakMinutes: number;
    connection: 'director' | 'genres';
    director?: string;
  };
  discovery?: { director: string; historyIncomplete: boolean };
}
export const capsuleInput = z
  .object({
    sourceEpisodeId: z.uuid(),
    targetEpisodeId: z.uuid(),
    body: z.string().trim().min(1).max(3000),
  })
  .strict();
export interface TheoryCapsule {
  id: string;
  source: { id: string; season: number; number: number };
  target: { id: string; season: number; number: number };
  createdAt: string;
  openedAt: string | null;
  ready: boolean;
  /** Never included while sealed, even in the owner's normal API response. */
  body?: string;
}

/** "Where was I?": three optional private notes; at least one must contain text. */
export const bookmarkInput = z
  .object({
    recap: z.string().trim().max(1000).default(''),
    curious: z.string().trim().max(1000).default(''),
    reason: z.string().trim().max(1000).default(''),
  })
  .strict()
  .refine((value) => !!(value.recap || value.curious || value.reason), {
    message: 'empty',
  });
export interface SeriesBookmark {
  recap: string;
  curious: string;
  reason: string;
  /** Own furthest regular episode when the notes were saved. */
  at: { season: number; number: number } | null;
  updatedAt: string;
}
/** Re-entry state of one series for the signed-in person; never visible to others. */
export interface ComebackState {
  status: 'PLANNING' | 'WATCHING' | 'COMPLETED' | 'ON_HOLD' | 'DROPPED' | 'REWATCHING' | null;
  /** Latest dated own viewing of a regular episode (catch-up entries without a date excluded). */
  last: { season: number; number: number; watchedAt: string } | null;
  /** Furthest watched regular episode (by season/number). */
  furthest: { season: number; number: number } | null;
  /** First aired, unwatched regular episode without jumping over unimported seasons. */
  next: { id: string; season: number; number: number } | null;
  /** Whole days since `last`, in the account time zone. */
  pausedDays: number | null;
  bookmark: SeriesBookmark | null;
}
/**
 * "Where was I?" refresher: TMDB's episode descriptions of the last watched regular episodes
 * (at most three, never one the viewer has not watched), newest last.
 */
export interface ComebackEpisodes {
  items: {
    id: string;
    season: number;
    number: number;
    title: string;
    /** TMDB's description in the viewer's language if available, else the stored one; may be empty. */
    overview: string;
    stillPath: string | null;
  }[];
}
export const COMEBACK_RECAP_EPISODES = 3;
export interface ComebackItem {
  media: MediaCard;
  status: 'WATCHING' | 'ON_HOLD' | 'REWATCHING';
  last: { season: number; number: number; watchedAt: string } | null;
  next: { id: string; season: number; number: number } | null;
  pausedDays: number | null;
  hasNotes: boolean;
}

/** Renames (or merges into an existing tag) or removes one own tag across the library. */
export const tagRenameInput = z.object({ from: libraryTag, to: libraryTag }).strict();
export const tagRemoveInput = z.object({ tag: libraryTag }).strict();
