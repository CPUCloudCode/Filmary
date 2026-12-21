import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  deletionOutcome,
  type DeleteMode,
  type DeletionKind,
  type DeletionRequest,
  type DeletionResult,
  type DeletionStatus,
  type StaffIdentity,
  type StaffPermission,
} from '@taleshelf/contracts';
import { Prisma } from '@taleshelf/database';
import { personSelect, SupportService, toPerson } from './support.service.js';

type Tx = Prisma.TransactionClient;
type PersonRow = Parameters<typeof toPerson>[0];

export const isAdmin = (actor: StaffIdentity) => actor.owner || actor.roles.includes('ADMIN');
const kindPermission: Record<DeletionKind, StaffPermission> = {
  FAQ: 'content',
  FAQ_CATEGORY: 'content',
  ROADMAP: 'roadmap',
};
/** Audit area of a kind, so the area filter finds requests next to the entries. */
const area = (kind: DeletionKind) => (kind === 'ROADMAP' ? 'roadmap' : 'faq');
const requestInclude = {
  requestedBy: { select: personSelect },
  votes: { include: { user: { select: personSelect } }, orderBy: { createdAt: 'asc' } },
} as const satisfies Prisma.StaffDeletionRequestInclude;
type RequestRow = Prisma.StaffDeletionRequestGetPayload<{ include: typeof requestInclude }>;
interface Target {
  label: string;
  creatorId: string | null;
  creator: PersonRow | null;
  /** Recorded in the audit entry of the deletion. */
  detail: Record<string, string>;
  /** Questions still in a category; such a category cannot be deleted. */
  blockedBy: number;
}

/**
 * Deleting editorial content: own entries and admins delete right away. Anything someone else
 * created becomes a request that one admin, the creator or two other team members approve.
 */
@Injectable()
export class StaffDeletions {
  constructor(@Inject(SupportService) private readonly support: SupportService) {}

  mode(actor: StaffIdentity, creatorId: string | null): DeleteMode {
    return creatorId === actor.userId || isAdmin(actor) ? 'direct' : 'request';
  }
  private require(actor: StaffIdentity, kind: DeletionKind) {
    if (!actor.permissions.includes(kindPermission[kind]))
      throw new ForbiddenException('Diese Staff-Berechtigung fehlt.');
  }
  private async target(tx: Tx, kind: DeletionKind, id: string): Promise<Target | null> {
    if (kind === 'FAQ') {
      const row = await tx.supportFaq.findUnique({
        where: { id },
        include: { category: { select: { name: true } }, createdBy: { select: personSelect } },
      });
      return row
        ? {
            label: row.question,
            creatorId: row.createdById,
            creator: row.createdBy,
            detail: { question: row.question, category: row.category.name },
            blockedBy: 0,
          }
        : null;
    }
    if (kind === 'FAQ_CATEGORY') {
      const row = await tx.supportFaqCategory.findUnique({
        where: { id },
        include: { createdBy: { select: personSelect }, _count: { select: { faqs: true } } },
      });
      return row
        ? {
            label: row.name,
            creatorId: row.createdById,
            creator: row.createdBy,
            detail: { name: row.name },
            blockedBy: row._count.faqs,
          }
        : null;
    }
    const row = await tx.roadmapItem.findUnique({
      where: { id },
      include: { createdBy: { select: personSelect } },
    });
    return row
      ? {
          label: row.title,
          creatorId: row.createdById,
          creator: row.createdBy,
          detail: { title: row.title },
          blockedBy: 0,
        }
      : null;
  }
  private blocked(target: Target) {
    if (target.blockedBy)
      throw new ConflictException(
        'In dieser Kategorie stehen noch Fragen. Verschiebe oder lösche sie zuerst.',
      );
  }
  private async execute(
    tx: Tx,
    actorId: string,
    kind: DeletionKind,
    id: string,
    target: Target,
    extra: Record<string, Prisma.InputJsonValue>,
  ) {
    this.blocked(target);
    if (kind === 'FAQ') await tx.supportFaq.delete({ where: { id } });
    else if (kind === 'FAQ_CATEGORY') await tx.supportFaqCategory.delete({ where: { id } });
    else await tx.roadmapItem.delete({ where: { id } });
    const action =
      kind === 'FAQ'
        ? 'faq.delete'
        : kind === 'FAQ_CATEGORY'
          ? 'faq.category.delete'
          : 'roadmap.delete';
    await this.support.audit(tx, actorId, action, id, { ...target.detail, ...extra });
  }

