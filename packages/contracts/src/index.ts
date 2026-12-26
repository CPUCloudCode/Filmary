import { z } from 'zod';
export * from './wording.js';
export * from './viewing-routes.js';
export * from './public-lists.js';
export * from './shelf.js';
export * from './site.js';
export * from './books.js';
export * from './refs.js';
export * from './book-sources.js';
export * from './watch-tools.js';
export * from './transfers.js';
export * from './sync.js';
export * from './streaming.js';
export * from './account.js';
export * from './calendar.js';
export * from './year-review.js';
export * from './compare.js';
export * from './stats-layout.js';
import { statsLayoutInput, type StatsLayout } from './stats-layout.js';
export * from './favorites-layout.js';
import { favoritesLayoutInput, type FavoritesLayout } from './favorites-layout.js';
import { shelfStyle, type ShelfStyle } from './shelf.js';
export * from './spoilers.js';
export * from './parties.js';
export * from './party-costs.js';
export * from './circles.js';
export * from './shared-lists.js';
export * from './for-you.js';
export * from './person-ratings.js';
export * from './criteria.js';
export * from './native.js';
export * from './verification.js';
export * from './quick-search.js';
import { interestsInput, type Interests } from './onboarding.js';
export * from './onboarding.js';
import { episodeMark, type EpisodeMark, type SpoilerGate } from './spoilers.js';
import { companionsInput, libraryTag, type PlanPriority } from './watch-tools.js';
import type {
  CommunityCriterion,
  CriteriaSettings,
  ReviewCriterion,
  SharedEntryExtras,
  TitleCriteria,
} from './criteria.js';
import type { CustomListInvite, CustomListMemberItem, CustomListShare } from './shared-lists.js';
import type { ProfileVerification } from './verification.js';
/** Supported interface and metadata languages. */
export const locales = ['de', 'en', 'fr', 'es', 'it'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'de';
export const localeCookie = 'taleshelf_locale';
export const tmdbLanguages: Record<Locale, string> = {
  de: 'de-DE',
  en: 'en-US',
  fr: 'fr-FR',
  es: 'es-ES',
  it: 'it-IT',
};
export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (locales as readonly string[]).includes(value);
}
/**
 * AUTHOR: Taleshelf author pages (UUID); CHARACTER: a role in a film or series, identified by the
 * Taleshelf title id and the TMDB id of the person playing it ("<uuid>_<personId>"); BOOK_SERIES:
 * a Hardcover series ("s<id>"); the others are TMDB ids.
 */
export const favoriteKind = z.enum([
  'PERSON',
  'COMPANY',
  'NETWORK',
  'AUTHOR',
  'CHARACTER',
  'BOOK_SERIES',
]);
export const favoriteExternalId = z
  .string()
  .regex(
    /^(?:[1-9][0-9]{0,11}|s[1-9][0-9]{0,11}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:_[1-9][0-9]{0,11})?)$/,
  );
export type FavoriteKind = z.infer<typeof favoriteKind>;
/** Id of a favourite character: Taleshelf title id plus the TMDB id of the actor. */
export const favoriteCharacterId =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_([1-9][0-9]{0,11})$/;
export function characterFavoriteId(mediaId: string, personId: number | string) {
  return mediaId + '_' + personId;
}
/** Title and actor of a favourite character id; null for any other id. */
export function parseCharacterFavoriteId(id: string) {
  const match = favoriteCharacterId.exec(id);
  return match ? { mediaId: match[1]!, personId: Number(match[2]) } : null;
}
export const trackingStatus = z.enum([
  'PLANNING',
  'WATCHING',
  'COMPLETED',
  'ON_HOLD',
  'DROPPED',
  'REWATCHING',
]);
export type TrackingStatus = z.infer<typeof trackingStatus>;
export const visibility = z.enum(['PRIVATE', 'FOLLOWERS', 'PUBLIC']);
export type Visibility = z.infer<typeof visibility>;

/** One review per member and title. Ratings remain the single library rating. */
export const reviewInput = z
  .object({
    title: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(12000),
    spoiler: z.boolean().default(false),
    /** Series only: the review presupposes this episode; viewers who are not there yet get it withheld. */
    spoilerUntil: episodeMark.nullable().default(null),
    visibility: visibility.default('PUBLIC'),
    published: z.boolean().default(false),
    /** Show the own current criteria of the title with the review. */
    showCriteria: z.boolean().default(false),
    /** Omitted leaves the shared library score unchanged; null clears it. */
    rating: z.number().int().min(1).max(100).nullable().optional(),
    previous: z.object({ id: z.uuid(), updatedAt: z.iso.datetime() }).nullable().optional(),
  })
  .strict()
  .refine((value) => !value.published || value.body.length >= 80, {
    message: 'Eine veröffentlichte Rezension braucht mindestens 80 Zeichen.',
    path: ['body'],
  });
export type ReviewInput = z.infer<typeof reviewInput>;
export const reviewCommentInput = z
  .object({
    body: z.string().trim().min(1).max(2000),
    spoiler: z.boolean().default(false),
    /** Series reviews: a later episode than the review presupposes; replies inherit it. */
    spoilerUntil: episodeMark.nullable().default(null),
    parentId: z.uuid().nullable().optional(),
  })
  .strict();
export const reviewReportInput = z
  .object({
    reason: z.string().trim().min(5).max(1000),
    commentId: z.uuid().optional(),
  })
  .strict();
export interface ReviewItem {
  id: string;
  author: UserRef;
  media: { id: string; title: string; type: 'MOVIE' | 'TV'; posterPath: string | null };
  title: string;
  body: string;
  /** List responses contain a bounded excerpt; detail responses contain the full text. */
  bodyTruncated: boolean;
  spoiler: boolean;
  spoilerUntil: EpisodeMark | null;
  /** Set when the viewer has not reached `spoilerUntil`: title and body are empty then. */
  withheld: SpoilerGate | null;
  visibility: Visibility;
  published: boolean;
  publishedAt: string | null;
  hidden: boolean;
  createdAt: string;
  updatedAt: string;
  rating: number | null;
  showCriteria: boolean;
  /** The author's current criteria of the title, only when shown with the review. */
  criteria: ReviewCriterion[];
  isAuthor: boolean;
  likes: number;
  liked: boolean;
}
export interface ReviewPage {
  items: ReviewItem[];
  nextCursor: string | null;
}
export interface ReviewCommentItem {
  id: string;
  parentId: string | null;
  author: UserRef | null;
  body: string;
  spoiler: boolean;
  /** Own episode requirement (series reviews), not the inherited ones. */
  spoilerUntil: EpisodeMark | null;
  /** Set when the viewer has not reached it (or one inherited): `body` is empty then. */
  withheld: SpoilerGate | null;
  createdAt: string;
  updatedAt: string;
  isAuthor: boolean;
  unavailable: boolean;
  replies: number;
  votes: number;
  voted: boolean;
}
export const reviewCommentSort = z.enum(['likes', 'newest', 'oldest']);
export type ReviewCommentSort = z.infer<typeof reviewCommentSort>;
export const reviewSort = z.enum(['likes', 'newest', 'oldest', 'score_high', 'score_low']);
export type ReviewSort = z.infer<typeof reviewSort>;
export interface ReviewCommentPage {
  items: ReviewCommentItem[];
  /** The review is withheld for spoilers; its comments follow once it is revealed. */
  withheld?: boolean;
  nextCursor: string | null;
}
export interface MediaNetworkEntry {
  user: UserRef;
  status: TrackingStatus;
  rating: number | null;
  reviewId: string | null;
}
export interface MediaNetworkPage {
  items: MediaNetworkEntry[];
  nextCursor: string | null;
}
export interface ReviewReportItem {
  id: string;
  reviewId: string;
  commentId: string | null;
  reason: string;
  createdAt: string;
  author: UserRef;
  title: string;
  body: string;
  spoiler: boolean;
}
export const privacySections = [
  'library',
  'stats',
  'activity',
  'favorites',
  'lists',
  'social',
] as const;
export type PrivacySection = (typeof privacySections)[number];
export const privacySettings = z
  .object({
    library: visibility,
    stats: visibility,
    activity: visibility,
    favorites: visibility,
    lists: visibility,
    social: visibility,
  })
  .strict();
export type PrivacySettings = z.infer<typeof privacySettings>;
export const publicPrivacy: PrivacySettings = {
  library: 'PUBLIC',
  stats: 'PUBLIC',
  activity: 'PUBLIC',
  favorites: 'PUBLIC',
  lists: 'PUBLIC',
  social: 'PUBLIC',
};
/** Personal rating scales. Scores are always stored on 1–100 so means stay comparable. */
export const scoreFormat = z.enum([
  'POINT_100',
  'POINT_10_DECIMAL',
  'POINT_10',
  'POINT_5_DECIMAL',
  'POINT_5',
]);
export type ScoreFormat = z.infer<typeof scoreFormat>;
export const accentColor = z.enum([
  'violet',
  'blue',
  'cyan',
  'green',
  'amber',
  'orange',
  'red',
  'pink',
]);
export type AccentColor = z.infer<typeof accentColor>;
/** Profiles and communities may also use an own colour (#rrggbb); readable variants are derived per theme. */
export const customAccent = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .transform((value) => value.toLowerCase() as `#${string}`);
export const communityAccent = z.union([accentColor, customAccent]);
export type CommunityAccent = AccentColor | `#${string}`;
export function communityAccentOf(value: string): CommunityAccent {
  const parsed = communityAccent.safeParse(value);
  return parsed.success ? parsed.data : 'violet';
}
/** Profile colour: a palette name or an own colour, like communities. */
export const userAccent = communityAccent;
export type UserAccent = CommunityAccent;
const scoreScale: Record<ScoreFormat, { max: number; step: number }> = {
  POINT_100: { max: 100, step: 1 },
  POINT_10_DECIMAL: { max: 10, step: 0.1 },
  POINT_10: { max: 10, step: 1 },
  POINT_5_DECIMAL: { max: 5, step: 0.5 },
  POINT_5: { max: 5, step: 1 },
};
export function scoreScaleOf(format: ScoreFormat) {
  return scoreScale[format];
}
/** Stored 1–100 score → value on the user's scale (rounded to the scale's step). */
export function scoreToScale(score: number, format: ScoreFormat) {
  const { max, step } = scoreScale[format];
  const value = Math.round(((score / 100) * max) / step) * step;
  return Math.max(step, Math.min(max, Math.round(value * 10) / 10));
}
/** Value on the user's scale → stored 1–100 score. */
export function scoreFromScale(value: number, format: ScoreFormat) {
  const { max } = scoreScale[format];
  return Math.max(1, Math.min(100, Math.round((value / max) * 100)));
}
/** Selectable values of a scale, highest first is up to the caller. */
export function scoreSteps(format: ScoreFormat) {
  const { max, step } = scoreScale[format];
  const count = Math.round(max / step);
  return Array.from({ length: count }, (_, index) => Math.round((index + 1) * step * 10) / 10);
}
/** Bounds include every stored score displayed within the selected range after rounding. */
export function scoreFilterBounds(min: number | null, max: number | null, format: ScoreFormat) {
  const matches = Array.from({ length: 100 }, (_, i) => i + 1).filter((stored) => {
    const shown = scoreToScale(stored, format);
    return (min === null || shown >= min) && (max === null || shown <= max);
  });
  return matches.length ? { minScore: matches[0]!, maxScore: matches.at(-1)! } : null;
}
/** Bios carry image and video URLs, so they get more room than a plain text field. */
export const BIO_MAX = 5000;
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(new Date(value + 'T00:00:00Z').getTime()), 'Ungültiges Datum');
export const profileInput = z
  .object({
    username: z
      .string()
      .min(3)
      .max(24)
      .regex(/^[a-z][a-z0-9_]+$/),
    displayName: z.string().trim().min(1).max(60),
    bio: z.string().trim().max(BIO_MAX),
    visibility,
  })
  .strict();
