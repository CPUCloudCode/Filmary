import { z } from 'zod';
import type { Locale, UserRef, Visibility } from './index.js';
import {
  criteriaFit,
  criteriaValues,
  type CommunityCriterion,
  type ReviewCriterion,
  type SharedEntryExtras,
  type TitleCriteria,
} from './criteria.js';
import { syncFieldDirection, syncInterval } from './sync.js';

export const openLibraryWorkId = z.string().regex(/^OL[1-9][0-9]{0,11}W$/);
export const openLibraryEditionId = z.string().regex(/^OL[1-9][0-9]{0,11}M$/);
export const bookLanguage = z.enum(['de', 'en', 'fr', 'es', 'it']);
export const readingStatus = z.enum([
  'PLANNING',
  'READING',
  'COMPLETED',
  'ON_HOLD',
  'DROPPED',
  'REREADING',
]);
const audience = z.enum(['PRIVATE', 'FOLLOWERS', 'PUBLIC']);
const score = z.number().int().min(1).max(100).nullable();
const pages = z.number().int().min(1).max(100000).nullable();
const text = (max: number) => z.string().trim().max(max);
const date = z.iso.date().nullable();

/** ISBN-10 and ISBN-13 with valid checksums become a single ISBN-13 identity. */
export function canonicalIsbn(value: string): string | null {
  const isbn = value.replace(/[\s-]/g, '').toUpperCase();
  if (/^[0-9]{9}[0-9X]$/.test(isbn)) {
    const sum = [...isbn].reduce(
      (total, c, i) => total + (c === 'X' ? 10 : Number(c)) * (10 - i),
      0,
    );
    if (sum % 11) return null;
    const prefix = '978' + isbn.slice(0, 9);
    const check =
      (10 - ([...prefix].reduce((sum, c, i) => sum + Number(c) * (i % 2 ? 3 : 1), 0) % 10)) % 10;
    return prefix + check;
  }
  if (!/^97[89][0-9]{10}$/.test(isbn)) return null;
  return [...isbn].reduce((sum, c, i) => sum + Number(c) * (i % 2 ? 3 : 1), 0) % 10 === 0
    ? isbn
    : null;
}
export const bookIsbn = z
  .string()
  .max(30)
  .transform((value, ctx) => {
    const isbn = canonicalIsbn(value);
    if (!isbn) {
      ctx.addIssue({ code: 'custom', message: 'Ungültige ISBN.' });
      return z.NEVER;
    }
    return isbn;
  });
/**
 * Cover images are only accepted from known catalog CDNs: no tracking pixels or arbitrary hosts
 * end up in pages, and moderators can trust where a proposed cover comes from.
 */
export const bookCoverHosts = [
  'covers.openlibrary.org',
  'books.google.com',
  'books.googleusercontent.com',
  'assets.hardcover.app',
  'storage.googleapis.com',
  'static01.nyt.com',
] as const;
/** Covers uploaded by the community, served by the API (see BookCoverUpload). */
export const BOOK_COVER_UPLOAD_PATH = '/api/books/covers/';
const uploadedCover =
  /^\/api\/books\/covers\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Upload id of an own cover URL, or null for external covers. */
export function uploadedCoverId(value: string | null | undefined): string | null {
  return value && uploadedCover.test(value) ? value.slice(BOOK_COVER_UPLOAD_PATH.length) : null;
}
/** Every uploaded cover a proposal refers to (work, editions, new editions, translations). */
export function uploadedCoverIds(payload: unknown): string[] {
  const found = JSON.stringify(payload ?? null).match(
    /\/api\/books\/covers\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
  );
  return [...new Set((found ?? []).map((url) => url.slice(BOOK_COVER_UPLOAD_PATH.length)))];
}
/** Limits for uploaded covers; the browser crops to 2:3 and scales to 600×900 beforehand. */
export const BOOK_COVER_UPLOAD = { bytes: 1_500_000, min: 150, max: 3000, perDay: 20 } as const;
export function isBookCoverUrl(value: string): boolean {
  if (uploadedCover.test(value)) return true;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      (bookCoverHosts as readonly string[]).includes(url.hostname)
    );
  } catch {
    return false;
  }
}
export const bookCoverUrl = z.string().trim().max(1000).refine(isBookCoverUrl, {
  message: 'Cover bitte hochladen oder von Open Library, Google Books bzw. Hardcover verlinken.',
});
export const bookSeries = z
  .object({ name: text(200).min(1), position: text(16).nullable() })
  .strict();
/**
 * Characters are community-maintained. `spoiler` hides the whole character (its name is the
 * spoiler); parts of a description can be hidden inline with ||spoiler||.
 */
/**
 * Role of a character in the story (like AniList). Hardcover only knows "only mentioned"; the
 * community sets the rest. The order is also the display order.
 */
export const characterRoles = [
  'PROTAGONIST',
  'FEMALE_LEAD',
  'MALE_LEAD',
  'MAIN',
  'ANTAGONIST',
  'SUPPORTING',
  'MINOR',
  'MENTIONED',
] as const;
export const characterRole = z.enum(characterRoles);
export type CharacterRole = z.infer<typeof characterRole>;
/** Main roles are listed first on the book page. */
export const mainCharacterRoles: readonly CharacterRole[] = [
  'PROTAGONIST',
  'FEMALE_LEAD',
  'MALE_LEAD',
  'MAIN',
  'ANTAGONIST',
];
export const bookCharacter = z
  .object({
    name: text(120).min(1),
    description: text(2000),
    spoiler: z.boolean(),
    role: characterRole.nullable().optional(),
    /** Picture (fan art, portrait) uploaded by the community; public once published. */
    image: bookCoverUrl.nullable().optional(),
  })
  .strict();
/** A character in another language, keyed by the original name. */
export const bookCharacterTranslation = z
  .object({
    name: text(120).min(1),
    translatedName: text(120).nullable().default(null),
    description: text(2000).default(''),
  })
  .strict();
/**
 * Community translations of every work text per UI language, for sources that only know one
 * language (Hardcover is mostly English). An edition in the reader's language still comes first.
 * Empty values fall back to the original. Fields after `description` were added in 0.17.
 */
