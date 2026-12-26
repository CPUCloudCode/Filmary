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
  CIRCLE_PROVIDERS_MAX,
  CIRCLE_SERIES_MAX,
  CIRCLE_SUGGESTIONS_MAX,
  CIRCLES_PER_USER_MAX,
  circleCandidateInput,
  circleCandidateUpdateInput,
  circleInput,
  circleInviteInput,
  circleLinkInput,
  circleMembershipInput,
  circleRoleInput,
  circleSeriesInput,
  circleSeriesPositionInput,
  circleUpdateInput,
  circleVoteInput,
  type CircleCandidateItem,
  type CircleProvider,
  type CircleRole,
  type CircleSession,
  type CircleSuggestionPage,
  type CircleVote,
  type WatchCircleDetail,
  type WatchCirclePage,
} from '@taleshelf/contracts';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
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
import { TrackingModule, TrackingService } from '../tracking/tracking.module.js';
import { rankCandidates, voteReasons, type Tally } from './rank.js';
import { circleSeries } from './series.js';
import { CircleLinksController, CircleLinksService, newLinkToken } from './links.js';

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
    @Inject(TrackingService) private readonly tracking: TrackingService,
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
      select: {
        role: true,
        joinedAt: true,
        invitedById: true,
        shareWatchlist: true,
        shareServices: true,
      },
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
        season: true,
        media: { select: { id: true, title: true } },
      },
    });
    return parties.map((party): CircleSession => ({
      id: party.id,
      startsAt: party.startsAt?.toISOString() ?? null,
      cancelled: !!party.cancelledAt,
      media: party.media,
      season: party.season,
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
            guestVotes: { include: { guest: { select: { name: true } } } },
          },
        },
        _count: { select: { guests: true } },
      },
    });
    if (!circle) throw notFound();
    const [names, blocked, providers, sessions] = await Promise.all([
      this.catalog.genreLookup(language),
      this.blockedOf(userId),
      this.providerList(circle.region, circle.providerIds, language),
      this.sessions(circleId, userId, 10),
    ]);
    const series = await circleSeries(
      this.db,
      circleId,
      userId,
      member.role !== 'MEMBER',
      blocked,
      names,
      language,
    );
    const joined = circle.members.filter((row) => row.joinedAt);
    const joinedIds = new Set(joined.map((row) => row.userId));
    const canManage = member.role !== 'MEMBER';
    type Row = (typeof circle.candidates)[number];
    const prepared = circle.candidates.map((row) => {
      // Votes of people who left are removed; count only current members.
      const votes = row.votes.filter(
        (vote) => joinedIds.has(vote.userId) && isVote(vote.vote),
      ) as (Row['votes'][number] & { vote: CircleVote })[];
      // Guests who voted through the link count like members; only members can be missing.
      const guestVotes = row.guestVotes.filter((vote) =>
        isVote(vote.vote),
      ) as (Row['guestVotes'][number] & {
        vote: CircleVote;
      })[];
      const all = [...votes.map((vote) => vote.vote), ...guestVotes.map((vote) => vote.vote)];
      const tally: Tally = {
        yes: all.filter((vote) => vote === 'YES').length,
        maybe: all.filter((vote) => vote === 'MAYBE').length,
        no: all.filter((vote) => vote === 'NO').length,
        missing: joined.length - votes.length,
      };
      const runtime = row.media.runtimeMinutes ?? null;
      const streams = this.streamsOn(row.media.watchProviders, circle.region, providers);
      return {
        row,
        votes,
        guestVotes,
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
    const ranked = rankCandidates(open, joined.length + circle._count.guests);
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
                guests: item.guestVotes.map((vote) => ({ name: vote.guest.name, vote: vote.vote })),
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
      series,
      sharing: { watchlist: member.shareWatchlist, services: member.shareServices },
      link:
        canManage && circle.linkToken && circle.linkExpiresAt && circle.linkExpiresAt > new Date()
          ? {
              token: circle.linkToken,
              expiresAt: circle.linkExpiresAt.toISOString(),
              guests: circle._count.guests,
            }
          : null,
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

  /* ---------- series together ---------- */

  private async seriesRow(circleId: string, seriesId: string) {
    if (!z.uuid().safeParse(seriesId).success) throw new NotFoundException('Serie nicht gefunden.');
    const row = await this.db.watchCircleSeries.findFirst({
      where: { id: seriesId, circleId },
      select: { id: true, mediaId: true, addedById: true, season: true, episode: true },
    });
    if (!row) throw new NotFoundException('Serie nicht gefunden.');
    return row;
  }
  /** Follow a series together; its episodes are loaded so the circle can pick a position. */
  async addSeries(userId: string, circleId: string, body: unknown, language: string) {
    await this.membership(circleId, userId);
    const parsed = circleSeriesInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Wähle eine Serie.');
    const media = await this.db.media.findUnique({
      where: { id: parsed.data.mediaId },
      select: { id: true, type: true },
    });
    if (!media) throw new NotFoundException('Titel nicht gefunden.');
    if (media.type !== 'TV')
      throw new BadRequestException('Gemeinsam verfolgen lassen sich Serien.');
    if ((await this.db.watchCircleSeries.count({ where: { circleId } })) >= CIRCLE_SERIES_MAX)
      throw new BadRequestException('Der Kreis verfolgt schon sehr viele Serien.');
    await this.tracking.loadEpisodes(media.id).catch(() => undefined);
    await this.db.watchCircleSeries
      .create({ data: { circleId, mediaId: media.id, addedById: userId } })
      .catch((error: unknown) => {
        if ((error as { code?: string }).code === 'P2002')
          throw new ConflictException('Diese Serie verfolgt der Kreis schon.');
        throw error;
      });
    return this.detail(userId, circleId, language);
  }
  /** Moves the shared position; other members hear about it, nobody's own progress changes. */
  async setSeriesPosition(
    userId: string,
    circleId: string,
    seriesId: string,
    body: unknown,
    language: string,
  ) {
    await this.membership(circleId, userId);
    const row = await this.seriesRow(circleId, seriesId);
    const parsed = circleSeriesPositionInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Folge.');
    const { season, episode } = parsed.data;
    if (season) {
      await this.tracking.loadEpisodes(row.mediaId).catch(() => undefined);
      const exists = await this.db.episode.count({
        where: { mediaId: row.mediaId, number: episode, season: { number: season } },
      });
      if (!exists) throw new BadRequestException('Diese Folge gibt es bei der Serie nicht.');
    }
    await this.db.watchCircleSeries.update({
      where: { id: row.id },
      data: { season, episode, updatedById: userId },
    });
    const moved = season > row.season || (season === row.season && episode > row.episode);
    if (moved) {
      const members = await this.db.watchCircleMember.findMany({
        where: { circleId, joinedAt: { not: null }, userId: { not: userId } },
        select: { userId: true },
      });
      for (const member of members)
        await this.notifications.circleNotice(
          member.userId,
          userId,
          circleId,
          'PROGRESS',
          row.mediaId,
        );
    }
    return this.detail(userId, circleId, language);
  }
  async removeSeries(userId: string, circleId: string, seriesId: string) {
    const member = await this.membership(circleId, userId);
    const row = await this.seriesRow(circleId, seriesId);
    if (member.role === 'MEMBER' && row.addedById !== userId)
      throw new ForbiddenException('Das darf nur, wer die Serie hinzugefügt hat.');
    await this.db.watchCircleSeries.delete({ where: { id: row.id } });
  }
  /** Takes the circle's position over into the own progress (only adds, never removes). */
  async adoptSeries(userId: string, circleId: string, seriesId: string, language: string) {
    await this.membership(circleId, userId);
    const row = await this.seriesRow(circleId, seriesId);
    if (!row.season) throw new BadRequestException('Der Kreis hat noch keine Folge geschaut.');
    await this.tracking.catchUpTo(
      userId,
      row.mediaId,
      row.season,
      row.episode,
      'circle:' + row.id + ':' + row.season + ':' + row.episode,
    );
    return this.detail(userId, circleId, language);
  }

  /* ---------- opt-ins, suggestions and services ---------- */

  async setSharing(userId: string, circleId: string, body: unknown, language: string) {
    await this.membership(circleId, userId);
    const parsed = circleMembershipInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Einstellung.');
    await this.db.watchCircleMember.update({
      where: { circleId_userId: { circleId, userId } },
      data: parsed.data,
    });
    return this.detail(userId, circleId, language);
  }
  /**
   * Titles planned by members who share their watchlist: not private entries, nothing a sharing
   * member already finished, nothing proposed before. Who planned what is never returned.
   */
  async suggestions(
    userId: string,
    circleId: string,
    language: string,
  ): Promise<CircleSuggestionPage> {
    await this.membership(circleId, userId);
    const circle = await this.db.watchCircle.findUnique({
      where: { id: circleId },
      select: {
        region: true,
        providerIds: true,
        members: {
          where: { joinedAt: { not: null }, shareWatchlist: true },
          select: { userId: true },
        },
        candidates: { select: { mediaId: true } },
      },
    });
    if (!circle) throw notFound();
    const sharing = circle.members.map((row) => row.userId);
    if (!sharing.length) return { sharing: 0, items: [] };
    const taken = circle.candidates.map((row) => row.mediaId);
    const [planned, finished] = await Promise.all([
      this.db.userMediaEntry.groupBy({
        by: ['mediaId'],
        where: {
          userId: { in: sharing },
          status: 'PLANNING',
          visibility: { not: 'PRIVATE' },
          mediaId: { notIn: taken },
        },
        _count: { _all: true },
        orderBy: [{ _count: { mediaId: 'desc' } }, { mediaId: 'asc' }],
        take: 200,
      }),
      this.db.userMediaEntry.findMany({
        where: { userId: { in: sharing }, status: { in: ['COMPLETED', 'DROPPED'] } },
        select: { mediaId: true },
      }),
    ]);
    const done = new Set(finished.map((row) => row.mediaId));
    const counts = new Map(
      planned.filter((row) => !done.has(row.mediaId)).map((row) => [row.mediaId, row._count._all]),
    );
    if (!counts.size) return { sharing: sharing.length, items: [] };
    const [media, names, providers] = await Promise.all([
      this.db.media.findMany({
        where: { id: { in: [...counts.keys()] } },
        include: mediaInclude(language),
      }),
      this.catalog.genreLookup(language),
      this.providerList(circle.region, circle.providerIds, language),
    ]);
    const items = media
      .map((row) => {
        const streams = this.streamsOn(row.watchProviders, circle.region, providers);
        return {
          media: mediaCard(row, names),
          lists: counts.get(row.id) ?? 0,
          providers: streams ?? [],
          popularity: row.popularity ?? 0,
        };
      })
      .sort(
        (a, b) =>
          b.lists - a.lists ||
          b.providers.length - a.providers.length ||
          b.popularity - a.popularity,
      )
      .slice(0, CIRCLE_SUGGESTIONS_MAX)
      .map(({ popularity: _popularity, ...item }) => item);
    return { sharing: sharing.length, items };
  }
  /** Admins: take over the streaming services of members who share them (up to twelve). */
  async servicesFromMembers(userId: string, circleId: string, language: string) {
    await this.manager(circleId, userId);
    const rows = await this.db.streamingSubscription.findMany({
      where: {
        user: {
          watchCircleMembers: {
            some: { circleId, joinedAt: { not: null }, shareServices: true },
          },
        },
      },
      select: { providerId: true },
      orderBy: { createdAt: 'asc' },
    });
    const ids = [...new Set(rows.map((row) => row.providerId))].slice(0, CIRCLE_PROVIDERS_MAX);
    if (!ids.length)
      throw new BadRequestException('Noch teilt niemand im Kreis seine Streamingdienste.');
    const circle = await this.db.watchCircle.findUnique({
      where: { id: circleId },
      select: { region: true },
    });
    const region = circle?.region ?? null;
    await this.db.watchCircle.update({
      where: { id: circleId },
      data: { providerIds: ids, ...(region ? {} : { region: 'DE' }) },
    });
    return this.detail(userId, circleId, language);
  }

  /* ---------- vote link ---------- */

  /** Admins: open the vote link, or extend the running one (token and guests stay). */
  async setLink(userId: string, circleId: string, body: unknown, language: string) {
    await this.manager(circleId, userId);
    await assertCanPublish(this.db, userId);
    const parsed = circleLinkInput.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException('Ungültige Laufzeit.');
    const circle = await this.db.watchCircle.findUnique({
      where: { id: circleId },
      select: { linkToken: true, linkExpiresAt: true },
    });
    const active =
      !!circle?.linkToken && !!circle.linkExpiresAt && circle.linkExpiresAt > new Date();
    await this.db.watchCircle.update({
      where: { id: circleId },
      data: {
        linkToken: active ? circle.linkToken : newLinkToken(),
        linkExpiresAt: new Date(Date.now() + parsed.data.days * 86_400_000),
        linkById: userId,
      },
    });
    // A fresh link starts without the guests of an expired one.
    if (!active) await this.db.watchCircleGuest.deleteMany({ where: { circleId } });
    return this.detail(userId, circleId, language);
  }
  /** Admins: close the link; guests and their votes are removed with it. */
  async removeLink(userId: string, circleId: string, language: string) {
    await this.manager(circleId, userId);
    await this.db.$transaction([
      this.db.watchCircleGuest.deleteMany({ where: { circleId } }),
      this.db.watchCircle.update({
        where: { id: circleId },
        data: { linkToken: null, linkExpiresAt: null, linkById: null },
      }),
    ]);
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

  /** Own opt-ins: watchlist for suggestions, services for the circle. */
  @Patch(':id/membership')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { shareWatchlist: { type: 'boolean' }, shareServices: { type: 'boolean' } },
    },
  })
  async sharing(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.circles.setSharing(userId, id, body, requestLanguage(req));
  }
  /** Titles from the watchlists members share; who planned them stays hidden. */
  @Get(':id/suggestions') async suggestions(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    return this.circles.suggestions(userId, id, requestLanguage(req));
  }
  /** Admins: take over the services of members who share them. */
  @Post(':id/providers/members')
  @HttpCode(200)
  async servicesFromMembers(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    return this.circles.servicesFromMembers(userId, id, requestLanguage(req));
  }
  @Post(':id/series')
  @HttpCode(200)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['mediaId'],
      properties: { mediaId: { type: 'string', format: 'uuid' } },
    },
  })
  async addSeries(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.circles.addSeries(userId, id, body, requestLanguage(req));
  }
  /** The episode the circle watched together last (0/0: not started). */
  @Put(':id/series/:seriesId')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['season', 'episode'],
      properties: { season: { type: 'integer' }, episode: { type: 'integer' } },
    },
  })
  async seriesPosition(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('seriesId') seriesId: string,
    @Body() body: unknown,
  ) {
    const { userId } = await this.auth.require(req);
    return this.circles.setSeriesPosition(userId, id, seriesId, body, requestLanguage(req));
  }
  @Delete(':id/series/:seriesId')
  @HttpCode(204)
  async removeSeries(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('seriesId') seriesId: string,
  ) {
    const { userId } = await this.auth.require(req);
    await this.circles.removeSeries(userId, id, seriesId);
  }
  /** Mark the circle's episodes as watched in the own progress (adds only). */
  @Post(':id/series/:seriesId/adopt')
  @HttpCode(200)
  async adoptSeries(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('seriesId') seriesId: string,
  ) {
    const { userId } = await this.auth.require(req);
    return this.circles.adoptSeries(userId, id, seriesId, requestLanguage(req));
  }
  /** Admins: open or extend the vote link (1–30 days). */
  @Put(':id/link')
  @ApiBody({
    schema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 30 } } },
  })
  async setLink(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.circles.setLink(userId, id, body, requestLanguage(req));
  }
  /** Admins: close the vote link and remove its guests. */
  @Delete(':id/link')
  async removeLink(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    return this.circles.removeLink(userId, id, requestLanguage(req));
  }
}

@Module({
  imports: [AuthModule, CatalogModule, NotificationsModule, StreamingModule, TrackingModule],
  controllers: [CirclesController, CircleLinksController],
  providers: [CirclesService, CircleLinksService],
})
export class CirclesModule {}
