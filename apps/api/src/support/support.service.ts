import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import {
  permissionsFor,
  staffRoles,
  ticketCategoryLabels,
  type StaffIdentity,
  type StaffPermission,
  type StaffPresence,
  type staffPresenceInput,
  type reportResolutionInput,
  type SanctionKind,
  type UserSanction,
  sanctionDurations,
  sanctionKindLabels,
  type TicketTargetKind,
  type SupportTicket,
  type SupportTicketDetail,
} from '@filmary/contracts';
import { Prisma } from '@filmary/database';
import { DB, CACHE, type PrismaClient } from '../platform.js';
import { Redis } from 'ioredis';
import { AuthService, type AuthSession } from '../auth/auth.service.js';
import { canView, refSelect } from '../users/access.js';
import { proposalImages } from '../books/proposal-tickets.js';

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException(result.error.issues[0]?.message ?? 'Ungültige Eingabe.');
  return result.data;
}
export const uuid = (value: unknown) => parse(z.uuid(), value);
export const personSelect = { id: true, username: true, displayName: true } as const;
export const ticketInclude = {
  requester: { select: personSelect },
  assignee: { select: personSelect },
  watchers: { select: { userId: true, user: { select: personSelect } } },
} as const;
type TicketRow = Prisma.SupportTicketGetPayload<{ include: typeof ticketInclude }>;
export const reportPermission = (kind: string | null): StaffPermission =>
  kind?.startsWith('COMMUNITY_') ? 'community' : 'reports';
/** Report tickets created by the database triggers carry a technical title; show a readable one. */
export function ticketTitle(row: { kind: string; title: string; targetKind: string | null }) {
  if (row.kind === 'REPORT' && /^(Meldung · |Community-Meldung$|Review-Meldung$)/.test(row.title))
    return 'Meldung: ' + (ticketCategoryLabels[row.targetKind ?? ''] ?? 'Inhalt');
  return row.title;
}
const PRESENCE_KEY = 'support:staff-presence';
/** A panel counts as present this long after its last heartbeat (sent every 15 s). */
const PRESENCE_TTL = 45_000;
type PresenceEntry = Omit<StaffPresence, 'at'> & { at: number; scope: StaffPermission | null };
const reasonInput = z.object({ reason: z.string().trim().min(5).max(1000) }).strict();
/** Public note to everyone who reported the content; the internal reasoning stays internal. */
const resolutionNotice = {
  remove:
    'Danke für deine Meldung. Wir haben den Inhalt geprüft und entfernt, weil er gegen die Community-Richtlinien verstößt.',
  dismiss:
    'Danke für deine Meldung. Wir haben den Inhalt geprüft und keinen Verstoß gegen die Community-Richtlinien festgestellt. Er bleibt deshalb sichtbar.',
  sanction:
    'Danke für deine Meldung. Wir haben den Fall geprüft und Maßnahmen gegen das Konto ergriffen. Details dazu geben wir aus Datenschutzgründen nicht weiter.',
};
export const sanctionInclude = {
  user: { select: personSelect },
  createdBy: { select: personSelect },
  liftedBy: { select: personSelect },
} as const;
type SanctionRow = Prisma.UserSanctionGetPayload<{ include: typeof sanctionInclude }>;

@Injectable()
export class SupportService {
  constructor(
    @Inject(DB) readonly db: PrismaClient,
    @Inject(AuthService) readonly auth: AuthService,
    @Inject(CACHE) private readonly cache: Redis,
  ) {}