export const bookTranslation = z
  .object({
    title: text(500).nullable(),
    description: text(20000),
    subtitle: text(500).nullable().default(null),
    series: text(200).nullable().default(null),
    subjects: z.array(text(100).min(1)).max(40).default([]),
    contentWarnings: z.array(text(100).min(1)).max(30).default([]),
    awards: z.array(text(200).min(1)).max(30).default([]),
    characters: z.array(bookCharacterTranslation).max(80).default([]),
  })
  .strict();
export type BookTranslation = z.infer<typeof bookTranslation>;
export type BookCharacterTranslation = z.infer<typeof bookCharacterTranslation>;
export type BookSeriesCharacters = {
  bookId: string;
  title: string;
  characters: BookCharacter[];
  translations: BookTranslations;
};
/** Whether a translation contains anything (empty ones are dropped before saving). */
export function hasTranslation(value: BookTranslation | undefined): boolean {
  return !!(
    value &&
    (value.title ||
      value.subtitle ||
      value.series ||
      value.description.trim() ||
      value.subjects.length ||
      value.contentWarnings.length ||
      value.awards.length ||
      value.characters.some((item) => item.translatedName || item.description.trim()))
  );
}
export const bookTranslations = z.partialRecord(bookLanguage, bookTranslation);
export type BookTranslations = z.infer<typeof bookTranslations>;
export type BookSeries = z.infer<typeof bookSeries>;
export type BookCharacter = z.infer<typeof bookCharacter>;
/** Normalized author name; links works to author pages (same rule as the SQL backfill). */
export function authorKey(name: string) {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}
const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine((value) => /^https:\/\/[^\s]+$/.test(value), {
    message: 'Bitte eine https-Adresse angeben.',
  });
/** Author fields the community maintains (the name comes from the works and stays fixed). */
export const bookAuthorFields = z
  .object({
    bio: text(10000),
    photoUrl: bookCoverUrl.nullable(),
    bornYear: z.number().int().min(-3000).max(3000).nullable(),
    diedYear: z.number().int().min(-3000).max(3000).nullable(),
    location: text(200).nullable(),
    website: httpsUrl.nullable(),
    /** Biography per UI language. */
    translations: z.partialRecord(bookLanguage, z.object({ bio: text(10000) }).strict()),
  })
  .strict();
export type BookAuthorFields = z.infer<typeof bookAuthorFields>;
export interface BookAuthorRef {
  id: string;
  name: string;
}
export interface BookAuthorDetail extends BookAuthorFields {
  id: string;
  name: string;
  revision: number;
  /** Where each value comes from: Hardcover or an approved community change. */
  fieldSources: Partial<Record<keyof BookAuthorFields, 'hardcover' | 'local'>>;
  lockedFields: string[];
  hardcoverUrl: string | null;
  works: BookCard[];
  lastChangedAt: string | null;
  fetchedAt: string | null;
}
/** Intended readership (from DNB "Lesealter" or the community). */
export const bookAudience = z.enum(['CHILDREN', 'MIDDLE_GRADE', 'YOUNG_ADULT', 'ADULT']);
export const bookWorkFields = z
  .object({
    title: text(500).min(1),
    subtitle: text(500).nullable(),
    description: text(20000),
    authors: z.array(text(200).min(1)).max(20),
    subjects: z.array(text(100).min(1)).max(40),
    firstPublishedYear: z.number().int().min(1).max(3000).nullable(),
    series: bookSeries.nullable(),
    characters: z.array(bookCharacter).max(80),
    translations: bookTranslations,
    originalTitle: text(500).nullable(),
    originalLanguage: z
      .string()
      .regex(/^[a-z]{3}$/)
      .nullable(),
    audience: bookAudience.nullable(),
    contentWarnings: z.array(text(100).min(1)).max(30),
    awards: z.array(text(200).min(1)).max(30),
    coverId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
    coverUrl: bookCoverUrl.nullable(),
  })
  .strict();
export const bookEditionFields = z
  .object({
    title: text(500).min(1),
    subtitle: text(500).nullable(),
    description: text(20000),
    language: z
      .string()
      .regex(/^[a-z]{3}$/)
      .nullable(),
    publishers: z.array(text(200).min(1)).max(10),
    publishDate: text(80).nullable(),
    pageCount: pages,
    format: text(100).nullable(),
    coverId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
    coverUrl: bookCoverUrl.nullable(),
  })
  .strict();
/** Fields added in 0.14; older proposals and API clients may leave them out. */
const newWorkKeys = {
  subtitle: true,
  series: true,
  characters: true,
  translations: true,
  originalTitle: true,
  originalLanguage: true,
  audience: true,
  contentWarnings: true,
  awards: true,
  coverUrl: true,
} as const;
const newEditionKeys = { subtitle: true, description: true, coverUrl: true } as const;
export const bookWorkInput = bookWorkFields.partial(newWorkKeys);
export const bookEditionInput = bookEditionFields.partial(newEditionKeys);
export const emptyWorkFields = {
  subtitle: null,
  translations: {},
  originalTitle: null,
  originalLanguage: null,
  audience: null,
  contentWarnings: [],
  awards: [],
  series: null,
  characters: [],
  coverUrl: null,
} satisfies Partial<z.infer<typeof bookWorkFields>>;
export const emptyEditionFields = {
  subtitle: null,
  description: '',
  coverUrl: null,
} satisfies Partial<z.infer<typeof bookEditionFields>>;
export type BookWorkFields = z.infer<typeof bookWorkFields>;
export type BookEditionFields = z.infer<typeof bookEditionFields>;
const workPatch = bookWorkFields.partial().refine((value) => Object.keys(value).length > 0);
const editionPatch = bookEditionFields.partial().refine((value) => Object.keys(value).length > 0);
/** Books one film or series can be based on (e.g. one per season). */
export const MEDIA_SOURCE_LIMIT = 12;
export const bookMergePair = z.object({ sourceId: z.uuid(), targetId: z.uuid() }).strict();
export const bookMergeInput = bookMergePair
  .extend({
    reason: text(1000).min(5),
    sourceRevision: z.number().int().positive(),
    targetRevision: z.number().int().positive(),
  })
  .strict();
