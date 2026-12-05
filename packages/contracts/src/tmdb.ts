import { z } from 'zod';

export const tmdbSettingsInput = z
  .object({
    mode: z.enum(['OFF', 'IMPORT', 'EXPORT', 'TWO_WAY']),
    schedule: z.enum(['MANUAL', 'AUTO']),
    syncRatings: z.boolean(),
    syncFavorites: z.boolean(),
    syncWatchlist: z.boolean(),
    ratingsDirection: z.enum(['INHERIT', 'IMPORT', 'EXPORT', 'TWO_WAY']).default('INHERIT'),
    favoritesDirection: z.enum(['INHERIT', 'IMPORT', 'EXPORT', 'TWO_WAY']).default('INHERIT'),
    watchlistDirection: z.enum(['INHERIT', 'IMPORT', 'EXPORT', 'TWO_WAY']).default('INHERIT'),
    initialPolicy: z.enum(['MERGE', 'FILMARY', 'TMDB']).default('MERGE'),
    conflictPolicy: z.enum(['FILMARY', 'TMDB', 'SKIP']).default('SKIP'),
    syncRemovals: z.boolean().default(false),
    importReviews: z.boolean().default(false),
    updateReviewDrafts: z.boolean().default(false),
    reviewLanguage: z.enum(['de-DE', 'en-US', 'fr-FR', 'es-ES', 'it-IT']).default('de-DE'),
    showBadge: z.boolean().default(false),
  })
  .strict();
export type TmdbSettings = z.infer<typeof tmdbSettingsInput>;
export const tmdbSyncSummarySchema = z.object({
  imported: z.number(),
  updated: z.number(),
  pushed: z.number(),
  skipped: z.number(),
  conflicts: z.number().default(0),
  reviews: z.number().default(0),
  removals: z.number().default(0),
  unchanged: z.number().default(0),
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
  needsReauth: boolean;
  run: TmdbRunInfo | null;
}
export const tmdbRunRequest = z.object({ runId: z.uuid() }).strict();
export const tmdbBadgeInput = z.object({ showBadge: z.boolean() }).strict();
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
