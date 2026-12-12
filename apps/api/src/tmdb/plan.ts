import { createHash } from 'node:crypto';
import { z } from 'zod';
import { fields, snapshotSchema, stateSchema } from './merge.js';
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export function reviewFingerprint(review: {
  body: string;
  title: string;
  spoiler: boolean;
  spoilerSeason?: number | null;
  spoilerEpisode?: number | null;
  visibility: string;
  published: boolean;
}) {
  return digest(
    JSON.stringify([
      review.body,
      review.title,
      review.spoiler,
      review.spoilerSeason ?? null,
      review.spoilerEpisode ?? null,
      review.visibility,
      review.published,
    ]),
  );
}
export const reviewIntentSchema = z.object({
  sourceId: z.string(),
  body: z.string().min(1).max(12000),
  title: z.string().max(120),
  localId: z.string().nullable(),
  localAt: z.string().nullable(),
  hash: z.string(),
});
export const planSchema = z.object({
  mediaId: z.uuid(),
  entryId: z.string().nullable(),
  entryAt: z.string().nullable(),
  local: stateSchema,
  remote: stateSchema,
  next: stateSchema,
  push: z.object({
    rating: z.number().nullable().optional(),
    favorite: z.boolean().optional(),
    watchlist: z.boolean().optional(),
  }),
  conflicts: z.array(z.enum(fields)),
  protectedStatus: z.boolean().optional(),
  tracked: z.array(z.enum(fields)),
  previous: snapshotSchema.nullable(),
  review: reviewIntentSchema.nullable(),
  reason: z.string().nullable(),
});
export type Plan = z.infer<typeof planSchema>;
export const progressSchema = z.object({
  acknowledged: z.array(z.enum(fields)).default([]),
  // Once frozen, watchlist restoration survives a crash between rating and restoration.
  restoreWatchlist: z.boolean().optional(),
});
