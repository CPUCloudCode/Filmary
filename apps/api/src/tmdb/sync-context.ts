import type { Prisma } from '@taleshelf/database';
import type { TmdbSettings, TmdbSyncSummary } from '@taleshelf/contracts';
import type { TmdbAccountClient, TmdbProvider } from '@taleshelf/metadata';
import type { PrismaClient } from '../platform.js';
export type Run = Prisma.TmdbSyncRunGetPayload<{ include: { connection: true } }>;
export interface SyncContext {
  db: PrismaClient;
  client: TmdbAccountClient;
  provider: TmdbProvider;
  session: string;
  username: string;
  settings: TmdbSettings;
  run: Run;
  language: string;
  region: string;
  assertActive(repair?: boolean): Promise<void>;
}
export const emptySummary = (): TmdbSyncSummary => ({
  imported: 0,
  updated: 0,
  pushed: 0,
  skipped: 0,
  conflicts: 0,
  reviews: 0,
  removals: 0,
  unchanged: 0,
  byType: {
    MOVIE: { imported: 0, updated: 0, pushed: 0 },
    TV: { imported: 0, updated: 0, pushed: 0 },
  },
  byField: {
    rating: { pull: 0, push: 0 },
    favorite: { pull: 0, push: 0 },
    watchlist: { pull: 0, push: 0 },
  },
  remote: { rating: 0, favorite: 0, watchlist: 0 },
});
type FieldName = 'rating' | 'favorite' | 'watchlist';
/** Counts which data kinds a plan changes on each side. */
export function countByField(
  summary: TmdbSyncSummary,
  plan: {
    local: Record<FieldName, unknown>;
    next: Record<FieldName, unknown>;
    push: Partial<Record<FieldName, unknown>>;
  },
) {
  if (!summary.byField) return;
  for (const field of ['rating', 'favorite', 'watchlist'] as const) {
    if (plan.next[field] !== plan.local[field]) summary.byField[field].pull++;
    if (field in plan.push) summary.byField[field].push++;
  }
}
/** Counts a plan in the total and in its media type's split. */
export const countByType = (
  summary: TmdbSyncSummary,
  type: string,
  key: 'imported' | 'updated' | 'pushed',
) => {
  summary[key]++;
  const split = summary.byType?.[type === 'TV' ? 'TV' : 'MOVIE'];
  if (split) split[key]++;
};
