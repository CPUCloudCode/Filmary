import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  effectiveStaffRoles,
  ideaUpdateInput,
  permissionsFor,
  reportResolutionInput,
  roadmapItemInput,
  staffMemberInput,
  staffHandleInput,
  staffRoles,
  openTicketStatuses,
  supportPageInput,
  ticketPriorityLabels,
  ticketUpdateInput,
  ticketStatusLabels,
  ticketWatcherInput,
  staffPresenceInput,
  manualSanctionInput,
  auditPageInput,
  IDEA_CANDIDATE_SCORE,
  roadmapOrderInput,
  ticketBoardInput,
  ticketStatuses,
  isProposalTarget,
  type StaffAuditEntry,
  type StaffAuditSubject,
  type StaffIdentity,
  type StaffMember,
  type StaffOverview,
  type TicketBoard,
} from '@taleshelf/contracts';
import { Prisma } from '@taleshelf/database';
import { StaffDeletions } from './deletions.js';
import {
  parse,
  personSelect,
  reportPermission,
  sanctionInclude,
  SupportService,
  ticketInclude,
  ticketTitle,
  toPerson,
  uuid,
} from './support.service.js';

@ApiTags('Staff')
@Controller('staff')
export class StaffController {
  constructor(
    @Inject(SupportService) private readonly support: SupportService,
    @Inject(StaffDeletions) private readonly deletions: StaffDeletions,
  ) {}
  @Get('me') me(@Req() req: Request) {
    return this.support.staff(req);
  }
  /** Who has the staff panel open right now. */
  @Get('presence') async presence(@Req() req: Request) {
    return this.support.presence(await this.support.staff(req));
  }
  @Put('presence') async heartbeat(@Req() req: Request, @Body() body: unknown) {
    const actor = await this.support.staff(req);
    return this.support.presence(actor, parse(staffPresenceInput, body));
  }
  @Delete('presence') @HttpCode(204) async leave(@Req() req: Request) {
    const session = await this.support.auth.require(req);
    await this.support.leavePresence(session.userId);
  }
  /** Queue visibility per permission, shared by the list and the overview counts. */
  private scopes(actor: StaffIdentity): Prisma.SupportTicketWhereInput[] {
    const scopes: Prisma.SupportTicketWhereInput[] = [];
    if (actor.permissions.includes('tickets')) scopes.push({ kind: 'SUPPORT' });
    if (actor.permissions.includes('reports'))
      scopes.push({
        kind: 'REPORT',
        targetKind: { notIn: ['COMMUNITY_POST', 'COMMUNITY_COMMENT'] },
      });
    if (actor.permissions.includes('community'))
      scopes.push({ kind: 'REPORT', targetKind: { in: ['COMMUNITY_POST', 'COMMUNITY_COMMENT'] } });
    return scopes;
  }
  @Get('overview') async overview(@Req() req: Request): Promise<StaffOverview> {
    const actor = await this.support.staff(req);
    const can = (p: (typeof actor.permissions)[number]) => actor.permissions.includes(p);
    const scopes = this.scopes(actor);
    const active = { status: { in: [...openTicketStatuses] } };
    const tickets = (where: Prisma.SupportTicketWhereInput) =>
      scopes.length
        ? this.support.db.supportTicket.count({ where: { AND: [{ OR: scopes }, active, where] } })
        : Promise.resolve(0);
    const db = this.support.db;
    const reports = can('reports') || can('community');
    const [
      supportOpen,
      supportUnassigned,
      assignedCount,
      watching,
      reportsOpen,
      reportsUnassigned,
      verificationsOpen,
      verificationsWaiting,
      review,
      ideas,
      candidates,
      roadmap,
      faqs,
      team,
      assigned,
    ] = await Promise.all([
      can('tickets') ? tickets({ kind: 'SUPPORT' }) : 0,
      can('tickets') ? tickets({ kind: 'SUPPORT', assigneeId: null }) : 0,
      tickets({ assigneeId: actor.userId }),
      tickets({ watchers: { some: { userId: actor.userId } } }),
      reports ? tickets({ kind: 'REPORT' }) : 0,
      reports ? tickets({ kind: 'REPORT', assigneeId: null }) : 0,
      can('reports') ? db.verificationRequest.count({ where: { status: 'PENDING' } }) : 0,
      can('reports')
        ? db.verificationRequest.count({
            where: { status: 'PENDING', method: 'EMAIL', emailVerifiedAt: null },
          })
        : 0,
      can('ideas') ? db.improvementIdea.count({ where: { hiddenAt: null, status: 'REVIEW' } }) : 0,
      can('ideas') ? db.improvementIdea.count({ where: { hiddenAt: null } }) : 0,
      can('ideas')
        ? db.$queryRaw<{ count: bigint }[]>`
            SELECT count(*) AS count FROM "ImprovementIdea" i
            WHERE i."hiddenAt" IS NULL AND i."status" = 'REVIEW'
              AND COALESCE((SELECT sum(v."value") FROM "ImprovementVote" v WHERE v."ideaId" = i."id"), 0)
                >= ${IDEA_CANDIDATE_SCORE}`.then((rows) => Number(rows[0]?.count ?? 0))
        : 0,
      can('roadmap') ? db.roadmapItem.groupBy({ by: ['published'], _count: true }) : [],
      can('content') ? db.supportFaq.groupBy({ by: ['published'], _count: true }) : [],
      can('team')
        ? db.user.count({
            where: {
              OR: [{ staffRoles: { isEmpty: false } }, { staffOwnership: { isNot: null } }],
            },
          })
        : 0,
      scopes.length
        ? db.supportTicket.findMany({
            where: { AND: [{ OR: scopes }, active, { assigneeId: actor.userId }] },
            include: ticketInclude,
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            take: 8,
          })
        : [],
    ]);
    const split = (rows: { published: boolean; _count: number }[]) => ({
      published: rows.find((r) => r.published)?._count ?? 0,
      drafts: rows.find((r) => !r.published)?._count ?? 0,
    });
    return {
      tickets: can('tickets')
        ? { open: supportOpen, unassigned: supportUnassigned, assigned: assignedCount, watching }
        : null,
      reports: reports ? { open: reportsOpen, unassigned: reportsUnassigned } : null,
      verifications: can('reports')
        ? { open: verificationsOpen, waiting: verificationsWaiting }
        : null,
      ideas: can('ideas') ? { review, total: ideas, candidates } : null,
      roadmap: can('roadmap') ? split(roadmap) : null,
      faqs: can('content') ? split(faqs) : null,
      deletions: await this.deletions.openCount(actor),
      team: can('team') ? team : null,
      assigned: assigned.map((r) => this.support.serialize(r, actor.userId, true)),
    };
  }
  @Get('team') async team(@Req() req: Request) {
    await this.support.staff(req);
    const rows = await this.support.db.user.findMany({
      where: {
        OR: [
          { staffRoles: { isEmpty: false } },
          { staffRealmRoles: { isEmpty: false } },
          { staffOwnership: { isNot: null } },
        ],
      },
      select: { ...personSelect, staffRoles: true, staffRealmRoles: true, staffOwnership: true },
      orderBy: { username: 'asc' },
    });
    return rows.map((row) => this.member(row));
  }
  private member(
    row: Parameters<typeof toPerson>[0] & {
      staffRoles: string[];
      staffRealmRoles: string[];
      staffOwnership: unknown;
    },
  ): StaffMember {
    return {
      ...toPerson(row),
      roles: row.staffRoles.filter((role): role is StaffMember['roles'][number] =>
        staffRoles.some((known) => known === role),
      ),
      realmRoles: effectiveStaffRoles([], row.staffRealmRoles),
      owner: !!row.staffOwnership,
    };
  }
  @Get('team/account/:username') async findMember(
    @Req() req: Request,
    @Param('username') username: string,
  ) {
    const actor = await this.support.staff(req, 'team');
    await this.support.limit(actor.userId, 'team-lookup', 120);
    const target = await this.support.db.user.findUnique({
      where: { username: parse(staffHandleInput, username) },
      select: { ...personSelect, staffRoles: true, staffRealmRoles: true, staffOwnership: true },
    });
    if (!target) throw new NotFoundException('Es gibt kein Konto mit diesem Benutzernamen.');
    return this.member(target);
  }
  @Put('team') async setMember(@Req() req: Request, @Body() body: unknown) {
    const session = await this.support.staffSession(req, 'team');
    const input = parse(staffMemberInput, body);
    this.support.auth.assertStaffVerification(session);
    const [result] = await this.support.db.$queryRaw<{ status: string }[]>`
      SELECT public.taleshelf_set_staff_roles(
        ${session.userId}::uuid,
        ${input.userId}::uuid,
        ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(input.previousRoles)}::jsonb)),
        ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(input.roles)}::jsonb))
      ) AS status
    `;
    if (result?.status === 'missing') throw new NotFoundException('Konto nicht gefunden.');
    if (result?.status === 'changed')
      throw new ConflictException('Die Rollen wurden inzwischen geändert. Bitte neu laden.');
    if (result?.status !== 'ok')
      throw new ForbiddenException('Diese Rollenänderung ist geschützt.');
    return { ok: true };
  }
  @Get('tickets') async tickets(@Req() req: Request, @Query() query: unknown) {
    const actor = await this.support.staff(req);
    const input = parse(supportPageInput, query);
    const scopes = this.scopes(actor);
    if (!scopes.length) throw new ForbiddenException('Kein Zugriff auf Tickets.');
    const where: Prisma.SupportTicketWhereInput = {
      AND: [{ OR: scopes }],
      ...(input.status === 'ACTIVE'
        ? { status: { in: [...openTicketStatuses] } }
        : input.status
          ? { status: input.status }
          : {}),
      ...(input.priority ? { priority: input.priority } : {}),
      ...(input.kind ? { kind: input.kind } : {}),
      ...(input.q
        ? {
            OR: [
              { title: { contains: input.q, mode: 'insensitive' } },
              ...(/^\d{1,9}$/.test(input.q) ? [{ number: Number(input.q) }] : []),
            ],
          }
        : {}),
      ...(input.mine === 'assigned'
        ? { assigneeId: actor.userId }
        : input.mine === 'watching'
          ? { watchers: { some: { userId: actor.userId } } }
          : input.mine === 'unassigned'
            ? { assigneeId: null }
            : {}),
    };
    const rows = await this.support.db.supportTicket.findMany({
      where,
      include: ticketInclude,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 31,
      skip: (input.page - 1) * 30,
    });
    return {
      items: rows.slice(0, 30).map((r) => this.support.serialize(r, actor.userId, true)),
      page: input.page,
      hasMore: rows.length > 30,
    };
  }
  /** Which of these proposals (books and lists) still exist. */
  private async liveProposals(ids: string[]) {
    const query = { where: { id: { in: ids } }, select: { id: true } };
    const rows = ids.length
      ? await Promise.all([
          this.support.db.bookContribution.findMany(query),
          this.support.db.publicListProposal.findMany(query),
        ])
      : [];
    return new Set(rows.flat().map((row) => row.id));
  }
  @Patch('tickets/:id') async updateTicket(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { row, session, identity } = await this.support.ticket(req, id, true);
    const { version, ...input } = parse(ticketUpdateInput, body);
    // A proposal ticket mirrors the review in Taleshelf. Only once the proposal is gone can the
    // team close it by hand.
    if (isProposalTarget(row.targetKind) && input.status && input.status !== row.status) {
      const alive = await this.liveProposals(row.targetId ? [row.targetId] : []);
      if (alive.size)
        throw new BadRequestException('Der Status folgt der Prüfung des Vorschlags in Taleshelf.');
    }
    let assigneeLabel = 'Nicht zugewiesen';
    if (
      row.kind === 'REPORT' &&
      input.status &&
      ['RESOLVED', 'CLOSED'].includes(input.status) &&
      !['RESOLVED', 'CLOSED'].includes(row.status)
    )
      throw new BadRequestException('Meldungen brauchen eine begründete Moderationsentscheidung.');
    if (input.assigneeId) {
      const target = await this.support.db.user.findUnique({
        where: { id: input.assigneeId },
        include: { staffOwnership: true },
      });
      if (
        !target ||
        !(
          input.assigneeId === session.userId
            ? identity.permissions
            : permissionsFor(
                effectiveStaffRoles(target.staffRoles, target.staffRealmRoles),
                !!target.staffOwnership,
              )
        ).includes(row.kind === 'REPORT' ? reportPermission(row.targetKind) : 'tickets')
      )
        throw new BadRequestException('Diese Person hat keinen Zugriff auf dieses Ticket.');
      assigneeLabel = '@' + target.username;
    }
    await this.support.db.$transaction(async (tx) => {
      const changed = await tx.supportTicket.updateMany({
        where: { id: row.id, version },
        data: { ...input, version: { increment: 1 } },
      });
      if (!changed.count)
        throw new ConflictException('Ticket wurde inzwischen geändert. Bitte neu laden.');
      const action = [
        ...(input.status ? ['Status: ' + ticketStatusLabels[input.status]] : []),
        ...(input.priority ? ['Priorität: ' + ticketPriorityLabels[input.priority]] : []),
        ...('assigneeId' in input ? ['Bearbeiter: ' + assigneeLabel] : []),
      ].join(' · ');
      await tx.supportEvent.create({ data: { ticketId: row.id, actorId: session.userId, action } });
      // Like an issue tracker: whoever is assigned follows the ticket.
      if (input.assigneeId)
        await tx.supportWatcher.upsert({
          where: { ticketId_userId: { ticketId: row.id, userId: input.assigneeId } },
          create: { ticketId: row.id, userId: input.assigneeId },
          update: {},
        });
      await this.support.audit(tx, session.userId, 'ticket.update', row.id, input);
    });
    return { ok: true };
  }
  @Put('tickets/:id/watch') async watch(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { row, session } = await this.support.ticket(req, id, true);
    const { watching } = parse(z.object({ watching: z.boolean() }).strict(), body);
    if (watching)
      await this.support.db.supportWatcher.upsert({
        where: { ticketId_userId: { ticketId: row.id, userId: session.userId } },
        create: { ticketId: row.id, userId: session.userId },
        update: {},
      });
    else
      await this.support.db.supportWatcher.deleteMany({
        where: { ticketId: row.id, userId: session.userId },
      });
    return { ok: true };
  }
  /** Add or remove another eligible team member as a watcher. Watching grants no access. */
  @Put('tickets/:id/watchers/:userId') async setWatcher(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() body: unknown,
  ) {
    const { row, session } = await this.support.ticket(req, id, true);
    const { watching } = parse(ticketWatcherInput, body);
    const target = await this.support.db.user.findUnique({
      where: { id: uuid(userId) },
      include: { staffOwnership: true },
    });
    if (!target) throw new NotFoundException('Konto nicht gefunden.');
    if (watching) {
      const needed = row.kind === 'REPORT' ? reportPermission(row.targetKind) : 'tickets';
      if (
        !permissionsFor(
          effectiveStaffRoles(target.staffRoles, target.staffRealmRoles),
          !!target.staffOwnership,
        ).includes(needed)
      )
        throw new BadRequestException('Diese Person hat keinen Zugriff auf dieses Ticket.');
      await this.support.db.supportWatcher.upsert({
        where: { ticketId_userId: { ticketId: row.id, userId: target.id } },
        create: { ticketId: row.id, userId: target.id },
        update: {},
      });
    } else
      await this.support.db.supportWatcher.deleteMany({
        where: { ticketId: row.id, userId: target.id },
      });
    await this.support.db.supportEvent.create({
      data: {
        ticketId: row.id,
        actorId: session.userId,
        action:
          (watching ? 'Beobachter hinzugefügt: @' : 'Beobachter entfernt: @') + target.username,
      },
    });
    return { ok: true };
  }
  @Post('tickets/:id/resolve') async resolve(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.support.resolve(req, id, parse(reportResolutionInput, body));
    return { ok: true };
  }
  /** Active and past account measures; newest first. */
  @Get('sanctions') async sanctions(@Req() req: Request, @Query() query: unknown) {
    const actor = await this.support.staff(req);
    if (!actor.permissions.includes('reports') && !actor.permissions.includes('community'))
      throw new ForbiddenException('Kein Zugriff auf Kontomaßnahmen.');
    const { page, active } = parse(
      z.object({
        page: z.coerce.number().int().min(1).max(10000).default(1),
        active: z.enum(['1', '0']).default('1'),
      }),
      query,
    );
    const rows = await this.support.db.userSanction.findMany({
      where: {
        ...this.support.sanctionScope(actor),
        ...(active === '1'
          ? { liftedAt: null, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] }
          : {}),
      },
      include: sanctionInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 31,
      skip: (page - 1) * 30,
    });
    return {
      items: rows.slice(0, 30).map((r) => this.support.serializeSanction(r, actor)),
      page,
      hasMore: rows.length > 30,
    };
  }
  @Post('sanctions') async sanction(@Req() req: Request, @Body() body: unknown) {
    const session = await this.support.staffSession(req, 'reports');
    const input = parse(manualSanctionInput, body);
    if (input.kind === 'SUSPEND') this.support.auth.assertStaffVerification(session);
    const user = await this.support.db.user.findUnique({
      where: { username: input.username },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('Konto nicht gefunden.');
    const sanction = {
      kind: input.kind,
      hours: input.hours,
      reason: input.reason,
      note: input.note,
    };
    const row = await this.support.db.$transaction(async (tx) => {
      await this.support.assertSanctionAllowed(tx, session.staff, input.kind, user.id);
      return this.support.createSanction(tx, session.userId, user.id, sanction, null);
    });
    return { id: row.id };
  }
  @Post('sanctions/:id/lift') async lift(@Req() req: Request, @Param('id') id: string) {
    const session = await this.support.staffSession(req);
    const { staff: actor } = session;
    const global = actor.permissions.includes('reports');
    if (!global && !actor.permissions.includes('community'))
      throw new ForbiddenException('Kein Zugriff auf Kontomaßnahmen.');
    const row = await this.support.db.userSanction.findFirst({
      where: { id: uuid(id), ...this.support.sanctionScope(actor) },
    });
    if (!row) throw new NotFoundException();
    if (row.userId === actor.userId || (!global && row.createdById !== actor.userId))
      throw new ForbiddenException('Diese Maßnahme kannst du nicht aufheben.');
    if (row.kind === 'SUSPEND') this.support.auth.assertStaffVerification(session);
    await this.support.db.$transaction(async (tx) => {
      const changed = await tx.userSanction.updateMany({
        where: { id: row.id, liftedAt: null },
        data: { liftedAt: new Date(), liftedById: actor.userId },
      });
      if (!changed.count) throw new ConflictException('Die Maßnahme ist bereits aufgehoben.');
      await this.support.audit(tx, actor.userId, 'user.lift', row.userId, {
        sanctionId: row.id,
        kind: row.kind,
      });
    });
    return { ok: true };
  }
  @Patch('ideas/:id') async updateIdea(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.support.staff(req, 'ideas');
    const { version, ...input } = parse(ideaUpdateInput, body);
    await this.support.db.$transaction(async (tx) => {
      const idea = await tx.improvementIdea.findUnique({ where: { id: uuid(id) } });
      if (!idea) throw new NotFoundException();
      const changed = await tx.improvementIdea.updateMany({
        where: { id, version },
        data: {
          ...input,
          version: { increment: 1 },
          ...(['ACCEPTED', 'DEVELOPING', 'LIVE'].includes(input.status) && !idea.acceptedAt
            ? { acceptedAt: new Date() }
            : {}),
        },
      });
      if (!changed.count)
        throw new ConflictException('Idee wurde inzwischen geändert. Bitte neu laden.');
      await this.support.audit(tx, actor.userId, 'idea.status', id, {
        before: idea.status,
        ...input,
      });
    });
    return { ok: true };
  }
  @Get('roadmap') async roadmap(@Req() req: Request) {
    const actor = await this.support.staff(req, 'roadmap');
    const [items, creators] = await Promise.all([
      this.support.roadmapItems({}),
      this.support.db.roadmapItem.findMany({
        select: { id: true, createdById: true, createdBy: { select: personSelect } },
      }),
    ]);
    const byId = new Map(
      creators.map((c) => [c.id, { creatorId: c.createdById, creator: c.createdBy }]),
    );
    const pending = await this.deletions.pendingFor(actor, 'ROADMAP', byId);
    return items.map((item) => {
      const creator = byId.get(item.id);
      return {
        ...item,
        createdBy: toPerson(creator?.creator ?? null),
        deleteMode: this.deletions.mode(actor, creator?.creatorId ?? null),
        pendingDeletion: pending.get(item.id) ?? null,
      };
    });
  }
  /**
   * A published roadmap entry carries its community idea along: the idea's public status
   * follows the entry (planned, in development, live), so voters see where it stands.
   */
  private async followIdea(
    tx: Prisma.TransactionClient,
    actorId: string,
    item: { ideaId: string | null; status: string; published: boolean },
  ) {
    if (!item.ideaId || !item.published) return;
    const idea = await tx.improvementIdea.findUnique({ where: { id: item.ideaId } });
    if (!idea || idea.status === item.status) return;
    await tx.improvementIdea.update({
      where: { id: idea.id },
      data: {
        status: item.status,
        version: { increment: 1 },
        ...(['ACCEPTED', 'DEVELOPING', 'LIVE'].includes(item.status) && !idea.acceptedAt
          ? { acceptedAt: new Date() }
          : {}),
      },
    });
    await this.support.audit(tx, actorId, 'idea.status', idea.id, {
      before: idea.status,
      status: item.status,
      title: idea.title,
      via: 'roadmap',
    });
  }
  @Post('roadmap') async createRoadmap(@Req() req: Request, @Body() body: unknown) {
    const actor = await this.support.staff(req, 'roadmap');
    const input = parse(roadmapItemInput, body);
    return this.support.db.$transaction(async (tx) => {
      const last = await tx.roadmapItem.aggregate({
        where: { status: input.status },
        _max: { position: true },
      });
      const position = input.position ?? Math.min(10000, (last._max.position ?? 0) + 10);
      const row = await tx.roadmapItem.create({
        data: { ...input, position, createdById: actor.userId },
      });
      await this.support.audit(tx, actor.userId, 'roadmap.create', row.id, { ...input, position });
      await this.followIdea(tx, actor.userId, row);
      return row;
    });
  }
  @Put('roadmap/order') async orderRoadmap(@Req() req: Request, @Body() body: unknown) {
    const actor = await this.support.staff(req, 'roadmap');
    const { items } = parse(roadmapOrderInput, body);
    await this.support.db.$transaction(async (tx) => {
      const rows = await tx.roadmapItem.findMany({ where: { id: { in: items.map((i) => i.id) } } });
      if (rows.length !== items.length)
        throw new NotFoundException('Ein Eintrag existiert nicht mehr.');
      const index: Record<string, number> = {};
      let changed = 0;
      for (const item of items) {
        const position = (index[item.status] = (index[item.status] ?? 0) + 1) * 10;
        const before = rows.find((r) => r.id === item.id)!;
        if (before.position === position && before.status === item.status) continue;
        changed++;
        const row = await tx.roadmapItem.update({
          where: { id: item.id },
          data: { position, status: item.status },
        });
        if (before.status !== item.status) {
          await this.support.audit(tx, actor.userId, 'roadmap.update', row.id, {
            title: row.title,
            before: before.status,
            status: row.status,
            changed: ['status'],
          });
          await this.followIdea(tx, actor.userId, row);
        }
      }
      if (changed)
        await this.support.audit(tx, actor.userId, 'roadmap.reorder', 'roadmap', {
          moved: changed,
          order: items.map((item) => rows.find((r) => r.id === item.id)!.title),
        });
    });
    return { ok: true };
  }
  @Put('roadmap/:id') async updateRoadmap(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.support.staff(req, 'roadmap');
    const input = parse(roadmapItemInput, body);
    return this.support.db.$transaction(async (tx) => {
      const before = await tx.roadmapItem.findUnique({ where: { id: uuid(id) } });
      if (!before) throw new NotFoundException('Eintrag nicht gefunden.');
      const row = await tx.roadmapItem.update({
        where: { id: before.id },
        data: { ...input, position: input.position ?? before.position },
      });
      await this.support.audit(tx, actor.userId, 'roadmap.update', row.id, {
        ...input,
        before: before.status,
        changed: (['title', 'body', 'status', 'published', 'ideaId'] as const).filter(
          (key) => before[key] !== row[key],
        ),
      });
      await this.followIdea(tx, actor.userId, row);
      return row;
    });
  }
  @Delete('roadmap/:id') async deleteRoadmap(@Req() req: Request, @Param('id') id: string) {
    const actor = await this.support.staff(req, 'roadmap');
    return this.deletions.remove(actor, { kind: 'ROADMAP', targetId: uuid(id), reason: '' });
  }
  /** Tickets by status for the board view; finished columns only show the last two weeks. */
  @Get('board') async board(@Req() req: Request, @Query() query: unknown): Promise<TicketBoard> {
    const actor = await this.support.staff(req);
    const input = parse(ticketBoardInput, query);
    const scopes = this.scopes(actor).filter((scope) => scope.kind === input.kind);
    if (!scopes.length) throw new ForbiddenException('Kein Zugriff auf diese Vorgänge.');
    const recent = new Date(Date.now() - 14 * 86400_000);
    const base: Prisma.SupportTicketWhereInput = {
      AND: [{ OR: scopes }],
      ...(input.scope === 'mine' ? { assigneeId: actor.userId } : {}),
      ...(input.priority ? { priority: input.priority } : {}),
    };
    const columns = await Promise.all(
      ticketStatuses.map(async (status) => {
        const where: Prisma.SupportTicketWhereInput = {
          ...base,
          status,
          ...(['RESOLVED', 'CLOSED'].includes(status) ? { updatedAt: { gte: recent } } : {}),
        };
        const [rows, total] = await Promise.all([
          this.support.db.supportTicket.findMany({
            where,
            include: ticketInclude,
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            take: 50,
          }),
          this.support.db.supportTicket.count({ where }),
        ]);
        return {
          status,
          total,
          items: rows.map((r) => this.support.serialize(r, actor.userId, true)),
        };
      }),
    );
    const proposals = columns.flatMap((c) =>
      c.items.flatMap((item) => (isProposalTarget(item.targetKind) ? [item] : [])),
    );
    const existing = proposals.length
      ? await this.support.db.supportTicket.findMany({
          where: { id: { in: proposals.map((p) => p.id) } },
          select: { id: true, targetId: true },
        })
      : [];
    const alive = await this.liveProposals(existing.flatMap((t) => t.targetId ?? []));
    return {
      columns,
      locked: existing.filter((t) => t.targetId && alive.has(t.targetId)).map((t) => t.id),
    };
  }
  @Get('audit') async audit(@Req() req: Request, @Query() query: unknown) {
    await this.support.staff(req, 'audit');
    const { page, area } = parse(auditPageInput, query);
    const rows = await this.support.db.staffAudit.findMany({
      where: area ? { action: { startsWith: area + '.' } } : {},
      include: {
        actor: {
          select: {
            ...personSelect,
            staffRoles: true,
            staffRealmRoles: true,
            staffOwnership: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 51,
      skip: (page - 1) * 50,
    });
    const items = rows.slice(0, 50);
    const subjects = await this.auditSubjects(items);
    return {
      items: items.map((row): StaffAuditEntry => ({
        id: row.id,
        action: row.action,
        target: row.target,
        detail: row.detail,
        actor: row.actor
          ? {
              ...toPerson(row.actor),
              roles: effectiveStaffRoles(row.actor.staffRoles, row.actor.staffRealmRoles),
              owner: !!row.actor.staffOwnership,
            }
          : null,
        createdAt: row.createdAt.toISOString(),
        subject: subjects.get(row.id) ?? null,
        ticket: (() => {
          const ticketId = (row.detail as { ticketId?: unknown } | null)?.ticketId;
          return typeof ticketId === 'string' ? (subjects.get('ticket:' + ticketId) ?? null) : null;
        })(),
        assignee: (() => {
          const assigneeId = (row.detail as { assigneeId?: unknown } | null)?.assigneeId;
          return typeof assigneeId === 'string'
            ? (subjects.get('user:' + assigneeId) ?? {
                kind: 'user',
                label: 'Gelöschtes Konto',
                href: null,
              })
            : null;
        })(),
      })),
      page,
      hasMore: rows.length > 50,
    };
  }
  /**
   * Readable names and links for audit targets: the ticket number, the idea or entry title or
   * the account handle. Deleted targets fall back to what the entry itself recorded.
   */
  private async auditSubjects(
    rows: { id: string; action: string; target: string; detail: unknown }[],
  ) {
    const ids = (prefixes: string[]) => [
      ...new Set(
        rows
          .filter((r) => prefixes.some((p) => r.action.startsWith(p)))
          .map((r) => r.target)
          .filter((t) => z.uuid().safeParse(t).success),
      ),
    ];
    const linkedTickets = rows.flatMap((r) => {
      const ticketId = (r.detail as { ticketId?: unknown } | null)?.ticketId;
      return typeof ticketId === 'string' && z.uuid().safeParse(ticketId).success ? [ticketId] : [];
    });
    const assignees = rows.flatMap((r) => {
      const assigneeId = (r.detail as { assigneeId?: unknown } | null)?.assigneeId;
      return typeof assigneeId === 'string' && z.uuid().safeParse(assigneeId).success
        ? [assigneeId]
        : [];
    });
    const db = this.support.db;
    const [tickets, users, ideas, faqs, categories, roadmap] = await Promise.all([
      db.supportTicket.findMany({
        where: { id: { in: [...new Set([...ids(['ticket.', 'report.']), ...linkedTickets])] } },
        select: { id: true, number: true, title: true, kind: true, targetKind: true },
      }),
      db.user.findMany({
        where: { id: { in: [...new Set([...ids(['team.', 'user.']), ...assignees])] } },
        select: { id: true, username: true },
      }),
      db.improvementIdea.findMany({
        where: { id: { in: ids(['idea.']) } },
        select: { id: true, title: true },
      }),
      db.supportFaq.findMany({
        where: { id: { in: ids(['faq.']) } },
        select: { id: true, question: true },
      }),
      db.supportFaqCategory.findMany({
        where: { id: { in: ids(['faq.']) } },
        select: { id: true, name: true },
      }),
      db.roadmapItem.findMany({
        where: { id: { in: ids(['roadmap.']) } },
        select: { id: true, title: true },
      }),
    ]);
    const ticketSubject = (t: (typeof tickets)[number]): StaffAuditSubject => ({
      kind: 'ticket',
      label: 'REL-' + t.number + ' · ' + ticketTitle(t),
      href: (t.kind === 'REPORT' ? '/staff/reports/' : '/staff/tickets/') + t.id,
    });
    const result = new Map<string, StaffAuditSubject>();
    for (const t of tickets) result.set('ticket:' + t.id, ticketSubject(t));
    for (const u of users)
      result.set('user:' + u.id, {
        kind: 'user',
        label: '@' + u.username,
        href: '/u/' + u.username,
      });
    for (const row of rows) {
      const detail = (row.detail ?? {}) as Record<string, unknown>;
      const recorded = (key: string) => (typeof detail[key] === 'string' ? detail[key] : null);
      const area = row.action.split('.')[0];
      let subject: StaffAuditSubject | null = null;
      if (area === 'ticket' || area === 'report') {
        subject = result.get('ticket:' + row.target) ?? null;
      } else if (area === 'team' || area === 'user') {
        const user = users.find((u) => u.id === row.target);
        subject = user
          ? { kind: 'user', label: '@' + user.username, href: '/u/' + user.username }
          : { kind: 'user', label: 'Gelöschtes Konto', href: null };
      } else if (area === 'idea') {
        const idea = ideas.find((i) => i.id === row.target);
        subject = {
          kind: 'idea',
          label: idea?.title ?? recorded('title') ?? 'Gelöschte Idee',
          href: idea ? '/staff/ideas/' + idea.id : null,
        };
      } else if (area === 'faq') {
        const faq = faqs.find((f) => f.id === row.target);
        subject =
          row.action === 'faq.reorder'
            ? { kind: 'faq', label: recorded('category') ?? 'FAQ', href: '/staff/faq' }
            : (() => {
                const category = categories.find((c) => c.id === row.target);
                const name = faq?.question ?? category?.name;
                return {
                  kind: 'faq',
                  label:
                    name ??
                    recorded('question') ??
                    recorded('name') ??
                    recorded('label') ??
                    'Gelöschte Frage',
                  href: name ? '/staff/faq' : null,
                };
              })();
      } else if (area === 'roadmap') {
        const item = roadmap.find((r) => r.id === row.target);
        subject =
          row.action === 'roadmap.reorder'
            ? { kind: 'roadmap', label: 'Roadmap', href: '/staff/roadmap' }
            : {
                kind: 'roadmap',
                label: item?.title ?? recorded('title') ?? 'Gelöschter Eintrag',
                href: item ? '/staff/roadmap' : null,
              };
      }
      if (subject) result.set(row.id, subject);
    }
    return result;
  }
}
