import type { Prisma } from '@taleshelf/database';
import { entriesOf } from './rules.js';
import { describeWording, textFor } from './wording.js';

/** Ticket status that mirrors where a proposal stands, as for book proposals. */
const ticketStatus: Record<string, string> = {
  PENDING: 'OPEN',
  CHANGES_REQUESTED: 'WAITING',
  APPROVED: 'RESOLVED',
  REJECTED: 'CLOSED',
  WITHDRAWN: 'CLOSED',
};

/**
 * Every list proposal is a support ticket (category LIST_PROPOSAL) that links to its review page.
 * Runs in the transaction of the change, whose caller holds the lock of the proposal.
 */
export async function syncListTicket(
  tx: Prisma.TransactionClient,
  proposalId: string,
  event: { actorId: string | null; action: string },
) {
  const row = await tx.publicListProposal.findUniqueOrThrow({ where: { id: proposalId } });
  const reviewed =
    row.status === 'PENDING' &&
    (await tx.publicListReview.count({
      where: {
        proposalId,
        revision: row.revision,
        OR: [{ reviewerId: { not: row.authorId ?? undefined } }, { admin: true }],
      },
    })) > 0;
  const status = reviewed ? 'IN_PROGRESS' : ticketStatus[row.status]!;
  const label = row.promotion
    ? 'Nutzerliste soll offiziell werden'
    : row.kind === 'OFFICIAL'
      ? row.baseVersion
        ? 'Änderung an offizieller Liste'
        : 'Neue offizielle Liste'
      : row.baseVersion
        ? 'Änderung an Nutzerliste'
        : 'Neue Nutzerliste';
  const title = ('Listenvorschlag: ' + textFor(row, 'de').title + ' · ' + label).slice(0, 160);
  const body = [
    row.reason || 'Ohne Anmerkung eingereicht.',
    entriesOf(row.items).length + ' Titel',
    '',
    describeWording(row),
  ].join('\n');
  const { id: ticketId } = await tx.supportTicket.upsert({
    where: { sourceKey: 'list-proposal:' + proposalId },
    create: {
      kind: 'SUPPORT',
      category: 'LIST_PROPOSAL',
      title,
      body,
      status,
      requesterId: row.authorId,
      targetKind: 'LIST_PROPOSAL',
      targetId: proposalId,
      sourceKey: 'list-proposal:' + proposalId,
    },
    update: { title, body, status, version: { increment: 1 } },
    select: { id: true },
  });
  await tx.supportEvent.create({
    data: { ticketId, actorId: event.actorId, action: event.action.slice(0, 1000) },
  });
}