/** Existing accounts keep their stored IANA zone; timestamps remain UTC on the wire. */
export const defaultTimeZone = 'Europe/Berlin';
export const timeZone = z
  .string()
  .min(1)
  .max(100)
  .refine((value) => {
    if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)*$/.test(value)) return false;
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Ungültige Zeitzone.');
export const preferencesInput = z
  .object({
    accent: userAccent.optional(),
    scoreFormat: scoreFormat.optional(),
    timezone: timeZone.optional(),
    quickAdd: z.boolean().optional(),
    blindRatings: z.boolean().optional(),
    criteriaAutoScore: z.boolean().optional(),
    criteriaShare: z.boolean().optional(),
    /** Default audience of own criteria and notes on entries without an own choice. */
    criteriaVisibility: visibility.optional(),
    notesVisibility: visibility.optional(),
    statsLayout: statsLayoutInput.optional(),
    favoritesLayout: favoritesLayoutInput.optional(),
    shelfStyle: shelfStyle.optional(),
    episodeShield: z.boolean().optional(),
    strictSpoilers: z.boolean().optional(),
    /** Media kinds and genres that suggestions start from. */
    interests: interestsInput.optional(),
    privacy: privacySettings.optional(),
    visibility: visibility.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Keine Änderung angegeben.');
export const imageKind = z.enum(['avatar', 'banner']);
export const customListInput = z
  .object({
    name: z.string().trim().min(1).max(60),
    description: z.string().trim().max(500).default(''),
    private: z.boolean().default(false),
  })
  .strict();
export const customListPatch = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    description: z.string().trim().max(500).optional(),
    private: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Keine Änderung angegeben.');
export const listMembershipInput = z.object({ listIds: z.array(z.uuid()).max(100) }).strict();
export type CustomListInput = z.input<typeof customListInput>;
const datesOrdered = (value: { startedAt?: string | null; completedAt?: string | null }) =>
  !value.startedAt || !value.completedAt || value.completedAt >= value.startedAt;
export const libraryInput = z
  .object({
    /** null = favourite only, not on any list. */
    status: trackingStatus.nullable(),
    rating: z.number().int().min(1).max(100).nullable().default(null),
    favorite: z.boolean().default(false),
    notes: z.string().max(5000).default(''),
    // Missing preserves the visibility of an existing entry and uses the profile-based
    // default on create. Profile and library settings still limit access.
    visibility: visibility.optional(),
    /** Who sees the own criteria and notes; null follows the account default, missing keeps it. */
    criteriaVisibility: visibility.nullable().optional(),
    notesVisibility: visibility.nullable().optional(),
    startedAt: isoDate.nullable().default(null),
    completedAt: isoDate.nullable().default(null),
  })
  .strict()
  .refine(datesOrdered, { message: 'Das Enddatum liegt vor dem Startdatum.' })
  .refine((value) => value.status !== null || value.favorite === true || value.rating !== null, {
    message: 'Ein Eintrag braucht einen Status, einen Favoriten oder eine Bewertung.',
  });
/** Partial update for quick actions; omitted fields stay unchanged. */
export const libraryPatch = z
  .object({
    status: trackingStatus.nullable().optional(),
    rating: z.number().int().min(1).max(100).nullable().optional(),
    favorite: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Keine Änderung angegeben.');
/** Bulk editing of own library entries; titles not in the own library are skipped. */
export const LIBRARY_BULK_MAX = 200;
export const libraryBulkInput = z
  .object({
    mediaIds: z
      .array(z.uuid())
      .min(1)
      .max(LIBRARY_BULK_MAX)
      .refine((list) => new Set(list).size === list.length, 'Doppelte Titel.'),
    action: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('status'), status: trackingStatus }).strict(),
      z
        .object({
          kind: z.literal('priority'),
          priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
        })
        .strict(),
      z.object({ kind: z.literal('snooze'), snoozedUntil: isoDate.nullable() }).strict(),
      z.object({ kind: z.literal('visibility'), visibility }).strict(),
      z.object({ kind: z.literal('list'), listId: z.uuid() }).strict(),
      z
        .object({ kind: z.literal('tag'), tag: libraryTag, mode: z.enum(['add', 'remove']) })
        .strict(),
      z.object({ kind: z.literal('remove') }).strict(),
    ]),
  })
  .strict();
export type LibraryBulkInput = z.infer<typeof libraryBulkInput>;
/** Titles per request when a whole list goes into the library; longer lists take several. */
export const LIBRARY_BULK_ADD_MAX = 25;
/**
 * Adds titles to the library that may not be in it yet. PLANNING only applies to titles without
 * a status, so nothing already watched or started is reset; COMPLETED marks all of them as seen.
 */
export const libraryBulkAddInput = z
  .object({
    mediaIds: z
      .array(z.uuid())
      .min(1)
      .max(LIBRARY_BULK_ADD_MAX)
      .refine((list) => new Set(list).size === list.length, 'Doppelte Titel.'),
    status: z.enum(['PLANNING', 'COMPLETED']),
  })
  .strict();
export type LibraryBulkAddInput = z.infer<typeof libraryBulkAddInput>;
export type LibraryBulkAction = LibraryBulkInput['action'];
export interface LibraryBulkResult {
  /** Entries changed (or removed). */
  updated: number;
  /** Selected titles left unchanged: not in the library, not snoozable, list full, 10 tags. */
  skipped: number;
}
/** Own order of favourite titles (one section, e.g. only films); earlier ids come first. */
export const favoriteMediaOrder = z
  .object({ mediaIds: z.array(z.uuid()).min(1).max(500) })
  .strict()
  .refine((value) => new Set(value.mediaIds).size === value.mediaIds.length, 'Doppelte Titel.');
/** Own order of favourite people, studios or networks; earlier items come first. */
export const favoriteEntityOrder = z
  .object({
    items: z
      .array(z.object({ kind: favoriteKind, externalId: favoriteExternalId }).strict())
      .min(1)
      .max(500),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.items.map((item) => item.kind + ':' + item.externalId)).size ===
      value.items.length,
    'Doppelte Favoriten.',
  );
export type FavoriteEntityOrder = z.infer<typeof favoriteEntityOrder>;
export const episodeRatingInput = z
  .object({ rating: z.number().int().min(1).max(100).nullable() })
  .strict();
/** Own rating of a whole season; same scale and shape as an episode rating. */
export const seasonRatingInput = episodeRatingInput;
/** Optional private viewing details: where a title was watched. */
export const watchPlaces = ['CINEMA', 'HOME', 'FRIENDS', 'TRAVEL', 'EVENT'] as const;
export type WatchPlace = (typeof watchPlaces)[number];
export const WATCH_NOTE_MAX = 500;
export const WATCH_CONTEXT_MAX = 60;
export const watchContext = z
  .string()
  .transform((value) => value.normalize('NFC').trim().replace(/\s+/gu, ' '))
  .pipe(
    z
      .string()
      .min(1)
      .max(WATCH_CONTEXT_MAX)
      .regex(/^[^\p{Cc}]+$/u),
  );
/** How exact a viewing date is: a day, or only the month or year ("seen in 2021"). */
export const watchPrecisions = ['DAY', 'MONTH', 'YEAR'] as const;
export type WatchPrecision = (typeof watchPrecisions)[number];
/** A viewing date: for MONTH/YEAR the server keeps the first day of the period. */
export const viewingDate = z
  .object({ day: isoDate, precision: z.enum(watchPrecisions).default('DAY') })
  .strict();
/** Sets place and note of own viewings (a diary entry may group several episodes). */
export const watchDetailsInput = z
  .object({
    ids: z.array(z.uuid()).min(1).max(1000),
    place: z.enum(watchPlaces).nullable(),
    note: z.string().trim().max(WATCH_NOTE_MAX),
    viewingContext: watchContext.nullable().optional(),
    /** Optional new date; null = unknown (catch-up entry without date). Omitted = unchanged. */
    date: viewingDate.nullable().optional(),
    /**
     * Who watched along (private); omitted = unchanged. Newly added friends get a notice and can
     * take the viewing over into their own diary.
     */
    companions: companionsInput.optional(),
  })
  .strict();
export const removeWatchesInput = z.object({ ids: z.array(z.uuid()).min(1).max(1000) }).strict();
const idempotencyKey = z
  .string()
  .min(8)
  .max(80)
  .regex(/^[A-Za-z0-9_-]+$/);
export const episodeMarkInput = z
  .object({
    episodeIds: z.array(z.uuid()).min(1).max(500),
    watched: z.boolean(),
    idempotencyKey,
  })
  .strict();
/** Optional place of the viewings logged by this action (private, like diary details). */
const loggedPlace = z.enum(watchPlaces).nullable().default(null);
/**
 * Sets the series progress to `count` episodes. Every added episode is logged as watched now, also
 * when the progress jumps ahead; dates can be corrected in the diary. `place` goes with them.
 * `allWatchedNow` is ignored and only accepted so that older open tabs keep saving.
 */
export const progressInput = z
  .object({
    count: z.number().int().min(0).max(20000),
    idempotencyKey,
    place: loggedPlace,
    allWatchedNow: z.boolean().optional(),
  })
  .strict();
export const nextEpisodeInput = z.object({ idempotencyKey }).strict();
export const rewatchCountInput = z
  .object({ count: z.number().int().min(0).max(999), idempotencyKey })
  .strict();
export const movieWatchInput = z
  .object({
    watchedAt: isoDate.nullable().default(null),
    precision: z.enum(watchPrecisions).default('DAY'),
    idempotencyKey,
    place: loggedPlace,
  })
  .strict();
