import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import {
  CIRCLE_CANDIDATES_MAX,
  CIRCLE_MEMBERS_MAX,
  CIRCLES_PER_USER_MAX,
  circleCandidateInput,
  circleCandidateUpdateInput,
  circleInput,
  circleInviteInput,
  circleRoleInput,
  circleUpdateInput,
  circleVoteInput,
  type CircleCandidateItem,
  type CircleProvider,
  type CircleRole,
  type CircleSession,
  type CircleVote,
  type WatchCircleDetail,
  type WatchCirclePage,
} from '@filmary/contracts';
import { mediaCard, mediaInclude } from '@filmary/metadata';
import { CACHE, DB, type PrismaClient } from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import {
  NotificationsModule,
  NotificationsService,
} from '../notifications/notifications.module.js';
import { StreamingModule, StreamingService } from '../streaming/streaming.module.js';
import { friendIdsAmong, refSelect, toRef } from '../users/access.js';
import { assertCanPublish } from '../users/sanctions.js';
import { rankCandidates, voteReasons, type Tally } from './rank.js';

const CIRCLES_PER_DAY = 10;
/** A watch night counts as upcoming for a few hours after it started (as on /parties). */
const RUNNING_MS = 4 * 3600_000;
const notFound = () => new NotFoundException('Watch Circle nicht gefunden.');
const isRole = (value: string): value is CircleRole =>
  value === 'OWNER' || value === 'ADMIN' || value === 'MEMBER';
const isVote = (value: string): value is CircleVote =>
  value === 'YES' || value === 'MAYBE' || value === 'NO';

/**
 * Watch circles (F04). Only joined members see a circle; an open invitation shows its name and
 * who invited. Members are invited among the inviter's friends; nobody's library or progress is
 * read, and votes on a candidate stay hidden until one voted on it oneself.
 */
