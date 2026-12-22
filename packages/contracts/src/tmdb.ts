import { z } from 'zod';
import { syncExtrasSummarySchema, syncInterval } from './sync.js';

export const tmdbSettingsInput = z
  .object({
    mode: z.enum(['OFF', 'IMPORT', 'EXPORT', 'TWO_WAY']),
    schedule: z.enum(['MANUAL', 'AUTO']),
    intervalHours: syncInterval.default(6),
    syncRatings: z.boolean(),
    syncFavorites: z.boolean(),
    syncWatchlist: z.boolean(),
    syncEpisodeRatings: z.boolean().default(false),
    /** Needs the extra v4 list approval (`TmdbConnectionInfo.listAccess`). */
    syncLists: z.boolean().default(false),
    ratingsDirection: z.enum(['INHERIT', 'IMPORT', 'EXPORT', 'TWO_WAY']).default('INHERIT'),
    favoritesDirection: z.enum(['INHERIT', 'IMPORT', 'EXPORT', 'TWO_WAY']).default('INHERIT'),
    watchlistDirection: z.enum(['INHERIT', 'IMPORT', 'EXPORT', 'TWO_WAY']).default('INHERIT'),
    episodeRatingsDirection: z.enum(['INHERIT', 'IMPORT', 'EXPORT', 'TWO_WAY']).default('INHERIT'),
    listsDirection: z.enum(['INHERIT', 'IMPORT', 'EXPORT', 'TWO_WAY']).default('INHERIT'),
    /** Former option (fill missing episode ratings); runs prepared before 0.24 still carry it. */
    importEpisodeRatings: z.boolean().optional(),
    initialPolicy: z.enum(['MERGE', 'TALESHELF', 'TMDB']).default('MERGE'),
    conflictPolicy: z.enum(['TALESHELF', 'TMDB', 'SKIP']).default('SKIP'),
    syncRemovals: z.boolean().default(false),
    importReviews: z.boolean().default(false),
    updateReviewDrafts: z.boolean().default(false),
    reviewLanguage: z.enum(['de-DE', 'en-US', 'fr-FR', 'es-ES', 'it-IT']).default('de-DE'),
    showBadge: z.boolean().default(false),
  })
  .strict();
export type TmdbSettings = z.infer<typeof tmdbSettingsInput>;
const tmdbTypeCounts = z.object({
  imported: z.number().default(0),
  updated: z.number().default(0),
  pushed: z.number().default(0),
});
const tmdbFieldCounts = z.object({
  /** Titles where this field changes in Taleshelf (from TMDB). */
  pull: z.number().default(0),
  /** Titles where this field is sent to TMDB. */
  push: z.number().default(0),
});
const tmdbAccountCounts = z.object({
  rating: z.number().default(0),
  favorite: z.number().default(0),
  watchlist: z.number().default(0),
});
export const tmdbSyncSummarySchema = z.object({
  imported: z.number(),
  updated: z.number(),
  pushed: z.number(),
  skipped: z.number(),
  conflicts: z.number().default(0),
  reviews: z.number().default(0),
  removals: z.number().default(0),
  unchanged: z.number().default(0),
  byType: z.object({ MOVIE: tmdbTypeCounts, TV: tmdbTypeCounts }).optional(),
  /** Per data kind: what the preview takes over from TMDB and what it sends there. */
  byField: z
    .object({ rating: tmdbFieldCounts, favorite: tmdbFieldCounts, watchlist: tmdbFieldCounts })
    .optional(),
  /** What the TMDB account itself holds (read for the preview), so an empty account is visible. */
  remote: tmdbAccountCounts.optional(),
  extras: syncExtrasSummarySchema.optional(),
});
export type TmdbSyncSummary = z.infer<typeof tmdbSyncSummarySchema>;
export interface TmdbConnectionInfo {
  available: boolean;
  connected: boolean;
  username: string | null;
  settings: TmdbSettings | null;
  syncing: boolean;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastSyncSummary: TmdbSyncSummary | null;
  lastError: string | null;
  /** Earliest automatic sync (only with schedule AUTO after a completed first sync). */
  nextSyncAt: string | null;
  needsReauth: boolean;
  /** The extra v4 approval for writing own lists is present. */
  listAccess: boolean;
  run: TmdbRunInfo | null;
}
export const tmdbRunRequest = z.object({ runId: z.uuid() }).strict();
export const tmdbBadgeInput = z.object({ showBadge: z.boolean() }).strict();
export const tmdbEpisodeRatingPreview = z
  .object({
    remote: z.number().min(0.5).max(10).nullable(),
    local: z.number().int().min(1).max(100),
    target: z.number().min(0.5).max(10),
    account: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type TmdbEpisodeRatingPreview = z.infer<typeof tmdbEpisodeRatingPreview>;
export type TmdbRunStatus =
  'PREPARING' | 'PREVIEW' | 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED' | 'CANCELLED';
export interface TmdbRunInfo {
  id: string;
  status: TmdbRunStatus;
  createdAt: string;
  updatedAt: string;
  total: number;
  processed: number;
  failed: number;
  error: string | null;
  summary: TmdbSyncSummary;
  samples: {
    title: string;
    type: 'MOVIE' | 'TV';
    status: string;
    fields: string[];
    conflicts: string[];
    local: { rating: number | null; favorite: boolean; watchlist: boolean };
    remote: { rating: number | null; favorite: boolean; watchlist: boolean };
    nextLocal: { rating: number | null; favorite: boolean; watchlist: boolean };
    nextRemote: { rating: number | null; favorite: boolean; watchlist: boolean };
    reason: string | null;
  }[];
}
export type TmdbDataKind = 'ratings' | 'favorites' | 'watchlist' | 'lists' | 'episodeRatings';
/** Per data type: what the TMDB account holds, what Taleshelf holds and how it is aligned. */
export interface TmdbOverview {
  items: {
    kind: TmdbDataKind;
    tmdb: number;
    taleshelf: number;
    /** Sync direction; lists and episode ratings are imported on request (REVIEW). */
    direction: 'OFF' | 'IMPORT' | 'EXPORT' | 'TWO_WAY' | 'REVIEW';
  }[];
  checkedAt: string;
}
export const tmdbExtrasInput = z
  .object({
    lists: z.boolean().default(true),
    episodeRatings: z.boolean().default(true),
  })
  .strict();