export type ProfileInput = z.infer<typeof profileInput>;
export type LibraryInput = z.input<typeof libraryInput>;
export type LibraryPatch = z.infer<typeof libraryPatch>;
export interface Profile {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  visibility: Visibility;
  privacy: PrivacySettings;
  quickAdd: boolean;
  blindRatings: boolean;
  /** Derive the overall score from own criteria (asks before replacing an existing one). */
  criteriaAutoScore: boolean;
  /** Own criteria, weights and hidden criteria per set. */
  criteriaSettings: CriteriaSettings;
  /** Opt-in: built-in criteria of public entries count anonymously in community means. */
  criteriaShare: boolean;
  /** Default audience of own criteria and notes on entries without an own choice. */
  criteriaVisibility: Visibility;
  notesVisibility: Visibility;
  episodeShield: boolean;
  /** Strict spoiler mode (trailers, cast, later seasons) for own unfinished series. */
  strictSpoilers: boolean;
  /** Own statistics page, overview summaries and type colours. */
  statsLayout: StatsLayout;
  /** Favourite blocks on the own profile overview. */
  favoritesLayout: FavoritesLayout;
  /** Design of the own shelf. */
  shelfStyle: ShelfStyle;
  accent: UserAccent;
  scoreFormat: ScoreFormat;
  timezone: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  /** The first steps after signing up were finished or skipped. */
  onboarded: boolean;
  interests: Interests;
  createdAt: string;
}
/** Compact person reference for feeds and social lists. */
export interface UserRef {
  username: string;
  displayName: string;
  avatarUrl: string | null;
  accent: UserAccent;
}
export interface PublicProfile extends UserRef {
  access: Record<PrivacySection, boolean>;
  bio: string;
  bannerUrl: string | null;
  visibility: Visibility;
  scoreFormat: ScoreFormat;
  /** The owner's statistics layout (panels, overview summaries, type colours). */
  statsLayout: StatsLayout;
  /** Which favourite blocks the overview shows, in the owner's order. */
  favoritesLayout: FavoritesLayout;
  /** Design of the shelf, chosen by the owner. */
  shelfStyle: ShelfStyle;
  createdAt: string;
  isSelf: boolean;
  /** Role badge from a connected Hardcover account (librarian or staff), if shown. */
  hardcoverBadge: 'TEAM' | 'LIBRARIAN' | 'SUPPORTER' | 'READER' | null;
  /** Verified connection, shown only when its owner explicitly enables the badge. */
  tmdbBadge: boolean;
  /** Tier of a connected Trakt account, shown only when its owner enables the badge. */
  traktBadge: 'VIP_EP' | 'VIP' | 'MEMBER' | null;
  /** Joined during the closed alpha test or the open beta; kept for good. */
  earlyAccess: 'ALPHA' | 'BETA' | null;
  /** Confirmed by the team as the account of the named person or organisation. */
  verification: ProfileVerification | null;
  followers: number;
  following: number;
  /** Accepted friendships; like followers only counted when the social section is shared. */
  friends: number;
  /** Viewer relation; all false for anonymous viewers and for oneself. */
  relation: {
    following: boolean;
    followedBy: boolean;
    blocking: boolean;
    friendship: 'NONE' | 'INCOMING' | 'OUTGOING' | 'FRIENDS';
  };
}
export interface FriendItem {
  user: UserRef;
  state: 'INCOMING' | 'OUTGOING' | 'FRIENDS';
}

/**
 * Notifications. Following is one-sided and needs no approval; a friendship is mutual and only
 * exists once the recipient accepts. Only friends see what is shared with "friends only".
 */
export const notificationTypes = [
  'FRIEND_REQUEST',
  'FRIEND_ACCEPTED',
  'FOLLOW',
  'POST_REPLY',
  'COMMENT_REPLY',
  'MENTION',
  'NOW_STREAMING',
  'SEASON_COMPLETE',
  'DAILY_EPISODES',
  'ACTIVITY_REACTION',
  'COMMUNITY_REQUEST',
  'COMMUNITY_ACCEPTED',
  'SHARED',
  'WATCH_PARTY',
  'BOOK_PROPOSAL',
  'COMMUNITY_BAN',
  'WATCH_CIRCLE',
  'WATCH_TAG',
  'SHARED_LIST',
  'VERIFICATION',
  'ROUTE_PROPOSAL',
  'LIST_PROPOSAL',
] as const;
/** Types delivered in the app only (no e-mail). */
export const appOnlyNotificationTypes: readonly NotificationType[] = [
  'BOOK_PROPOSAL',
  'NOW_STREAMING',
  'SEASON_COMPLETE',
  'ACTIVITY_REACTION',
  'COMMUNITY_REQUEST',
  'COMMUNITY_ACCEPTED',
  'SHARED',
  'WATCH_PARTY',
  'COMMUNITY_BAN',
  'WATCH_CIRCLE',
  'WATCH_TAG',
  'SHARED_LIST',
  'VERIFICATION',
  'ROUTE_PROPOSAL',
  'LIST_PROPOSAL',
];
export type NotificationType = (typeof notificationTypes)[number];
const notificationChannels = z.object({ app: z.boolean(), email: z.boolean() }).strict();
export const notificationSettings = z
  .object({
    FRIEND_REQUEST: notificationChannels,
    FRIEND_ACCEPTED: notificationChannels,
    FOLLOW: notificationChannels,
    POST_REPLY: notificationChannels,
    COMMENT_REPLY: notificationChannels,
    MENTION: notificationChannels,
    NOW_STREAMING: notificationChannels,
    SEASON_COMPLETE: notificationChannels,
    DAILY_EPISODES: notificationChannels,
    ACTIVITY_REACTION: notificationChannels,
    COMMUNITY_REQUEST: notificationChannels,
    COMMUNITY_ACCEPTED: notificationChannels,
    SHARED: notificationChannels,
    WATCH_PARTY: notificationChannels,
    BOOK_PROPOSAL: notificationChannels,
    COMMUNITY_BAN: notificationChannels,
    WATCH_CIRCLE: notificationChannels,
    WATCH_TAG: notificationChannels,
    SHARED_LIST: notificationChannels,
    VERIFICATION: notificationChannels,
    ROUTE_PROPOSAL: notificationChannels,
    LIST_PROPOSAL: notificationChannels,
  })
  .strict();
export const notificationChannelSettings = notificationChannels;
export type NotificationSettings = z.infer<typeof notificationSettings>;
/** In-app on, e-mail opt-in. */
export const defaultNotificationSettings: NotificationSettings = {
  FRIEND_REQUEST: { app: true, email: false },
  FRIEND_ACCEPTED: { app: true, email: false },
  FOLLOW: { app: true, email: false },
  POST_REPLY: { app: true, email: false },
  COMMENT_REPLY: { app: true, email: false },
  MENTION: { app: true, email: false },
  NOW_STREAMING: { app: true, email: false },
  SEASON_COMPLETE: { app: true, email: false },
  /** Opt-in: a daily notice is only sent to people who ask for it. */
  DAILY_EPISODES: { app: false, email: false },
  ACTIVITY_REACTION: { app: true, email: false },
  COMMUNITY_REQUEST: { app: true, email: false },
  COMMUNITY_ACCEPTED: { app: true, email: false },
  SHARED: { app: true, email: false },
  WATCH_PARTY: { app: true, email: false },
  BOOK_PROPOSAL: { app: true, email: false },
  COMMUNITY_BAN: { app: true, email: false },
  WATCH_CIRCLE: { app: true, email: false },
  WATCH_TAG: { app: true, email: false },
  SHARED_LIST: { app: true, email: false },
  VERIFICATION: { app: true, email: false },
  ROUTE_PROPOSAL: { app: true, email: false },
  LIST_PROPOSAL: { app: true, email: false },
};
/** Sharing a title, a community or a profile with friends inside Taleshelf. */
export const shareKinds = ['media', 'community', 'user'] as const;
export type ShareKind = (typeof shareKinds)[number];
export const SHARE_RECIPIENTS_MAX = 20;
export const shareInput = z
  .object({
    kind: z.enum(shareKinds),
    /** Title id, community slug or username. */
    target: z.string().trim().min(1).max(64),
    recipients: z
      .array(z.string().regex(/^[a-z][a-z0-9_]{2,23}$/))
      .min(1)
      .max(SHARE_RECIPIENTS_MAX)
      .transform((list) => [...new Set(list)]),
    message: z.string().trim().max(300).default(''),
    /**
     * Titles only: also put the title into the recipients' "Recommended by friends" list. Without
     * it a share is just a notice.
     */
    recommend: z.boolean().default(false),
  })
  .strict();
/** A title friends sent to the viewer, with every sender and note (newest first). */
export interface RecommendationItem {
  media: MediaCard;
  senders: { user: UserRef; message: string; at: string }[];
  latestAt: string;
  /** Own library status of the title; null when not listed. */
  status: TrackingStatus | null;
}
/** A friend with open recommendations for the viewer. */
export interface RecommendationFriend {
  user: UserRef;
  /** Open titles this friend recommended. */
  count: number;
  latestAt: string;
}
export interface RecommendationPage {
  items: RecommendationItem[];
  /** Open recommendations in total (the list may be shorter). */
  total: number;
  /** Every friend with open recommendations, newest first; independent of the `from` filter. */
  friends: RecommendationFriend[];
}
export interface ShareResult {
  /** Friends who got the notice. */
  sent: number;
  /** Selected people left out: no (longer) friends, blocked or notices switched off. */
  skipped: number;
}
/** Local hour from which the daily episode reminder is delivered. */
export const digestHourInput = z.object({ hour: z.number().int().min(0).max(23) }).strict();
export const notificationReadInput = z
  .object({ ids: z.array(z.uuid()).min(1).max(100).optional() })
  .strict();
