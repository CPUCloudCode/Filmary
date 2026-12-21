import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Redis } from 'ioredis';
import { z } from 'zod';
import {
  BOOK_PROPOSAL_RULE,
  bookContributionInput,
  bookEditionFields,
  bookWorkFields,
  canRequestBookProposalChanges,
  changeSetSize,
  emptyEditionFields,
  emptyWorkFields,
  mergeEdition,
  mergeWork,
  otherMediaSources,
  proposalBookId,
  uploadedCoverIds,
  bookAuthorFields,
  type BookHistory,
  type BookHistoryItem,
  type BookContributionInput,
  type BookContributionItem,
  type BookProposalAuthor,
  type BookProposalDetail,
  type BookProposalReview,
  type bookDecisionInput,
  type bookDraftInput,
  type bookProposalVoteInput,
} from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import { CACHE, DB, LOG, type Logger, type PrismaClient } from '../platform.js';
import { settingsOf } from '../notifications/notifications.module.js';
import { refSelect, toRef } from '../users/access.js';
import { assertCanPublish } from '../users/sanctions.js';
import { bookConflict, bookId } from './catalog.js';
import { BookIngestService } from './ingest.js';
import { rematerializeAuthor } from './author-links.js';
import { editionCard, editionColumns, workCard, workColumns } from './serialization.js';
import { syncProposalTicket } from './proposal-tickets.js';
import {
  canonicalBookIds,
  linkedBookIds,
  linkedOtherSources,
  setLinkedBooks,
  setLinkedOtherSources,
  withSources,
} from './media-source-links.js';

const include = {
  work: true,
  bookAuthor: true,
  author: { select: refSelect },
  edition: { include: { isbns: true } },
  media: { select: { id: true, title: true, type: true } },
  reviews: { include: { reviewer: { select: refSelect } }, orderBy: { createdAt: 'asc' } },
} as const satisfies Prisma.BookContributionInclude;
type Row = Prisma.BookContributionGetPayload<{ include: typeof include }>;
type Tx = Prisma.TransactionClient;
type Roles = { admin: boolean; moderator: boolean };
/** Statuses the author may still edit; PENDING edits work like new commits on a pull request. */
const EDITABLE = ['DRAFT', 'CHANGES_REQUESTED', 'PENDING'];
/** Stored payloads were validated on write; a later schema change must not hide them. */
function payloadOf(value: unknown): BookContributionInput {
  return bookContributionInput.parse(value);
}
/** Latest review per reviewer on the current revision. */
function currentReviews(row: Row) {
  const latest = new Map<string, Row['reviews'][number]>();
  for (const review of row.reviews)
    if (review.revision === row.revision) latest.set(review.reviewerId, review);
  return [...latest.values()];
}
function tally(row: Row) {
  // Own reviews never count, except an admin's (admins may approve their own proposals).
  const current = currentReviews(row).filter(
    (review) => review.reviewerId !== row.authorId || review.admin,
  );
  const approvals = {
    admins: current.filter((review) => review.verdict === 'APPROVE' && review.admin).length,
    moderators: current.filter((review) => review.verdict === 'APPROVE' && !review.admin).length,
  };
  const rejects = {
    admins: current.filter((review) => review.verdict === 'REJECT' && review.admin).length,
    moderators: current.filter((review) => review.verdict === 'REJECT' && !review.admin).length,
  };
  const reached = (value: typeof approvals) =>
    value.admins >= BOOK_PROPOSAL_RULE.admins ||
    value.moderators + value.admins >= BOOK_PROPOSAL_RULE.moderators;
  return { approvals, ready: reached(approvals), rejected: reached(rejects) };
}
function item(row: Row): BookContributionItem {
  const payload = payloadOf(row.payload);
  let current: Record<string, unknown> | null = null;
  if (row.work && (payload.kind === 'EDIT_WORK' || payload.kind === 'EDIT_BOOK')) {
    const card = workCard(row.work) as unknown as Record<string, unknown>;
    const keys = Object.keys(payload.kind === 'EDIT_WORK' ? payload.fields : payload.work);
    current = Object.fromEntries(keys.map((key) => [key, card[key]]));
  } else if (payload.kind === 'EDIT_EDITION' && row.edition) {
    const card = editionCard(row.edition) as unknown as Record<string, unknown>;
    current = Object.fromEntries(Object.keys(payload.fields).map((key) => [key, card[key]]));
  } else if (payload.kind === 'EDIT_AUTHOR' && row.bookAuthor) {
    const author = row.bookAuthor as unknown as Record<string, unknown>;
    current = Object.fromEntries(Object.keys(payload.fields).map((key) => [key, author[key]]));
  }
  const { approvals, ready } = tally(row);
  return {
    id: row.id,
    kind: row.kind,
    bookId: row.workId,
    editionId: row.editionId,
    status: row.status as BookContributionItem['status'],
    revision: row.revision,
    payload,
    author: toRef(row.author),
    reviews: row.reviews.map((review): BookProposalReview => ({
      reviewer: toRef(review.reviewer),
      role: review.admin ? 'ADMIN' : 'MODERATOR',
      verdict: review.verdict as BookProposalReview['verdict'],
      comment: review.comment,
      createdAt: review.createdAt.toISOString(),
      current: review.revision === row.revision,
    })),
    approvals,
    ready: row.status === 'PENDING' && ready,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    appliedPayload: row.appliedPayload ? payloadOf(row.appliedPayload) : null,
    override: row.override,
    current,
    bookTitle:
      row.work?.title ??
      (payload.kind === 'CREATE' ? payload.fields.title : null) ??
      row.bookAuthor?.name ??
      row.media?.title ??
      null,
    media: row.media,
    sources: null,
    authorId: row.bookAuthorId,
    authorName: row.bookAuthor?.name ?? null,
    revertedAt: row.revertedAt?.toISOString() ?? null,
    decisionReason: row.decisionReason,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
  };
}
const target = (input: BookContributionInput) => ({
  workId: proposalBookId(input),
  editionId: input.kind === 'EDIT_EDITION' ? input.editionId : null,
  bookAuthorId:
    input.kind === 'EDIT_AUTHOR'
      ? input.authorId
      : input.kind === 'RESTORE'
        ? input.authorId
        : null,
  targetId: input.kind === 'RESTORE' ? input.contributionId : null,
  mediaId:
    input.kind === 'MEDIA_SOURCE' || input.kind === 'RESTORE' ? (input.mediaId ?? null) : null,
});
/** What a snapshot keeps: the community layer before publishing (one version back). */
const workSnapshot = z.object({
  scope: z.literal('work'),
  bookId: z.uuid(),
  localFields: z.unknown(),
  lockedFields: z.array(z.string()),
  editions: z.array(
    z.object({ id: z.uuid(), localFields: z.unknown(), lockedFields: z.array(z.string()) }),
  ),
  createdEditions: z.array(z.uuid()).default([]),
});
const authorSnapshot = z.object({
  scope: z.literal('author'),
  authorId: z.uuid(),
  localFields: z.unknown(),
  lockedFields: z.array(z.string()),
});
const mediaSnapshot = z.object({
  scope: z.literal('media'),
  mediaId: z.uuid(),
  books: z.array(z.uuid()),
  other: otherMediaSources.optional(),
});
const snapshotSchema = z.discriminatedUnion('scope', [workSnapshot, authorSnapshot, mediaSnapshot]);
/** Changed fields of a published proposal, for the public history. */
function summary(payload: BookContributionInput) {
  switch (payload.kind) {
    case 'CREATE':
      return { fields: ['created'], editions: 0, newEditions: payload.edition ? 1 : 0 };
    case 'EDIT_WORK':
      return { fields: Object.keys(payload.fields), editions: 0, newEditions: 0 };
    case 'EDIT_EDITION':
      return { fields: [], editions: 1, newEditions: 0 };
    case 'ADD_EDITION':
      return { fields: [], editions: 0, newEditions: 1 };
    case 'EDIT_BOOK':
      return {
        fields: Object.keys(payload.work),
        editions: payload.editions.length,
        newEditions: payload.newEditions.length,
      };
    case 'EDIT_AUTHOR':
      return { fields: Object.keys(payload.fields), editions: 0, newEditions: 0 };
    case 'RESTORE':
      return { fields: [], editions: 0, newEditions: 0 };
    case 'MEDIA_SOURCE':
      return { fields: ['basedOn'], editions: 0, newEditions: 0 };
  }
}
const sameTarget = (a: BookContributionInput, b: BookContributionInput) =>
  a.kind === b.kind && JSON.stringify(target(a)) === JSON.stringify(target(b));