export interface BookMergePreview {
  source: { id: string; title: string; revision: number };
  target: { id: string; title: string; revision: number };
  conflicts: string[];
  /** Editorial fields of the duplicate that the target's values replace. */
  replaced: string[];
  editions: number;
  readings: number;
  reviews: number;
  lists: number;
}
/** A pair of works that look like the same book; see the hourly duplicate scan. */
export interface BookDuplicateCandidate {
  /** The duplicate that would go; the target keeps its address and data. */
  source: { id: string; title: string; authors: string[]; year: number | null };
  target: { id: string; title: string; authors: string[]; year: number | null };
  /** Same title (with subtitle) and authors; looser pairs only match up to a colon. */
  exact: boolean;
  /** Why the pair was not merged automatically (empty: merged at the next scan). */
  conflicts: string[];
}
export const otherSourceKinds = ['COMIC', 'GAME', 'PLAY', 'ARTICLE', 'PODCAST', 'OTHER'] as const;
export const otherMediaSources = z
  .array(
    z
      .object({
        kind: z.enum(otherSourceKinds),
        title: text(200).min(1),
        citation: text(500).min(5),
      })
      .strict(),
  )
  .max(MEDIA_SOURCE_LIMIT)
  .refine(
    (items) =>
      new Set(items.map((item) => item.kind + ':' + item.title.toLowerCase())).size ===
      items.length,
    'Jede Vorlage nur einmal.',
  );
export type OtherMediaSource = z.infer<typeof otherMediaSources>[number];
export const mediaWarningsInput = z
  .array(
    z
      .object({
        topic: text(160).min(1),
        source: text(500).min(5),
      })
      .strict(),
  )
  .max(12);
export type MediaWarning = z.infer<typeof mediaWarningsInput>[number];
export const bookContributionInput = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('CREATE'),
      fields: bookWorkInput,
      edition: z
        .object({ fields: bookEditionInput, isbns: z.array(bookIsbn).max(10).default([]) })
        .strict()
        .optional(),
      reason: text(2000).min(5),
    })
    .strict(),
  z
    .object({
      kind: z.literal('EDIT_WORK'),
      bookId: z.uuid(),
      baseRevision: z.number().int().positive(),
      fields: workPatch,
      reason: text(2000).min(5),
    })
    .strict(),
  z
    .object({
      kind: z.literal('EDIT_EDITION'),
      bookId: z.uuid(),
      editionId: z.uuid(),
      baseRevision: z.number().int().positive(),
      fields: editionPatch,
      reason: text(2000).min(5),
    })
    .strict(),
  z
    .object({
      kind: z.literal('ADD_EDITION'),
      bookId: z.uuid(),
      baseRevision: z.number().int().positive(),
      fields: bookEditionInput,
      isbns: z.array(bookIsbn).max(10).default([]),
      reason: text(2000).min(5),
    })
    .strict(),
  /**
   * One change set for a whole book (the edit page): work fields, edition fields and new editions,
   * reviewed together like a pull request. Drafts may be empty and have no reason yet; both are
   * checked when the change set is submitted.
   */
  z
    .object({
      kind: z.literal('EDIT_BOOK'),
      bookId: z.uuid(),
      baseRevision: z.number().int().positive(),
      work: bookWorkFields.partial().default({}),
      editions: z
        .array(
          z
            .object({
              editionId: z.uuid(),
              baseRevision: z.number().int().positive(),
              fields: bookEditionFields.partial(),
            })
            .strict(),
        )
        .max(40)
        .default([]),
      newEditions: z
        .array(
          z
            .object({ fields: bookEditionInput, isbns: z.array(bookIsbn).max(10).default([]) })
            .strict(),
        )
        .max(10)
        .default([]),
      /** Work fields the author asks to take precedence over the sources (source is wrong). */
      override: z.array(z.string().max(40)).max(20).default([]),
      reason: text(2000).default(''),
    })
    .strict(),
  /** Changes to an author page (biography, picture, years, translations). */
  z
    .object({
      kind: z.literal('EDIT_AUTHOR'),
      authorId: z.uuid(),
      fields: bookAuthorFields.partial(),
      override: z.array(z.string().max(40)).max(10).default([]),
      reason: text(2000).min(5),
    })
    .strict(),
  /**
   * Moderation only: brings back the state before a published change (one version back),
   * reviewed like every proposal.
   */
  z
    .object({
      kind: z.literal('RESTORE'),
      contributionId: z.uuid(),
      bookId: z.uuid().nullable(),
      authorId: z.uuid().nullable(),
      /** Film or series of a restored "based on" change. */
      mediaId: z.uuid().nullable().default(null),
      reason: text(2000).min(5),
    })
    .strict(),
  /**
   * "Based on" of a film or series: the complete new list of catalog books it adapts, in order
   * (empty removes the link). Reviewed like book changes.
   */
  z
    .object({
      kind: z.literal('MEDIA_SOURCE'),
      mediaId: z.uuid(),
      books: z
        .array(z.uuid())
        .max(MEDIA_SOURCE_LIMIT)
        .refine((ids) => new Set(ids).size === ids.length, 'Jedes Buch nur einmal.'),
      other: otherMediaSources.optional(),
      reason: text(2000).min(5),
    })
    .strict(),
]);
/** Book a proposal is about, if any (author edits, "based on" changes and new books have none). */
export function proposalBookId(input: BookContributionInput): string | null {
  if (input.kind === 'CREATE' || input.kind === 'EDIT_AUTHOR' || input.kind === 'MEDIA_SOURCE')
    return null;
  return input.bookId;
}
/** Whether an EDIT_BOOK change set changes anything at all. */
export function changeSetSize(input: BookContributionInput) {
  if (input.kind === 'EDIT_AUTHOR') return Math.max(1, Object.keys(input.fields).length);
  if (input.kind !== 'EDIT_BOOK') return 1;
  return (
    Object.keys(input.work).length +
    input.editions.reduce((sum, item) => sum + Object.keys(item.fields).length, 0) +
    input.newEditions.length
  );
}
/** Reviews of a submitted change set (pull-request style). */
export const canRequestBookProposalChanges = (kind: string) =>
  kind !== 'EDIT_AUTHOR' && kind !== 'RESTORE' && kind !== 'MEDIA_SOURCE';

