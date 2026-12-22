import { z } from 'zod';
import type { HardcoverSettings } from '@taleshelf/contracts';

const directionSchema = z.enum(['IMPORT', 'EXPORT', 'TWO_WAY']);
export type HardcoverDirection = 'OFF' | z.infer<typeof directionSchema>;
export const receives = (mode: HardcoverDirection) => mode === 'IMPORT' || mode === 'TWO_WAY';
export const sends = (mode: HardcoverDirection) => mode === 'EXPORT' || mode === 'TWO_WAY';

export function hardcoverDirection(
  settings: HardcoverSettings,
  kind: 'library' | 'ratings' | 'reviews' | 'lists' | 'goals' | 'follows',
): HardcoverDirection {
  const [enabled, override] = {
    library: [settings.syncLibrary, settings.libraryDirection],
    ratings: [settings.syncRatings, settings.ratingsDirection],
    reviews: [settings.syncReviews, settings.reviewsDirection],
    lists: [settings.syncLists, settings.listsDirection],
    goals: [settings.syncGoals, settings.goalsDirection],
    follows: [settings.syncFollows, settings.followsDirection],
  }[kind];
  if (!enabled || settings.mode === 'OFF') return 'OFF';
  return override === 'INHERIT' ? settings.mode : directionSchema.parse(override);
}

export const fieldSnapshot = z.object({
  local: z.union([z.number(), z.string()]).nullable(),
  remote: z.union([z.number(), z.string()]).nullable(),
  direction: directionSchema,
});
export const hardcoverSnapshot = z.object({
  rating: fieldSnapshot.optional(),
  reading: fieldSnapshot.optional(),
  edition: fieldSnapshot.optional(),
});
export type HardcoverSnapshot = z.infer<typeof hardcoverSnapshot>;

export function hardcoverDecision(
  local: number | string | null,
  remote: number | string | null,
  previous: z.infer<typeof fieldSnapshot> | undefined,
  direction: HardcoverDirection,
  policy: HardcoverSettings['conflictPolicy'],
  removals = false,
) {
  if (direction === 'OFF' || local === remote) return 'KEEP';
  const base = previous?.direction === direction ? previous : null;
  const lc = base ? local !== base.local : local !== null;
  const rc = base ? remote !== base.remote : remote !== null;
  const winner = lc !== rc ? (lc ? 'TALESHELF' : 'HARDCOVER') : policy;
  if (winner === 'TALESHELF' && sends(direction) && (local !== null || removals)) return 'PUSH';
  if (winner === 'HARDCOVER' && receives(direction) && (remote !== null || removals)) return 'PULL';
  return winner === 'SKIP' ? 'CONFLICT' : 'KEEP';
}

export const hardcoverReviewSnapshot = z.object({
  localId: z.uuid().nullable(),
  localVersion: z.string().nullable(),
  remoteVersion: z.string().nullable(),
  exported: z.boolean(),
  manualExport: z.boolean().default(false),
  conflict: z
    .object({ body: z.string().max(12000), spoiler: z.boolean(), version: z.string() })
    .optional(),
});