export interface NotificationItem {
  id: string;
  type: NotificationType;
  /** Null for system notices (NOW_STREAMING, SEASON_COMPLETE). */
  actor: UserRef | null;
  createdAt: string;
  read: boolean;
  /** Friend requests only: still waiting, accepted, or withdrawn/declined meanwhile. */
  request: 'PENDING' | 'ACCEPTED' | 'CLOSED' | null;
  /** Community replies: the thread (and reply) the notice is about. */
  target: {
    postId: string;
    /** Empty when the thread presupposes episodes the recipient has not seen (`withheld`). */
    title: string;
    community: string;
    commentId: string | null;
    withheld: boolean;
  } | null;
  /** NOW_STREAMING: the title and the own subscription it newly appeared in. */
  media: { id: string; title: string; posterPath: string | null; type: 'MOVIE' | 'TV' } | null;
  provider: WatchProvider | null;
  /** SEASON_COMPLETE: the season of `media` that has fully aired. */
  season: number | null;
  /** DAILY_EPISODES: episodes and series airing that day (`media` = the first series). */
  digest: { episodes: number; series: number } | null;
  /** ACTIVITY_REACTION: people who reacted (bundled while unread); `actor` is the latest. */
  reactions: number | null;
  /** COMMUNITY_REQUEST / COMMUNITY_ACCEPTED / COMMUNITY_BAN: the community. */
  community: { slug: string; name: string } | null;
  /**
   * COMMUNITY_BAN: the recipient was banned (`until` null = permanently) or the ban was lifted
   * early. Moderation stays anonymous here, as on the community page.
   */
  ban: { event: 'BANNED' | 'LIFTED'; until: string | null; reason: string } | null;
  /** SHARED: what was shared, where it lives and the sender's note. */
  shared: { kind: ShareKind; title: string; href: string; message: string } | null;
  /** WATCH_PARTY: the watch night (`media` is its title) and what happened. */
  party: {
    id: string;
    event:
      | 'INVITE'
      | 'RESPONSE'
      | 'CHANGED'
      | 'CANCELLED'
      | 'REMINDER'
      | 'PROPOSAL'
      | 'VOTE'
      | 'OPTION'
      /** Tickets and costs: may enter them, owes something, says it is paid, is reminded. */
      | 'PAYER'
      | 'COSTS'
      | 'PAID'
      | 'REMIND';
    response: 'YES' | 'MAYBE' | 'NO' | null;
    /** The season it is about (0: specials); null: the whole title. */
    season: number | null;
    /** Null for an invitation without a date yet. */
    startsAt: string | null;
    /** PROPOSAL: the date the guest suggested. */
    proposedAt: string | null;
    /** Someone without an account (answered via a link); there is no actor then. */
    guestName: string | null;
  } | null;
  /** BOOK_PROPOSAL: a change set of the recipient was published, sent back or rejected. */
  proposal: {
    id: string;
    bookId: string | null;
    title: string;
    event: 'PUBLISHED' | 'CHANGES_REQUESTED' | 'REJECTED';
  } | null;
  /** ROUTE_PROPOSAL: a viewing route of the recipient was decided on, or taken down later. */
  route: {
    id: string;
    title: string;
    event: 'PUBLISHED' | 'CHANGES_REQUESTED' | 'REJECTED' | 'ARCHIVED';
  } | null;
  /** LIST_PROPOSAL: a list proposal was decided on, or the published list taken down later. */
  publishedList: {
    proposalId: string;
    /** Set once the list is published. */
    listId: string | null;
    title: string;
    /** PROMOTED: the own list became an official one. */
    event: 'PUBLISHED' | 'PROMOTED' | 'CHANGES_REQUESTED' | 'REJECTED' | 'ARCHIVED';
  } | null;
  /** WATCH_CIRCLE: an invitation to a circle, or someone accepted one. */
  /** PROGRESS: a member moved a series the circle follows on (`media` names it). */
  circle: { id: string; name: string; event: 'INVITE' | 'JOINED' | 'PROGRESS' } | null;
  /** SHARED_LIST: an invitation to someone's list, or someone accepted one. */
  list: { id: string; name: string; event: 'INVITE' | 'JOINED' } | null;
  /** VERIFICATION: the own request was approved or rejected, or the badge revoked. */
  verification: { event: 'APPROVED' | 'REJECTED' | 'REVOKED' | 'UNLOCKED' } | null;
  /**
   * WATCH_TAG: the friend's viewing the recipient was noted on (`media` is its title). `joined`
   * once it is in the recipient's own diary; only film viewings can be taken over.
   */
  watch: {
    id: string;
    watchedAt: string;
    datePrecision: WatchPrecision;
    backfill: boolean;
    joinable: boolean;
    joined: boolean;
  } | null;
}
export interface NotificationPage {
  items: NotificationItem[];
  /** Pass as `before` for older notifications; null at the end. */
  nextCursor: string | null;
}
export interface NotificationCount {
  unread: number;
  /** Open friend requests waiting for an answer. */
  requests: number;
}
export interface NotificationPreferences {
  settings: NotificationSettings;
  /** Masked verified address e-mails go to; null without a verified address. */
  email: string | null;
  /** False while the server has no outgoing mail configured. */
  mailAvailable: boolean;
  /** Local hour (0–23) of the daily episode reminder. */
  digestHour: number;
}
export interface UserPage {
  items: (UserRef & { bio: string })[];
  page: number;
  totalPages: number;
}
export interface CustomListSummary {
  id: string;
  name: string;
  description: string;
  private: boolean;
  count: number;
  covers: (string | null)[];
  updatedAt: string;
  /** Set for lists shared with friends (own ones and joined ones of others). */
  shared: CustomListShare | null;
}
/** The own lists, the joined shared lists of others and open invitations. */
export interface CustomListPage {
  items: CustomListSummary[];
  invites: CustomListInvite[];
}
/** A list in the public list search, with its owner. */
export interface PublicListHit {
  list: CustomListSummary;
  owner: UserRef;
}
export const PUBLIC_LIST_RESULTS = 30;
export interface CustomListItem {
  media: MediaCard;
  addedAt: string;
  entry: LibraryIndexItem | null;
  /** On shared lists: who added it (null once that account is gone). */
  addedBy: UserRef | null;
}
export interface CustomListDetail extends CustomListSummary {
  items: CustomListItem[];
  /** Owner and members: everyone on the list besides the owner (empty in public views). */
  members: CustomListMemberItem[];
  /** Rename, visibility, delete and members: the owner only. */
  canManage: boolean;
  /** Add and remove titles: the owner and joined members. */
  canEdit: boolean;
}
export type ActivityScope = 'following' | 'global' | 'mine';
export interface ActivityItem {
  /** Stable id: newest viewing id or the list activity id. */
  id: string;
  kind: 'WATCH' | 'STATUS';
  at: string;
  user: UserRef;
  media: MediaCard;
  /** For WATCH: one viewing or a grouped run of episodes. */
  watch: Pick<WatchEntry, 'episode' | 'range' | 'backfill'> | null;
  status: TrackingStatus | null;
  /** Emoji reactions of other people (own activity included, own reactions marked). */
  reactions: ActivityReactionSummary[];
}
/** Small fixed set of reactions, stored by key. */
export const activityReactions = ['heart', 'laugh', 'wow', 'sad', 'fire', 'eyes'] as const;
export type ActivityReactionKey = (typeof activityReactions)[number];
export const activityReactionEmoji: Record<ActivityReactionKey, string> = {
  heart: '❤️',
  laugh: '😂',
  wow: '😮',
  sad: '😢',
  fire: '🔥',
  eyes: '👀',
};
export interface ActivityReactionSummary {
  reaction: ActivityReactionKey;
  count: number;
  mine: boolean;
  /** Up to five display names of people who reacted (newest first). */
  names: string[];
}
/** Adds or removes one own reaction on someone else's activity item. */
export const activityReactionInput = z
  .object({
    kind: z.enum(['WATCH', 'STATUS']),
    id: z.uuid(),
    reaction: z.enum(activityReactions),
    on: z.boolean(),
  })
  .strict();
export interface ActivityPage {
  items: ActivityItem[];
  /** Cursor for older items, or null at the end. */
  next: string | null;
}
export interface AiringItem {
  media: MediaCard;
  /** Next episode to air (TMDB). */
  episode: EpisodeRef;
  progress: Progress;
  /** The own next unseen episode that has already aired; null when caught up. */
  nextUp?: Pick<EpisodeRef, 'season' | 'number' | 'title'> | null;
  /** Aired regular episodes not seen yet ("3 episodes behind"). */
  behind?: number;
}
export interface Session {
  user: Profile | null;
  csrfToken: string | null;
  roles: string[];
  /** Active timeout of the signed-in account (a suspension never reaches a session). */
  restriction?: { kind: 'MUTE' | 'SUSPEND'; reason: string; endsAt: string | null } | null;
}
export interface MediaCard {
  id: string;
  type: 'MOVIE' | 'TV';
  title: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: string | null;
  /** TMDB community average on a 0–100 scale. */
  communityRating: number | null;
  voteCount: number | null;
  runtimeMinutes: number | null;
  episodeCount: number | null;
  seasonCount: number | null;
  productionStatus: string | null;
  genres: string[];
}
export const catalogLists = [
  'trending',
  'popular',
  'top_rated',
  'upcoming',
  'now_playing',
  'on_the_air',
  'airing_today',
] as const;
export type CatalogListName = (typeof catalogLists)[number];
export const catalogSorts = ['popularity', 'rating', 'votes', 'newest', 'oldest', 'title'] as const;
/**
 * Where discovery results come from: TMDB directly, Taleshelf's own public figures (titles with
 * activity in public libraries), or Taleshelf's known catalog ranked by TMDB and Taleshelf together.
 */
export const catalogSources = ['tmdb', 'taleshelf', 'combined'] as const;
export type CatalogSource = (typeof catalogSources)[number];
/** Links from before the rename to Taleshelf still carry `source=filmary`. */
export const legacyCatalogSource = <T>(value: T): T | 'taleshelf' =>
  value === 'filmary' ? 'taleshelf' : value;
/** Sorts that need Taleshelf figures and therefore a Taleshelf or combined source. */
export const taleshelfSorts = ['watched', 'favorites'] as const;
export const discoverySorts = [...catalogSorts, ...taleshelfSorts] as const;
export type DiscoverySort = (typeof discoverySorts)[number];
/** Filters TMDB evaluates but Taleshelf's stored metadata cannot (ignored for other sources). */
export const tmdbOnlyFilters = ['providers', 'country', 'company', 'network'] as const;
export const tvStatuses = ['returning', 'production', 'ended', 'canceled'] as const;
const catalogIds = (max: number) =>
  z
    .string()
    .regex(new RegExp('^[1-9][0-9]{0,8}(,[1-9][0-9]{0,8}){0,' + (max - 1) + '}$'))
    .transform((value) => [...new Set(value.split(',').map(Number))]);
const catalogYear = z.coerce.number().int().min(1870).max(2100);
/** Shared URL/API filter contract. Personal library filtering remains viewer-local. */
export const catalogQueryInput = z
  .object({
    type: z.enum(['MOVIE', 'TV', 'ALL']).default('MOVIE'),
    page: z.coerce.number().int().min(1).max(500).default(1),
    q: z.string().trim().max(120).optional(),
    list: z.enum(catalogLists).optional(),
    genre: z.coerce.number().int().positive().max(1_000_000).optional(),
    genres: catalogIds(6).optional(),
    excludedGenres: catalogIds(6).optional(),
    company: z.coerce.number().int().positive().max(100_000_000).optional(),
    network: z.coerce.number().int().positive().max(100_000_000).optional(),
    year: catalogYear.optional(),
    yearFrom: catalogYear.optional(),
    yearTo: catalogYear.optional(),
    ratingMin: z.coerce.number().int().min(0).max(100).optional(),
    votesMin: z.coerce.number().int().min(0).max(1_000_000).optional(),
    runtimeMin: z.coerce.number().int().min(0).max(1000).optional(),
    runtimeMax: z.coerce.number().int().min(0).max(1000).optional(),
    lang: z
      .string()
      .regex(/^[a-z]{2}$/)
      .optional(),
    country: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    providers: catalogIds(8).optional(),
    /** Only titles included (flat-rate/free) in the viewer's active subscriptions and country. */
    mine: z.enum(['true']).optional(),
    tvStatus: z.enum(tvStatuses).optional(),
    sort: z.enum(discoverySorts).optional(),
    source: z.preprocess(legacyCatalogSource, z.enum(catalogSources).optional()),
  })
  .refine(
    (value) =>
      !(taleshelfSorts as readonly string[]).includes(value.sort ?? '') ||
      (value.source !== undefined && value.source !== 'tmdb'),
    { path: ['sort'], message: 'Sort needs Taleshelf data' },
  )
  .refine(
    (value) =>
      value.yearFrom === undefined || value.yearTo === undefined || value.yearFrom <= value.yearTo,
    { path: ['yearTo'], message: 'Invalid year range' },
  )
  .refine(
    (value) =>
      value.runtimeMin === undefined ||
      value.runtimeMax === undefined ||
      value.runtimeMin <= value.runtimeMax,
    { path: ['runtimeMax'], message: 'Invalid runtime range' },
  )
  .refine(
    (value) =>
      !Array.isArray(value.genres) ||
      !Array.isArray(value.excludedGenres) ||
      !value.genres.some((id) => value.excludedGenres!.includes(id)),
    {
      path: ['excludedGenres'],
      message: 'Conflicting genres',
    },
  );