export const bookProposalVoteInput = z
  .object({
    verdict: z.enum(['APPROVE', 'REQUEST_CHANGES', 'REJECT']),
    comment: text(2000).default(''),
    revision: z.number().int().positive().optional(),
  })
  .strict()
  .refine((value) => value.comment.length >= 5, {
    path: ['comment'],
    message: 'Bitte kurz begründen (mindestens 5 Zeichen).',
  });
/** Publishing and restoring are decisions too: always with a reason, visible in the history. */
export const bookPublishInput = z
  .object({ reason: text(2000).min(5), revision: z.number().int().positive().optional() })
  .strict();
export const bookRestoreInput = z.object({ reason: text(2000).min(5) }).strict();
/** One published change in the public history of a book or author page. */
export interface BookHistoryItem {
  id: string;
  kind: string;
  author: UserRef | null;
  reason: string;
  /** Changed fields (work or author) and edition counts, for a short summary. */
  fields: string[];
  editions: number;
  newEditions: number;
  publishedAt: string;
  publishReason: string | null;
  reviews: { role: 'ADMIN' | 'MODERATOR'; verdict: string; comment: string; createdAt: string }[];
  revertedAt: string | null;
  /** The latest change can be restored once (moderation, reviewed like a proposal). */
  restorable: boolean;
  /** Open restore proposal for this change, if any. */
  restoreId: string | null;
  /** For restores: the change that was undone. */
  restores: string | null;
}
export interface BookHistory {
  lastChangedAt: string | null;
  items: BookHistoryItem[];
}
/** Approvals needed before a mod or admin may publish: two moderators or one admin. */
export const BOOK_PROPOSAL_RULE = { moderators: 2, admins: 1 } as const;
export type BookContributionInput = z.infer<typeof bookContributionInput>;
/**
 * Moderators may correct a proposal before approving it. The corrected payload must keep the kind
 * and target of the original; the original stays stored for transparency.
 */
export const bookDecisionInput = z
  .object({
    action: z.enum(['APPROVE', 'REJECT']),
    reason: text(2000).min(5),
    payload: bookContributionInput.optional(),
    /**
     * Source data normally wins and approved values only fill gaps. With override the approved
     * values win over the sources too (for sources that are demonstrably wrong).
     */
    override: z.boolean().default(false),
  })
  .strict();
export const bookDraftInput = z
  .object({
    /** null creates a new draft; otherwise the draft revision returned by the API. */
    revision: z.number().int().positive().nullable(),
    payload: bookContributionInput,
  })
  .strict();
export const bookProviders = ['openlibrary', 'dnb', 'hardcover', 'googlebooks'] as const;
export type BookProvider = (typeof bookProviders)[number];
const externalId = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_.:-]+$/);
export const bookSourceRef = z.object({ provider: z.enum(bookProviders), externalId }).strict();
export type BookSourceRef = z.infer<typeof bookSourceRef>;
/**
 * Import seeds: the legacy Open Library pair, an ISBN (asks every source), or the source
 * references of a merged external search hit.
 */
export const bookImportInput = z.union([
  z.object({ workId: openLibraryWorkId, editionId: openLibraryEditionId.optional() }).strict(),
  z.object({ isbn: bookIsbn }).strict(),
  z.object({ refs: z.array(bookSourceRef).min(1).max(4), isbn: bookIsbn.optional() }).strict(),
]);
export const bookSearchInput = z
  .object({
    q: text(120).min(2),
    /** "openlibrary" is kept as an alias of "external" for older links and clients. */
    source: z
      .enum(['local', 'external', 'openlibrary'])
      .default('local')
      .transform((value) => (value === 'openlibrary' ? 'external' : value)),
    language: bookLanguage.default('de'),
    page: z.coerce.number().int().min(1).max(50).default(1),
  })
  .strict();
export const bookPageInput = z
  .object({ page: z.coerce.number().int().min(1).max(500).default(1) })
  .strict();