  /** Deletes right away when allowed, otherwise opens a request. */
  async remove(
    actor: StaffIdentity,
    input: { kind: DeletionKind; targetId: string; reason: string },
  ): Promise<DeletionResult> {
    this.require(actor, input.kind);
    try {
      return await this.support.db.$transaction(async (tx) => {
        const target = await this.target(tx, input.kind, input.targetId);
        if (!target) throw new NotFoundException('Den Eintrag gibt es nicht mehr.');
        this.blocked(target);
        if (this.mode(actor, target.creatorId) === 'direct') {
          const open = await tx.staffDeletionRequest.findFirst({
            where: { kind: input.kind, targetId: input.targetId, status: 'PENDING' },
          });
          if (open)
            await tx.staffDeletionRequest.update({
              where: { id: open.id },
              data: { status: 'APPROVED', decidedAt: new Date() },
            });
          await this.execute(tx, actor.userId, input.kind, input.targetId, target, {
            via: target.creatorId === actor.userId ? 'own' : 'admin',
            ...(input.reason ? { reason: input.reason } : {}),
            ...(open ? { requestId: open.id } : {}),
          });
          return { deleted: true, request: null };
        }
        if (input.reason.length < 3)
          throw new BadRequestException('Bitte begründe den Löschantrag.');
        const row = await tx.staffDeletionRequest.create({
          data: {
            kind: input.kind,
            targetId: input.targetId,
            label: target.label.slice(0, 200),
            reason: input.reason,
            requestedById: actor.userId,
          },
          include: requestInclude,
        });
        await this.support.audit(
          tx,
          actor.userId,
          area(input.kind) + '.deletion.request',
          input.targetId,
          { ...target.detail, kind: input.kind, label: row.label, reason: input.reason },
        );
        return { deleted: false, request: this.serialize(row, actor, target) };
      });
    } catch (failure) {
      if (failure instanceof Prisma.PrismaClientKnownRequestError && failure.code === 'P2002')
        throw new ConflictException('Für diesen Eintrag läuft schon ein Löschantrag.');
      throw failure;
    }
  }

