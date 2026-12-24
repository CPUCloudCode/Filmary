import type { PrismaClient } from '../platform.js';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/**
 * Withdraws own community posts. A post others have replied to stays as a tombstone (title kept
 * for context; text, links and author removed) so the discussion under it survives; a post
 * without replies from others disappears completely. Channel post counts follow. Discussions of
 * published lists stay: they go with their list.
 */
export async function withdrawPosts(tx: Tx, userId: string, ids?: string[]) {
  const posts = await tx.communityPost.findMany({
    where: { authorId: userId, publicList: null, ...(ids ? { id: { in: ids } } : {}) },
    select: {
      id: true,
      communityId: true,
      deletedAt: true,
      removedAt: true,
      _count: {
        select: {
          comments: { where: { OR: [{ authorId: { not: userId } }, { authorId: null }] } },
        },
      },
    },
  });
  if (!posts.length) return { deleted: 0, tombstoned: 0 };
  // Only posts still counted in their channel lower the counter.
  const counted = new Map<string, number>();
  for (const post of posts)
    if (!post.deletedAt && !post.removedAt)
      counted.set(post.communityId, (counted.get(post.communityId) ?? 0) + 1);
  const gone = posts.filter((post) => post._count.comments === 0).map((post) => post.id);
  const kept = posts
    .filter((post) => post._count.comments > 0 && !post.deletedAt)
    .map((post) => post.id);
  if (gone.length) await tx.communityPost.deleteMany({ where: { id: { in: gone } } });
  if (kept.length) {
    await tx.communityPost.updateMany({
      where: { id: { in: kept } },
      data: { deletedAt: new Date(), body: '', pinnedAt: null },
    });
    await tx.communityReference.deleteMany({ where: { postId: { in: kept } } });
  }
  for (const [communityId, count] of counted)
    await tx.community.update({
      where: { id: communityId },
      data: { postCount: { decrement: count } },
    });
  return { deleted: gone.length, tombstoned: kept.length };
}
