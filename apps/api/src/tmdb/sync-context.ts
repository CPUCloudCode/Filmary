import type { Prisma } from '@filmary/database';
import type { TmdbSettings, TmdbSyncSummary } from '@filmary/contracts';
import type { TmdbAccountClient, TmdbProvider } from '@filmary/metadata';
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
});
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