export type CatalogQuery = z.infer<typeof catalogQueryInput>;
export interface PersonResult {
  id: number;
  name: string;
  profilePath: string | null;
  department: string | null;
  knownFor: string[];
}
export interface PersonSearchPage {
  configured: boolean;
  items: PersonResult[];
  page: number;
  totalPages: number;
  totalResults: number | null;
}
export interface Discovery {
  configured: boolean;
  items: MediaCard[];
  page: number;
  totalPages: number;
  totalResults?: number | null;
  /** Set for Taleshelf/combined results: requested filters only TMDB can evaluate. */
  ignoredFilters?: string[];
  /** Country that availability filters were evaluated for. */
  region?: string;
  /** `mine` was requested but the viewer has no active subscription (or is signed out). */
  noSubscriptions?: boolean;
}
export interface Genre {
  id: number;
  name: string;
}
export interface Credit {
  id: number;
  name: string;
  role: string;
  profilePath: string | null;
  episodes?: number;
}
export interface WatchProvider {
  id: number;
  name: string;
  logoPath: string | null;
}
export interface WatchProviders {
  region: string;
  link: string | null;
  flatrate: WatchProvider[];
  free: WatchProvider[];
  rent: WatchProvider[];
  buy: WatchProvider[];
}
export interface SeasonSummary {
  id: string;
  number: number;
  name: string;
  overview: string;
  posterPath: string | null;
  airDate: string | null;
  episodeCount: number | null;
}
export interface EpisodeItem {
  id: string;
  number: number;
  title: string;
  overview: string;
  airDate: string | null;
  runtimeMinutes: number | null;
  stillPath: string | null;
  /** TMDB average on a 0–100 scale. */
  communityRating: number | null;
  voteCount: number | null;
  /** Episode spoiler shield: unseen episode of an own series, title/overview/still left out. */
  shielded: boolean;
}
export interface EpisodeRatings {
  seasons: {
    number: number;
    name: string;
    episodes: Pick<
      EpisodeItem,
      'id' | 'number' | 'title' | 'airDate' | 'communityRating' | 'voteCount' | 'shielded'
    >[];
  }[];
  complete: boolean;
}
/** Other films of the same series (TMDB collection), oldest first. Series have none on TMDB. */
export interface MediaRelations {
  collection: string | null;
  items: (MediaCard & { relation: 'PREQUEL' | 'SEQUEL' | 'PART'; position: number })[];
}
export interface CommunityStats {
  /** Aggregates are only shown from this many members on (k-anonymity). */
  threshold: number;
  available: boolean;
  members: number;
  scored: number;
  meanScore: number | null;
  /**
   * Bayesian average: few ratings are pulled towards the mean of all Taleshelf ratings, so a title
   * with three perfect scores does not outrank one with hundreds of good ones.
   */
  weightedScore: number | null;
  /**
   * Taleshelf's own popularity (activity and unique visitors of the last 30 days, decayed);
   * null below the community threshold. Rank among all visible titles.
   */
  popularity: { score: number; rank: number | null } | null;
  favorites: number;
  statuses: { status: TrackingStatus; count: number }[];
  scores: { bucket: number; count: number }[];
  /** Means of built-in criteria from people who share them; each from `threshold` values on. */
  criteria: CommunityCriterion[];
}
export interface SeasonDetail extends SeasonSummary {
  episodes: EpisodeItem[];
}
export interface EpisodeRef {
  season: number;
  number: number;
  title: string;
  airDate: string | null;
}
export interface MediaDetail extends MediaCard {
  tmdbId: string | null;
  originalTitle: string;
  originalLanguage: string | null;
  tagline: string;
  popularity: number | null;
  metadataUpdatedAt: string;
  extrasAvailable: boolean;
  imdbId: string | null;
  homepage: string | null;
  certification: string | null;
  budget: number | null;
  revenue: number | null;
  lastAirDate: string | null;
  companies: EntityRef[];
  networks: EntityRef[];
  countries: string[];
  creators: EntityRef[];
  directors: EntityRef[];
  writers: EntityRef[];
  cast: Credit[];
  crew: Credit[];
  trailer: Video | null;
  videos: Video[];
  providers: WatchProviders | null;
  recommendations: MediaCard[];
  seasons: SeasonSummary[];
  lastEpisode: EpisodeRef | null;
  nextEpisode: EpisodeRef | null;
  /** TMDB keywords, shown as tags. */
  keywords: EntityRef[];
  /** Other known titles (other countries/languages), without the shown and original title. */
  alternativeTitles: string[];
  /** ISO 639-1 codes. */
  spokenLanguages: string[];
  /** Film series this movie belongs to. */
  collection: EntityRef | null;
  /** Series only: Scripted, Miniseries, Documentary, Reality, … */
  seriesType: string | null;
  /** Strict spoiler mode hid these parts for the viewer (reveal with `?reveal=1`). */
  spoilerHidden?: ('videos' | 'cast' | 'seasons' | 'lastEpisode')[];
  links: {
    wikidata: string | null;
    facebook: string | null;
    instagram: string | null;
    twitter: string | null;
  };
}
export interface EntityRef {
  id: number;
  name: string;
}
export interface Video {
  key: string;
  name: string;
  type: string;
  site: 'YouTube';
}
export interface ExternalCredit {
  tmdbId: number;
  type: 'MOVIE' | 'TV';
  title: string;
  role: string;
  date: string | null;
  posterPath: string | null;
  communityRating: number | null;
  /** TMDB vote count; scores from few votes are left out of averages. */
  votes: number;
  popularity: number;
  episodes?: number;
}
export interface PersonPreview {
  id: number;
  name: string;
  profilePath: string | null;
  department: string | null;
  birthday: string | null;
  deathday: string | null;
  placeOfBirth: string | null;
  biography: string;
  knownFor: string[];
}
export interface PersonDetail extends PersonPreview {
  alsoKnownAs: string[];
  homepage: string | null;
  imdbId: string | null;
  instagram: string | null;
  knownForMedia: MediaCard[];
  cast: ExternalCredit[];
  crew: ExternalCredit[];
  stats: {
    credits: number;
    movies: number;
    shows: number;
    meanRating: number | null;
    firstYear: number | null;
  };
}
export interface CompanyDetail {
  kind: 'COMPANY' | 'NETWORK';
  id: number;
  name: string;
  logoPath: string | null;
  headquarters: string | null;
  originCountry: string | null;
  homepage: string | null;
  description: string;
  parent: EntityRef | null;
}
export interface FavoriteEntityItem {
  kind: FavoriteKind;
  externalId: string;
  name: string;
  imagePath: string | null;
  subtitle: string;
  createdAt: string;
}
export interface Progress {
  watched: number;
  /** Aired regular episodes (specials excluded); null when unknown. */
  total: number | null;
}
export interface LibraryEntry {
  id: string;
  mediaId: string;
  status: TrackingStatus | null;
  rating: number | null;
  favorite: boolean;
  notes: string;
  visibility: 'PRIVATE' | 'FOLLOWERS' | 'PUBLIC';
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  media: MediaCard;
  progress?: Progress | null;
  watchCount?: number;
  /** Completed rewatches (series). */
  rewatchCount: number;
  /** Private plan (own library only, 0 elsewhere): 0 none, 1 someday, 2 soon, 3 next. */
  priority: PlanPriority;
  /** Private snooze date (own library only); hidden from the watchlist until then. */
  snoozedUntil: string | null;
  /** Private own calendar: when the person wants to watch it (own library only). */
  plannedAt: string | null;
  /** Series, private: only watch once the current season has fully aired. */
  bingeWait: boolean;
  /** Own private tags (lowercase); always empty for other people. */
  tags: string[];
  /** Private: people to watch this with (friends and free names); empty for others. */
  companions: { friends: UserRef[]; names: string[] };
  /** Own ratings by criteria (1–100); always empty for other people (see `shared`). */
  criteria: TitleCriteria;
  /** Own choice for criteria and notes (null = account default); null for other people. */
  criteriaVisibility: Visibility | null;
  notesVisibility: Visibility | null;
  /** Criteria and notes the owner shares with the viewer; only in other people's libraries. */
  shared?: SharedEntryExtras;
}
/** Counts behind the destructive actions in settings (only own data). */
export interface DataSummary {
  entries: { MOVIE: number; TV: number };
  rated: { MOVIE: number; TV: number };
  /** Favourite titles plus favourite people, companies and networks. */
  favorites: number;
  reviews: number;
  /** Own community posts and comments plus comments on reviews that are not deleted yet. */
  messages: number;
}
/** Result of a destructive settings action: how many records it changed or removed. */
export interface DataResetResult {
  count: number;
}
export interface LibraryIndexItem {
  mediaId: string;
  status: TrackingStatus | null;
  rating: number | null;
  favorite: boolean;
}
export interface LibraryFacets {
  total: number;
  favorites: number;
  statuses: { status: TrackingStatus; count: number }[];
  genres: { id: string; name: string; count: number }[];
  /** Own library: titles currently snoozed (left out of the lists above). 0 for others. */
  snoozed: number;
  /** Own tags with the number of own titles carrying them; empty for others. */
  tags: { name: string; count: number }[];
  /** Own companions (`@username` or a free name) with counts; empty for others. */
  companions: { value: string; label: string; avatarUrl: string | null; count: number }[];
}
export interface LibraryPage {
  items: LibraryEntry[];
  total: number;
  page: number;
  totalPages: number;
  /** Set with the "in my subscriptions" filter. */
  subscription?: {
    region: string;
    /** Number of active subscriptions. */
    active: number;
    /** Listed titles without availability data yet (not counted as included). */
    unknown: number;
  };
}
export interface WatchEpisode {
  id: string;
  season: number;
  number: number;
  title: string;
}
export interface WatchEntry {
  /** Id of the newest viewing in the group. */
  id: string;
  /** All viewings in this (possibly grouped) diary entry. */
  ids: string[];
  watchedAt: string;
  runtimeMinutes: number;
  episode: WatchEpisode | null;
  /** Several episodes logged together (e.g. progress 4 → 7) form one entry. */
  range: { count: number; first: WatchEpisode; last: WatchEpisode } | null;
  /** Catch-up logging when a series was marked as completed. */
  backfill: boolean;
  /** DAY, or MONTH/YEAR for an inexact date; `watchedAt` is then the start of the period. */
  datePrecision?: WatchPrecision;
  media?: MediaCard;
  /** Own diary only (never in feeds): where it was watched; null when unset or mixed. */
  place?: WatchPlace | null;
  /** Own diary only: private note on this viewing. */
  note?: string;
  /** Own diary only: optional private label for this viewing. */
  viewingContext?: string | null;
  /** Own diary only: who watched along (friends with profile, free names). */
  companions?: { friends: UserRef[]; names: string[] };
  /** Own diary only: taken over from this friend's viewing (they noted the person on it). */
  joinedFrom?: UserRef | null;
}
/** Aired regular episodes of one season, in the order progress counts them. */
export interface SeasonProgress {
  season: number;
  episodes: number;
}
export interface TrackingState {
  mediaId: string;
  watchedEpisodeIds: string[];
  progress: Progress;
  /** Series only: per-season breakdown of `progress.total`, used to enter "season X, episode Y". */
  seasons: SeasonProgress[];
  watchCount: number;
  events: WatchEntry[];
  nextEpisode: WatchEpisode | null;
  episodeRatings: Record<string, number>;
  episodeMean: number | null;
  /** Series only: own season ratings (1–100) by regular season number; private. */
  seasonRatings: Record<string, number>;
}
export interface ContinueItem {
  entry: LibraryEntry;
  progress: Progress;
  nextEpisode: WatchEpisode | null;
  /** Own active subscriptions that include the title; null without subscriptions or data. */
  streaming: WatchProvider[] | null;
}
export interface DiaryPage {
  items: WatchEntry[];
  page: number;
  totalPages: number;
  total: number;
}
export interface TypeSummary {
  /** Titles on a list (favourite-only entries excluded). */
  titles: number;
  completed: number;
  /** Film viewings or episode viewings. */
  views: number;
  /** Distinct films or episodes seen. */
  unique: number;
  minutes: number;
  meanScore: number | null;
  rated: number;
}
export interface LibraryStats {
  statuses: { status: TrackingStatus; count: number }[];
  watchMinutes: number;
  movieViews: number;
  episodeViews: number;
  uniqueMovies: number;
  uniqueEpisodes: number;
  total: number;
  favorites: number;
  rated: number;
  meanScore: number | null;
  medianScore: number | null;
  types: { type: 'MOVIE' | 'TV'; count: number }[];
  scores: { bucket: number; count: number }[];
  genres: {
    id: string;
    /** Stored genre ids (film and series variants), comma-separated, for library filters. */
    ids: string;
    name: string;
    count: number;
    movies: number;
    shows: number;
    favorites: number;
    /** Watch time of all viewings of titles in this genre. */
    minutes: number;
    meanScore: number | null;
    /** Up to four titles: best rated first, then favourites, then recently changed. */
    top: MediaCard[];
  }[];
  decades: { decade: number; count: number }[];
  monthly: { month: string; views: number; minutes: number }[];
  /** The last 371 days (53 weeks) in the owner's time zone, oldest first. */
  daily: { day: string; views: number; minutes: number }[];
  incompleteRuntimeViews: number;
  timezone: string;
  /** Films and series side by side. */
  byType: Record<'MOVIE' | 'TV', TypeSummary>;
  weekdays: { weekday: number; views: number }[];
  typeMinutes: { type: 'MOVIE' | 'TV'; minutes: number }[];
  communityDelta: number | null;
  /** Own ratings against the TMDB community score of the same titles. */
  communityDetail: {
    /** Titles with an own and a community score. */
    compared: number;
    /** Share of those within ten points of the community (0–1). */
    agreement: number | null;
    /** Largest differences: rated higher / lower than the community. */
    higher: { media: MediaCard; rating: number; community: number }[];
    lower: { media: MediaCard; rating: number; community: number }[];
  };
  /** How widely known the titles are, by TMDB vote count (titles without votes left out). */
  reach: { niche: number; known: number; blockbuster: number };
  boxOffice: {
    movies: number;
    withData: number;
    budget: number;
    revenue: number;
    profit: number;
    profitable: number;
    best: { media: MediaCard; profit: number; roi: number | null } | null;
    worst: { media: MediaCard; profit: number; roi: number | null } | null;
  };
  people: {
    cast: {
      id: number;
      name: string;
      profilePath: string | null;
      count: number;
      meanScore: number | null;
    }[];
    directors: {
      id: number;
      name: string;
      profilePath: string | null;
      count: number;
      meanScore: number | null;
    }[];
  };
  peopleCoverage: { withData: number; total: number };
}

