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
  faqInput,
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
  type StaffIdentity,
  type StaffMember,
  type StaffOverview,
} from '@filmary/contracts';
import { Prisma } from '@filmary/database';
import {
  parse,
  personSelect,
  reportPermission,
  sanctionInclude,
  SupportService,
  ticketInclude,
  uuid,
} from './support.service.js';

@ApiTags('Staff')
@Controller('staff')
export class StaffController {
  constructor(@Inject(SupportService) private readonly support: SupportService) {}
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
      review,
      ideas,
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
      can('ideas') ? db.improvementIdea.count({ where: { hiddenAt: null, status: 'REVIEW' } }) : 0,
      can('ideas') ? db.improvementIdea.count({ where: { hiddenAt: null } }) : 0,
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
      ideas: can('ideas') ? { review, total: ideas } : null,
      roadmap: can('roadmap') ? split(roadmap) : null,
      faqs: can('content') ? split(faqs) : null,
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
  private member(row: {
    id: string;
    username: string;
    displayName: string;
    staffRoles: string[];
    staffRealmRoles: string[];
    staffOwnership: unknown;
  }): StaffMember {
    return {
      id: row.id,
      username: row.username,
      displayName: row.displayName,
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
    if (!target) throw new NotFoundException('Das Konto muss sich zuerst bei Filmary anmelden.');
    return this.member(target);
  }
  @Put('team') async setMember(@Req() req: Request, @Body() body: unknown) {
    const session = await this.support.staffSession(req, 'team');
    const input = parse(staffMemberInput, body);
    this.support.auth.assertStaffVerification(session);
    const [result] = await this.support.db.$queryRaw<{ status: string }[]>`
      SELECT public.filmary_set_staff_roles(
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
  @Patch('tickets/:id') async updateTicket(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { row, session, identity } = await this.support.ticket(req, id, true);
    const { version, ...input } = parse(ticketUpdateInput, body);
    if (row.targetKind === 'BOOK_PROPOSAL' && input.status && input.status !== row.status)
      throw new BadRequestException('Der Status folgt der Prüfung des Buchvorschlags in Filmary.');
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
  @Get('faqs') async faqs(@Req() req: Request) {
    await this.support.staff(req, 'content');
    return this.support.db.supportFaq.findMany({ orderBy: [{ position: 'asc' }, { id: 'asc' }] });
  }
  @Post('faqs') async createFaq(@Req() req: Request, @Body() body: unknown) {
    const actor = await this.support.staff(req, 'content');
    const input = parse(faqInput, body);
    return this.support.db.$transaction(async (tx) => {
      const row = await tx.supportFaq.create({ data: input });
      await this.support.audit(tx, actor.userId, 'faq.create', row.id, input);
      return row;
    });
  }
  @Put('faqs/:id') async updateFaq(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.support.staff(req, 'content');
    const input = parse(faqInput, body);
    return this.support.db.$transaction(async (tx) => {
      const row = await tx.supportFaq.update({ where: { id: uuid(id) }, data: input });
      await this.support.audit(tx, actor.userId, 'faq.update', row.id, input);
      return row;
    });
  }
  @Delete('faqs/:id') @HttpCode(204) async deleteFaq(@Req() req: Request, @Param('id') id: string) {
    const actor = await this.support.staff(req, 'content');
    await this.support.db.$transaction(async (tx) => {
      await tx.supportFaq.delete({ where: { id: uuid(id) } });
      await this.support.audit(tx, actor.userId, 'faq.delete', id);
    });
  }
  @Get('roadmap') async roadmap(@Req() req: Request) {
    await this.support.staff(req, 'roadmap');
    return this.support.db.roadmapItem.findMany({ orderBy: [{ position: 'asc' }, { id: 'asc' }] });
  }
  @Post('roadmap') async createRoadmap(@Req() req: Request, @Body() body: unknown) {
    const actor = await this.support.staff(req, 'roadmap');
    const input = parse(roadmapItemInput, body);
    return this.support.db.$transaction(async (tx) => {
      const row = await tx.roadmapItem.create({ data: input });
      await this.support.audit(tx, actor.userId, 'roadmap.create', row.id, input);
      return row;
    });
  }
  @Put('roadmap/:id') async updateRoadmap(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.support.staff(req, 'roadmap');
    const input = parse(roadmapItemInput, body);
    return this.support.db.$transaction(async (tx) => {
      const row = await tx.roadmapItem.update({ where: { id: uuid(id) }, data: input });
      await this.support.audit(tx, actor.userId, 'roadmap.update', row.id, input);
      return row;
    });
  }
  @Delete('roadmap/:id') @HttpCode(204) async deleteRoadmap(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    const actor = await this.support.staff(req, 'roadmap');
    await this.support.db.$transaction(async (tx) => {
      await tx.roadmapItem.delete({ where: { id: uuid(id) } });
      await this.support.audit(tx, actor.userId, 'roadmap.delete', id);
    });
  }
  @Get('audit') async audit(@Req() req: Request, @Query() query: unknown) {
    await this.support.staff(req, 'audit');
    const { page } = parse(supportPageInput, query);
    const items = await this.support.db.staffAudit.findMany({
      include: { actor: { select: personSelect } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 51,
      skip: (page - 1) * 50,
    });
    return { items: items.slice(0, 50), page, hasMore: items.length > 50 };
  }
}
