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
  isProposalTarget,
  ticketCategoryLabels,
  effectiveStaffRoles,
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
  reportKinds,
  type SupportPerson,
  type SupportTicket,
  type SupportTicketDetail,
  type RoadmapItem,
  contentLocales,
  type ContentLocale,
  type PublicFaqs,
} from '@taleshelf/contracts';
import { createHash } from 'node:crypto';
import { Prisma } from '@taleshelf/database';
import { DB, CACHE, type PrismaClient } from '../platform.js';
import { Redis } from 'ioredis';
import { AuthService, type AuthSession } from '../auth/auth.service.js';
import { canView, imageUrl, refSelect } from '../users/access.js';
import { proposalImages } from '../books/proposal-tickets.js';
import { describeWording, textFor, wordingSelect } from '../public-lists/wording.js';
import { attachmentSelect, toAttachment } from './attachment-format.js';
import {
  lockReportTarget,
  publishReportOutcome,
  removeCommunityContent,
} from './report-outcome.js';

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException(result.error.issues[0]?.message ?? 'Ungültige Eingabe.');
  return result.data;
}
export const uuid = (value: unknown) => parse(z.uuid(), value);
/** Stored category names in other languages, limited to the known content languages. */
export function categoryNames(value: unknown): Partial<Record<ContentLocale, string>> {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return Object.fromEntries(
    contentLocales.flatMap((locale) => {
      const name = record[locale];
      return typeof name === 'string' && name ? [[locale, name]] : [];
    }),
  );
}
/** Fingerprint of the German FAQ text a translation was written for. */
export function faqSourceHash(question: string, answer: string) {
  return createHash('sha256')
    .update(question + '\n' + answer)
    .digest('hex');
}
/** Person columns for support views; the avatar is served by the Taleshelf app (same-site). */
export const personSelect = {
  id: true,
  username: true,
  displayName: true,
  images: { where: { kind: 'AVATAR' }, select: { kind: true, version: true } },
} as const;
type PersonRow = Prisma.UserGetPayload<{ select: typeof personSelect }>;
export function toPerson(row: PersonRow): SupportPerson;
export function toPerson(row: PersonRow | null): SupportPerson | null;
export function toPerson(row: PersonRow | null): SupportPerson | null {
  return row
    ? {
        id: row.id,
        username: row.username,
        displayName: row.displayName,
        avatarUrl: imageUrl(row.id, row.images, 'AVATAR'),
      }
    : null;
}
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

  async staff(req: Request, permission?: StaffPermission) {
    return (await this.staffSession(req, permission)).staff;
  }
  async staffSession(req: Request, permission?: StaffPermission) {
    const session = await this.auth.require(req);
    const { staff: identity } = session;
    if (!identity.permissions.length || (permission && !identity.permissions.includes(permission)))
      throw new ForbiddenException('Diese Staff-Berechtigung fehlt.');
    return session;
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
          avatarUrl: toPerson(user).avatarUrl,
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
    const identity = session.staff;
    const allowed = identity.permissions.includes(
      row.kind === 'REPORT' ? reportPermission(row.targetKind) : 'tickets',
    );
    if (!allowed && (staffOnly || row.requesterId !== session.userId))
      throw new NotFoundException('Ticket nicht gefunden.');
    return { row, session, identity, staff: allowed };
  }
  /** Roadmap entries with the current score of their community idea. */
  /** Published FAQ in the requested language; German where no translation exists. */
  async publicFaqs(locale: 'de' | ContentLocale = 'de'): Promise<PublicFaqs> {
    const rows = await this.db.supportFaq.findMany({
      where: { published: true },
      include: {
        category: true,
        translations: locale === 'de' ? false : { where: { locale } },
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    rows.sort((a, b) => a.category.position - b.category.position || a.position - b.position);
    const name = (category: (typeof rows)[number]['category']) =>
      (locale !== 'de' && categoryNames(category.translations)[locale]) || category.name;
    const categories = new Map<string, { id: string; name: string }>();
    for (const row of rows)
      categories.set(row.categoryId, { id: row.categoryId, name: name(row.category) });
    return {
      categories: [...categories.values()],
      items: rows.map((row) => {
        const translation = row.translations?.[0];
        return {
          id: row.id,
          question: translation?.question ?? row.question,
          answer: translation?.answer ?? row.answer,
          categoryId: row.categoryId,
          category: name(row.category),
          locale: translation ? locale : 'de',
        };
      }),
    };
  }
  async roadmapItems(where: Prisma.RoadmapItemWhereInput): Promise<RoadmapItem[]> {
    const rows = await this.db.roadmapItem.findMany({
      where,
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    const ideaIds = [...new Set(rows.flatMap((r) => (r.ideaId ? [r.ideaId] : [])))];
    const scores = ideaIds.length
      ? await this.db.improvementVote.groupBy({
          by: ['ideaId'],
          where: { ideaId: { in: ideaIds } },
          _sum: { value: true },
        })
      : [];
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      body: r.body,
      status: r.status as RoadmapItem['status'],
      position: r.position,
      published: r.published,
      ideaId: r.ideaId,
      ideaScore: r.ideaId ? (scores.find((x) => x.ideaId === r.ideaId)?._sum.value ?? 0) : null,
    }));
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
      requester: toPerson(row.requester),
      assignee: toPerson(row.assignee),
      watching: staff && row.watchers.some((w) => w.userId === userId),
      watcherCount: staff ? row.watchers.length : 0,
      targetKind: row.targetKind as TicketTargetKind | null,
    };
  }
  async detail(req: Request, id: string, page = 1): Promise<SupportTicketDetail> {
    const { row, session, identity, staff } = await this.ticket(req, id);
    const subjectId =
      staff && row.kind === 'REPORT' && row.targetKind && row.targetId
        ? await this.subjectOf(row.targetKind, row.targetId)
        : null;
    const [messages, events, target, related, subject, attachments] = await Promise.all([
      this.db.supportMessage.findMany({
        where: { ticketId: row.id, ...(!staff ? { internal: false } : {}) },
        include: {
          author: { select: personSelect },
          attachments: { select: attachmentSelect, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        },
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
      row.targetKind && row.targetId && (staff || isProposalTarget(row.targetKind))
        ? this.target(row.targetKind as TicketTargetKind, row.targetId).then((target) =>
            staff || !target ? target : { text: '', href: target.href },
          )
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
              sanctions: {
                where: this.sanctionScope(identity),
                include: sanctionInclude,
                orderBy: { createdAt: 'desc' },
                take: 10,
              },
            },
          })
        : null,
      this.db.supportAttachment.findMany({
        where: { ticketId: row.id, messageId: null },
        select: attachmentSelect,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    return {
      ...this.serialize(row, session.userId, staff),
      body: row.body,
      notifyOnReply: row.requesterId === session.userId ? row.notifyOnReply : null,
      messagePage: page,
      messagesHasMore: messages.length > 50,
      targetKind: row.targetKind as TicketTargetKind | null,
      targetId: row.targetId,
      target,
      attachments: attachments.map(toAttachment),
      messages: messages
        .slice(0, 50)
        .reverse()
        .map((m) => ({
          id: m.id,
          body: m.body,
          internal: m.internal,
          author: toPerson(m.author),
          createdAt: m.createdAt.toISOString(),
          attachments: m.attachments.map(toAttachment),
        })),
      history: events.map((e) => ({
        id: e.id,
        action: e.action,
        actor: toPerson(e.actor),
        createdAt: e.createdAt.toISOString(),
      })),
      watchers: staff ? row.watchers.map((w) => toPerson(w.user)) : [],
      subject: subject
        ? {
            ...toPerson(subject),
            sanctions: subject.sanctions.map((x) => this.serializeSanction(x, identity)),
          }
        : null,
      related: related.map((r) => ({
        ...r,
        requester: toPerson(r.requester),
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
  /** Confidential report of a note on somebody's shelf; one per reporter and place. */
  async reportShelfNote(
    session: AuthSession,
    item: { id: string; userId: string; username: string },
    body: unknown,
  ) {
    const input = parse(reasonInput, body);
    if (item.userId === session.userId)
      throw new BadRequestException('Du kannst dich nicht selbst melden.');
    await this.limit(session.userId, 'report');
    const sourceKey = 'shelf-note:' + session.userId + ':' + item.id;
    return this.db.supportTicket.upsert({
      where: { sourceKey },
      create: {
        kind: 'REPORT',
        category: 'SHELF_NOTE',
        title: 'Text im Shelf von @' + item.username,
        body: input.reason,
        requesterId: session.userId,
        targetKind: 'SHELF_NOTE',
        targetId: item.id,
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
        if (!p || p.status === 'DRAFT') return null;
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
      case 'LIST_PROPOSAL': {
        const p = await this.db.publicListProposal.findUnique({
          where: { id },
          select: {
            kind: true,
            ...wordingSelect,
            items: true,
            reason: true,
            baseVersion: true,
            promotion: true,
          },
        });
        if (!p) return null;
        const count = Array.isArray(p.items) ? p.items.length : 0;
        return {
          text: [
            textFor(p, 'de').title,
            (p.promotion
              ? 'Nutzerliste soll offiziell werden'
              : (p.kind === 'OFFICIAL' ? 'Offizielle Liste' : 'Nutzerliste') +
                ' · ' +
                (p.baseVersion === null ? 'neu' : 'Änderung')) +
              ' · ' +
              count +
              ' Titel',
            p.reason && 'Anmerkung: ' + p.reason,
            '\n' + describeWording(p),
          ]
            .filter(Boolean)
            .join('\n'),
          href: '/lists/proposals/' + id,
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
      case 'SHELF_NOTE': {
        const s = await this.db.shelfItem.findUnique({
          where: { id },
          select: { note: true, user: { select: { username: true } } },
        });
        return s && s.note
          ? { text: s.note, href: '/u/' + s.user.username + '/shelf?item=' + id }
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
      case 'SHELF_NOTE':
        return (
          (await this.db.shelfItem.findUnique({ where: { id }, select: { userId: true } }))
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
  sanctionScope(identity: StaffIdentity): Prisma.UserSanctionWhereInput {
    return identity.permissions.includes('reports') ? {} : { scope: 'COMMUNITY', kind: 'MUTE' };
  }
  serializeSanction(row: SanctionRow, identity: StaffIdentity): UserSanction {
    const now = Date.now();
    const global = identity.permissions.includes('reports');
    return {
      id: row.id,
      kind: row.kind as SanctionKind,
      reason: row.reason,
      note: global || row.createdById === identity.userId ? row.note : '',
      createdAt: row.createdAt.toISOString(),
      endsAt: row.endsAt?.toISOString() ?? null,
      liftedAt: row.liftedAt?.toISOString() ?? null,
      active: !row.liftedAt && (!row.endsAt || row.endsAt.getTime() > now),
      user: toPerson(row.user),
      createdBy: toPerson(row.createdBy),
      liftedBy: toPerson(row.liftedBy),
      ticketId: row.ticketId,
      canLift:
        row.userId !== identity.userId &&
        (global ||
          (row.scope === 'COMMUNITY' &&
            row.kind === 'MUTE' &&
            row.createdById === identity.userId)),
    };
  }
  async assertSanctionAllowed(
    tx: Prisma.TransactionClient,
    identity: StaffIdentity,
    kind: SanctionKind | 'RESET',
    userId: string,
    communityReport = false,
  ) {
    const allowed =
      identity.permissions.includes('reports') ||
      (kind === 'MUTE' && communityReport && identity.permissions.includes('community'));
    if (!allowed)
      throw new ForbiddenException(
        kind === 'MUTE'
          ? 'Für diesen Timeout fehlt dir der Zugriff auf den Moderationsbereich.'
          : 'Kontosperren und Profil-Zurücksetzungen sind Moderation und Admins vorbehalten.',
      );
    if (userId === identity.userId)
      throw new BadRequestException('Gegen das eigene Konto sind keine Maßnahmen möglich.');
    const [target] = await tx.$queryRaw<{ staffRoles: string[]; staffRealmRoles: string[] }[]>`
      SELECT "staffRoles", "staffRealmRoles" FROM "User" WHERE id = ${userId}::uuid FOR UPDATE
    `;
    if (!target) throw new NotFoundException('Konto nicht gefunden.');
    const owner = await tx.staffOwner.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (owner) throw new ForbiddenException('Das Inhaberkonto ist geschützt.');
    const roles = effectiveStaffRoles(target.staffRoles, target.staffRealmRoles);
    if (
      (roles.includes('ADMIN') && !identity.owner) ||
      (roles.length > 0 && !identity.owner && !identity.roles.includes('ADMIN'))
    )
      throw new ForbiddenException('Dieses Teamkonto ist geschützt.');
  }
  async createSanction(
    tx: Prisma.TransactionClient,
    actorId: string,
    userId: string,
    input: { kind: SanctionKind; hours: number | null; reason: string; note?: string },
    ticketId: string | null,
    scope: 'GLOBAL' | 'COMMUNITY' = 'GLOBAL',
  ) {
    const row = await tx.userSanction.create({
      data: {
        userId,
        kind: input.kind,
        scope,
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
    await tx.shelfItem.updateMany({
      where: { userId, note: { not: '' } },
      data: { hiddenAt: new Date() },
    });
    await this.audit(tx, actorId, 'user.reset', userId);
  }
  async resolve(req: Request, id: string, input: z.infer<typeof reportResolutionInput>) {
    const { action, note } = input;
    const { row, session, identity } = await this.ticket(req, id, true);
    const targetKind = reportKinds.find((kind) => kind === row.targetKind);
    if (row.kind !== 'REPORT' || !targetKind || !row.targetId)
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
    const subjectId = sanction || reset ? await this.subjectOf(targetKind, row.targetId) : null;
    if ((sanction || reset) && !subjectId)
      throw new BadRequestException('Zu diesem Inhalt gibt es kein Konto mehr.');
    if (sanction?.kind === 'SUSPEND' || reset) this.auth.assertStaffVerification(session);
    const now = new Date();
    const targetId = row.targetId;
    const target = { targetKind, targetId };
    const communityReport = reportPermission(targetKind) === 'community';
    const outcome = action === 'dismiss' ? 'dismiss' : action === 'remove' ? 'remove' : 'sanction';
    await this.db.$transaction(async (tx) => {
      await lockReportTarget(tx, target);
      const current = await tx.$queryRaw<{ version: number }[]>`
        SELECT version FROM "SupportTicket" WHERE id = ${row.id}::uuid FOR UPDATE
      `;
      if (current[0]?.version !== row.version)
        throw new ConflictException('Ticket wurde inzwischen geändert. Bitte neu laden.');
      if (sanction && subjectId)
        await this.assertSanctionAllowed(tx, identity, sanction.kind, subjectId, communityReport);
      if (reset && subjectId) await this.assertSanctionAllowed(tx, identity, 'RESET', subjectId);
      await publishReportOutcome(tx, target, session.userId, outcome);
      if (action === 'remove') {
        const where = { id: targetId };
        switch (targetKind) {
          case 'COMMUNITY_POST':
          case 'COMMUNITY_COMMENT':
            await removeCommunityContent(tx, targetKind, targetId, session.userId, now);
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
          case 'SHELF_NOTE':
            await tx.shelfItem.updateMany({ where, data: { hiddenAt: now } });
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
        await this.createSanction(
          tx,
          session.userId,
          subjectId!,
          { ...sanction, note },
          row.id,
          communityReport ? 'COMMUNITY' : 'GLOBAL',
        );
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
          data: { ...closed, status: action === 'dismiss' ? 'DISMISSED' : 'ACTIONED' },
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