/** TMDB production states of a series that gets no new episodes. */
export const endedSeriesStatuses: string[] = ['Ended', 'Canceled', 'Released'];
/** Prisma media filter: a series that may still get episodes (unknown state included). */
export const runningSeriesWhere = {
  type: 'TV' as const,
  OR: [{ productionStatus: null }, { productionStatus: { notIn: endedSeriesStatuses } }],
};
/**
 * Milestones: every category has seven tiers. The tier number (1–7) decides the badge material,
 * from bronze to prismatic. Values are derived from real data only; planned categories stay locked.
 */
export const milestoneCategories = [
  'movies',
  'cinema',
  'shows',
  'episodes',
  'days',
  'streak',
  'books',
  'pages',
  'ratings',
  'lists',
  'followers',
  'reviews',
  'posts',
  'comments',
  'karma',
] as const;
export type MilestoneCategory = (typeof milestoneCategories)[number];
export const milestoneThresholds: Record<MilestoneCategory, readonly number[]> = {
  movies: [1, 10, 50, 100, 250, 500, 1000],
  /** Film viewings with the place CINEMA; others see only the count, never the viewings. */
  cinema: [1, 5, 10, 25, 50, 100, 250],
  shows: [1, 5, 10, 25, 50, 100, 250],
  episodes: [10, 100, 500, 1000, 2500, 5000, 10000],
  days: [1, 7, 30, 60, 100, 200, 365],
  streak: [3, 7, 14, 30, 60, 100, 365],
  /** Books finished (completed or being reread), like series. */
  books: [1, 10, 25, 50, 100, 250, 500],
  /** Pages read: finished books with their page count, rereads again, open books as far as read. */
  pages: [500, 2500, 10000, 25000, 50000, 100000, 250000],
  ratings: [1, 10, 50, 100, 250, 500, 1000],
  lists: [1, 3, 5, 10, 15, 25, 50],
  followers: [1, 5, 10, 25, 50, 100, 500],
  reviews: [1, 5, 10, 25, 50, 100, 250],
  posts: [1, 5, 10, 25, 50, 100, 250],
  comments: [1, 10, 50, 100, 250, 500, 1000],
  karma: [1, 10, 50, 100, 250, 500, 1000],
};
/** Not built yet: shown as planned, never as earned. */
export const plannedMilestones: readonly MilestoneCategory[] = [];
export const MILESTONE_TIERS = 7;
/**
 * Categories a user may pin next to their name instead of the automatic latest badge. A pinned
 * category always shows its best earned tier, so new tiers move up on their own.
 */
export const MILESTONE_FEATURED_MAX = 3;
export const featuredMilestonesInput = z
  .object({
    categories: z
      .array(z.enum(milestoneCategories))
      .max(MILESTONE_FEATURED_MAX)
      .refine((list) => new Set(list).size === list.length, 'Jede Kategorie nur einmal.'),
  })
  .strict();
export type FeaturedMilestonesInput = z.infer<typeof featuredMilestonesInput>;
export interface MilestoneBadge {
  category: MilestoneCategory;
  /** 1 (bronze) … 7 (prismatic). */
  tier: number;
  threshold: number;
  unlockedAt: string;
}
export interface MilestoneTrack {
  category: MilestoneCategory;
  planned: boolean;
  /** Current value; watch time in whole days, streak as the longest run of days. */
  value: number;
  unlocked: MilestoneBadge[];
  /** Next threshold, null once the last tier is reached or the category is planned. */
  next: number | null;
}
export interface MilestoneSummary {
  /** Most recently earned badge; shown next to the name. */
  current: MilestoneBadge | null;
  /**
   * Badges next to the name: the best tier of each pinned category in the owner's order (as far
   * as this viewer may see it), otherwise the automatic latest badge.
   */
  featured: MilestoneBadge[];
  /** True once the owner pinned categories; an empty choice means automatic. */
  pinned: boolean;
  tracks: MilestoneTrack[];
  earned: number;
  total: number;
}

/* ───────────── Aura ───────────── */

/**
 * Aura: one number for what a member gives the community and how others respond to it. Only
 * content anyone who may open the profile can see counts (public titles, lists, reviews, open
 * channels), and resonance only from other members. Own contributions have a cap each, so
 * volume alone cannot buy Aura; resonance from others has none.
 */
export const auraSources = {
  reviews: { group: 'create', points: 20, cap: 250 },
  posts: { group: 'create', points: 10, cap: 250 },
  comments: { group: 'create', points: 2, cap: 500 },
  ratings: { group: 'create', points: 1, cap: 1000 },
  lists: { group: 'create', points: 5, cap: 50 },
  contributions: { group: 'create', points: 10, cap: 250 },
  routes: { group: 'create', points: 25, cap: 100 },
  reviewLikes: { group: 'resonance', points: 5, cap: null },
  upvotes: { group: 'resonance', points: 3, cap: null },
  commentVotes: { group: 'resonance', points: 2, cap: null },
  reactions: { group: 'resonance', points: 1, cap: null },
  followers: { group: 'resonance', points: 5, cap: null },
} as const satisfies Record<
  string,
  { group: 'create' | 'resonance'; points: number; cap: number | null }
>;
export type AuraSource = keyof typeof auraSources;
export const auraSourceKeys = Object.keys(auraSources) as AuraSource[];
/** Lower bound of each Aura level (0 = Spark … 7 = Aurora). */
export const AURA_LEVELS = [0, 50, 150, 400, 1000, 2500, 6000, 15000] as const;
/** Per-member counts as the `UserAuraSignal` view returns them (bigint-safe numbers). */
export type AuraSignal = Record<AuraSource, number>;
export interface AuraPart {
  source: AuraSource;
  count: number;
  /** Count after the cap; equals `count` for resonance. */
  counted: number;
  points: number;
}
export function auraBreakdown(signal: Partial<Record<AuraSource, unknown>>) {
  const parts: AuraPart[] = auraSourceKeys.map((source) => {
    const { points, cap } = auraSources[source];
    const count = Math.max(0, Math.floor(Number(signal[source]) || 0));
    const counted = cap === null ? count : Math.min(count, cap);
    return { source, count, counted, points: counted * points };
  });
  return { parts, points: parts.reduce((sum, part) => sum + part.points, 0) };
}
export function auraLevel(points: number) {
  let level = 0;
  AURA_LEVELS.forEach((floor, index) => {
    if (points >= floor) level = index;
  });
  return { level, floor: AURA_LEVELS[level]!, next: AURA_LEVELS[level + 1] ?? null };
}
export interface AuraSummary {
  points: number;
  /** 0 (Spark) … 7 (Aurora). */
  level: number;
  floor: number;
  next: number | null;
  parts: AuraPart[];
  /** Place in the nightly Aura ranking, null when not listed there. */
  rank: number | null;
}

/* ───────────── Community forum ───────────── */