  async identity(session: AuthSession): Promise<StaffIdentity> {
    const user = await this.db.user.findUnique({
      where: { id: session.userId },
      select: { staffRoles: true, staffOwnership: true },
    });
    const roles = new Set(
      user?.staffRoles.filter((r): r is (typeof staffRoles)[number] =>
        staffRoles.includes(r as (typeof staffRoles)[number]),
      ) ?? [],
    );
    // Preserve existing IdP administrator/moderator grants.
    if (session.roles.includes('admin')) roles.add('ADMIN');
    if (session.roles.includes('moderator')) roles.add('MODERATOR');
    const owner = !!user?.staffOwnership;
    return {
      userId: session.userId,
      owner,
      roles: [...roles],
      permissions: permissionsFor([...roles], owner),
    };
  }
  async staff(req: Request, permission?: StaffPermission) {
    const session = await this.auth.require(req);
    const identity = await this.identity(session);
    if (!identity.permissions.length || (permission && !identity.permissions.includes(permission)))
      throw new ForbiddenException('Diese Staff-Berechtigung fehlt.');
    return identity;
  }
  async limit(userId: string, action: string, maximum = 20) {
    const count = Number(
      await this.cache.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],3600) end; return n",
        1,
        'support:rate:' + action + ':' + userId,
      ),
    );
    if (count > maximum)
      throw new BadRequestException(
        'Dein Stundenlimit ist erreicht. Bitte versuche es später erneut.',
      );
  }
  /**
   * Records a heartbeat (when `input` is given) and returns who currently has the panel open.
   * Ticket positions are only revealed to staff who may open that ticket themselves.
   */
  async presence(
    identity: StaffIdentity,
    input?: z.infer<typeof staffPresenceInput>,
  ): Promise<StaffPresence[]> {
    const now = Date.now();
    if (input) {
      let ticketId = input.ticketId;
      let scope: StaffPermission | null = null;
      if (ticketId) {
        const ticket = await this.db.supportTicket.findUnique({
          where: { id: ticketId },
          select: { kind: true, targetKind: true },
        });
        scope = ticket
          ? ticket.kind === 'REPORT'
            ? reportPermission(ticket.targetKind)
            : 'tickets'
          : null;
        if (!scope || !identity.permissions.includes(scope)) {
          ticketId = null;
          scope = null;
        }
      }
      const user = await this.db.user.findUnique({
        where: { id: identity.userId },
        select: personSelect,
      });
      if (user) {
        const entry: PresenceEntry = {
          userId: user.id,
          username: user.username,
          displayName: user.displayName,
          area: input.area,
          ticketId,
          ideaId: input.ideaId && identity.permissions.includes('ideas') ? input.ideaId : null,
          typing: !!ticketId && input.typing,
          idle: input.idle,
          at: now,
          scope,
        };
        await this.cache
          .multi()
          .hset(PRESENCE_KEY, user.id, JSON.stringify(entry))
          .expire(PRESENCE_KEY, 300)
          .exec();
      }
    }
    const all = await this.cache.hgetall(PRESENCE_KEY);
    const stale: string[] = [];
    const active: PresenceEntry[] = [];
    for (const [id, raw] of Object.entries(all)) {
      try {
        const entry = JSON.parse(raw) as PresenceEntry;
        if (now - entry.at > PRESENCE_TTL) stale.push(id);
        else active.push(entry);
      } catch {
        stale.push(id);
      }
    }
    if (stale.length) await this.cache.hdel(PRESENCE_KEY, ...stale);
    return active
      .map(({ scope, at, ...entry }) => {
        const visible = !!scope && identity.permissions.includes(scope);
        return {
          ...entry,
          ticketId: visible ? entry.ticketId : null,
          typing: visible && entry.typing,
          at: new Date(at).toISOString(),
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'de'));
  }
  async leavePresence(userId: string) {
    await this.cache.hdel(PRESENCE_KEY, userId);
  }
  async ticket(req: Request, id: string, staffOnly = false) {
    const session = await this.auth.require(req);
    const row = await this.db.supportTicket.findUnique({
      where: { id: uuid(id) },
      include: ticketInclude,
    });
    if (!row) throw new NotFoundException('Ticket nicht gefunden.');
    const identity = await this.identity(session);
    const allowed = identity.permissions.includes(
      row.kind === 'REPORT' ? reportPermission(row.targetKind) : 'tickets',
    );
    if (!allowed && (staffOnly || row.requesterId !== session.userId))
      throw new NotFoundException('Ticket nicht gefunden.');
    return { row, session, identity, staff: allowed };
  }
  serialize(row: TicketRow, userId: string, staff: boolean): SupportTicket {
    return {
      id: row.id,
      number: row.number,
      kind: row.kind as SupportTicket['kind'],
      // Older trigger rows store COMMUNITY/REVIEW; the target kind is the precise category.
      category: row.kind === 'REPORT' && row.targetKind ? row.targetKind : row.category,
      title: ticketTitle(row),
      status: row.status as SupportTicket['status'],
      priority: row.priority as SupportTicket['priority'],
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      requester: row.requester,
      assignee: row.assignee,
      watching: staff && row.watchers.some((w) => w.userId === userId),
      watcherCount: staff ? row.watchers.length : 0,
    };
  }
  async detail(req: Request, id: string, page = 1): Promise<SupportTicketDetail> {
    const { row, session, staff } = await this.ticket(req, id);
    const subjectId =
      staff && row.kind === 'REPORT' && row.targetKind && row.targetId
        ? await this.subjectOf(row.targetKind, row.targetId)
        : null;
    const [messages, events, target, related, subject] = await Promise.all([
      this.db.supportMessage.findMany({
        where: { ticketId: row.id, ...(!staff ? { internal: false } : {}) },
        include: { author: { select: personSelect } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 51,
        skip: (page - 1) * 50,
      }),
      staff
        ? this.db.supportEvent.findMany({
            where: { ticketId: row.id },
            include: { actor: { select: personSelect } },
            orderBy: { createdAt: 'desc' },
            take: 100,
          })
        : [],
      staff && row.targetKind && row.targetId
        ? this.target(row.targetKind as TicketTargetKind, row.targetId)
        : null,
      staff && row.kind === 'REPORT' && row.targetKind && row.targetId
        ? this.db.supportTicket.findMany({
            where: {
              kind: 'REPORT',
              targetKind: row.targetKind,
              targetId: row.targetId,
              id: { not: row.id },
            },
            select: {
              id: true,
              number: true,
              body: true,
              status: true,
              createdAt: true,
              requester: { select: personSelect },
            },
            orderBy: { createdAt: 'desc' },
            take: 50,
          })
        : [],
      subjectId
        ? this.db.user.findUnique({
            where: { id: subjectId },
            select: {
              ...personSelect,
              sanctions: { include: sanctionInclude, orderBy: { createdAt: 'desc' }, take: 10 },
            },
          })
        : null,
    ]);
    return {
      ...this.serialize(row, session.userId, staff),
      body: row.body,
      messagePage: page,
      messagesHasMore: messages.length > 50,
      targetKind: row.targetKind as TicketTargetKind | null,
      targetId: row.targetId,
      target,
      messages: messages
        .slice(0, 50)
        .reverse()
        .map((m) => ({
          id: m.id,
          body: m.body,
          internal: m.internal,
          author: m.author,
          createdAt: m.createdAt.toISOString(),
        })),
      history: events.map((e) => ({
        id: e.id,
        action: e.action,
        actor: e.actor,
        createdAt: e.createdAt.toISOString(),
      })),
      watchers: staff ? row.watchers.map((w) => w.user) : [],
      subject: subject
        ? {
            id: subject.id,
            username: subject.username,
            displayName: subject.displayName,
            sanctions: subject.sanctions.map((x) => this.serializeSanction(x)),
          }
        : null,
      related: related.map((r) => ({
        ...r,
        status: r.status as SupportTicket['status'],
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }
  /** Confidential profile report; one per reporter and profile. */
  async reportUser(session: AuthSession, username: string, body: unknown) {
    const input = parse(reasonInput, body);
    const user = await this.db.user.findUnique({ where: { username }, select: refSelect });
    if (!user || !(await canView(this.db, session.userId, user)))
      throw new NotFoundException('Profil nicht gefunden.');
    if (user.id === session.userId)
      throw new BadRequestException('Du kannst dich nicht selbst melden.');
    await this.limit(session.userId, 'report');
    const sourceKey = 'user:' + session.userId + ':' + user.id;
    return this.db.supportTicket.upsert({
      where: { sourceKey },
      create: {
        kind: 'REPORT',
        category: 'USER',
        title: 'Profil @' + user.username,
        body: input.reason,
        requesterId: session.userId,
        targetKind: 'USER',
        targetId: user.id,
        sourceKey,
      },
      // A new report about the same profile reopens the earlier one with the new reason.
      update: { body: input.reason, status: 'OPEN', version: { increment: 1 } },
      select: { id: true },
    });
  }
  /** Confidential report of a person review the reporter can see; one per reporter and review. */
  async reportPersonReview(
    session: AuthSession,
    id: string,
    body: unknown,
    visible: (viewerId: string, id: string) => Promise<boolean>,
  ) {
    const input = parse(reasonInput, body);
    if (!z.uuid().safeParse(id).success) throw new NotFoundException('Rezension nicht gefunden.');
    const review = await this.db.personRating.findUnique({
      where: { id },
      select: { userId: true, personId: true, user: { select: { username: true } } },
    });
    if (!review || !(await visible(session.userId, id)))
      throw new NotFoundException('Rezension nicht gefunden.');
    if (review.userId === session.userId)
      throw new BadRequestException('Du kannst dich nicht selbst melden.');
    await this.limit(session.userId, 'report');
    const sourceKey = 'person-review:' + session.userId + ':' + id;
    return this.db.supportTicket.upsert({
      where: { sourceKey },
      create: {
        kind: 'REPORT',
        category: 'PERSON_REVIEW',
        title: 'Personen-Rezension von @' + review.user.username,
        body: input.reason,
        requesterId: session.userId,
        targetKind: 'PERSON_REVIEW',
        targetId: id,
        sourceKey,
      },
      update: { body: input.reason, status: 'OPEN', version: { increment: 1 } },
      select: { id: true },
    });
  }
  async target(
    kind: TicketTargetKind,
    id: string,
  ): Promise<{ text: string; href: string; images?: string[] } | null> {
    switch (kind) {
      case 'BOOK_PROPOSAL': {
        const p = await this.db.bookContribution.findUnique({
          where: { id },
          select: {
            kind: true,
            status: true,
            payload: true,
            work: { select: { title: true, authors: true } },
            bookAuthor: { select: { name: true } },
          },
        });
        if (!p) return null;
        const subject = p.work
          ? p.work.title + (p.work.authors.length ? ' – ' + p.work.authors.join(', ') : '')
          : (p.bookAuthor?.name ?? '');
        const reason =
          p.payload && typeof p.payload === 'object' && 'reason' in p.payload
            ? String((p.payload as { reason: unknown }).reason ?? '')
            : '';
        return {
          text: [subject, reason && 'Begründung: ' + reason].filter(Boolean).join('\n'),
          href: '/books/proposals/' + id,
          images: proposalImages(p.payload),
        };
      }
      case 'USER': {
        const u = await this.db.user.findUnique({
          where: { id },
          select: { username: true, bio: true },
        });
        return u ? { text: '@' + u.username + '\n' + u.bio, href: '/u/' + u.username } : null;
      }
      case 'COMMUNITY_POST': {
        const p = await this.db.communityPost.findUnique({
          where: { id },
          select: { title: true, body: true, community: { select: { slug: true } } },
        });
        return p
          ? { text: p.title + '\n' + p.body, href: '/community/c/' + p.community.slug + '/' + id }
          : null;
      }
      case 'COMMUNITY_COMMENT': {
        const c = await this.db.communityComment.findUnique({
          where: { id },
          select: {
            body: true,
            postId: true,
            post: { select: { community: { select: { slug: true } } } },
          },
        });
        return c
          ? {
              text: c.body,
              href: '/community/c/' + c.post.community.slug + '/' + c.postId + '#comment-' + id,
            }
          : null;
      }
      case 'REVIEW': {
        const r = await this.db.review.findUnique({
          where: { id },
          select: { title: true, body: true },
        });
        return r ? { text: r.title + '\n' + r.body, href: '/reviews/' + id } : null;
      }
      case 'REVIEW_COMMENT': {
        const c = await this.db.reviewComment.findUnique({
          where: { id },
          select: { body: true, reviewId: true },
        });
        return c ? { text: c.body, href: '/reviews/' + c.reviewId } : null;
      }
      case 'PERSON_REVIEW': {
        const r = await this.db.personRating.findUnique({
          where: { id },
          select: { body: true, rating: true, personId: true },
        });
        return r
          ? { text: r.rating + '/100 · ' + r.body, href: '/person/' + r.personId + '?tab=ratings' }
          : null;
      }
      case 'IDEA_COMMENT': {
        const c = await this.db.improvementComment.findUnique({
          where: { id },
          select: { body: true, ideaId: true },
        });
        return c ? { text: c.body, href: '/support/ideas/' + c.ideaId } : null;
      }
      case 'IDEA': {
        const i = await this.db.improvementIdea.findUnique({
          where: { id },
          select: { title: true, body: true },
        });
        return i ? { text: i.title + '\n' + i.body, href: '/support/ideas/' + id } : null;
      }
    }
  }
  async audit(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: string,
    target: string,
    detail: Prisma.InputJsonValue = {},
  ) {
    await tx.staffAudit.create({ data: { actorId, action, target, detail } });
  }
  /** Account behind a report: the reported profile or the author of the reported content. */
  async subjectOf(kind: string, id: string): Promise<string | null> {
    const where = { where: { id }, select: { authorId: true } } as const;
    switch (kind) {
      case 'USER':
        return id;
      case 'COMMUNITY_POST':
        return (await this.db.communityPost.findUnique(where))?.authorId ?? null;
      case 'COMMUNITY_COMMENT':
        return (await this.db.communityComment.findUnique(where))?.authorId ?? null;
      case 'REVIEW':
        return (await this.db.review.findUnique(where))?.authorId ?? null;
      case 'REVIEW_COMMENT':
        return (await this.db.reviewComment.findUnique(where))?.authorId ?? null;
      case 'PERSON_REVIEW':
        return (
          (await this.db.personRating.findUnique({ where: { id }, select: { userId: true } }))
            ?.userId ?? null
        );
      case 'IDEA':
        return (await this.db.improvementIdea.findUnique(where))?.authorId ?? null;
      case 'IDEA_COMMENT':
        return (await this.db.improvementComment.findUnique(where))?.authorId ?? null;
      default:
        return null;
    }
  }
  serializeSanction(row: SanctionRow): UserSanction {
    const now = Date.now();
    return {
      id: row.id,
      kind: row.kind as SanctionKind,
      reason: row.reason,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
      endsAt: row.endsAt?.toISOString() ?? null,
      liftedAt: row.liftedAt?.toISOString() ?? null,
      active: !row.liftedAt && (!row.endsAt || row.endsAt.getTime() > now),
      user: row.user,
      createdBy: row.createdBy,
      liftedBy: row.liftedBy,
      ticketId: row.ticketId,
    };
  }
  /**
   * Timeouts may be given by anyone who moderates reports or communities; suspensions and
   * profile resets only by moderators/admins. The owner and one's own account are protected.
   */
  async assertSanctionAllowed(
    identity: StaffIdentity,
    kind: SanctionKind | 'RESET',
    userId: string,
  ) {
    const allowed =
      kind === 'MUTE'
        ? identity.permissions.includes('reports') || identity.permissions.includes('community')
        : identity.permissions.includes('reports');
    if (!allowed)
      throw new ForbiddenException(
        kind === 'MUTE'
          ? 'Timeouts vergibt die Moderation.'
          : 'Kontosperren und Profil-Zurücksetzungen sind Moderation und Admins vorbehalten.',
      );
    if (userId === identity.userId)
      throw new BadRequestException('Gegen das eigene Konto sind keine Maßnahmen möglich.');
    const owner = await this.db.staffOwner.findFirst({
      where: { userId },
      select: { userId: true },
    });
    if (owner) throw new ForbiddenException('Das Inhaberkonto ist geschützt.');
  }
  async createSanction(
    tx: Prisma.TransactionClient,
    actorId: string,
    userId: string,
    input: { kind: SanctionKind; hours: number | null; reason: string; note?: string },
    ticketId: string | null,
  ) {
    const row = await tx.userSanction.create({
      data: {
        userId,
        kind: input.kind,
        reason: input.reason,
        note: input.note ?? '',
        ticketId,
        createdById: actorId,
        endsAt: input.hours ? new Date(Date.now() + input.hours * 3600_000) : null,
      },
    });
    await this.audit(tx, actorId, 'user.' + input.kind.toLowerCase(), userId, {
      hours: input.hours,
      reason: input.reason,
      ...(ticketId ? { ticketId } : {}),
    });
    return row;
  }
  async resetProfile(tx: Prisma.TransactionClient, actorId: string, userId: string) {
    const user = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { username: true },
    });
    await tx.user.update({ where: { id: userId }, data: { bio: '', displayName: user.username } });
    await tx.userImage.deleteMany({ where: { userId } });
    await this.audit(tx, actorId, 'user.reset', userId);
  }
  async resolve(req: Request, id: string, input: z.infer<typeof reportResolutionInput>) {
    const { action, note } = input;
    const { row, session, identity } = await this.ticket(req, id, true);
    if (row.kind !== 'REPORT' || !row.targetKind || !row.targetId)
      throw new BadRequestException('Kein Report.');
    if (action === 'remove' && row.targetKind === 'USER')
      throw new BadRequestException(
        'Profile werden zurückgesetzt oder eingeschränkt, nicht entfernt.',
      );
    if (action === 'sanction' && !input.sanction && !input.resetProfile)
      throw new BadRequestException('Bitte wähle eine Maßnahme.');
    if (input.resetProfile && row.targetKind !== 'USER')
      throw new BadRequestException('Zurücksetzen gibt es nur bei Profilmeldungen.');
    if (['RESOLVED', 'CLOSED'].includes(row.status))
      throw new ConflictException('Meldung wurde bereits abgeschlossen.');
    const sanction = action === 'dismiss' ? null : input.sanction;
    const reset = action === 'sanction' && input.resetProfile;
    const subjectId = sanction || reset ? await this.subjectOf(row.targetKind, row.targetId) : null;
    if ((sanction || reset) && !subjectId)
      throw new BadRequestException('Zu diesem Inhalt gibt es kein Konto mehr.');
    if (sanction) await this.assertSanctionAllowed(identity, sanction.kind, subjectId!);
    if (reset) await this.assertSanctionAllowed(identity, 'RESET', subjectId!);
    const now = new Date();
    const targetKind = row.targetKind;
    const targetId = row.targetId;
    const outcome = action === 'dismiss' ? 'dismiss' : action === 'remove' ? 'remove' : 'sanction';
    await this.db.$transaction(async (tx) => {
      const reports = await tx.supportTicket.findMany({
        where: {
          kind: 'REPORT',
          targetKind,
          targetId,
          status: { notIn: ['RESOLVED', 'CLOSED'] },
        },
        select: { id: true },
      });
      const changed = await tx.supportTicket.updateMany({
        where: { id: row.id, version: row.version },
        data: { status: 'RESOLVED', version: { increment: 1 } },
      });
      if (!changed.count)
        throw new ConflictException('Ticket wurde inzwischen geändert. Bitte neu laden.');
      if (action === 'remove') {
        const where = { id: targetId };
        switch (targetKind) {
          case 'COMMUNITY_POST':
            await tx.communityPost.updateMany({ where, data: { removedAt: now } });
            break;
          case 'COMMUNITY_COMMENT':
            await tx.communityComment.updateMany({ where, data: { removedAt: now } });
            break;
          case 'REVIEW':
            await tx.review.updateMany({ where, data: { hiddenAt: now } });
            break;
          case 'REVIEW_COMMENT':
            await tx.reviewComment.updateMany({ where, data: { hiddenAt: now } });
            break;
          case 'PERSON_REVIEW':
            await tx.personRating.updateMany({ where, data: { hiddenAt: now } });
            break;
          case 'IDEA_COMMENT':
            await tx.improvementComment.updateMany({ where, data: { hiddenAt: now } });
            break;
          case 'IDEA':
            await tx.improvementIdea.updateMany({ where, data: { hiddenAt: now } });
            break;
        }
      }
      if (reset) await this.resetProfile(tx, session.userId, subjectId!);
      if (sanction)
        await this.createSanction(tx, session.userId, subjectId!, { ...sanction, note }, row.id);
      // Close all reports about this target, including the established moderation queues.
      const closed = { status: action === 'dismiss' ? 'DISMISSED' : 'RESOLVED', resolvedAt: now };
      if (targetKind.startsWith('COMMUNITY_'))
        await tx.communityReport.updateMany({
          where:
            targetKind === 'COMMUNITY_COMMENT'
              ? { commentId: targetId }
              : { postId: targetId, commentId: null },
          data: closed,
        });
      if (targetKind.startsWith('REVIEW'))
        await tx.reviewReport.updateMany({
          where:
            targetKind === 'REVIEW_COMMENT'
              ? { commentId: targetId }
              : { reviewId: targetId, commentId: null },
          data: closed,
        });
      await tx.supportTicket.updateMany({
        where: {
          kind: 'REPORT',
          targetKind,
          targetId,
          status: { notIn: ['RESOLVED', 'CLOSED'] },
        },
        data: { status: 'RESOLVED', version: { increment: 1 } },
      });
      await tx.supportMessage.createMany({
        data: reports.map((r) => ({
          ticketId: r.id,
          authorId: session.userId,
          body: resolutionNotice[outcome],
          internal: false,
        })),
      });
      const measures = [
        ...(action === 'remove' ? ['Inhalt ausgeblendet'] : []),
        ...(reset ? ['Profil zurückgesetzt'] : []),
        ...(sanction
          ? [
              sanctionKindLabels[sanction.kind] +
                ' ' +
                (sanctionDurations.find((d) => d.hours === sanction.hours)?.label ??
                  (sanction.hours ? sanction.hours + ' Stunden' : 'bis zur Aufhebung')),
            ]
          : []),
      ];
      await tx.supportEvent.create({
        data: {
          ticketId: row.id,
          actorId: session.userId,
          action: (measures.length ? measures.join(', ') : 'Kein Verstoß') + ': ' + note,
        },
      });
      await this.audit(tx, session.userId, 'report.' + outcome, row.id, {
        note,
        targetKind,
        targetId,
        ...(measures.length ? { measures } : {}),
      });
    });
  }
}