export const bookContributionQuery = bookPageInput.extend({
  status: z
    .enum(['DRAFT', 'PENDING', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED', 'WITHDRAWN'])
    .optional(),
});
export const bookLibrarySort = z.enum([
  'updated',
  'title',
  'rating',
  'progress',
  'started',
  'completed',
  'added',
  'favorite',
]);
/** Own order of favourite books; earlier ids come first. */
export const bookFavoriteOrder = z
  .object({ workIds: z.array(z.uuid()).min(1).max(500) })
  .strict()
  .refine((value) => new Set(value.workIds).size === value.workIds.length, 'Doppelte Bücher.');
/** Shelf filters, mirroring the film library: status, search, favourites, sort, max pages. */
export const bookLibraryQuery = bookPageInput.extend({
  status: readingStatus.optional(),
  q: text(120).optional(),
  favorite: z.enum(['1']).optional(),
  sort: bookLibrarySort.default('updated'),
  maxPages: z.coerce.number().int().min(1).max(100000).optional(),
  pageSize: z.coerce.number().int().min(10).max(100).default(20),
});
export interface BookLibraryFacets {
  total: number;
  favorites: number;
  statuses: { status: z.infer<typeof readingStatus>; count: number }[];
}
export const bookListInput = z
  .object({
    name: text(120).min(1),
    description: text(2000).default(''),
    visibility: audience.default('PRIVATE'),
    ranked: z.boolean().default(false),
  })
  .strict();
export const bookListItemInput = z
  .object({
    note: text(500).default(''),
    position: z.number().int().min(0).max(100000).optional(),
  })
  .strict();
export interface BookListSummary {
  id: string;
  name: string;
  description: string;
  visibility: Visibility;
  ranked: boolean;
  count: number;
  covers: string[];
  updatedAt: string;
  hardcoverLinked: boolean;
}
export interface BookListDetail extends BookListSummary {
  owner: UserRef;
  isOwner: boolean;
  items: {
    book: BookCard;
    note: string;
    position: number;
    addedAt: string;
    /** The owner's own reading state, as far as the viewer may see it. */
    status: z.infer<typeof readingStatus> | null;
    rating: number | null;
  }[];
}
export const bookGoalMetric = z.enum(['BOOKS', 'PAGES']);
export const bookGoalInput = z
  .object({
    title: text(120).min(1),
    metric: bookGoalMetric,
    target: z.number().int().min(1).max(1000000),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    visibility: audience.default('PRIVATE'),
  })
  .strict()
  .refine((value) => value.endDate >= value.startDate, {
    path: ['endDate'],
    message: 'Das Ende liegt vor dem Beginn.',
  });
export interface BookGoalItem {
  id: string;
  title: string;
  metric: z.infer<typeof bookGoalMetric>;
  target: number;
  startDate: string;
  endDate: string;
  visibility: Visibility;
  /** Finished books (or their pages) with an end date inside the period. */
  progress: number;
  percent: number;
  /** What a steady pace would have reached by today (null outside the period). */
  expected: number | null;
  state: 'UPCOMING' | 'ACTIVE' | 'COMPLETED' | 'FAILED';
  hardcoverLinked: boolean;
}
export type HardcoverBadge = 'TEAM' | 'LIBRARIAN' | 'SUPPORTER' | 'READER';
export const hardcoverSettingsInput = z
  .object({
    mode: z.enum(['OFF', 'IMPORT', 'EXPORT', 'TWO_WAY']),
    schedule: z.enum(['MANUAL', 'AUTO']),
    intervalHours: syncInterval.default(6),
    syncLibrary: z.boolean().default(true),
    syncRatings: z.boolean().default(true),
    syncReviews: z.boolean(),
    libraryDirection: syncFieldDirection.default('INHERIT'),
    ratingsDirection: syncFieldDirection.default('INHERIT'),
    reviewsDirection: syncFieldDirection.default('INHERIT'),
    conflictPolicy: z.enum(['SKIP', 'TALESHELF', 'HARDCOVER']).default('SKIP'),
    syncRemovals: z.boolean().default(false),
    syncLists: z.boolean(),
    syncGoals: z.boolean(),
    syncFollows: z.boolean(),
    listsDirection: syncFieldDirection.default('INHERIT'),
    goalsDirection: syncFieldDirection.default('INHERIT'),
    followsDirection: syncFieldDirection.default('INHERIT'),
    showBadge: z.boolean(),
  })
  .strict();
export type HardcoverSettings = z.infer<typeof hardcoverSettingsInput>;
export interface HardcoverSyncSummary {
  imported: number;
  updated: number;
  pushed: number;
  reviews: number;
  lists: number;
  goals: number;
  follows: number;
  skipped: number;
  conflicts?: number;
  /** More remain; the next run continues (keeps each run within the rate limits). */
  partial: boolean;
}
export interface HardcoverConnectionInfo {
  /** The operator configured the OAuth client (HARDCOVER_OAUTH_CLIENT_ID/SECRET). */
  available: boolean;
  connected: boolean;
  username: string | null;
  avatarUrl: string | null;
  roles: string[];
  badge: HardcoverBadge | null;
  settings: HardcoverSettings | null;
  lastSyncAt: string | null;
  lastSyncStatus: 'OK' | 'PARTIAL' | 'FAILED' | null;
  lastSyncSummary: HardcoverSyncSummary | null;
  lastError: string | null;
  nextSyncAt: string | null;
  syncing: boolean;
}
/**
 * Roles every Hardcover account has: "appender" may only fill empty catalog fields (Hardcover's
 * scope list: write:catalog:append needs no librarian role). They do not make a librarian.
 */
export const HARDCOVER_BASIC_ROLES = ['', 'appender'];
/**
 * Badge tier of a connected account, highest first: Hardcover staff, librarians (any role beyond
 * the basic ones), supporters (paid "pro" membership), everyone else a reader.
 */
export function hardcoverBadge(roles: string[], supporter = false): HardcoverBadge {
  if (roles.includes('hardcover_admin')) return 'TEAM';
  if (roles.some((role) => !HARDCOVER_BASIC_ROLES.includes(role))) return 'LIBRARIAN';
  return supporter ? 'SUPPORTER' : 'READER';
}
export const bookEntryInput = z
  .object({
    /** null creates the first entry; updates require the revision returned by the API. */
    revision: z.number().int().positive().nullable(),
    editionId: z.uuid().nullable().default(null),
    /** null keeps the book only as a favourite, off the shelf (needs `favorite`). */
    status: readingStatus.nullable().default('PLANNING'),
    rating: score.default(null),
    pagesRead: z.number().int().min(0).max(100000).default(0),
    totalPages: pages.default(null),
    rereadCount: z.number().int().min(0).max(10000).default(0),
    favorite: z.boolean().default(false),
    notes: text(10000).default(''),
    // New reading entries are public by default; profile and library area settings still cap it.
    visibility: audience.default('PUBLIC'),
    startedAt: date.default(null),
    completedAt: date.default(null),
    /** Own ratings by criteria; left out keeps the stored ones, {} removes them. */
    criteria: criteriaValues.optional(),
    /** Who sees the own criteria and notes; null follows the account default, missing keeps it. */
    criteriaVisibility: audience.nullable().optional(),
    notesVisibility: audience.nullable().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.criteria && !criteriaFit('BOOK', value.criteria, 'any'))
      ctx.addIssue({
        code: 'custom',
        path: ['criteria'],
        message: 'Diese Kriterien passen nicht zu Büchern.',
      });
    if (value.totalPages !== null && value.pagesRead > value.totalPages)
      ctx.addIssue({
        code: 'custom',
        path: ['pagesRead'],
        message: 'Fortschritt überschreitet die Seitenzahl.',
      });
    if (value.startedAt && value.completedAt && value.startedAt > value.completedAt)
      ctx.addIssue({
        code: 'custom',
        path: ['completedAt'],
        message: 'Enddatum liegt vor dem Startdatum.',
      });
    if (value.completedAt && value.status !== 'COMPLETED')
      ctx.addIssue({
        code: 'custom',
        path: ['completedAt'],
        message: 'Enddatum benötigt den Status Abgeschlossen.',
      });
    if (value.status === null && !value.favorite)
      ctx.addIssue({
        code: 'custom',
        path: ['status'],
        message: 'Ein Eintrag ohne Status muss ein Favorit sein.',
      });
  });
export type BookEntryInput = z.infer<typeof bookEntryInput>;
/**
 * One status for several books at once (series, quick actions on covers). New entries start
 * with the default edition for `language`; existing ones keep everything but the status.
 */
export const bookBulkInput = z
  .object({
    bookIds: z.array(z.uuid()).min(1).max(100),
    status: readingStatus,
    /** The reader's today: start date for reading, end date for finished books if `dated`. */
    date: z.iso.date(),
    /** Finished books get `date` as end date; otherwise the date stays unknown (no goals). */
    dated: z.boolean().default(false),
    language: bookLanguage.default('de'),
  })
  .strict()
  .refine((value) => new Set(value.bookIds).size === value.bookIds.length, 'Doppelte Bücher.');
export type BookBulkInput = z.infer<typeof bookBulkInput>;
export interface BookBulkResult {
  created: number;
  updated: number;
  /** Already in this status (or unknown books). */
  unchanged: number;
}
/** Bulk editing of the own shelf; books without an own entry are skipped, never added. */
export const BOOK_SHELF_BULK_MAX = 200;
export const bookShelfBulkInput = z
  .object({
    bookIds: z
      .array(z.uuid())
      .min(1)
      .max(BOOK_SHELF_BULK_MAX)
      .refine((list) => new Set(list).size === list.length, 'Doppelte Bücher.'),
    action: z.discriminatedUnion('kind', [
      /** `date` is the reader's today: the start date when reading begins. */
      z.object({ kind: z.literal('status'), status: readingStatus, date: z.iso.date() }).strict(),
      z.object({ kind: z.literal('visibility'), visibility: audience }).strict(),
      z.object({ kind: z.literal('list'), listId: z.uuid() }).strict(),
      z.object({ kind: z.literal('remove') }).strict(),
    ]),
  })
  .strict();
export type BookShelfBulkInput = z.infer<typeof bookShelfBulkInput>;
export type BookShelfBulkAction = BookShelfBulkInput['action'];
export interface BookShelfBulkResult {
  updated: number;
  /** Selected books left as they are: already so, no own entry, list full. */
  skipped: number;
}
export const bookFavoriteInput = z.object({ favorite: z.boolean() }).strict();
/** The own entries in brief, for status marks and quick actions on covers. */
export interface BookIndexItem {
  bookId: string;
  status: z.infer<typeof readingStatus> | null;
  favorite: boolean;
  revision: number;
}

/** Edition languages (MARC codes, as the sources deliver them) for each UI language. */
export const editionLanguageCodes: Record<Locale, string[]> = {
  de: ['ger', 'deu'],
  en: ['eng'],
  fr: ['fre', 'fra'],
  es: ['spa'],
  it: ['ita'],
};
/** Originals readers usually meet in English translation (light novels, manga, web novels). */
const translatedViaEnglish = ['jpn', 'kor', 'chi', 'zho'];
/** Printed formats first, then e-books; audiobooks have no pages to track. */
function formatRank(format: string | null) {
  const value = (format ?? '').toLowerCase();
  if (/audio|hörbuch|mp3|cd\b/.test(value)) return 3;
  if (/e-?book|kindle|digital|epub/.test(value)) return 1;
  return value ? 0 : 2;
}
type EditionChoice = Pick<BookEditionFields, 'language' | 'pageCount' | 'format'> & {
  id: string;
};
/**
 * The edition a new entry starts with: one in the reader's language if there is one, otherwise
 * the original – for works translated from Japanese, Korean or Chinese the English edition, like
 * readers of light novels know them – then Hardcover's default edition. Within a language an
 * edition with a page count wins, printed before e-book before audio; ties keep the list order
 * (most-read first).
 */
export function preferredEdition<T extends EditionChoice>(
  editions: readonly T[],
  options: { locale: Locale; referenceId?: string | null; originalLanguage?: string | null },
): T | null {
  if (!editions.length) return null;
  const reference = editions.find((item) => item.id === options.referenceId) ?? null;
  const best = (items: readonly T[]) =>
    [...items].sort(
      (a, b) =>
        Number(!a.pageCount) - Number(!b.pageCount) ||
        formatRank(a.format) - formatRank(b.format) ||
        Number(b.id === reference?.id) - Number(a.id === reference?.id),
    )[0] ?? null;
  const inLanguage = (codes: string[]) =>
    editions.filter((item) => !!item.language && codes.includes(item.language));
  const own = inLanguage(editionLanguageCodes[options.locale]);
  if (own.length) return best(own);
  // The original's language: from the work, else Hardcover's default edition, else the
  // most-read edition (the list comes most-read first).
  const original =
    options.originalLanguage ??
    reference?.language ??
    editions.find((item) => item.language)?.language ??
    null;
  if (original && translatedViaEnglish.includes(original)) {
    const english = inLanguage(['eng']);
    if (english.length) return best(english);
  }
  const originals = original ? inLanguage([original]) : [];
  if (originals.length) return best(originals);
  return reference ?? best(editions);
}
export const bookReviewSyncMode = z.enum(['INHERIT', 'OFF', 'EXPORT']);
export const bookReviewInput = z
  .object({
    revision: z.number().int().positive().nullable(),
    title: text(120).min(1),
    body: text(12000).min(1),
    spoiler: z.boolean().default(false),
    published: z.boolean().default(false),
    visibility: audience.default('PRIVATE'),
    /** Show the own current criteria of the book with the review. */
    showCriteria: z.boolean().default(false),
    hardcoverSync: bookReviewSyncMode.optional(),
    hardcoverReplaceVersion: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .nullable()
      .optional(),
  })
  .strict()
  .refine((value) => !value.published || value.body.length >= 80, {
    path: ['body'],
    message: 'Mindestens 80 Zeichen zum Veröffentlichen.',
  });
export const bookReportInput = z.object({ reason: text(1000).min(5) }).strict();
export const bookRevisionInput = z
  .object({ revision: z.coerce.number().int().positive() })
  .strict();
export const bookReviewModerationInput = z
  .object({ action: z.enum(['HIDE', 'DISMISS']), reason: text(2000).min(5) })
  .strict();

export type BookFieldSource = BookProvider | 'local';
export interface BookCard extends BookWorkFields {
  id: string;
  openLibraryId: string | null;
  /** LOCAL = created by the community without any external source. */
  source: 'OPEN_LIBRARY' | 'EXTERNAL' | 'LOCAL';
  revision: number;
  /** Effective cover to display (local or provider URL, else the Open Library cover ID). */
  coverUrl: string | null;
}
export interface BookEdition extends BookEditionFields {
  id: string;
  bookId: string;
  openLibraryId: string | null;
  isbns: string[];
  revision: number;
  coverUrl: string | null;
  /** Which source supplied each shown value; "local" = approved community correction. */
  fieldSources: Partial<Record<keyof BookEditionFields, BookFieldSource>>;
}
export interface BookSourceInfo {
  provider: BookProvider;
  externalId: string;
  url: string | null;
  editionId: string | null;
  fetchedAt: string;
  /** Licence-bound sources must be refreshed or are dropped after this point; null = kept. */
  expiresAt: string | null;
}
export interface BookProviderInfo {
  id: BookProvider | 'nyt';
  name: string;
  enabled: boolean;
  /** Missing configuration is shown openly instead of silently hiding a source. */
  missing: string | null;
  url: string;
  licence: string;
  /** persist = stored in the Taleshelf catalog; expiring = cached for a limited time only. */
  storage: 'persist' | 'expiring' | 'transient';
  uses: string[];
}
/** Series of a book as Hardcover links it ("#4 of 7 in Bodyguard"), for the series page. */
export interface BookSeriesRef {
  /** Hardcover series id with prefix, e.g. "s32787". */
  id: string;
  name: string;
  position: string | null;
  total: number | null;
}
export interface BookSeriesBook {
  position: string | null;
  /** Whole-number positions are the series' main volumes; others are extras or split editions. */
  primary: boolean;
  item: BookSearchItem;
}
export interface BookSeriesSummary {
  id: string;
  name: string;
  booksCount: number | null;
  primaryCount: number | null;
  completed: boolean | null;
  covers: { title: string; coverUrl: string | null; position: string | null }[];
}
export interface BookSeriesDetail extends BookSeriesSummary {
  url: string | null;
  description: string;
  /** Author page in Taleshelf, when the author is known here. */
  author: BookAuthorRef | null;
  authorName: string | null;
  books: BookSeriesBook[];
  cache: 'fresh' | 'stale';
}
/** An author's books and series at Hardcover (only when Hardcover knows the author). */
export interface BookAuthorCatalog {
  available: boolean;
  books: BookSearchItem[];
  series: BookSeriesSummary[];
}
export interface BookDetail extends BookCard {
  /** Series link from Hardcover, if the book is part of one there. */
  seriesRef: BookSeriesRef | null;
  /** Author pages of the work's authors, in the order of `authors`. */
  authorRefs: BookAuthorRef[];
  /** Last published community change (see the history). */
  lastChangedAt: string | null;
  editions: BookEdition[];
  nextEditionPage: number | null;
  /** Hardcover's default (physical) edition of the work, if Taleshelf stores it. */
  referenceEditionId: string | null;
  metadataUpdatedAt: string | null;
  provenance: {
    providerUrl: string | null;
    locallyEditedFields: string[];
    /** Community values that take precedence over the sources (moderator decision). */
    lockedFields: string[];
    fieldSources: Partial<Record<keyof BookWorkFields, BookFieldSource>>;
    sources: BookSourceInfo[];
    /**
     * Aggregate figures of a source (Hardcover allows them when credited as Hardcover data).
     * Hardcover ratings use a 0–5 scale.
     */
    externalStats: BookExternalStats[];
    /** Signed-in readers may ask for a source sync once this time has passed. */
    refreshAvailableAt: string | null;
  };
}
export interface BookExternalStats {
  provider: BookProvider;
  rating: number | null;
  ratingsCount: number | null;
  readers: number | null;
  url: string | null;
}
/** Taleshelf's own figures; like films, shown only from five people on (privacy). */
export interface BookCommunityStats {
  threshold: number;
  available: boolean;
  readers: number;
  favorites: number;
  reviews: number;
  scored: number;
  meanScore: number | null;
  weightedScore: number | null;
  statuses: { status: z.infer<typeof readingStatus>; count: number }[];
  scores: { bucket: number; count: number }[];
  /** Means of built-in criteria from people who share them; each from `threshold` values on. */
  criteria: CommunityCriterion[];
}
/** A friend's entry, only when their profile, library section and entry allow it. */
export interface BookFriendEntry {
  user: UserRef;
  /** null: the friend only marked the book as a favourite. */
  status: z.infer<typeof readingStatus> | null;
  rating: number | null;
  progressPercent: number | null;
  favorite: boolean;
  reviewId: string | null;
  /** Criteria and notes the friend shares (as far as visible to the viewer). */
  shared?: SharedEntryExtras;
}
export interface BookRelatedItem {
  id: string;
  title: string;
  authors: string[];
  firstPublishedYear: number | null;
  coverUrl: string | null;
  seriesPosition: string | null;
}
/** Books from the Taleshelf catalog in the same series or by the same first author. */
export interface BookRelated {
  series: BookRelatedItem[];
  author: BookRelatedItem[];
}
export type BookProviderState = 'ok' | 'stale' | 'unavailable' | 'disabled' | 'skipped';
export interface BookSearchItem {
  bookId: string | null;
  openLibraryId: string | null;
  title: string;
  subtitle: string | null;
  authors: string[];
  firstPublishedYear: number | null;
  coverUrl: string | null;
  series: BookSeries | null;
  /** Sources that know this hit; external hits are merged across sources by ISBN and title. */
  sources: BookProvider[];
  /** What POST /books/import needs to take over this hit (null for local hits). */
  seed: { refs: BookSourceRef[]; isbn?: string } | null;
  preferredEdition: {
    id: string | null;
    openLibraryId: string | null;
    title: string;
    coverUrl: string | null;
  } | null;
}
export interface BookSearchResult {
  source: 'local' | 'external';
  cache: 'local' | 'fresh' | 'stale';
  nextPage: number | null;
  /** True when the query was a valid ISBN and every source was asked for it directly. */
  isbn: string | null;
  providers: { id: BookProvider; state: BookProviderState }[];
  items: BookSearchItem[];
}
export const bookTrendingInput = z
  .object({ period: z.enum(['week', 'month', 'year']).default('month') })
  .strict();
export interface BookTrending {
  enabled: boolean;
  period: 'week' | 'month' | 'year';
  cache: 'fresh' | 'stale' | 'none';
  items: BookSearchItem[];
}
export interface BookBestsellerList {
  id: string;
  name: string;
  updated: string | null;
  items: {
    rank: number;
    weeksOnList: number;
    title: string;
    author: string;
    description: string;
    isbn: string | null;
    coverUrl: string | null;
    bookId: string | null;
  }[];
}
export interface BookBestsellers {
  enabled: boolean;
  cache: 'fresh' | 'stale' | 'none';
  publishedDate: string | null;
  lists: BookBestsellerList[];
}
export interface BookLibraryEntry {
  book: BookCard;
  edition: BookEdition | null;
  revision: number;
  /** null: only a favourite, not on the shelf. */
  status: z.infer<typeof readingStatus> | null;
  rating: number | null;
  pagesRead: number;
  totalPages: number | null;
  progressPercent: number | null;
  rereadCount: number;
  favorite: boolean;
  visibility: Visibility;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
  notes?: string;
  /** Private own ratings by criteria; only in the own library. */
  criteria?: TitleCriteria;
  /** Own choice for criteria and notes (null = account default); only in the own library. */
  criteriaVisibility?: Visibility | null;
  notesVisibility?: Visibility | null;
  /** Criteria and notes the owner shares with the viewer; only in other people's shelves. */
  shared?: SharedEntryExtras;
}
export interface BookReviewItem {
  /** Available to the author on the edit endpoint. */
  hardcoverSync?: z.infer<typeof bookReviewSyncMode>;
  hardcoverConflict?: { body: string; spoiler: boolean; version: string };
  id: string;
  bookId: string;
  author: UserRef;
  title: string;
  body: string;
  spoiler: boolean;
  published: boolean;
  visibility: Visibility;
  revision: number;
  rating: number | null;
  showCriteria: boolean;
  /** The author's current criteria of the book, only when shown with the review. */
  criteria: ReviewCriterion[];
  hidden: boolean;
  publishedAt: string | null;
  updatedAt: string;
}
export interface BookProposalReview {
  reviewer: UserRef;
  role: 'ADMIN' | 'MODERATOR';
  verdict: 'APPROVE' | 'REQUEST_CHANGES' | 'REJECT';
  comment: string;
  createdAt: string;
  /** Given on the revision under review; older reviews stay visible but do not count. */
  current: boolean;
}
/** Who proposes: a short profile for reviewers. */
export interface BookProposalAuthor {
  user: UserRef;
  memberSince: string;
  contributions: { total: number; approved: number; rejected: number };
  bookReviews: number;
  filmReviews: number;
  communityPosts: number;
  communityComments: number;
  libraryEntries: number;
}
export interface BookProposalDetail {
  item: BookContributionItem;
  /** For restores: the published change that would be undone. */
  target: BookContributionItem | null;
  author: BookProposalAuthor;
  /** Whether the viewer may review (not the author) and publish (ready, mod/admin). */
  canReview: boolean;
  canPublish: boolean;
}
export interface BookContributionItem {
  id: string;
  kind: string;
  bookId: string | null;
  editionId: string | null;
  status: 'DRAFT' | 'PENDING' | 'CHANGES_REQUESTED' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  revision: number;
  payload: BookContributionInput;
  author: UserRef;
  /** Reviews on the current revision (older ones are kept, but no longer count). */
  reviews: BookProposalReview[];
  approvals: { moderators: number; admins: number };
  /** Enough approvals: a moderator or admin may publish. */
  ready: boolean;
  submittedAt: string | null;
  /** The version a moderator corrected and applied, if it differs from the proposal. */
  appliedPayload: BookContributionInput | null;
  /** Current catalog values of the proposed fields (edits only), for a before/after view. */
  current: Record<string, unknown> | null;
  /** Approved with priority over source data. */
  override: boolean;
  /** Author page an author edit is about. */
  authorId: string | null;
  authorName: string | null;
  revertedAt: string | null;
  /** Title of the affected work (or film/series), for queues and the own proposal list. */
  bookTitle: string | null;
  /** Film or series of a "based on" change (or the restore of one). */
  media: { id: string; title: string; type: 'MOVIE' | 'TV' } | null;
  /** "Based on" change: linked books now and as proposed (null = not loaded). */
  sources: {
    current: MediaSourceBook[];
    proposed: MediaSourceBook[];
    currentOther?: OtherMediaSource[];
    proposedOther?: OtherMediaSource[];
  } | null;
  decisionReason: string | null;
  updatedAt: string;
  createdAt: string;
  resolvedAt: string | null;
}
/** A catalog book a film or series is based on. */
export interface MediaSourceBook {
  id: string;
  title: string;
  authors: string[];
  firstPublishedYear: number | null;
  coverUrl: string | null;
  seriesName: string | null;
  seriesPosition: string | null;
}
/** "Based on" of a film or series with the own open proposals about it. */
export interface MediaSources {
  books: MediaSourceBook[];
  other: OtherMediaSource[];
  warnings: MediaWarning[];
  lastChangedAt: string | null;
  /** Own proposals in review or sent back (signed in only). */
  own: { id: string; status: BookContributionItem['status'] }[];
  /** Proposals about this title waiting for review. */
  pending: number;
}