export const communitySlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9_]{2,23}$/);
export const postFlairs = ['DISCUSSION', 'QUESTION', 'IDEA', 'RECOMMENDATION', 'NEWS'] as const;
export type PostFlair = (typeof postFlairs)[number];
export const forumSorts = ['hot', 'new', 'top', 'active'] as const;
export type ForumSort = (typeof forumSorts)[number];
export const forumWindows = ['day', 'week', 'month', 'year', 'all'] as const;
export type ForumWindow = (typeof forumWindows)[number];
export const forumCommentSorts = ['best', 'new', 'old'] as const;
export type ForumCommentSort = (typeof forumCommentSorts)[number];
export const FORUM_REFERENCES_MAX = 5;
/** A title (local id) or a person (TMDB id). The server snapshots people from TMDB itself. */
export const forumReferenceInput = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('media'),
      id: z.uuid(),
      /** Series only: the post presupposes this episode. */
      until: episodeMark.optional(),
    })
    .strict(),
  z.object({ kind: z.literal('person'), id: z.string().regex(/^[1-9][0-9]{0,11}$/) }).strict(),
  /** A book of the Taleshelf catalog (work id). */
  z.object({ kind: z.literal('book'), id: z.uuid() }).strict(),
]);
export type ForumReferenceInput = z.infer<typeof forumReferenceInput>;
const forumReferences = z
  .array(forumReferenceInput)
  .max(FORUM_REFERENCES_MAX)
  .refine(
    (list) => new Set(list.map((item) => item.kind + item.id)).size === list.length,
    'Jede Referenz nur einmal.',
  );
/** Curated community icons (shown on the accent colour when no picture was uploaded). */
export const channelIcons = [
  'clapperboard',
  'film',
  'tv',
  'popcorn',
  'ticket',
  'projector',
  'drama',
  'messages',
  'star',
  'sparkles',
  'heart',
  'flame',
  'ghost',
  'skull',
  'rocket',
  'telescope',
  'swords',
  'laugh',
  'wand',
  'search',
  'brain',
  'lightbulb',
  'megaphone',
  'music',
  'trophy',
  'globe',
  'book',
  'gamepad',
  'paw',
  'crown',
] as const;
export const channelIcon = z.enum(channelIcons);
export type ChannelIcon = z.infer<typeof channelIcon>;
export const communityKinds = ['GENERAL', 'TITLE', 'GENRE', 'CLUB', 'REGION'] as const;
export type CommunityKind = (typeof communityKinds)[number];
/** What a community is about: films and series, books or both. */
export const communityFocuses = ['SCREEN', 'BOOKS', 'BOTH'] as const;
export type CommunityFocus = (typeof communityFocuses)[number];
export const communityAccessModes = ['OPEN', 'PASSWORD', 'REQUEST'] as const;
export type CommunityAccess = (typeof communityAccessModes)[number];
export const COMMUNITY_TAGS_MAX = 8;
export const communityLanguages = ['de', 'en', 'fr', 'es', 'it'] as const;
const communityTags = z
  .array(libraryTag)
  .max(COMMUNITY_TAGS_MAX * 2)
  .transform((list) => [...new Set(list)])
  .pipe(z.array(z.string()).max(COMMUNITY_TAGS_MAX, 'Höchstens 8 Tags.'));
/** Titles (and people) a community is about. */
const communityReferences = z
  .array(forumReferenceInput)
  .max(FORUM_REFERENCES_MAX)
  .refine(
    (list) => list.every((item) => item.kind !== 'media' || !item.until),
    'Spoiler-Angaben gibt es nur bei Beiträgen.',
  )
  .refine(
    (list) => new Set(list.map((item) => item.kind + item.id)).size === list.length,
    'Jede Referenz nur einmal.',
  );
const communityPassword = z.string().min(4).max(100);
export const channelInput = z
  .object({
    slug: communitySlug,
    name: z.string().trim().min(3).max(60),
    description: z.string().trim().max(500).default(''),
    rules: z.string().trim().max(3000).default(''),
    accent: communityAccent.default('violet'),
    icon: channelIcon.default('clapperboard'),
    /** Legacy single subject; `references` replaces it. */
    reference: forumReferenceInput.optional(),
    references: communityReferences.optional(),
    kind: z.enum(communityKinds).default('GENERAL'),
    focus: z.enum(communityFocuses).default('SCREEN'),
    tags: communityTags.default([]),
    language: z.enum(communityLanguages).nullable().default(null),
    access: z.enum(communityAccessModes).default('OPEN'),
    /** Required with access PASSWORD. */
    password: communityPassword.optional(),
  })
  .strict()
  .refine((value) => value.access !== 'PASSWORD' || !!value.password, {
    message: 'Bitte vergib ein Passwort.',
    path: ['password'],
  });
