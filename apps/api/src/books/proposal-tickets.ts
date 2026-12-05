import type { Prisma } from '@filmary/database';
import {
  bookContributionInput,
  BOOK_COVER_UPLOAD_PATH,
  uploadedCoverIds,
} from '@filmary/contracts';
import type { PrismaClient } from '../platform.js';

type Db = PrismaClient | Prisma.TransactionClient;
/** Ticket status that mirrors where a proposal stands. Drafts have no ticket. */
const ticketStatus: Record<string, string> = {
  PENDING: 'OPEN',
  CHANGES_REQUESTED: 'WAITING',
  APPROVED: 'RESOLVED',
  REJECTED: 'CLOSED',
  WITHDRAWN: 'CLOSED',
};
const kindLabel: Record<string, string> = {
  CREATE: 'Neues Buch',
  EDIT_BOOK: 'Änderung',
  EDIT_WORK: 'Änderung',
  EDIT_EDITION: 'Ausgabe ändern',
  ADD_EDITION: 'Neue Ausgabe',
  EDIT_AUTHOR: 'Autorenseite',
  RESTORE: 'Wiederherstellung',
};
export const proposalSourceKey = (id: string) => 'book-proposal:' + id;

/** Pictures a proposal brings along: uploads and linked character pictures, app paths or URLs. */
export function proposalImages(payload: unknown): string[] {
  const uploads = uploadedCoverIds(payload).map((id) => BOOK_COVER_UPLOAD_PATH + id);
  const linked: string[] = [];
  const walk = (value: unknown, key = '') => {
    if (typeof value === 'string') {
      if (['coverUrl', 'image', 'photoUrl'].includes(key) && /^https:\/\//.test(value))
        linked.push(value);
    } else if (Array.isArray(value)) value.forEach((item) => walk(item, key));
    else if (value && typeof value === 'object')
      for (const [name, item] of Object.entries(value)) walk(item, name);
  };
  walk(payload);
  return [...new Set([...uploads, ...linked])].slice(0, 24);
}

/**
 * Every submitted book proposal is a support ticket (category BOOK_PROPOSAL) that links to its
 * review page, so the team sees it in the support panel. The ticket follows the proposal: open
 * while in review, waiting while changes are requested, resolved or closed once decided. Each call
 * may add an entry to the ticket's history. Drafts stay private and get no ticket.
 */
export async function syncProposalTicket(
  db: Db,
  contributionId: string,
  event?: { actorId: string | null; action: string },
) {
  const row = await db.bookContribution.findUnique({
    where: { id: contributionId },
    include: { work: { select: { title: true } }, bookAuthor: { select: { name: true } } },
  });
  if (!row) return;
  const status = ticketStatus[row.status];
  const sourceKey = proposalSourceKey(row.id);
  const existing = await db.supportTicket.findUnique({
    where: { sourceKey },
    select: { id: true, status: true },
  });
  if (!status && !existing) return;
  const parsed = bookContributionInput.safeParse(row.payload);
  const payload = parsed.success ? parsed.data : null;
  const subject =
    row.work?.title ??
    (payload?.kind === 'CREATE' ? payload.fields.title : null) ??
    row.bookAuthor?.name ??
    'Buch';
  const title = ('Buchvorschlag: ' + subject + ' · ' + (kindLabel[row.kind] ?? row.kind)).slice(
    0,
    160,
  );
  const reason = (payload && 'reason' in payload ? payload.reason : '').trim();
  const body = (reason || 'Ohne Begründung eingereicht.').slice(0, 10000);
  const ticket = existing
    ? await db.supportTicket.update({
        where: { id: existing.id },
        data: {
          title,
          body,
          ...(status && status !== existing.status ? { status } : {}),
          version: { increment: 1 },
        },
        select: { id: true },
      })
    : await db.supportTicket.create({
        data: {
          kind: 'SUPPORT',
          category: 'BOOK_PROPOSAL',
          title,
          body,
          status: status!,
          requesterId: row.authorId,
          targetKind: 'BOOK_PROPOSAL',
          targetId: row.id,
          sourceKey,
        },
        select: { id: true },
      });
  if (event)
    await db.supportEvent.create({
      data: { ticketId: ticket.id, actorId: event.actorId, action: event.action.slice(0, 1000) },
    });
}
