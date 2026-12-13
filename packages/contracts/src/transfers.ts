import { z } from 'zod';
import type { TraktRunInfo, TraktSettings, TraktSyncSummary } from './sync.js';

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

/** Import sources: Letterboxd ZIP/CSV, own spreadsheets, Trakt JSON exports, Filmary archives. */
export const transferSources = ['letterboxd', 'spreadsheet', 'trakt', 'filmary'] as const;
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
  notes: string;
  /** Fields actually supplied by the source, rather than inferred parser defaults. */
  providedFields?: ('status' | 'favorite')[];
  reviews: { body: string; date: string | null }[];
  watches: ImportWatch[];
  /** TV only: episode-level history (Trakt, Filmary archive). */
  episodes?: ImportEpisodeWatch[];
  /** TV only: own episode ratings (1–100). */
  episodeRatings?: ImportEpisodeRating[];
  /** TV only: own season ratings (1–100) for regular seasons. */
  seasonRatings?: { season: number; rating: number }[];
  lists: string[];
  listMetadata?: Record<string, { description: string; position: number | null }>;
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