const fingerprint = (title: string, authors: string[]) =>
  title.toLocaleLowerCase() +
  ':' +
  authors
    .map((name) => name.toLocaleLowerCase())
    .sort()
    .join('|');
export const DRAFT_LIMIT = 30;

@Injectable()
export class BookContributionsService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(BookIngestService) private readonly ingest: BookIngestService,
    @Inject(LOG) private readonly log: Logger,
  ) {}
  /** Mirrors a proposal into its support ticket; a failure never blocks the proposal itself. */
  private async ticket(id: string, actorId: string | null, action: string) {
    await this.db
      .$transaction((tx) => syncProposalTicket(tx, id, { actorId, action }))
      .catch(() => this.log.warn('Book proposal ticket sync failed'));
  }
  /** Submissions (not draft saves) count towards 20 per account and day. */
  private async countSubmission(userId: string) {
    const count = Number(
      await this.redis.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],86400) end; return n",
        1,
        'books:contributions:' + userId,
      ),
    );
    if (count > 20) throw new HttpException('Maximal 20 Buchvorschläge pro Tag.', 429);
  }
  /**
   * Single-field proposals must start from the current revision. Change sets from the edit page
   * set explicit values and are compared with the live data at review time, so background source
   * refreshes do not invalidate them.
   */
  private async checkTarget(input: BookContributionInput) {
    if (input.kind === 'CREATE') return;
    if (input.kind === 'RESTORE')
      throw new ForbiddenException(
        'Wiederherstellen beantragt die Moderation im Änderungsverlauf.',
      );
    if (input.kind === 'MEDIA_SOURCE') {
      if (!(await this.db.media.count({ where: { id: input.mediaId } })))
        throw new NotFoundException('Titel nicht gefunden.');
      const known = await this.db.bookWork.count({ where: { id: { in: input.books } } });
      if (known !== input.books.length)
        throw new BadRequestException('Unbekanntes Buch. Bitte erneut auswählen.');
      const current = await linkedBookIds(this.db, input.mediaId);
      const currentOther = input.other && (await linkedOtherSources(this.db, input.mediaId));
      if (
        current.join() === input.books.join() &&
        (!input.other || JSON.stringify(currentOther) === JSON.stringify(input.other))
      )
        throw new BadRequestException('Der Vorschlag enthält keine Änderung.');
      return;
    }
    if (input.kind === 'EDIT_AUTHOR') {
      if (!changeSetSize(input) || !Object.keys(input.fields).length)
        throw new BadRequestException('Der Vorschlag enthält keine Änderung.');
      if (!(await this.db.bookAuthor.count({ where: { id: input.authorId } })))
        throw new NotFoundException('Autor:in nicht gefunden.');
      return;
    }
    if (input.kind === 'EDIT_BOOK') {
      if (input.reason.trim().length < 5)
        throw new BadRequestException('Bitte kurz beschreiben, was du geändert hast.');
      if (!changeSetSize(input))
        throw new BadRequestException('Der Entwurf enthält keine Änderung.');
      if (!(await this.db.bookWork.count({ where: { id: input.bookId } })))
        throw new NotFoundException('Buch nicht gefunden.');
      return;
    }
    const found =
      input.kind === 'EDIT_EDITION'
        ? await this.db.bookEdition.findFirst({
            where: { id: input.editionId, workId: input.bookId },
          })
        : await this.db.bookWork.findUnique({ where: { id: input.bookId } });
    if (!found) throw new NotFoundException();
    if (found.revision !== input.baseRevision)
      throw new ConflictException('Die Metadaten wurden inzwischen geändert. Bitte neu laden.');
  }
  /** Uploaded covers in a proposal must be the author's own (or already public). */
  private async checkCovers(userId: string, payload: BookContributionInput) {
    const ids = uploadedCoverIds(payload);
    if (!ids.length) return;
    const known = await this.db.bookCoverUpload.count({
      where: { id: { in: ids }, OR: [{ uploaderId: userId }, { published: true }] },
    });
    if (known !== ids.length)
      throw new BadRequestException('Unbekanntes Cover. Bitte erneut hochladen.');
  }
  async submit(userId: string, input: BookContributionInput) {
    await assertCanPublish(this.db, userId);
    await this.checkTarget(input);
    await this.checkCovers(userId, input);
    await this.countSubmission(userId);
    const created = await this.db.bookContribution.create({
      data: {
        authorId: userId,
        kind: input.kind,
        ...target(input),
        payload: input,
        submittedAt: new Date(),
      },
      include,
    });
    await this.ticket(created.id, userId, 'Vorschlag eingereicht');
    return item(created);
  }
  /** The own change set of a book on the edit page: draft, sent back or in review. */
  async ownChangeSet(userId: string, workId: string) {
    const row = await this.db.bookContribution.findFirst({
      where: {
        authorId: userId,
        workId: bookId(workId),
        kind: 'EDIT_BOOK',
        status: { in: EDITABLE },
      },
      orderBy: { updatedAt: 'desc' },
      include,
    });
    return row ? item(row) : null;
  }
  /**
   * Drafts are private and can be saved any number of times; nothing official changes. Saving a
   * proposal in review is a new revision: earlier approvals no longer count.
   */
  async saveDraft(userId: string, id: string | null, input: z.infer<typeof bookDraftInput>) {
    await this.checkCovers(userId, input.payload);
    if (
      input.payload.kind === 'EDIT_AUTHOR' ||
      input.payload.kind === 'RESTORE' ||
      input.payload.kind === 'MEDIA_SOURCE'
    )
      throw new BadRequestException('Für diese Art gibt es keine Entwürfe.');
    if (input.payload.kind !== 'CREATE') {
      const exists =
        input.payload.kind === 'EDIT_EDITION'
          ? await this.db.bookEdition.count({
              where: { id: input.payload.editionId, workId: input.payload.bookId },
            })
          : await this.db.bookWork.count({ where: { id: input.payload.bookId } });
      if (!exists) throw new NotFoundException('Buch nicht gefunden.');
    }
    if (id === null) {
      if (input.revision !== null)
        throw new BadRequestException('Neue Entwürfe beginnen ohne Revision.');
      if (
        input.payload.kind === 'EDIT_BOOK' &&
        (await this.ownChangeSet(userId, input.payload.bookId))
      )
        throw new ConflictException(
          'Für dieses Buch gibt es schon deinen Entwurf. Bitte neu laden.',
        );
      const drafts = await this.db.bookContribution.count({
        where: { authorId: userId, status: 'DRAFT' },
      });
      if (drafts >= DRAFT_LIMIT)
        throw new HttpException('Maximal ' + DRAFT_LIMIT + ' offene Entwürfe.', 429);
      return item(
        await this.db.bookContribution.create({
          data: {
            authorId: userId,
            kind: input.payload.kind,
            status: 'DRAFT',
            ...target(input.payload),
            payload: input.payload,
          },
          include,
        }),
      );
    }
    const draft = await this.db.bookContribution.findFirst({
      where: { id: bookId(id), authorId: userId, status: { in: EDITABLE } },
    });
    if (!draft) throw new NotFoundException('Entwurf nicht gefunden.');
    if (!sameTarget(payloadOf(draft.payload), input.payload))
      throw new BadRequestException('Art und Ziel eines Entwurfs bleiben gleich.');
    // Under review the change set must stay submittable.
    if (draft.status === 'PENDING') await this.checkTarget(input.payload);
    const changed = await this.db.bookContribution.updateMany({
      where: { id, authorId: userId, status: draft.status, revision: input.revision ?? -1 },
      data: { payload: input.payload, revision: { increment: 1 } },
    });
    if (!changed.count)
      throw new ConflictException('Der Entwurf wurde inzwischen geändert. Bitte neu laden.');
    if (draft.status === 'PENDING')
      await this.ticket(id, userId, 'Neue Revision – bisherige Zustimmungen zählen nicht mehr');
    return this.get(userId, id, false);
  }
  async submitDraft(userId: string, id: string, revision: number) {
    await assertCanPublish(this.db, userId);
    const draft = await this.db.bookContribution.findFirst({
      where: { id: bookId(id), authorId: userId, status: { in: ['DRAFT', 'CHANGES_REQUESTED'] } },
    });
    if (!draft) throw new NotFoundException('Entwurf nicht gefunden.');
    if (draft.revision !== revision)
      throw new ConflictException('Der Entwurf wurde inzwischen geändert. Bitte neu laden.');
    await this.checkTarget(payloadOf(draft.payload));
    await this.countSubmission(userId);
    const changed = await this.db.bookContribution.updateMany({
      where: { id, authorId: userId, status: draft.status, revision },
      data: {
        status: 'PENDING',
        submittedAt: draft.submittedAt ?? new Date(),
        revision: { increment: 1 },
        decisionReason: null,
      },
    });
    if (!changed.count) throw new ConflictException('Der Entwurf wurde inzwischen geändert.');
    await this.ticket(
      id,
      userId,
      draft.status === 'CHANGES_REQUESTED'
        ? 'Überarbeitet erneut eingereicht'
        : 'Vorschlag eingereicht',
    );
    return this.get(userId, id, false);
  }
  async get(userId: string, id: string, moderator: boolean) {
    const row = await this.db.bookContribution.findUnique({ where: { id: bookId(id) }, include });
    // Drafts stay private, also towards moderators.
    if (!row || (row.authorId !== userId && (!moderator || row.status === 'DRAFT')))
      throw new NotFoundException('Vorschlag nicht gefunden.');
    return (await withSources(this.db, [item(row)]))[0]!;
  }
  async list(page: number, authorId?: string, status?: BookContributionItem['status']) {
    const rows = await this.db.bookContribution.findMany({
      where: authorId
        ? { authorId, ...(status ? { status } : {}) }
        : { status: status === 'CHANGES_REQUESTED' ? 'CHANGES_REQUESTED' : 'PENDING' },
      orderBy: authorId
        ? [{ updatedAt: 'desc' }, { id: 'asc' }]
        : [{ submittedAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * 20,
      take: 21,
      include,
    });
    return {
      items: await withSources(this.db, rows.slice(0, 20).map(item)),
      nextPage: rows.length > 20 ? page + 1 : null,
    };
  }
  /** Pending proposals are withdrawn (kept for the record); drafts are simply deleted. */
  async withdraw(userId: string, id: string) {
    const draft = await this.db.bookContribution.deleteMany({
      where: { id: bookId(id), authorId: userId, status: 'DRAFT' },
    });
    if (draft.count) return;
    const result = await this.db.bookContribution.updateMany({
      where: { id, authorId: userId, status: { in: ['PENDING', 'CHANGES_REQUESTED'] } },
      data: { status: 'WITHDRAWN', resolvedAt: new Date() },
    });
    if (!result.count) throw new NotFoundException('Offener Vorschlag nicht gefunden.');
    await this.ticket(id, userId, 'Zurückgezogen');
  }

  /* ───────────── Review (pull-request style) ───────────── */

  /** Who proposes: membership, earlier proposals and community engagement in a few numbers. */
  private async author(userId: string): Promise<BookProposalAuthor> {
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { ...refSelect, createdAt: true },
    });
    const [total, approved, rejected, bookReviews, filmReviews, posts, comments, films, books] =
      await this.db.$transaction([
        this.db.bookContribution.count({ where: { authorId: userId, status: { not: 'DRAFT' } } }),
        this.db.bookContribution.count({ where: { authorId: userId, status: 'APPROVED' } }),
        this.db.bookContribution.count({ where: { authorId: userId, status: 'REJECTED' } }),
        this.db.bookReview.count({ where: { authorId: userId, published: true } }),
        this.db.review.count({ where: { authorId: userId } }),
        this.db.communityPost.count({ where: { authorId: userId } }),
        this.db.communityComment.count({ where: { authorId: userId } }),
        this.db.userMediaEntry.count({ where: { userId } }),
        this.db.bookEntry.count({ where: { userId } }),
      ]);
    return {
      user: toRef(user),
      memberSince: user.createdAt.toISOString(),
      contributions: { total, approved, rejected },
      bookReviews,
      filmReviews,
      communityPosts: posts,
      communityComments: comments,
      libraryEntries: films + books,
    };
  }
  async detail(userId: string, roles: Roles, id: string): Promise<BookProposalDetail> {
    const row = await this.db.bookContribution.findUnique({ where: { id: bookId(id) }, include });
    const reviewer = roles.admin || roles.moderator;
    if (!row || (row.authorId !== userId && (!reviewer || row.status === 'DRAFT')))
      throw new NotFoundException('Vorschlag nicht gefunden.');
    const restored = row.targetId
      ? await this.db.bookContribution.findUnique({ where: { id: row.targetId }, include })
      : null;
    const [value, target] = await withSources(this.db, [
      item(row),
      ...(restored ? [item(restored)] : []),
    ]);
    return {
      item: value!,
      target: target ?? null,
      author: await this.author(row.authorId),
      // Moderators never review their own proposals; admins may (their approval alone publishes).
      canReview: reviewer && (row.authorId !== userId || roles.admin) && row.status === 'PENDING',
      canPublish: reviewer && value!.ready,
    };
  }
  /** In-app notice for the author (respects the BOOK_PROPOSAL setting). */
  private async notice(
    tx: Tx,
    row: { id: string; authorId: string },
    actorId: string,
    event: 'PUBLISHED' | 'CHANGES_REQUESTED' | 'REJECTED',
  ) {
    if (row.authorId === actorId) return;
    const recipient = await tx.user.findUnique({
      where: { id: row.authorId },
      select: { notificationSettings: true },
    });
    if (!recipient || !settingsOf(recipient.notificationSettings).BOOK_PROPOSAL.app) return;
    await tx.notification.create({
      data: {
        userId: row.authorId,
        actorId,
        type: 'BOOK_PROPOSAL',
        bookContributionId: row.id,
        proposalEvent: event,
      },
    });
  }
  /**
   * A review of the current revision. Requesting changes sends the change set back to its author;
   * a rejection needs the same weight as an approval (one admin or two moderators).
   */
  async vote(
    reviewerId: string,
    roles: Roles,
    id: string,
    input: z.infer<typeof bookProposalVoteInput>,
  ) {
    if (!roles.admin && !roles.moderator)
      throw new ForbiddenException('Moderationsrolle erforderlich.');
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "BookContribution" WHERE id = ${bookId(id)}::uuid FOR UPDATE`;
      const row = await tx.bookContribution.findUnique({ where: { id } });
      if (!row || row.status === 'DRAFT') throw new NotFoundException('Vorschlag nicht gefunden.');
      if (row.status !== 'PENDING')
        throw new ConflictException('Der Vorschlag ist gerade nicht in Prüfung.');
      if (row.authorId === reviewerId && !roles.admin)
        throw new ForbiddenException('Eigene Vorschläge prüfen andere.');
      if (input.revision !== undefined && input.revision !== row.revision)
        throw new ConflictException('Der Vorschlag wurde inzwischen geändert. Bitte neu laden.');
      if (input.verdict === 'REQUEST_CHANGES' && !canRequestBookProposalChanges(row.kind))
        throw new BadRequestException(
          'Dieser Vorschlag kann nur angenommen oder abgelehnt werden.',
        );
      await tx.bookContributionReview.upsert({
        where: {
          contributionId_reviewerId_revision: {
            contributionId: id,
            reviewerId,
            revision: row.revision,
          },
        },
        create: {
          contributionId: id,
          reviewerId,
          revision: row.revision,
          verdict: input.verdict,
          comment: input.comment,
          admin: roles.admin,
        },
        update: { verdict: input.verdict, comment: input.comment, admin: roles.admin },
      });
      const fresh = (await tx.bookContribution.findUnique({ where: { id }, include }))!;
      if (input.verdict === 'REQUEST_CHANGES') {
        await tx.bookContribution.update({
          where: { id },
          data: { status: 'CHANGES_REQUESTED', decisionReason: input.comment },
        });
        await this.notice(tx, row, reviewerId, 'CHANGES_REQUESTED');
      } else if (input.verdict === 'REJECT' && tally(fresh).rejected) {
        await tx.bookContribution.update({
          where: { id },
          data: {
            status: 'REJECTED',
            reviewerId,
            decisionReason: input.comment,
            resolvedAt: new Date(),
          },
        });
        await this.notice(tx, row, reviewerId, 'REJECTED');
      }
      await tx.auditEvent.create({
        data: {
          userId: reviewerId,
          action: 'books.contribution.review-' + input.verdict.toLowerCase() + ':' + id,
        },
      });
    });
    const verdict = {
      APPROVE: 'Zustimmung',
      REQUEST_CHANGES: 'Änderungen angefordert',
      REJECT: 'Ablehnung',
    }[input.verdict];
    await this.ticket(
      id,
      reviewerId,
      verdict +
        ' (' +
        (roles.admin ? 'Admin' : 'Moderation') +
        ')' +
        (input.comment ? ': ' + input.comment : ''),
    );
    return this.detail(reviewerId, roles, id);
  }
  /** After enough approvals a moderator or admin publishes; the author is notified. */
  async publish(
    userId: string,
    roles: Roles,
    id: string,
    reason: string,
    override = false,
    revision?: number,
  ) {
    if (!roles.admin && !roles.moderator)
      throw new ForbiddenException('Moderationsrolle erforderlich.');
    try {
      await this.db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "BookContribution" WHERE id = ${bookId(id)}::uuid FOR UPDATE`;
          const row = await tx.bookContribution.findUnique({ where: { id }, include });
          if (!row || row.status !== 'PENDING')
            throw new ConflictException('Der Vorschlag ist nicht zur Veröffentlichung bereit.');
          if (revision !== undefined && revision !== row.revision)
            throw new ConflictException(
              'Der Vorschlag wurde inzwischen geändert. Bitte neu laden.',
            );
          if (!tally(row).ready)
            throw new ConflictException(
              'Für die Veröffentlichung fehlen noch Freigaben (2 Moderator:innen oder 1 Admin).',
            );
          const payload = payloadOf(row.payload);
          await assertCanPublish(tx, row.authorId);
          // Restores are checked before anything changes; every other change keeps a snapshot.
          if (payload.kind === 'RESTORE') await this.restorable(tx, payload.contributionId);
          const before = await this.snapshotOf(tx, payload);
          const resolved = await tx.bookContribution.updateMany({
            where: { id, status: 'PENDING', revision: row.revision },
            data: {
              status: 'APPROVED',
              reviewerId: userId,
              resolvedAt: new Date(),
              decisionReason: reason,
              override: override || (payload.kind === 'EDIT_BOOK' && payload.override.length > 0),
            },
          });
          if (!resolved.count)
            throw new ConflictException('Der Vorschlag wurde inzwischen geändert.');
          await this.apply(tx, id, payload, override);
          if (before) {
            const after =
              before.scope === 'work'
                ? await tx.bookEdition.findMany({
                    where: { workId: before.bookId },
                    select: { id: true },
                  })
                : [];
            const snapshot = {
              ...before,
              ...(before.scope === 'work'
                ? {
                    createdEditions: after
                      .map((edition) => edition.id)
                      .filter((editionId) => !before.editions.some((old) => old.id === editionId)),
                  }
                : {}),
            };
            await tx.bookContribution.update({
              where: { id },
              data: { snapshot: snapshot as Prisma.InputJsonValue },
            });
          }
          // Covers of a published proposal become public.
          const covers = uploadedCoverIds(payload);
          if (covers.length)
            await tx.bookCoverUpload.updateMany({
              where: { id: { in: covers } },
              data: { published: true },
            });
          await this.notice(tx, row, userId, 'PUBLISHED');
          await tx.auditEvent.create({
            data: { userId, action: 'books.contribution.publish:' + id },
          });
        },
        { timeout: 20000 },
      );
    } catch (error) {
      return bookConflict(error);
    }
    await this.ticket(id, userId, 'Veröffentlicht: ' + reason);
    return this.detail(userId, roles, id);
  }
  /**
   * Older one-step API: an approval counts as a review and publishes once the rule is met; a
   * rejection counts as a rejecting review. Moderator rewrites are replaced by "request changes".
   */
  async decide(
    reviewerId: string,
    roles: Roles,
    id: string,
    decision: z.infer<typeof bookDecisionInput>,
  ) {
    if (decision.payload)
      throw new BadRequestException(
        'Korrekturen bitte über „Änderungen anfordern“ an die einreichende Person geben.',
      );
    const detail = await this.vote(reviewerId, roles, id, {
      verdict: decision.action === 'APPROVE' ? 'APPROVE' : 'REJECT',
      comment: decision.reason,
    });
    if (decision.action === 'APPROVE' && detail.item.ready)
      return (
        await this.publish(
          reviewerId,
          roles,
          id,
          decision.reason,
          decision.override,
          detail.item.revision,
        )
      ).item;
    return detail.item;
  }

  /* ───────────── History and restoring one version back ───────────── */

  private async snapshotOf(tx: Tx, payload: BookContributionInput) {
    if (payload.kind === 'CREATE' || payload.kind === 'RESTORE') return null;
    if (payload.kind === 'MEDIA_SOURCE') {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'media-source:' + payload.mediaId}, 0))`;
      return {
        scope: 'media' as const,
        mediaId: payload.mediaId,
        books: await linkedBookIds(tx, payload.mediaId),
        other: await linkedOtherSources(tx, payload.mediaId),
      };
    }
    if (payload.kind === 'EDIT_AUTHOR') {
      const author = await tx.bookAuthor.findUnique({
        where: { id: payload.authorId },
        select: { localFields: true, lockedFields: true },
      });
      return author
        ? {
            scope: 'author' as const,
            authorId: payload.authorId,
            localFields: author.localFields,
            lockedFields: author.lockedFields,
          }
        : null;
    }
    const work = await tx.bookWork.findUnique({
      where: { id: payload.bookId },
      select: { localFields: true, lockedFields: true },
    });
    if (!work) return null;
    const editions = await tx.bookEdition.findMany({
      where: { workId: payload.bookId },
      select: { id: true, localFields: true, lockedFields: true },
    });
    return {
      scope: 'work' as const,
      bookId: payload.bookId,
      localFields: work.localFields,
      lockedFields: work.lockedFields,
      editions,
      createdEditions: [] as string[],
    };
  }
  /** Only the latest published change of a book or author can be restored, and only once. */
  private async restorable(db: Tx | PrismaClient, contributionId: string, exceptId?: string) {
    const row = await db.bookContribution.findUnique({ where: { id: contributionId } });
    if (!row || row.status !== 'APPROVED' || !row.resolvedAt)
      throw new NotFoundException('Veröffentlichte Änderung nicht gefunden.');
    if (row.kind === 'CREATE' || row.kind === 'RESTORE' || !row.snapshot)
      throw new ConflictException('Diese Änderung lässt sich nicht wiederherstellen.');
    if (row.revertedAt) throw new ConflictException('Diese Änderung wurde schon zurückgesetzt.');
    const later = await db.bookContribution.count({
      where: {
        status: 'APPROVED',
        resolvedAt: { gt: row.resolvedAt },
        ...(exceptId ? { id: { not: exceptId } } : {}),
        ...(row.mediaId
          ? { mediaId: row.mediaId }
          : row.workId
            ? { workId: row.workId }
            : { bookAuthorId: row.bookAuthorId }),
      },
    });
    if (later)
      throw new ConflictException(
        'Danach wurde schon weiter geändert. Nur die letzte Änderung lässt sich wiederherstellen.',
      );
    return { row, snapshot: snapshotSchema.parse(row.snapshot) };
  }
  /** Moderation asks to restore the state before a published change; it is reviewed like others. */
  async requestRestore(userId: string, roles: Roles, contributionId: string, reason: string) {
    if (!roles.admin && !roles.moderator)
      throw new ForbiddenException('Moderationsrolle erforderlich.');
    const { row } = await this.restorable(this.db, bookId(contributionId));
    const open = await this.db.bookContribution.count({
      where: {
        targetId: row.id,
        kind: 'RESTORE',
        status: { in: ['PENDING', 'CHANGES_REQUESTED'] },
      },
    });
    if (open) throw new ConflictException('Für diese Änderung läuft schon eine Wiederherstellung.');
    const payload: BookContributionInput = {
      kind: 'RESTORE',
      contributionId: row.id,
      bookId: row.workId,
      authorId: row.bookAuthorId,
      mediaId: row.mediaId,
      reason,
    };
    const created = await this.db.bookContribution.create({
      data: {
        authorId: userId,
        kind: 'RESTORE',
        ...target(payload),
        payload,
        submittedAt: new Date(),
      },
      include,
    });
    await this.db.auditEvent.create({
      data: { userId, action: 'books.contribution.restore-request:' + row.id },
    });
    await this.ticket(created.id, userId, 'Wiederherstellung beantragt');
    return item(created);
  }
  private async applyRestore(tx: Tx, contributionId: string, restoreId: string) {
    const target = await tx.bookContribution.findUnique({
      where: { id: contributionId },
      select: { mediaId: true },
    });
    if (target?.mediaId)
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'media-source:' + target.mediaId}, 0))`;
    const { row, snapshot } = await this.restorable(tx, contributionId, restoreId);
    if (snapshot.scope === 'media') {
      // Books removed from the catalog since then cannot come back.
      const requested = await canonicalBookIds(tx, snapshot.books);
      const known = await tx.bookWork.findMany({
        where: { id: { in: requested } },
        select: { id: true },
      });
      const ids = new Set(known.map((book) => book.id));
      await setLinkedBooks(
        tx,
        snapshot.mediaId,
        requested.filter((id) => ids.has(id)),
      );
      await setLinkedOtherSources(tx, snapshot.mediaId, snapshot.other);
    } else if (snapshot.scope === 'author') {
      await tx.bookAuthor.update({
        where: { id: snapshot.authorId },
        data: {
          localFields: (snapshot.localFields ?? {}) as Prisma.InputJsonValue,
          lockedFields: snapshot.lockedFields,
          revision: { increment: 1 },
        },
      });
      await rematerializeAuthor(tx, snapshot.authorId);
    } else {
      await this.lockWork(tx, snapshot.bookId);
      await tx.bookWork.update({
        where: { id: snapshot.bookId },
        data: {
          localFields: (snapshot.localFields ?? {}) as Prisma.InputJsonValue,
          lockedFields: snapshot.lockedFields,
          revision: { increment: 1 },
        },
      });
      for (const edition of snapshot.editions)
        await tx.bookEdition.updateMany({
          where: { id: edition.id, workId: snapshot.bookId },
          data: {
            localFields: (edition.localFields ?? {}) as Prisma.InputJsonValue,
            lockedFields: edition.lockedFields,
            revision: { increment: 1 },
          },
        });
      // Editions the change created go away again, unless readers already use them.
      for (const editionId of snapshot.createdEditions) {
        const used =
          (await tx.bookEntry.count({ where: { editionId } })) +
          (await tx.bookContribution.count({ where: { editionId, kind: 'EDIT_EDITION' } }));
        if (used) continue;
        await tx.bookContribution.updateMany({ where: { editionId }, data: { editionId: null } });
        await tx.bookEdition.deleteMany({ where: { id: editionId, workId: snapshot.bookId } });
      }
      await this.ingest.rematerialize(tx, snapshot.bookId);
    }
    await tx.bookContribution.update({ where: { id: row.id }, data: { revertedAt: new Date() } });
  }
  /** Published changes of a book or author page, newest first, with the reasons given. */
  async history(
    scope: { workId: string } | { authorId: string } | { mediaId: string },
  ): Promise<BookHistory> {
    const where =
      'workId' in scope
        ? { workId: bookId(scope.workId) }
        : 'mediaId' in scope
          ? { mediaId: scope.mediaId }
          : { bookAuthorId: scope.authorId };
    const rows = await this.db.bookContribution.findMany({
      where: { ...where, status: 'APPROVED' },
      orderBy: [{ resolvedAt: 'desc' }, { id: 'desc' }],
      take: 50,
      include,
    });
    const open = await this.db.bookContribution.findMany({
      where: {
        ...where,
        kind: 'RESTORE',
        status: { in: ['PENDING', 'CHANGES_REQUESTED'] },
      },
      select: { id: true, targetId: true },
    });
    return {
      lastChangedAt: rows[0]?.resolvedAt?.toISOString() ?? null,
      items: rows.map((row, index): BookHistoryItem => {
        const payload = payloadOf(row.payload);
        return {
          id: row.id,
          kind: row.kind,
          author: toRef(row.author),
          reason: payload.reason,
          ...summary(payload),
          publishedAt: row.resolvedAt!.toISOString(),
          publishReason: row.decisionReason,
          reviews: currentReviews(row).map((review) => ({
            role: review.admin ? 'ADMIN' : 'MODERATOR',
            verdict: review.verdict,
            comment: review.comment,
            createdAt: review.createdAt.toISOString(),
          })),
          revertedAt: row.revertedAt?.toISOString() ?? null,
          restorable:
            index === 0 &&
            !row.revertedAt &&
            !!row.snapshot &&
            row.kind !== 'CREATE' &&
            row.kind !== 'RESTORE',
          restoreId: open.find((item) => item.targetId === row.id)?.id ?? null,
          restores: payload.kind === 'RESTORE' ? payload.contributionId : null,
        };
      }),
    };
  }

  /* ───────────── Applying approved changes ───────────── */

  private async lockWork(tx: Tx, workId: string) {
    const parent = await tx.bookWork.findUnique({
      where: { id: workId },
      select: { openLibraryId: true },
    });
    if (!parent) throw new NotFoundException();
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'book:' + (parent.openLibraryId ?? 'local:' + workId)}, 0))`;
  }
  private async addIsbns(tx: Tx, editionId: string, isbns: string[]) {
    for (const isbn of [...new Set(isbns)]) {
      const known = await tx.bookIsbn.findUnique({ where: { isbn } });
      if (known && known.editionId !== editionId)
        throw new ConflictException(
          'Die ISBN gehört bereits zu einer anderen Ausgabe. Eine redaktionelle Zuordnung ist erforderlich.',
        );
      if (!known) await tx.bookIsbn.create({ data: { isbn, editionId } });
    }
  }
  private async createEdition(
    tx: Tx,
    workId: string,
    values: Partial<z.infer<typeof bookEditionFields>>,
    isbns: string[],
  ) {
    const fields = bookEditionFields.parse({ ...emptyEditionFields, ...values });
    const edition = await tx.bookEdition.create({
      data: {
        workId,
        ...editionColumns(fields),
        localFields: fields,
        fieldSources: mergeEdition([], fields).sources,
      },
    });
    await this.addIsbns(tx, edition.id, isbns);
    return edition;
  }
  /**
   * Approved values become local fields. They fill what the sources lack; fields approved with
   * priority (override) win over the sources too. Materialized by the same merge as imports.
   */
  private async apply(tx: Tx, id: string, input: BookContributionInput, override = false) {
    if (input.kind === 'CREATE') {
      const fields = bookWorkFields.parse({ ...emptyWorkFields, ...input.fields });
      const key = fingerprint(fields.title, fields.authors);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'book:create:' + key}, 0))`;
      const candidates = await tx.bookWork.findMany({
        where: { title: { equals: fields.title, mode: 'insensitive' } },
        select: { title: true, authors: true },
      });
      if (candidates.some((candidate) => fingerprint(candidate.title, candidate.authors) === key))
        throw new ConflictException('Dieses Werk ist bereits im lokalen Katalog vorhanden.');
      const work = await tx.bookWork.create({
        // Origins are set right away, so the new work keeps revision 1 after materializing.
        data: {
          ...workColumns(fields),
          localFields: fields,
          fieldSources: mergeWork([], fields).sources,
        },
      });
      const edition = input.edition
        ? await this.createEdition(tx, work.id, input.edition.fields, input.edition.isbns)
        : null;
      await this.ingest.rematerialize(tx, work.id);
      await tx.bookContribution.update({
        where: { id },
        data: { workId: work.id, editionId: edition?.id ?? null },
      });
      return;
    }
    if (input.kind === 'RESTORE') return this.applyRestore(tx, input.contributionId, id);
    if (input.kind === 'MEDIA_SOURCE') {
      await setLinkedBooks(tx, input.mediaId, input.books);
      return setLinkedOtherSources(tx, input.mediaId, input.other);
    }
    if (input.kind === 'EDIT_AUTHOR') {
      const author = await tx.bookAuthor.findUnique({ where: { id: input.authorId } });
      if (!author) throw new NotFoundException('Autor:in nicht gefunden.');
      const patch = bookAuthorFields.partial().parse(input.fields);
      const local = { ...bookAuthorFields.partial().parse(author.localFields), ...patch };
      const locked = [
        ...new Set([...author.lockedFields, ...input.override.filter((key) => key in patch)]),
      ];
      await tx.bookAuthor.update({
        where: { id: author.id },
        data: { localFields: local, lockedFields: locked, revision: { increment: 1 } },
      });
      await rematerializeAuthor(tx, author.id);
      return;
    }
    await this.lockWork(tx, input.bookId);
    if (input.kind === 'EDIT_BOOK') {
      const work = await tx.bookWork.findUnique({ where: { id: input.bookId } });
      if (!work) throw new NotFoundException('Buch nicht gefunden.');
      if (Object.keys(input.work).length) {
        const patch = bookWorkFields.partial().parse(input.work);
        const local = { ...bookWorkFields.partial().parse(work.localFields), ...patch };
        const requested = input.override.filter((key) => key in patch);
        const locked = [...new Set([...work.lockedFields, ...requested])];
        await tx.bookWork.update({
          where: { id: work.id },
          data: { localFields: local, lockedFields: locked, revision: { increment: 1 } },
        });
      }
      for (const change of input.editions) {
        const edition = await tx.bookEdition.findFirst({
          where: { id: change.editionId, workId: work.id },
        });
        if (!edition || !Object.keys(change.fields).length) continue;
        const local = {
          ...bookEditionFields.partial().parse(edition.localFields),
          ...bookEditionFields.partial().parse(change.fields),
        };
        await tx.bookEdition.update({
          where: { id: edition.id },
          data: { localFields: local, revision: { increment: 1 } },
        });
      }
      for (const created of input.newEditions)
        await this.createEdition(tx, work.id, created.fields, created.isbns);
      await this.ingest.rematerialize(tx, work.id);
      return;
    }
    if (input.kind === 'ADD_EDITION') {
      const work = await tx.bookWork.findUnique({ where: { id: input.bookId } });
      if (!work || work.revision !== input.baseRevision)
        throw new ConflictException('Das Werk wurde inzwischen geändert.');
      const edition = await this.createEdition(tx, input.bookId, input.fields, input.isbns);
      await this.ingest.rematerialize(tx, input.bookId);
      await tx.bookContribution.update({ where: { id }, data: { editionId: edition.id } });
      return;
    }
    if (input.kind === 'EDIT_WORK') {
      const work = await tx.bookWork.findUnique({ where: { id: input.bookId } });
      if (!work || work.revision !== input.baseRevision)
        throw new ConflictException(
          'Das Werk wurde inzwischen geändert. Bitte einen neuen Vorschlag erstellen.',
        );
      const local = { ...bookWorkFields.partial().parse(work.localFields), ...input.fields };
      // Without override the approved values only fill gaps the sources leave.
      const locked = override
        ? [...new Set([...work.lockedFields, ...Object.keys(input.fields)])]
        : work.lockedFields;
      const changed = await tx.bookWork.updateMany({
        where: { id: input.bookId, revision: input.baseRevision },
        data: { localFields: local, lockedFields: locked, revision: { increment: 1 } },
      });
      if (!changed.count) throw new ConflictException('Das Werk wurde inzwischen geändert.');
      await this.ingest.rematerialize(tx, input.bookId);
      return;
    }
    const edition = await tx.bookEdition.findFirst({
      where: { id: input.editionId, workId: input.bookId },
    });
    if (!edition || edition.revision !== input.baseRevision)
      throw new ConflictException('Die Ausgabe wurde inzwischen geändert.');
    const local = { ...bookEditionFields.partial().parse(edition.localFields), ...input.fields };
    const locked = override
      ? [...new Set([...edition.lockedFields, ...Object.keys(input.fields)])]
      : edition.lockedFields;
    const changed = await tx.bookEdition.updateMany({
      where: { id: input.editionId, workId: input.bookId, revision: input.baseRevision },
      data: { localFields: local, lockedFields: locked, revision: { increment: 1 } },
    });
    if (!changed.count) throw new ConflictException('Die Ausgabe wurde inzwischen geändert.');
    await this.ingest.rematerialize(tx, input.bookId);
  }
}