export type ChannelInput = z.input<typeof channelInput>;
export const channelUpdateInput = z
  .object({
    name: z.string().trim().min(3).max(60).optional(),
    description: z.string().trim().max(500).optional(),
    rules: z.string().trim().max(3000).optional(),
    accent: communityAccent.optional(),
    icon: channelIcon.optional(),
    references: communityReferences.optional(),
    kind: z.enum(communityKinds).optional(),
    focus: z.enum(communityFocuses).optional(),
    tags: communityTags.optional(),
    language: z.enum(communityLanguages).nullable().optional(),
    /** Owner only. Switching to PASSWORD needs a password; a new one replaces the old. */
    access: z.enum(communityAccessModes).optional(),
    password: communityPassword.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Keine Änderung angegeben.');
/** Joining: the password for PASSWORD communities. */
export const channelJoinInput = z.object({ password: z.string().max(100).optional() }).strict();
/** Asking to join a community "on request". */
export const channelRequestInput = z
  .object({ message: z.string().trim().max(500).default('') })
  .strict();
export const channelRequestDecision = z.object({ accept: z.boolean() }).strict();
/** Ban lengths moderators can choose; null = permanent. */
export const communityBanDays = [1, 3, 7, 30, 90] as const;
export const channelBanInput = z
  .object({
    days: z.literal(communityBanDays).nullable(),
    reason: z.string().trim().max(300).default(''),
  })
  .strict();
export const channelSizes = ['small', 'medium', 'large'] as const;
export const FORUM_POLL_OPTIONS_MAX = 6;
/** Single-choice poll: 2–6 distinct answers, optionally closing after 1, 3 or 7 days. */
export const forumPollInput = z
  .object({
    options: z
      .array(z.string().trim().min(1).max(80))
      .min(2)
      .max(FORUM_POLL_OPTIONS_MAX)
      .refine(
        (list) => new Set(list.map((item) => item.toLocaleLowerCase())).size === list.length,
        'Jede Antwort nur einmal.',
      ),
    days: z
      .union([z.literal(1), z.literal(3), z.literal(7)])
      .nullable()
      .default(null),
  })
  .strict();
export const forumPollVoteInput = z.object({ optionId: z.uuid() }).strict();
export const channelDeleteInput = z.object({ confirm: communitySlug }).strict();
export const postInput = z
  .object({
    community: communitySlug,
    title: z.string().trim().min(3).max(200),
    body: z.string().max(20000).default(''),
    flair: z.enum(postFlairs).default('DISCUSSION'),
    spoiler: z.boolean().default(false),
    references: forumReferences.default([]),
    poll: forumPollInput.optional(),
  })
  .strict();
export type PostInput = z.input<typeof postInput>;
export const postUpdateInput = z
  .object({
    body: z.string().max(20000).optional(),
    flair: z.enum(postFlairs).optional(),
    spoiler: z.boolean().optional(),
    references: forumReferences.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Keine Änderung angegeben.');
/**
 * A comment may presuppose a later episode than its thread, of a series the thread is about.
 * Replies inherit it. Null (or left out on create) means no own requirement.
 */
export const forumCommentSpoiler = z
  .object({ mediaId: z.uuid(), until: episodeMark })
  .strict()
  .nullable();
export const forumCommentInput = z
  .object({
    body: z.string().trim().min(1).max(10000),
    parentId: z.uuid().optional(),
    spoiler: forumCommentSpoiler.optional(),
  })
  .strict();
/** `spoiler` left out keeps the current requirement. */
export const forumCommentUpdateInput = z
  .object({ body: z.string().trim().min(1).max(10000), spoiler: forumCommentSpoiler.optional() })
  .strict();
export const forumVoteInput = z
  .object({ value: z.union([z.literal(1), z.literal(0), z.literal(-1)]) })
  .strict();
export const forumReportInput = z.object({ reason: z.string().trim().min(3).max(500) }).strict();
export const forumModerationInput = z
  .object({ action: z.enum(['pin', 'unpin', 'lock', 'unlock', 'remove', 'restore']) })
  .strict();
export const forumRoleInput = z.object({ role: z.enum(['MODERATOR', 'MEMBER']) }).strict();
export const forumReportResolution = z.object({ action: z.enum(['remove', 'dismiss']) }).strict();

export type ForumReference =
  | {
      kind: 'media';
      media: {
        id: string;
        type: 'MOVIE' | 'TV';
        title: string;
        posterPath: string | null;
        releaseDate: string | null;
      };
      /** Posts only: the episode the post presupposes. */
      until: EpisodeMark | null;
    }
  | { kind: 'person'; person: { id: string; name: string; profilePath: string | null } }
  | {
      kind: 'book';
      book: {
        id: string;
        title: string;
        authors: string[];
        coverUrl: string | null;
        year: number | null;
      };
    };
export type ForumRole = 'OWNER' | 'MODERATOR' | 'MEMBER';
export interface ForumChannel {
  slug: string;
  name: string;
  description: string;
  kind: CommunityKind;
  focus: CommunityFocus;
  tags: string[];
  language: (typeof communityLanguages)[number] | null;
  access: CommunityAccess;
  /** Viewer's open or recently declined join request (REQUEST communities). */
  request: 'PENDING' | 'DECLINED' | null;
  /** Titles and people the community is about (`reference` is the first one). */
  references: ForumReference[];
  accent: CommunityAccent;
  icon: ChannelIcon;
  /** Uploaded square picture (versioned URL); null shows the icon instead. */
  image: string | null;
  /** Uploaded wide header picture (versioned URL); null shows the accent gradient. */
  banner: string | null;
  memberCount: number;
  postCount: number;
  createdAt: string;
  /** Created by Taleshelf: name and description are translated by the app, nobody owns it. */
  official: boolean;
  /** Viewer membership; null for visitors and non-members. */
  role: ForumRole | null;
  reference: ForumReference | null;
}
export interface ForumChannelDetail extends ForumChannel {
  rules: string;
  moderators: (UserRef & { role: ForumRole })[];
  canModerate: boolean;
  /** Owner or app staff: may change access, password and roles. */
  canManage: boolean;
  /** Closed and the viewer is no member: posts stay hidden. */
  locked: boolean;
  /** Open reports, only for moderators. */
  openReports: number | null;
  /** Open join requests, only for moderators. */
  openRequests: number | null;
  /** The viewer's own active ban in this community. */
  ban: { until: string | null; reason: string } | null;
}
/** An active ban, as moderators see it. */
export interface ForumBan {
  user: UserRef;
  reason: string;
  /** Null = permanent. */
  until: string | null;
  createdAt: string;
  /** Null once the account is gone. */
  by: UserRef | null;
}
export interface ForumMember {
  user: UserRef;
  role: ForumRole;
  joinedAt: string;
}
export interface ForumMemberPage {
  items: ForumMember[];
  page: number;
  hasMore: boolean;
}
/** Moderation log of one community (moderators only). */
export const communityModActions = [
  'created',
  'settings',
  'image',
  'banner',
  'access',
  'role',
  'member_removed',
  'member_banned',
  'member_unbanned',
  'request_accepted',
  'request_declined',
  'post_pin',
  'post_unpin',
  'post_lock',
  'post_unlock',
  'post_remove',
  'post_restore',
  'comment_remove',
  'comment_restore',
  'report_dismissed',
] as const;
export type CommunityModAction = (typeof communityModActions)[number];
export interface ForumModLogEntry {
  id: string;
  action: CommunityModAction;
  /** Null once the account is gone. */
  actor: UserRef | null;
  target: UserRef | null;
  post: { id: string; title: string } | null;
  commentId: string | null;
  /** Changed fields, new role or access mode. */
  detail: string;
  createdAt: string;
}
export interface ForumModLogPage {
  items: ForumModLogEntry[];
  page: number;
  hasMore: boolean;
}
export interface ForumJoinRequest {
  user: UserRef;
  message: string;
  createdAt: string;
}
/** Filter options for the community directory. */
export interface ForumChannelFacets {
  kinds: { kind: CommunityKind; count: number }[];
  /** BOTH counts towards films and books alike. */
  focus: { screen: number; books: number };
  tags: { name: string; count: number }[];
  languages: { language: string; count: number }[];
  access: { open: number; closed: number };
}
export type ForumState = 'VISIBLE' | 'DELETED' | 'REMOVED' | 'HIDDEN';
export interface ForumPost {
  id: string;
  community: {
    slug: string;
    name: string;
    accent: CommunityAccent;
    icon: ChannelIcon;
    image: string | null;
  };
  /** Null when the account is gone, the post was withdrawn/removed or an official list has none. */
  author: UserRef | null;
  title: string;
  /** Plain-text preview of the body (spoilers are never previewed). */
  excerpt: string;
  flair: PostFlair;
  spoiler: boolean;
  score: number;
  commentCount: number;
  myVote: -1 | 0 | 1;
  createdAt: string;
  editedAt: string | null;
  pinned: boolean;
  locked: boolean;
  state: ForumState;
  references: ForumReference[];
  /** Discussion of a published list: its page. */
  listId: string | null;
  /** The list is maintained by everyone, so nobody is named as its author. */
  officialList: boolean;
  /** Bookmarked by the viewer. */
  saved: boolean;
  poll: ForumPoll | null;
  /**
   * Episode requirements the viewer has not met. Non-empty means title, text, preview and poll
   * are left out; `?reveal=1` on the thread shows them on purpose.
   */
  withheld: SpoilerGate[];
}
export interface ForumPoll {
  options: {
    id: string;
    label: string;
    /** Hidden (null) until the viewer voted, the poll closed, or for the author. */
    votes: number | null;
  }[];
  total: number;
  myVote: string | null;
  closesAt: string | null;
  closed: boolean;
}
export interface ForumPostDetail extends ForumPost {
  body: string;
  canEdit: boolean;
  canModerate: boolean;
  canReply: boolean;
}
export interface ForumPostPage {
  items: ForumPost[];
  page: number;
  hasMore: boolean;
}
export interface ForumComment {
  id: string;
  parentId: string | null;
  author: UserRef | null;
  /** Empty unless VISIBLE. */
  body: string;
  state: ForumState;
  depth: number;
  score: number;
  myVote: -1 | 0 | 1;
  createdAt: string;
  editedAt: string | null;
  /** Written by the thread's author. */
  byPoster: boolean;
  canEdit: boolean;
  /** The comment's own episode requirement (not the inherited ones). */
  spoilerMark: { media: { id: string; title: string }; until: EpisodeMark } | null;
  /**
   * Set when the viewer has not reached the episode the comment (or one it answers) presupposes:
   * `body` is empty then until it is revealed with `revealComments`.
   */
  withheld: SpoilerGate | null;
}
export interface ForumCommentPage {
  items: ForumComment[];
  /** The thread is withheld for the viewer; comments follow once it is revealed. */
  withheld?: boolean;
  /** True when the thread has more comments than one response carries. */
  truncated: boolean;
}
export interface ForumReport {
  id: string;
  reason: string;
  createdAt: string;
  reporter: UserRef;
  community: { slug: string; name: string };
  target:
    | { kind: 'post'; postId: string; title: string; excerpt: string; author: UserRef | null }
    | {
        kind: 'comment';
        postId: string;
        commentId: string;
        title: string;
        excerpt: string;
        author: UserRef | null;
      };
}

/* ───────────── Analytical Site Statistics & Public User Rankings ───────────── */

export const rankingCategories = [
  'watchTime',
  'movies',
  'shows',
  'episodes',
  'ratings',
  'reviews',
  'aura',
] as const;
export type RankingCategory = (typeof rankingCategories)[number];
export const rankingQueryInput = z
  .object({
    category: z.enum(rankingCategories).default('watchTime'),
    page: z.coerce.number().int().min(1).max(100).default(1),
  })
  .strict();
export type RankingQuery = z.infer<typeof rankingQueryInput>;

/** Operator of this Taleshelf instance, from server configuration (privacy policy). */
export interface LegalInfo {
  /** False while name, address or contact are missing; the page says so openly. */
  configured: boolean;
  name: string | null;
  address: string[];
  email: string | null;
}

/** Social networks the footer can link to; only those with a configured address appear. */
export const socialNetworks = [
  'discord',
  'github',
  'reddit',
  'bluesky',
  'mastodon',
  'instagram',
  'youtube',
] as const;
export type SocialNetwork = (typeof socialNetworks)[number];
/** Public profiles of this Taleshelf instance (`SOCIAL_<NETWORK>_URL`), HTTPS only. */
export type SocialLinks = Partial<Record<SocialNetwork, string>>;

/** Title rankings from public libraries: most watched, best rated, most favourited, most listed. */
export const titleRankingCategories = ['watched', 'score', 'favorites', 'members'] as const;
export type TitleRankingCategory = (typeof titleRankingCategories)[number];
export const titleRankingQueryInput = z
  .object({
    type: z.enum(['MOVIE', 'TV']).default('MOVIE'),
    category: z.enum(titleRankingCategories).default('watched'),
    page: z.coerce.number().int().min(1).max(100).default(1),
  })
  .strict();
export type TitleRankingQuery = z.infer<typeof titleRankingQueryInput>;
export interface TitleRankingItem {
  rank: number;
  media: MediaCard;
  /** Public library entries with a status. */
  members: number;
  /** Members who completed the title or logged a viewing. */
  watchers: number;
  views: number;
  ratings: number;
  meanScore: number | null;
  weightedScore: number | null;
  favorites: number;
}
export interface TitleRankingPage {
  type: 'MOVIE' | 'TV';
  category: TitleRankingCategory;
  items: TitleRankingItem[];
  page: number;
  totalPages: number;
  totalRanked: number;
  /** Time of the last hourly refresh, null before the first one. */
  updatedAt: string | null;
}

export interface UserRankingItem {
  rank: number;
  user: UserRef;
  watchMinutes: number;
  movieMinutes: number;
  tvMinutes: number;
  moviesCount: number;
  showsCount: number;
  episodesCount: number;
  entriesCount: number;
  ratingsCount: number;
  meanScore: number | null;
  reviewsCount: number;
  /** Aura points from public contributions and resonance (see `auraSources`). */
  auraPoints: number;
  /** Verified profile (badge next to the name). */
  verified: boolean;
}
export interface UserRankingPage {
  category: RankingCategory;
  items: UserRankingItem[];
  page: number;
  totalPages: number;
  totalRanked: number;
  /** Viewer's own standing in this category, or null when signed out. */
  me: {
    eligible: boolean;
    item: UserRankingItem | null;
  } | null;
  updatedAt: string;
  nextUpdateAt: string;
}

export interface SiteStatsDailyPoint {
  day: string;
  users: number;
  totalUsers: number;
  views: number;
  movieViews: number;
  episodeViews: number;
  minutes: number;
  entries: number;
  reviews: number;
  posts: number;
}
export interface SiteStatsMonthlyPoint {
  month: string;
  users: number;
  totalUsers: number;
  views: number;
  minutes: number;
  entries: number;
  reviews: number;
  posts: number;
}
export interface SiteStatsHistoryPoint {
  day: string;
  usersTotal: number;
  entriesTotal: number;
  movieViewsTotal: number;
  episodeViewsTotal: number;
  watchMinutesTotal: number;
  ratingsTotal: number;
  reviewsTotal: number;
  postsTotal: number;
}
/** What members build together, as totals and as additions per day or month. */
export const siteCommunityMetrics = [
  /** Published lists. */
  'lists',
  /** Published viewing routes. */
  'routes',
  /** Watch nights and visits to the cinema that were not cancelled. */
  'parties',
  'circles',
  'communities',
  /** Without the threads that published lists open by themselves. */
  'posts',
  /** In communities and on reviews. */
  'comments',
  /** Films, series and books. */
  'reviews',
] as const;
export type SiteCommunityMetric = (typeof siteCommunityMetrics)[number];
export interface SiteCommunityStats {
  totals: Record<SiteCommunityMetric, number> & {
    officialLists: number;
    routeSteps: number;
    cinemaParties: number;
    circleMembers: number;
    communityMembers: number;
    polls: number;
    reviewComments: number;
    bookReviews: number;
  };
  /** The last 30 days, oldest first. */
  daily: ({ day: string } & Record<SiteCommunityMetric, number>)[];
  /** The last 12 months, oldest first. */
  monthly: ({ month: string } & Record<SiteCommunityMetric, number>)[];
}
export interface SiteStats {
  totals: {
    users: number;
    users30d: number;
    publicUsers: number;
    media: number;
    moviesCatalog: number;
    showsCatalog: number;
    episodesCatalog: number;
    entries: number;
    entries30d: number;
    movieEntries: number;
    tvEntries: number;
    favorites: number;
    movieViews: number;
    episodeViews: number;
    views30d: number;
    watchMinutes: number;
    movieMinutes: number;
    tvMinutes: number;
    watchMinutes30d: number;
    ratings: number;
    meanScore: number | null;
  };
  community: SiteCommunityStats;
  scores: { bucket: number; count: number }[];
  statuses: { status: TrackingStatus; count: number; movies: number; shows: number }[];
  genres: { id: string; name: string; entries: number; meanScore: number | null }[];
  daily: SiteStatsDailyPoint[];
  monthly: SiteStatsMonthlyPoint[];
  history: SiteStatsHistoryPoint[];
  leaders: UserRankingItem[];
  updatedAt: string;
  nextUpdateAt: string;
}
export * from './support.js';
export * from './tmdb.js';
export * from './developer.js';
