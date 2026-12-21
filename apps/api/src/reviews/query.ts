import { createHash } from 'node:crypto';
import { z } from 'zod';
import { reviewSort, reviewCommentSort } from '@taleshelf/contracts';

export const reviewListInput = z
  .object({
    mediaId: z.uuid().optional(),
    username: z
      .string()
      .regex(/^[a-z][a-z0-9_]{2,23}$/)
      .optional(),
    scope: z.enum(['all', 'friends', 'following']).default('all'),
    sort: reviewSort.default('likes'),
    minScore: z.coerce.number().int().min(1).max(100).optional(),
    maxScore: z.coerce.number().int().min(1).max(100).optional(),
    cursor: z.string().max(300).optional(),
  })
  .strict()
  .refine((q) => q.minScore === undefined || q.maxScore === undefined || q.minScore <= q.maxScore);
export const rankedPosition = z.object({
  at: z.iso.datetime(),
  id: z.uuid(),
  rank: z.number().int(),
  key: z.string().length(24),
});
export function reviewQueryKey(query: z.infer<typeof reviewListInput>, viewerId: string | null) {
  const { mediaId, username, scope, sort, minScore, maxScore } = query;
  const filters = { mediaId, username, scope, sort, minScore, maxScore };
  return createHash('sha256')
    .update(JSON.stringify([filters, viewerId]))
    .digest('hex')
    .slice(0, 24);
}
export const commentListInput = z
  .object({
    parentId: z.uuid().optional(),
    cursor: z.string().max(300).optional(),
    sort: reviewCommentSort.default('likes'),
    limit: z.coerce.number().int().min(1).max(30).default(30),
    /** Comments of a review withheld for spoilers are only sent once it is revealed on purpose. */
    reveal: z.literal('1').optional(),
    /** Comment ids (comma-separated) the viewer chose to see despite their episode mark. */
    revealComments: z
      .string()
      .max(3800)
      .transform((value) => value.split(',').filter(Boolean))
      .pipe(z.array(z.uuid()).max(100))
      .optional(),
  })
  .strict();
export function commentQueryKey(
  reviewId: string,
  query: z.infer<typeof commentListInput>,
  viewerId: string | null,
) {
  return createHash('sha256')
    .update(JSON.stringify([reviewId, query.parentId ?? null, query.sort, viewerId]))
    .digest('hex')
    .slice(0, 24);
}
