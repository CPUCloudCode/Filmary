import { z } from 'zod';

/** Hours between automatic syncs of a connected service (TMDB, Trakt, Hardcover). */
export const syncIntervals = [1, 3, 6, 12, 24] as const;
export type SyncInterval = (typeof syncIntervals)[number];
export const syncInterval = z.literal(syncIntervals);

/** Direction of one data kind; INHERIT follows the connection's mode. */
export const syncFieldDirection = z.enum(['INHERIT', 'IMPORT', 'EXPORT', 'TWO_WAY']);

export const syncConflictField = z.enum(['rating', 'favorite', 'watchlist']);
export const syncConflictSource = z.enum(['FILMARY', 'REMOTE']);
export const syncConflictResolution = z
  .object({
    taskId: z.uuid(),
    fields: z.partialRecord(syncConflictField, syncConflictSource),
  })
  .strict();
export type SyncConflictResolution = z.infer<typeof syncConflictResolution>;
export const syncApplyRequest = z
  .object({
    runId: z.uuid(),
    resolutions: z.array(syncConflictResolution).max(1000).default([]),
  })
  .strict();
export const syncConflictsQuery = z.object({ runId: z.uuid(), after: z.uuid().optional() });
export interface SyncConflictsPage {
  items: {
    id: string;
    title: string;
    type: 'MOVIE' | 'TV';
    fields: {
      field: z.infer<typeof syncConflictField>;
      local: number | boolean | null;
      remote: number | boolean | null;
      sources: z.infer<typeof syncConflictSource>[];
    }[];
  }[];
  next: string | null;
}
const remoteReviewId = z.string().regex(/^[1-9][0-9]{0,18}$/);
const remoteReviewVersion = z.string().regex(/^[0-9a-f]{64}$/);
export const traktReviewRequest = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('EXPORT'),
      snapshot: remoteReviewVersion,
      remoteId: remoteReviewId.nullable(),
      localId: z.uuid(),
      localAt: z.iso.datetime(),
      english: z.literal(true),
    })
    .strict(),
  z
    .object({
      action: z.literal('DELETE'),
      snapshot: remoteReviewVersion,
      remoteId: remoteReviewId,
    })
    .strict(),
]);
export type TraktReviewRequest = z.infer<typeof traktReviewRequest>;
export interface TraktReviewVersions {
  snapshot: string;
  items: { id: string; body: string; spoiler: boolean; createdAt: string }[];
}

/**
 * Trakt sync rules. History is additive in both directions (never removed); ratings, watchlist
 * and favourites are compared with the state of the last sync, so only real changes move.
 */
export const traktSettingsInput = z
  .object({
    mode: z.enum(['OFF', 'IMPORT', 'EXPORT', 'TWO_WAY']),
    schedule: z.enum(['MANUAL', 'AUTO']),
    intervalHours: syncInterval.default(6),
    syncHistory: z.boolean(),
    syncRatings: z.boolean(),
    importEpisodeRatings: z.boolean().default(false),
    syncWatchlist: z.boolean(),
    syncFavorites: z.boolean(),
    historyDirection: syncFieldDirection.default('INHERIT'),
    ratingsDirection: syncFieldDirection.default('INHERIT'),
    watchlistDirection: syncFieldDirection.default('INHERIT'),
    favoritesDirection: syncFieldDirection.default('INHERIT'),
    initialPolicy: z.enum(['MERGE', 'FILMARY', 'TRAKT']).default('MERGE'),
    conflictPolicy: z.enum(['FILMARY', 'TRAKT', 'SKIP']).default('SKIP'),
    syncRemovals: z.boolean().default(false),
  })
  .strict();
export type TraktSettings = z.infer<typeof traktSettingsInput>;

export const traktSyncSummarySchema = z.object({
  imported: z.number().default(0),
  updated: z.number().default(0),
  pushed: z.number().default(0),
  skipped: z.number().default(0),
  conflicts: z.number().default(0),
  removals: z.number().default(0),
  unchanged: z.number().default(0),
  /** Viewings Trakt has and Filmary not yet (imported through an undoable transfer). */
  historyIn: z.number().default(0),
  /** Viewings Filmary has and Trakt not yet. */
  historyOut: z.number().default(0),
  /** Viewings with only a month or year, or without a date: Trakt needs a time. */
  historyInexact: z.number().default(0),
});
export type TraktSyncSummary = z.infer<typeof traktSyncSummarySchema>;
export type TraktRunStatus =
  'PREPARING' | 'PREVIEW' | 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED' | 'CANCELLED';
export interface TraktAccountState {
  rating: number | null;
  favorite: boolean;
  watchlist: boolean;
}
export interface TraktRunInfo {
  id: string;
  status: TraktRunStatus;
  automatic: boolean;
  createdAt: string;
  updatedAt: string;
  total: number;
  processed: number;
  failed: number;
  error: string | null;
  summary: TraktSyncSummary;
  /** Transfer that brings Trakt viewings into Filmary (undo under “Data”). */
  transferId: string | null;
  samples: {
    title: string;
    type: 'MOVIE' | 'TV';
    status: string;
    fields: string[];
    conflicts: string[];
    local: TraktAccountState;
    remote: TraktAccountState;
    nextLocal: TraktAccountState;
    nextRemote: TraktAccountState;
    reason: string | null;
  }[];
}
export const traktRunRequest = z.object({ runId: z.uuid() }).strict();
