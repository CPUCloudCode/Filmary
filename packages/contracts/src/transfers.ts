import { z } from 'zod';
import type { TraktRunInfo, TraktSettings, TraktSyncSummary } from './sync.js';
import type { BookSearchItem, readingStatus } from './books.js';

export const exportSections = [
  'movies',
  'series',
  'books',
  'lists',
  'social',
  'planning',
  'profile',
  'support',
] as const;
export type ExportSection = (typeof exportSections)[number];

export const exportFormatSections = {
  archive: exportSections,
  spreadsheet: ['movies', 'series'],
  letterboxd: ['movies', 'lists'],
  simkl: ['movies', 'series'],
  trakt: ['movies', 'series', 'lists'],
  goodreads: ['books'],
} as const satisfies Record<string, readonly ExportSection[]>;
export const exportFormat = z.enum(
  Object.keys(exportFormatSections) as [ExportFormat, ...ExportFormat[]],
);
export type ExportFormat = keyof typeof exportFormatSections;
export const exportOptions = z
  .strictObject({
    format: exportFormat.default('archive'),
    sections: z.array(z.enum(exportSections)).min(1).max(exportSections.length).optional(),
  })
  .transform(({ format, sections }, ctx) => {
    const available: readonly ExportSection[] = exportFormatSections[format];
    if (sections?.some((section) => !available.includes(section))) {
      ctx.addIssue({ code: 'custom', message: 'Unsupported section for export format' });
      return z.NEVER;
    }
    return {
      format,
      sections: available.filter((section) => !sections || sections.includes(section)),
    };
  });
export type ExportOptions = z.output<typeof exportOptions>;

/**
 * Import sources: Letterboxd ZIP/CSV, own spreadsheets, Trakt JSON exports, Taleshelf archives and
 * the Netflix viewing history (CSV with title and date).
 */
export const transferSources = [
  'letterboxd',
  'netflix',
  'spreadsheet',
  'trakt',
  'goodreads',
  'taleshelf',
] as const;
export type TransferSource = (typeof transferSources)[number];
export const transferMergePolicy = z.enum(['KEEP', 'OVERWRITE']);
export const transferOptions = z
  .object({
    source: z.enum(transferSources).default('letterboxd'),
    ratingScale: z.enum(['5', '10', '100']).default('10'),
    defaultStatus: z.enum(['COMPLETED', 'PLANNING']).default('COMPLETED'),
    visibility: z.enum(['PRIVATE', 'FOLLOWERS', 'PUBLIC']).default('PRIVATE'),
    mergePolicy: transferMergePolicy.default('KEEP'),
    /**
     * Set only by the server for scheduled syncs: matched rows are applied without a manual
     * confirmation, unresolved ones are skipped. Undo stays available. Uploads cannot set it.
     */
    autoConfirm: z.boolean().optional(),
    /**
     * Set only by the server: the TMDB language of the account's interface when the import was
     * created. Titles are searched in it first, so suggestions appear in the user's language.
     */
    language: z.enum(['de-DE', 'en-US', 'fr-FR', 'es-ES', 'it-IT']).optional(),
    /** Source column -> canonical field. Unknown columns are retained in the source file. */
    columns: z
      .record(
        z.string().max(100),
        z.enum([
          'title',
          'year',
          'type',
          'tmdbId',
          'imdbId',
          'status',
          'rating',
          'watchedAt',
          'notes',
          'review',
          'favorite',
          'list',
          'season',
          'episode',
          'ignore',
        ]),
      )
      .default({}),
  })
  .strict();
export type TransferOptions = z.infer<typeof transferOptions>;
export const transferStates = [
  'QUEUED',
  'MATCHING',
  'PREVIEW',
  'IMPORTING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'UNDOING',
  'UNDONE',
] as const;
export type TransferState = (typeof transferStates)[number];
export interface ImportCandidate {
  tmdbId: string;
  title: string;
  year: number | null;
  /** Only when it differs from the row: a show suggested for a Netflix "Title: Subtitle". */
  type?: 'MOVIE' | 'TV';
}
export interface ImportWatch {
  /** Calendar day (YYYY-MM-DD) of the viewing; null for an undated catch-up viewing. */
  date: string | null;
  /** Exact viewing time (ISO 8601, UTC) when the source knows it; otherwise noon UTC. */
  at?: string;
  /** Inexact date: `date` is the first day of that month or year. */
  precision?: 'MONTH' | 'YEAR';
  key: string;
}
/** One logged episode viewing, identified by regular season and episode number. */
export interface ImportEpisodeWatch extends ImportWatch {
  season: number;
  number: number;
}
/**
 * Netflix: an episode known only by its title ("Show: Season 2: Title") or by "Episode 8".
 * It is resolved against the TMDB episodes of the matched series before the preview.
 */