@Injectable()
export class CirclesService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(StreamingService) private readonly streaming: StreamingService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  private async bump(key: string, seconds: number) {
    const value = await this.redis.incr(key);
    if (value === 1) await this.redis.expire(key, seconds);
    return value;
  }
  /** The viewer's membership; 404 unless joined (or, with `pending`, invited). */
  private async membership(circleId: string, userId: string, pending = false) {
    if (!z.uuid().safeParse(circleId).success) throw notFound();
    const row = await this.db.watchCircleMember.findUnique({
      where: { circleId_userId: { circleId, userId } },
      select: { role: true, joinedAt: true, invitedById: true },
    });
    if (!row || (!row.joinedAt && !pending)) throw notFound();
    return { ...row, role: isRole(row.role) ? row.role : 'MEMBER' };
  }
  private async manager(circleId: string, userId: string) {
    const member = await this.membership(circleId, userId);
    if (member.role === 'MEMBER')
      throw new ForbiddenException('Das dürfen nur Verwaltende des Kreises.');
    return member;
  }
  /** People the viewer blocks or is blocked by. */
  private async blockedOf(userId: string) {
    const rows = await this.db.block.findMany({
      where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
      select: { blockerId: true, blockedId: true },
    });
    return new Set(
      rows.flatMap((row) => [row.blockerId, row.blockedId]).filter((id) => id !== userId),
    );
  }
  private async providerList(region: string | null, ids: number[], language: string) {
    if (!region || !ids.length) return [];
    const available = await this.streaming.available(language, region).catch(() => null);
    const known = new Map((available?.items ?? []).map((item) => [item.id, item]));
    // A service the catalogue no longer lists keeps its id; it simply shows without logo.
    return ids.map((id) => {
      const item = known.get(id);
      return { id, name: item?.name ?? '#' + id, logoPath: item?.logoPath ?? null };
    });
  }
  /** The circle's services that stream a title (flat rate or free) in the circle's country. */
  private streamsOn(snapshot: unknown, region: string | null, providers: CircleProvider[]) {
    if (!region || !providers.length) return null;
    const data = (snapshot ?? {}) as Record<string, { s?: unknown } | undefined>;
    const ids = Array.isArray(data[region]?.s)
      ? (data[region]!.s as unknown[]).filter((id): id is number => typeof id === 'number')
      : [];
    return providers.filter((provider) => ids.includes(provider.id));
  }
  private async sessions(circleId: string, viewerId: string, take: number) {
    const parties = await this.db.watchParty.findMany({
      where: {
        circleId,
        OR: [{ hostId: viewerId }, { guests: { some: { userId: viewerId } } }],
        AND: [
          {
            OR: [
              { startsAt: null },
              { startsAt: { gte: new Date(Date.now() - RUNNING_MS) } },
              { createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
            ],
          },
        ],
      },
      orderBy: [{ startsAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }],
      take,
      select: {
        id: true,
        startsAt: true,
        cancelledAt: true,
        media: { select: { id: true, title: true } },
      },
    });
    return parties.map((party): CircleSession => ({
      id: party.id,
      startsAt: party.startsAt?.toISOString() ?? null,
      cancelled: !!party.cancelledAt,
      media: party.media,
    }));
  }

  async list(userId: string): Promise<WatchCirclePage> {
    const [rows, blocked] = await Promise.all([
      this.db.watchCircleMember.findMany({
        where: { userId },
        orderBy: [{ joinedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
        select: {
          role: true,
          joinedAt: true,
          invitedBy: { select: refSelect },
          circle: {
            select: {
              id: true,
              name: true,
              description: true,
              members: {
                where: { joinedAt: { not: null } },
                orderBy: { joinedAt: 'asc' },
                select: { userId: true, user: { select: refSelect } },
              },
              candidates: {
                where: { doneAt: null },
                select: { votes: { where: { userId }, select: { userId: true } } },
              },
            },
          },
        },
      }),
      this.blockedOf(userId),
    ]);
    const items = [];
    for (const row of rows) {
      const joined = !!row.joinedAt;
      const circle = row.circle;
      const sessions = joined ? await this.sessions(circle.id, userId, 5) : [];
      const now = Date.now() - RUNNING_MS;
      items.push({
        id: circle.id,
        name: circle.name,
        description: circle.description,
        role: isRole(row.role) ? row.role : ('MEMBER' as const),
        joined,
        invitedBy: !joined && row.invitedBy ? toRef(row.invitedBy) : null,
        members: joined
          ? circle.members
              .filter((member) => !blocked.has(member.userId))
              .slice(0, 6)
              .map((member) => toRef(member.user))
          : [],
        memberCount: circle.members.length,
        openCandidates: joined ? circle.candidates.length : 0,
        unvoted: joined ? circle.candidates.filter((item) => !item.votes.length).length : 0,
        nextSession:
          sessions.find(
            (session) =>
              !session.cancelled && (!session.startsAt || Date.parse(session.startsAt) >= now),
          ) ?? null,
      });
    }
    return { items };
  }

  async detail(userId: string, circleId: string, language: string): Promise<WatchCircleDetail> {
    const member = await this.membership(circleId, userId);
    const circle = await this.db.watchCircle.findUnique({
      where: { id: circleId },
      include: {
        members: {
          orderBy: [{ joinedAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
          include: { user: { select: refSelect } },
        },
        candidates: {
          orderBy: { createdAt: 'asc' },
          include: {
            media: { include: mediaInclude(language) },
            addedBy: { select: refSelect },
            votes: { include: { user: { select: refSelect } } },
          },
        },
      },
    });
    if (!circle) throw notFound();
    const [names, blocked, providers, sessions] = await Promise.all([
      this.catalog.genreLookup(language),
      this.blockedOf(userId),
      this.providerList(circle.region, circle.providerIds, language),
      this.sessions(circleId, userId, 10),
    ]);
    const joined = circle.members.filter((row) => row.joinedAt);
    const joinedIds = new Set(joined.map((row) => row.userId));
    const canManage = member.role !== 'MEMBER';
    type Row = (typeof circle.candidates)[number];
    const prepared = circle.candidates.map((row) => {
      // Votes of people who left are removed; count only current members.
      const votes = row.votes.filter(
        (vote) => joinedIds.has(vote.userId) && isVote(vote.vote),
      ) as (Row['votes'][number] & { vote: CircleVote })[];
      const tally: Tally = {
        yes: votes.filter((vote) => vote.vote === 'YES').length,
        maybe: votes.filter((vote) => vote.vote === 'MAYBE').length,
        no: votes.filter((vote) => vote.vote === 'NO').length,
        missing: joined.length - votes.length,
      };
      const runtime = row.media.runtimeMinutes ?? null;
      const streams = this.streamsOn(row.media.watchProviders, circle.region, providers);
      return {
        row,
        votes,
        id: row.id,
        createdAt: row.createdAt,
        tally,
        runtime,
        streams,
        overBudget: !!circle.budgetMinutes && !!runtime && runtime > circle.budgetMinutes,
        available: streams === null ? null : streams.length > 0,
      };
    });
    const open = prepared.filter((item) => !item.row.doneAt);
    const ranked = rankCandidates(open, joined.length);
    const toItem = (item: (typeof prepared)[number]): CircleCandidateItem => {
      const mine = item.votes.find((vote) => vote.userId === userId)?.vote ?? null;
      const reasons = item.row.doneAt
        ? []
        : (ranked.reasons.get(item.id) ?? []).filter(
            (reason) => mine !== null || !voteReasons.has(reason),
          );
      return {
        id: item.id,
        media: mediaCard(item.row.media, names),
        addedBy:
          item.row.addedBy && !blocked.has(item.row.addedBy.id) ? toRef(item.row.addedBy) : null,
        note: item.row.note,
        createdAt: item.row.createdAt.toISOString(),
        done: !!item.row.doneAt,
        myVote: mine,
        votes:
          mine === null
            ? null
            : {
                ...item.tally,
                voters: item.votes
                  .filter((vote) => !blocked.has(vote.userId))
                  .map((vote) => ({ user: toRef(vote.user), vote: vote.vote })),
              },
        runtimeMinutes: item.runtime,
        overBudget: item.overBudget,
        providers: item.streams ?? [],
        reasons,
        canEdit: canManage || item.row.addedById === userId,
      };
    };
    return {
      id: circle.id,
      name: circle.name,
      description: circle.description,
      role: member.role,
      budgetMinutes: circle.budgetMinutes,
      region: circle.region,
      providers,
      members: circle.members
        .filter((row) => !blocked.has(row.userId))
        .map((row) => ({
          user: toRef(row.user),
          role: isRole(row.role) ? row.role : 'MEMBER',
          joined: !!row.joinedAt,
        })),
      candidates: ranked.ordered.map(toItem),
      pick: ranked.pick,
      done: prepared
        .filter((item) => item.row.doneAt)
        .sort((a, b) => b.row.doneAt!.getTime() - a.row.doneAt!.getTime())
        .slice(0, 20)
        .map(toItem),
      sessions,
      canManage,
    };
  }

  /** Invitations among the inviter's friends who do not block (or are blocked by) a member. */
  private async invite(circleId: string, inviterId: string, usernames: string[]) {
    const ids = await friendIdsAmong(this.db, inviterId, usernames);
    if (!ids.length) return [];
    const [present, blocks, busy] = await Promise.all([
      this.db.watchCircleMember.findMany({ where: { circleId }, select: { userId: true } }),
      this.db.block.findMany({
        where: {
          OR: [
            { blockerId: { in: ids }, blocked: { watchCircleMembers: { some: { circleId } } } },
            { blockedId: { in: ids }, blocker: { watchCircleMembers: { some: { circleId } } } },
          ],
        },
        select: { blockerId: true, blockedId: true },
      }),
      this.db.watchCircleMember.groupBy({
        by: ['userId'],
        where: { userId: { in: ids } },
        _count: { _all: true },
      }),
    ]);
    const taken = new Set(present.map((row) => row.userId));
    const blocked = new Set(blocks.flatMap((row) => [row.blockerId, row.blockedId]));
    const full = new Set(
      busy.filter((row) => row._count._all >= CIRCLES_PER_USER_MAX).map((row) => row.userId),
    );
    const fresh = ids.filter((id) => !taken.has(id) && !blocked.has(id) && !full.has(id));
    if (taken.size + fresh.length > CIRCLE_MEMBERS_MAX)
      throw new BadRequestException('So viele Personen passen nicht in einen Kreis.');
    if (fresh.length)
      await this.db.watchCircleMember.createMany({
        data: fresh.map((userId) => ({ circleId, userId, invitedById: inviterId })),
        skipDuplicates: true,
      });
    for (const userId of fresh)
      await this.notifications.circleNotice(userId, inviterId, circleId, 'INVITE');
    return fresh;
  }

  async create(userId: string, body: unknown, language: string) {
    const parsed = circleInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte gib dem Kreis einen Namen.');
    await assertCanPublish(this.db, userId);
    if ((await this.db.watchCircleMember.count({ where: { userId } })) >= CIRCLES_PER_USER_MAX)
      throw new BadRequestException('Du bist schon in sehr vielen Kreisen.');
    if ((await this.bump('circle:' + userId, 86_400)) > CIRCLES_PER_DAY)
      throw new HttpException('Du hast heute schon viele Kreise angelegt.', 429);
    const { invite, ...data } = parsed.data;
    const circle = await this.db.watchCircle.create({
      data: {
        ...data,
        members: { create: { userId, role: 'OWNER', joinedAt: new Date() } },
      },
      select: { id: true },
    });
    await this.invite(circle.id, userId, invite);
    return this.detail(userId, circle.id, language);
  }
  async update(userId: string, circleId: string, body: unknown, language: string) {
    await this.manager(circleId, userId);
    const parsed = circleUpdateInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Änderung.');
    await this.db.watchCircle.update({ where: { id: circleId }, data: parsed.data });
    return this.detail(userId, circleId, language);
  }
  async remove(userId: string, circleId: string) {
    const member = await this.membership(circleId, userId);
    if (member.role !== 'OWNER')
      throw new ForbiddenException('Nur wer den Kreis besitzt, kann ihn löschen.');
    await this.db.watchCircle.delete({ where: { id: circleId } });
  }
  async addMembers(userId: string, circleId: string, body: unknown, language: string) {
    await this.manager(circleId, userId);
    const parsed = circleInviteInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Wähle mindestens eine Person.');
    await assertCanPublish(this.db, userId);
    const added = await this.invite(circleId, userId, parsed.data.usernames);
    if (!added.length)
      throw new BadRequestException(
        'Einladen kannst du nur Freundinnen und Freunde, die noch nicht im Kreis sind.',
      );
    return this.detail(userId, circleId, language);
  }
  async join(userId: string, circleId: string, language: string) {
    const member = await this.membership(circleId, userId, true);
    if (!member.joinedAt) {
      await this.db.watchCircleMember.update({
        where: { circleId_userId: { circleId, userId } },
        data: { joinedAt: new Date() },
      });
      if (member.invitedById)
        await this.notifications.circleNotice(member.invitedById, userId, circleId, 'JOINED');
    }
    return this.detail(userId, circleId, language);
  }
  /** Declines an invitation or leaves; an owner's role passes on (see the database trigger). */
  async leave(userId: string, circleId: string) {
    await this.membership(circleId, userId, true);
    await this.db.watchCircleMember.delete({ where: { circleId_userId: { circleId, userId } } });
  }
  private async target(circleId: string, username: string) {
    const row = await this.db.watchCircleMember.findFirst({
      where: { circleId, user: { username } },
      select: { userId: true, role: true, joinedAt: true },
    });
    if (!row) throw new NotFoundException('Diese Person ist nicht im Kreis.');
    return row;
  }
  async setRole(
    userId: string,
    circleId: string,
    username: string,
    body: unknown,
    language: string,
  ) {
    const member = await this.membership(circleId, userId);
    if (member.role !== 'OWNER')
      throw new ForbiddenException('Rollen vergibt nur, wer den Kreis besitzt.');
    const parsed = circleRoleInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Rolle.');
    const target = await this.target(circleId, username);
    if (target.userId === userId || !target.joinedAt)
      throw new BadRequestException('Diese Rolle lässt sich nicht ändern.');
    await this.db.watchCircleMember.update({
      where: { circleId_userId: { circleId, userId: target.userId } },
      data: { role: parsed.data.role },
    });
    return this.detail(userId, circleId, language);
  }
  /** Removes a member or withdraws an invitation; admins only by the owner. */
  async removeMember(userId: string, circleId: string, username: string, language: string) {
    const member = await this.manager(circleId, userId);
    const target = await this.target(circleId, username);
    if (target.userId === userId)
      throw new BadRequestException('Zum Austreten nutze „Kreis verlassen“.');
    if (target.role === 'OWNER' || (target.role === 'ADMIN' && member.role !== 'OWNER'))
      throw new ForbiddenException('Diese Person kannst du nicht entfernen.');
    await this.db.watchCircleMember.delete({
      where: { circleId_userId: { circleId, userId: target.userId } },
    });
    return this.detail(userId, circleId, language);
  }

  async addCandidate(userId: string, circleId: string, body: unknown, language: string) {
    await this.membership(circleId, userId);
    const parsed = circleCandidateInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Wähle einen Titel.');
    const { mediaId, note } = parsed.data;
    if (!(await this.db.media.findUnique({ where: { id: mediaId }, select: { id: true } })))
      throw new NotFoundException('Titel nicht gefunden.');
    const existing = await this.db.watchCircleCandidate.findUnique({
      where: { circleId_mediaId: { circleId, mediaId } },
      select: { id: true, doneAt: true },
    });
    if (existing && !existing.doneAt)
      throw new ConflictException('Dieser Titel steht schon zur Auswahl.');
    const open = await this.db.watchCircleCandidate.count({ where: { circleId, doneAt: null } });
    if (open >= CIRCLE_CANDIDATES_MAX)
      throw new BadRequestException('Es stehen schon sehr viele Titel zur Auswahl.');
    const candidate = existing
      ? await this.db.watchCircleCandidate.update({
          where: { id: existing.id },
          data: { doneAt: null, createdAt: new Date(), addedById: userId, note },
          select: { id: true },
        })
      : await this.db.watchCircleCandidate.create({
          data: { circleId, mediaId, note, addedById: userId },
          select: { id: true },
        });
    // Proposing a title is a yes; everyone else votes on their own.
    await this.db.watchCircleVote.upsert({
      where: { candidateId_userId: { candidateId: candidate.id, userId } },
      create: { candidateId: candidate.id, userId, vote: 'YES' },
      update: { vote: 'YES' },
    });
    return this.detail(userId, circleId, language);
  }
  private async candidate(circleId: string, candidateId: string) {
    if (!z.uuid().safeParse(candidateId).success) throw notFound();
    const row = await this.db.watchCircleCandidate.findFirst({
      where: { id: candidateId, circleId },
      select: { id: true, addedById: true, doneAt: true },
    });
    if (!row) throw new NotFoundException('Titel nicht gefunden.');
    return row;
  }
  async updateCandidate(
    userId: string,
    circleId: string,
    candidateId: string,
    body: unknown,
    language: string,
  ) {
    const member = await this.membership(circleId, userId);
    const row = await this.candidate(circleId, candidateId);
    if (member.role === 'MEMBER' && row.addedById !== userId)
      throw new ForbiddenException('Das darf nur, wer den Titel vorgeschlagen hat.');
    const parsed = circleCandidateUpdateInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Änderung.');
    if (parsed.data.done === false && row.doneAt) {
      const open = await this.db.watchCircleCandidate.count({
        where: { circleId, doneAt: null },
      });
      if (open >= CIRCLE_CANDIDATES_MAX)
        throw new BadRequestException('Es stehen schon sehr viele Titel zur Auswahl.');
    }
    await this.db.watchCircleCandidate.update({
      where: { id: row.id },
      data: {
        ...(parsed.data.done !== undefined
          ? { doneAt: parsed.data.done ? (row.doneAt ?? new Date()) : null }
          : {}),
        ...(parsed.data.note !== undefined ? { note: parsed.data.note } : {}),
      },
    });
    return this.detail(userId, circleId, language);
  }
  async removeCandidate(userId: string, circleId: string, candidateId: string) {
    const member = await this.membership(circleId, userId);
    const row = await this.candidate(circleId, candidateId);
    if (member.role === 'MEMBER' && row.addedById !== userId)
      throw new ForbiddenException('Das darf nur, wer den Titel vorgeschlagen hat.');
    await this.db.watchCircleCandidate.delete({ where: { id: row.id } });
  }
  async vote(
    userId: string,
    circleId: string,
    candidateId: string,
    body: unknown,
    language: string,
  ) {
    await this.membership(circleId, userId);
    const row = await this.candidate(circleId, candidateId);
    if (row.doneAt) throw new BadRequestException('Über diesen Titel wird nicht mehr abgestimmt.');
    const parsed = circleVoteInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Stimme.');
    if (parsed.data.vote === null)
      await this.db.watchCircleVote.deleteMany({ where: { candidateId: row.id, userId } });
    else
      await this.db.watchCircleVote.upsert({
        where: { candidateId_userId: { candidateId: row.id, userId } },
        create: { candidateId: row.id, userId, vote: parsed.data.vote },
        update: { vote: parsed.data.vote },
      });
    return this.detail(userId, circleId, language);
  }
}

@ApiTags('Watch circles')
@ApiCookieAuth()
@Controller('circles')
class CirclesController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CirclesService) private readonly circles: CirclesService,
  ) {}
  /** Own circles and open invitations. */
  @Get() async list(@Req() req: Request): Promise<WatchCirclePage> {
    const { userId } = await this.auth.require(req);
    return this.circles.list(userId);
  }
  @Post()
  @ApiBody({
    schema: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', maxLength: 60 },
        description: { type: 'string', maxLength: 300 },
        budgetMinutes: { type: 'integer', minimum: 30, maximum: 600, nullable: true },
        region: { type: 'string', pattern: '^[A-Z]{2}$', nullable: true },
        providerIds: { type: 'array', items: { type: 'integer' }, maxItems: 12 },
        invite: { type: 'array', items: { type: 'string' }, maxItems: 20 },
      },
    },
  })
  async create(@Req() req: Request, @Body() body: unknown): Promise<WatchCircleDetail> {
    const { userId } = await this.auth.require(req);
    return this.circles.create(userId, body, requestLanguage(req));
  }
  @Get(':id') async detail(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    return this.circles.detail(userId, id, requestLanguage(req));
  }
  /** Admins: name, description, time budget, country and services. */
  @Patch(':id')
  @ApiBody({ schema: { type: 'object' } })
  async update(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.circles.update(userId, id, body, requestLanguage(req));
  }
  /** Owner: deletes the circle with its candidates and votes. */
  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    await this.circles.remove(userId, id);
  }
  /** Admins: invite friends (they accept themselves). */
  @Post(':id/members')
  @HttpCode(200)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['usernames'],
      properties: { usernames: { type: 'array', items: { type: 'string' }, maxItems: 20 } },
    },
  })
  async invite(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.circles.addMembers(userId, id, body, requestLanguage(req));
  }
  /** Accept an invitation. */
  @Put(':id/membership')
  async join(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    return this.circles.join(userId, id, requestLanguage(req));
  }
  /** Decline an invitation or leave the circle. */
  @Delete(':id/membership')
  @HttpCode(204)
  async leave(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    await this.circles.leave(userId, id);
  }
  /** Owner: make someone an admin or a member again. */
  @Patch(':id/members/:username')
  @ApiBody({
    schema: { type: 'object', properties: { role: { type: 'string', enum: ['ADMIN', 'MEMBER'] } } },
  })
  async role(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('username') username: string,
    @Body() body: unknown,
  ) {
    const { userId } = await this.auth.require(req);
    return this.circles.setRole(userId, id, username, body, requestLanguage(req));
  }
  /** Admins: remove a member or withdraw an invitation; their votes go with them. */
  @Delete(':id/members/:username')
  async removeMember(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('username') username: string,
  ) {
    const { userId } = await this.auth.require(req);
    return this.circles.removeMember(userId, id, username, requestLanguage(req));
  }
  /** Propose a title (counts as the proposer's yes). */
  @Post(':id/candidates')
  @HttpCode(200)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['mediaId'],
      properties: {
        mediaId: { type: 'string', format: 'uuid' },
        note: { type: 'string', maxLength: 200 },
      },
    },
  })
  async addCandidate(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.circles.addCandidate(userId, id, body, requestLanguage(req));
  }
  /** Proposer or admins: mark as watched/set aside (or reopen), change the note. */
  @Patch(':id/candidates/:candidateId')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { done: { type: 'boolean' }, note: { type: 'string', maxLength: 200 } },
    },
  })
  async updateCandidate(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('candidateId') candidateId: string,
    @Body() body: unknown,
  ) {
    const { userId } = await this.auth.require(req);
    return this.circles.updateCandidate(userId, id, candidateId, body, requestLanguage(req));
  }
  @Delete(':id/candidates/:candidateId')
  @HttpCode(204)
  async removeCandidate(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('candidateId') candidateId: string,
  ) {
    const { userId } = await this.auth.require(req);
    await this.circles.removeCandidate(userId, id, candidateId);
  }
  /** Own vote: YES, MAYBE or NO ("not tonight"); null takes it back. */
  @Put(':id/candidates/:candidateId/vote')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { vote: { type: 'string', enum: ['YES', 'MAYBE', 'NO'], nullable: true } },
    },
  })
  async vote(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('candidateId') candidateId: string,
    @Body() body: unknown,
  ) {
    const { userId } = await this.auth.require(req);
    return this.circles.vote(userId, id, candidateId, body, requestLanguage(req));
  }
}

@Module({
  imports: [AuthModule, CatalogModule, NotificationsModule, StreamingModule],
  controllers: [CirclesController],
  providers: [CirclesService],
})
export class CirclesModule {}
