import type { Prisma } from '@taleshelf/database';
import type { ReportKind } from '@taleshelf/contracts';

type ReportTarget = { targetKind: ReportKind; targetId: string };
const notices = {
  remove:
    'Danke für deine Meldung. Wir haben den Inhalt geprüft und entfernt, weil er gegen die Community-Richtlinien verstößt.',
  dismiss:
    'Danke für deine Meldung. Wir haben den Inhalt geprüft und keinen Verstoß gegen die Community-Richtlinien festgestellt. Er bleibt deshalb sichtbar.',
  sanction:
    'Danke für deine Meldung. Wir haben den Fall geprüft und Maßnahmen gegen das Konto ergriffen. Details dazu geben wir aus Datenschutzgründen nicht weiter.',
};

/** Serialize decisions for a target across the main application and the staff panel. */
export async function lockReportTarget(tx: Prisma.TransactionClient, target: ReportTarget) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${target.targetKind + ':' + target.targetId}, 0))`;
}

/** Run before changing a source report, whose database trigger also updates the ticket. */
export async function publishReportOutcome(
  tx: Prisma.TransactionClient,
  target: ReportTarget,
  actorId: string,
  outcome: keyof typeof notices,
) {
  const resolved = await tx.supportTicket.updateManyAndReturn({
    where: { kind: 'REPORT', ...target, status: { notIn: ['RESOLVED', 'CLOSED'] } },
    data: { status: 'RESOLVED', version: { increment: 1 } },
    select: { id: true },
  });
  if (!resolved.length) return;
  await tx.supportMessage.createMany({
    data: resolved.map(({ id }) => ({
      ticketId: id,
      authorId: actorId,
      body: notices[outcome],
      internal: false,
    })),
  });
}

export async function removeCommunityContent(
  tx: Prisma.TransactionClient,
  kind: 'COMMUNITY_POST' | 'COMMUNITY_COMMENT',
  id: string,
  actorId: string,
  now: Date,
) {
  const where = { id };
  const post =
    kind === 'COMMUNITY_POST'
      ? await tx.communityPost.findUnique({
          where,
          select: { id: true, communityId: true, authorId: true },
        })
      : null;
  const comment =
    kind === 'COMMUNITY_COMMENT'
      ? await tx.communityComment.findUnique({
          where,
          select: { authorId: true, post: { select: { id: true, communityId: true } } },
        })
      : null;
  const parent = post ?? comment?.post;
  if (!parent) return;
  if (post) {
    const changed = await tx.communityPost.updateMany({
      where: { id, removedAt: null, deletedAt: null },
      data: { removedAt: now, pinnedAt: null },
    });
    if (changed.count) {
      await tx.community.update({
        where: { id: parent.communityId },
        data: { postCount: { decrement: 1 } },
        select: { id: true },
      });
    } else {
      await tx.communityPost.updateMany({
        where: { id, removedAt: null },
        data: { removedAt: now, pinnedAt: null },
      });
    }
  } else {
    await tx.communityComment.updateMany({
      where: { id, removedAt: null },
      data: { removedAt: now },
    });
  }
  await tx.auditEvent.create({
    data: { userId: actorId, action: 'community.' + (post ? 'post' : 'comment') + '.remove:' + id },
    select: { id: true },
  });
  await tx.communityModLog.create({
    data: {
      communityId: parent.communityId,
      actorId,
      action: post ? 'post_remove' : 'comment_remove',
      targetUserId: post?.authorId ?? comment?.authorId,
      postId: parent.id,
      commentId: comment ? id : undefined,
    },
    select: { id: true },
  });
}