export interface ImportEpisodeTitle {
  /** Season named by the source; null for miniseries or when none is given. */
  season: number | null;
  /** "Episode 8" without a title. */
  number?: number;
  title: string | null;
  date: string;
  /** The source line, shown when the episode cannot be found. */
  line: string;
}
export interface ImportEpisodeRating {
  season: number;
  number: number;
  /** 1–100 */
  rating: number;
}
export interface ImportPayload {
  title: string;
  year: number | null;
  type: 'MOVIE' | 'TV';
  tmdbId?: string;
  imdbId?: string;
  sourceKey: string;
  status: 'PLANNING' | 'WATCHING' | 'COMPLETED' | 'ON_HOLD' | 'DROPPED' | 'REWATCHING';
  rating?: number;
  favorite: boolean;
  /** Place among the favourites of the same type, from 1 (Taleshelf archive). */
  favoritePosition?: number;
  notes: string;
  /** Fields actually supplied by the source, rather than inferred parser defaults. */
  providedFields?: ('status' | 'favorite')[];
  reviews: { body: string; date: string | null }[];
  watches: ImportWatch[];
  /** TV only: episode-level history (Trakt, Taleshelf archive). */
  episodes?: ImportEpisodeWatch[];
  /** TV only: own episode ratings (1–100). */
  episodeRatings?: ImportEpisodeRating[];
  /** TV only: own season ratings (1–100) for regular seasons. */
  seasonRatings?: { season: number; rating: number }[];
  lists: string[];
  listMetadata?: Record<string, { description: string; position: number | null }>;
  /** Netflix: episodes by title, resolved into `episodes` while matching. */
  episodeTitles?: ImportEpisodeTitle[];
  /** Netflix: "Title: Subtitle" seen once may also be an episode of the series "Title". */
  alternative?: { title: string; episodeTitles: ImportEpisodeTitle[] };
  /**
   * Without a year: the title must have been released by this day (the first viewing), which
   * rules out remakes and later namesakes when matching.
   */
  seenBy?: string;
  /** Viewings already in the diary (the film within a few days, a watched episode) are left out. */
  skipLogged?: boolean;
  /** Set while matching: viewings left out because they are already logged. */
  alreadyLogged?: number;
  /** Set while matching: source lines whose episode TMDB does not know. */
  unmatchedEpisodes?: string[];
  /**
   * Set while matching when the name alone was not enough: the only plausible title
   * (`single`) or the only suggestion streaming on Netflix (`netflix`). Worth a quick look.
   */
  autoPicked?: 'single' | 'netflix';
}
/** Archive areas restored beyond the film/TV library, selectable when confirming. */
export const archiveAreas = ['settings', 'books', 'social', 'planning'] as const;
export type ArchiveArea = (typeof archiveAreas)[number];
export interface TransferExtra {
  id: string;
  area: ArchiveArea;
  kind: string;
  label: string;
  status: 'PENDING' | 'APPLIED' | 'SKIPPED' | 'UNDONE';
  message: string | null;
}
export interface TransferSummary {
  /** Archive restore: per area, items found and their outcome. */
  extras?: Partial<
    Record<ArchiveArea, { total: number; applied: number; skipped: number; undone: number }>
  >;
  total: number;
  ready: number;
  review: number;
  skipped: number;
  applied: number;
  processed: number;
  warnings: string[];
}
export interface DataTransfer {
  id: string;
  kind: 'IMPORT' | 'EXPORT';
  status: TransferState;
  filename: string;
  visibility: TransferOptions['visibility'];
  mergePolicy: TransferOptions['mergePolicy'];
  /** Import source; null for exports. */
  source: TransferOptions['source'] | null;
  summary: TransferSummary;
  error: string | null;
  createdAt: string;
  expiresAt: string;
}
export interface ImportPreviewRow {
  id: string;
  position: number;
  payload: ImportPayload;
  status: string;
  candidates: ImportCandidate[];
  message: string | null;
  existingEntry?: { status: ImportPayload['status'] | null; rating: number | null } | null;
}

/** Goodreads rows refer to book works and editions, independent of TMDB media. */
export interface BookImportPayload {
  title: string;
  author: string;
  year: number | null;
  sourceKey: string;
  isbns: string[];
  status: z.infer<typeof readingStatus>;
  rating?: number;
  totalPages: number | null;
  rereadCount?: number;
  completedAt: string | null;
  addedAt: string | null;
  notes: string;
  review: string;
  spoiler: boolean;
  shelves: string[];
  workId?: string;
  editionId?: string | null;
  choice?: { candidate: BookImportCandidate } | { isbn: string } | { workId: string };
}
export type BookImportCandidate = Pick<
  BookSearchItem,
  'bookId' | 'title' | 'subtitle' | 'authors' | 'firstPublishedYear' | 'seed' | 'preferredEdition'
>;
export interface BookImportPreviewRow {
  kind: 'book';
  id: string;
  position: number;
  payload: BookImportPayload;
  status: string;
  candidates: BookImportCandidate[];
  message: string | null;
  existingEntry: { status: string | null; rating: number | null } | null;
}

/**
 * Trakt account connection: an adjustable sync (history, ratings, watchlist, favourites) plus a
 * full import on request through the reviewable transfer pipeline (lists, reviews, dropped shows).
 */
/** Trakt membership tier: VIP Executive Producer, VIP or a regular account. */
export const traktTiers = ['VIP_EP', 'VIP', 'MEMBER'] as const;
export type TraktTier = (typeof traktTiers)[number];
export const traktBadgeInput = z.object({ showBadge: z.boolean() }).strict();
export interface TraktConnectionInfo {
  /** False when TRAKT_CLIENT_ID is missing on this instance. */
  available: boolean;
  connected: boolean;
  username: string | null;
  /** Tier of the connected account (null when not connected). */
  tier: TraktTier | null;
  /** The tier badge shows on the public profile. */
  showBadge: boolean;
  lastImportAt: string | null;
  lastTransferId: string | null;
  settings: TraktSettings | null;
  syncing: boolean;
  needsReauth: boolean;
  lastSyncAt: string | null;
  lastSyncStatus: 'OK' | 'PARTIAL' | 'FAILED' | null;
  lastSyncSummary: TraktSyncSummary | null;
  lastError: string | null;
  nextSyncAt: string | null;
  run: TraktRunInfo | null;
}
export const traktImportInput = z
  .object({
    visibility: z.enum(['PRIVATE', 'FOLLOWERS', 'PUBLIC']).default('PRIVATE'),
    mergePolicy: transferMergePolicy.default('KEEP'),
  })
  .strict();