  async vote(actor: StaffIdentity, id: string, approve: boolean): Promise<DeletionResult> {
    return this.support.db.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "StaffDeletionRequest" WHERE id = ${id}::uuid FOR UPDATE`;
      const request = locked
        ? await tx.staffDeletionRequest.findUnique({ where: { id }, include: requestInclude })
        : null;
      if (!request) throw new NotFoundException('Den Löschantrag gibt es nicht mehr.');
      const kind = request.kind as DeletionKind;
      this.require(actor, kind);
      if (request.status !== 'PENDING')
        throw new ConflictException('Über diesen Antrag wurde schon entschieden.');
      if (request.requestedById === actor.userId)
        throw new ForbiddenException('Über den eigenen Antrag entscheiden andere.');
      const target = await this.target(tx, kind, request.targetId);
      if (!target) {
        await tx.staffDeletionRequest.update({
          where: { id },
          data: { status: 'CANCELLED', decidedAt: new Date() },
        });
        throw new NotFoundException('Den Eintrag gibt es nicht mehr.');
      }
      await tx.staffDeletionVote.upsert({
        where: { requestId_userId: { requestId: id, userId: actor.userId } },
        create: { requestId: id, userId: actor.userId, approve, admin: isAdmin(actor) },
        update: { approve, admin: isAdmin(actor), createdAt: new Date() },
      });
      await this.support.audit(tx, actor.userId, area(kind) + '.deletion.vote', request.targetId, {
        ...target.detail,
        kind,
        label: request.label,
        approve,
        requestId: id,
      });
      const votes = await tx.staffDeletionVote.findMany({
        where: { requestId: id },
        include: { user: { select: { username: true } } },
      });
      const outcome = deletionOutcome(votes, {
        requesterId: request.requestedById,
        creatorId: target.creatorId,
      });
      if (outcome === 'APPROVED') {
        await tx.staffDeletionRequest.update({
          where: { id },
          data: { status: 'APPROVED', decidedAt: new Date() },
        });
        await this.execute(tx, actor.userId, kind, request.targetId, target, {
          via: 'approval',
          requestId: id,
          reason: request.reason,
          requestedBy: request.requestedBy?.username ?? '',
          approvedBy: votes.filter((v) => v.approve).map((v) => v.user.username),
        });
        return { deleted: true, request: null };
      }
      if (outcome === 'REJECTED') {
        await tx.staffDeletionRequest.update({
          where: { id },
          data: { status: 'REJECTED', decidedAt: new Date() },
        });
        await this.support.audit(
          tx,
          actor.userId,
          area(kind) + '.deletion.reject',
          request.targetId,
          { ...target.detail, kind, label: request.label, requestId: id },
        );
      }
      const row = await tx.staffDeletionRequest.findUniqueOrThrow({
        where: { id },
        include: requestInclude,
      });
      return { deleted: false, request: this.serialize(row, actor, target) };
    });
  }

  async cancel(actor: StaffIdentity, id: string) {
    await this.support.db.$transaction(async (tx) => {
      const request = await tx.staffDeletionRequest.findUnique({ where: { id } });
      if (!request) throw new NotFoundException('Den Löschantrag gibt es nicht mehr.');
      const kind = request.kind as DeletionKind;
      this.require(actor, kind);
      if (request.status !== 'PENDING')
        throw new ConflictException('Über diesen Antrag wurde schon entschieden.');
      if (request.requestedById !== actor.userId && !isAdmin(actor))
        throw new ForbiddenException('Nur wer den Antrag gestellt hat, kann ihn zurückziehen.');
      await tx.staffDeletionRequest.update({
        where: { id },
        data: { status: 'CANCELLED', decidedAt: new Date() },
      });
      await this.support.audit(
        tx,
        actor.userId,
        area(kind) + '.deletion.cancel',
        request.targetId,
        {
          kind,
          label: request.label,
          requestId: id,
        },
      );
    });
    return { ok: true };
  }

  /** Open requests the viewer may see, plus those decided in the last 14 days. */
  async list(actor: StaffIdentity): Promise<DeletionRequest[]> {
    const kinds = (Object.keys(kindPermission) as DeletionKind[]).filter((kind) =>
      actor.permissions.includes(kindPermission[kind]),
    );
    if (!kinds.length) return [];
    const rows = await this.support.db.staffDeletionRequest.findMany({
      where: {
        kind: { in: kinds },
        OR: [{ status: 'PENDING' }, { decidedAt: { gte: new Date(Date.now() - 14 * 86400_000) } }],
      },
      include: requestInclude,
      orderBy: [{ createdAt: 'desc' }],
      take: 100,
    });
    const targets = new Map<string, Target | null>();
    await Promise.all(
      rows
        .filter((r) => r.status === 'PENDING')
        .map(async (r) =>
          targets.set(r.id, await this.target(this.support.db, r.kind as DeletionKind, r.targetId)),
        ),
    );
    return rows.map((row) => this.serialize(row, actor, targets.get(row.id) ?? null));
  }
  /** Open requests by entry, for the editorial lists. */
  async pendingFor(
    actor: StaffIdentity,
    kind: DeletionKind,
    creators: Map<string, { creatorId: string | null; creator: PersonRow | null }>,
  ) {
    const rows = await this.support.db.staffDeletionRequest.findMany({
      where: { kind, status: 'PENDING', targetId: { in: [...creators.keys()] } },
      include: requestInclude,
    });
    return new Map(
      rows.map((row) => {
        const creator = creators.get(row.targetId);
        return [row.targetId, this.serialize(row, actor, creator ?? null)] as const;
      }),
    );
  }
  /** Open requests the viewer can still decide on (not their own, not voted yet). */
  async openCount(actor: StaffIdentity) {
    const kinds = (Object.keys(kindPermission) as DeletionKind[]).filter((kind) =>
      actor.permissions.includes(kindPermission[kind]),
    );
    if (!kinds.length) return null;
    return this.support.db.staffDeletionRequest.count({
      where: {
        kind: { in: kinds },
        status: 'PENDING',
        NOT: { requestedById: actor.userId },
        votes: { none: { userId: actor.userId } },
      },
    });
  }
  serialize(
    row: RequestRow,
    actor: StaffIdentity,
    target: Pick<Target, 'creatorId' | 'creator'> | null,
  ): DeletionRequest {
    const pending = row.status === 'PENDING';
    return {
      id: row.id,
      kind: row.kind as DeletionKind,
      targetId: row.targetId,
      label: row.label,
      reason: row.reason,
      status: row.status as DeletionStatus,
      createdAt: row.createdAt.toISOString(),
      decidedAt: row.decidedAt?.toISOString() ?? null,
      requestedBy: toPerson(row.requestedBy),
      createdBy: toPerson(target?.creator ?? null),
      votes: row.votes.map((v) => ({
        person: toPerson(v.user),
        approve: v.approve,
        admin: v.admin,
        creator: !!target?.creatorId && v.userId === target.creatorId,
        createdAt: v.createdAt.toISOString(),
      })),
      myVote: row.votes.find((v) => v.userId === actor.userId)?.approve ?? null,
      canVote:
        pending &&
        row.requestedById !== actor.userId &&
        actor.permissions.includes(kindPermission[row.kind as DeletionKind]),
      canCancel: pending && (row.requestedById === actor.userId || isAdmin(actor)),
    };
  }
}
