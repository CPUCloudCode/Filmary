import { z } from 'zod';
import type { TmdbSettings } from '@filmary/contracts';

export const fields = ['rating', 'favorite', 'watchlist'] as const;
export type Field = (typeof fields)[number];
export const stateSchema = z.object({
  rating: z.number().int().min(1).max(100).nullable(),
  favorite: z.boolean(),
  watchlist: z.boolean(),
});
export type AccountState = z.infer<typeof stateSchema>;
export const emptyState = (): AccountState => ({ rating: null, favorite: false, watchlist: false });
export const snapshotSchema = z.object({
  local: stateSchema,
  remote: stateSchema,
  tracked: z.array(z.enum(fields)).optional(),
  directions: z
    .object({
      rating: z.enum(['IMPORT', 'EXPORT', 'TWO_WAY']).optional(),
      favorite: z.enum(['IMPORT', 'EXPORT', 'TWO_WAY']).optional(),
      watchlist: z.enum(['IMPORT', 'EXPORT', 'TWO_WAY']).optional(),
    })
    .optional(),
  review: z.object({ sourceId: z.string(), hash: z.string() }).optional(),
});
export type Snapshot = z.infer<typeof snapshotSchema>;
export const tmdbRating = (value: number | null) =>
  value === null ? null : Math.max(0.5, Math.min(10, Math.round(value / 5) / 2));
export const remoteRating = (value: number | null) =>
  value === null ? null : tmdbRating(value)! * 10;
export const sameState = (a: AccountState, b: AccountState) =>
  fields.every((key) => a[key] === b[key]);
export function direction(settings: TmdbSettings, field: Field) {
  if (settings.mode === 'OFF') return 'OFF';
  const [enabled, selected] =
    field === 'rating'
      ? [settings.syncRatings, settings.ratingsDirection]
      : field === 'favorite'
        ? [settings.syncFavorites, settings.favoritesDirection]
        : [settings.syncWatchlist, settings.watchlistDirection];
  return !enabled ? 'OFF' : selected === 'INHERIT' ? settings.mode : selected;
}
const has = (value: unknown) => value !== null && value !== false;
const equal = (field: Field, a: unknown, b: unknown) =>
  field === 'rating'
    ? remoteRating(a as number | null) === remoteRating(b as number | null)
    : a === b;

/** No timestamps are invented: TMDB v3 has no comparable per-field edit time. */
export function planAccountState(
  local: AccountState,
  remote: AccountState,
  previous: Snapshot | null,
  settings: TmdbSettings,
  protectedStatus = false,
) {
  const next = { ...local };
  const push: Partial<AccountState> = {};
  const conflicts: Field[] = [];
  const tracked: Field[] = [];
  for (const field of fields) {
    const mode = direction(settings, field);
    if (mode === 'OFF') continue;
    tracked.push(field);
    if (equal(field, local[field], remote[field])) continue;
    const pullAllowed = mode !== 'EXPORT' && !(field === 'watchlist' && protectedStatus);
    const pushAllowed = mode !== 'IMPORT';
    const baseline =
      previous &&
      (!previous.tracked || previous.tracked.includes(field)) &&
      (!previous.directions || previous.directions[field] === mode)
        ? previous
        : null;
    let winner: 'FILMARY' | 'TMDB' | 'SKIP';
    if (!baseline) {
      if (settings.initialPolicy !== 'MERGE') winner = settings.initialPolicy;
      else if (has(local[field]) !== has(remote[field]))
        winner = has(local[field]) ? 'FILMARY' : 'TMDB';
      else winner = settings.conflictPolicy;
    } else {
      const lc = !equal(field, local[field], baseline.local[field]);
      const rc = !equal(field, remote[field], baseline.remote[field]);
      winner = lc && !rc ? 'FILMARY' : rc && !lc ? 'TMDB' : settings.conflictPolicy;
    }
    if (winner === 'SKIP') {
      conflicts.push(field);
      continue;
    }
    if (winner === 'TMDB' && pullAllowed && (settings.syncRemovals || has(remote[field]))) {
      Object.assign(next, { [field]: remote[field] });
    } else if (
      winner === 'FILMARY' &&
      pushAllowed &&
      (settings.syncRemovals || has(local[field]))
    ) {
      Object.assign(push, { [field]: local[field] });
    }
  }
  return { next, push, conflicts, tracked };
}
