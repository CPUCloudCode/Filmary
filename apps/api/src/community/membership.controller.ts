import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  channelBanInput,
  channelJoinInput,
  channelRequestDecision,
  channelRequestInput,
  forumRoleInput,
  type ForumJoinRequest,
  type ForumMemberPage,
  type ForumBan,
} from '@taleshelf/contracts';
import { AuthService } from '../auth/auth.service.js';
import { NotificationsService } from '../notifications/notifications.module.js';
import { refSelect, toRef } from '../users/access.js';
import { CommunityService, isStaff } from './community.service.js';
import { REQUEST_COOLDOWN_MS, passwordMatches } from './channel-access.js';

const MEMBER_PAGE = 50;

@ApiTags('Community')
@Controller('community')
export class MembershipController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CommunityService) private readonly forum: CommunityService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}
  private get db() {
    return this.forum.db;
  }

  /** Joins an open community, or a password community with its password. */
  @Put('channels/:slug/membership')
  @HttpCode(204)
  @ApiBody({
    required: false,
    schema: { type: 'object', properties: { password: { type: 'string' } } },
  })
  async joinChannel(@Req() req: Request, @Param('slug') slug: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (await this.forum.role(channel.id, session.userId)) return;
    await this.forum.assertNotBanned(channel.id, session.userId);
    // Only the app team skips the gate, and only in the official communities it runs.
    const team = channel.official && isStaff(session);
    if (channel.access === 'REQUEST' && !team)
      throw new ForbiddenException('Diese Community nimmt Mitglieder nur auf Anfrage auf.');
    if (channel.access === 'PASSWORD' && !team) {
      const parsed = channelJoinInput.safeParse(body ?? {});
      if (!parsed.success || !parsed.data.password)
        throw new BadRequestException('Bitte gib das Passwort der Community ein.');
      await this.forum.limit(session.userId, 'join-password:' + channel.id, 10, 3600);
      if (!(await passwordMatches(parsed.data.password, channel.passwordHash)))
        throw new ForbiddenException('Das Passwort stimmt nicht.');
    }
    await this.forum.join(channel.id, session.userId);
  }

  /** Asks to join a community that admits on request; owner and moderators are told. */
  @Post('channels/:slug/requests')
  @HttpCode(204)
  @ApiBody({ schema: { type: 'object', properties: { message: { type: 'string' } } } })
  async requestJoin(@Req() req: Request, @Param('slug') slug: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (channel.access !== 'REQUEST')
      throw new BadRequestException('Dieser Community kannst du direkt beitreten.');
    if (await this.forum.role(channel.id, session.userId))
      throw new BadRequestException('Du bist schon Mitglied.');
    await this.forum.assertNotBanned(channel.id, session.userId);
    const parsed = channelRequestInput.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException('Die Nachricht ist zu lang.');
    const existing = await this.db.communityJoinRequest.findUnique({
      where: { communityId_userId: { communityId: channel.id, userId: session.userId } },
    });
    if (existing?.declinedAt && Date.now() - existing.declinedAt.getTime() < REQUEST_COOLDOWN_MS)
      throw new BadRequestException(
        'Deine letzte Anfrage wurde abgelehnt. Du kannst es nach einer Woche erneut versuchen.',
      );
    await this.forum.limit(session.userId, 'join-request', 10, 86_400);
    await this.db.communityJoinRequest.upsert({
      where: { communityId_userId: { communityId: channel.id, userId: session.userId } },
      create: { communityId: channel.id, userId: session.userId, message: parsed.data.message },
      update: { message: parsed.data.message, createdAt: new Date(), declinedAt: null },
    });
    const team = await this.db.communityMember.findMany({
      where: { communityId: channel.id, role: { in: ['OWNER', 'MODERATOR'] } },
      select: { userId: true },
    });
    for (const member of team)
      if (!(await this.forum.blocks(member.userId, session.userId)))
        await this.notifications.bundledNotice(member.userId, session.userId, 'COMMUNITY_REQUEST', {
          communityId: channel.id,
        });
  }
  /** Withdraws the own open request. */
  @Delete('channels/:slug/requests')
  @HttpCode(204)
  async withdrawRequest(@Req() req: Request, @Param('slug') slug: string) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    await this.db.communityJoinRequest.deleteMany({
      where: { communityId: channel.id, userId: session.userId, declinedAt: null },
    });
  }
  /** Open join requests, oldest first (moderators only). */
  @Get('channels/:slug/requests')
  async joinRequests(
    @Req() req: Request,
    @Param('slug') slug: string,
  ): Promise<{ items: ForumJoinRequest[] }> {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation sieht Beitrittsanfragen.');
    const rows = await this.db.communityJoinRequest.findMany({
      where: { communityId: channel.id, declinedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { message: true, createdAt: true, user: { select: refSelect } },
    });
    return {
      items: rows.map((row) => ({
        user: toRef(row.user),
        message: row.message,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }
  /** Accepts (joins and tells the person) or declines a join request. */
  @Post('channels/:slug/requests/:username')
  @HttpCode(204)
  @ApiBody({
    schema: { type: 'object', required: ['accept'], properties: { accept: { type: 'boolean' } } },
  })
  async decideRequest(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Param('username') username: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation beantwortet Beitrittsanfragen.');
    const parsed = channelRequestDecision.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Entscheidung.');
    const user = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    const request = user
      ? await this.db.communityJoinRequest.findUnique({
          where: { communityId_userId: { communityId: channel.id, userId: user.id } },
        })
      : null;
    if (!user || !request || request.declinedAt)
      throw new NotFoundException('Diese Anfrage gibt es nicht mehr.');
    if (parsed.data.accept) {
      if (await this.forum.activeBan(channel.id, user.id))
        throw new BadRequestException('Diese Person ist aus der Community ausgeschlossen.');
      await this.forum.join(channel.id, user.id);
      await this.db.communityJoinRequest.delete({
        where: { communityId_userId: { communityId: channel.id, userId: user.id } },
      });
      await this.notifications.bundledNotice(user.id, session.userId, 'COMMUNITY_ACCEPTED', {
        communityId: channel.id,
      });
    } else
      await this.db.communityJoinRequest.update({
        where: { communityId_userId: { communityId: channel.id, userId: user.id } },
        data: { declinedAt: new Date() },
      });
    await this.db.auditEvent.create({
      data: {
        userId: session.userId,
        action:
          'community.request.' + (parsed.data.accept ? 'accepted:' : 'declined:') + channel.slug,
      },
    });
    await this.forum.log(
      channel.id,
      session.userId,
      parsed.data.accept ? 'request_accepted' : 'request_declined',
      { targetUserId: user.id },
    );
  }

  /** Members with roles: everyone for open communities, members and staff for closed ones. */
  @Get('channels/:slug/members')
  async members(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Query('page') pageParam: unknown,
    @Query('q') qParam: unknown,
  ): Promise<ForumMemberPage> {
    const session = await this.auth.session(req);
    const channel = await this.forum.channel(slug);
    await this.forum.assertReadable(channel.id, session);
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(200)
      .catch(1)
      .parse(pageParam ?? 1);
    const q = z
      .string()
      .trim()
      .max(40)
      .catch('')
      .parse(qParam ?? '');
    const hidden = await this.forum.hiddenFor(session?.userId ?? null);
    const rows = await this.db.communityMember.findMany({
      where: {
        communityId: channel.id,
        ...(hidden.size ? { userId: { notIn: [...hidden] } } : {}),
        ...(q
          ? {
              user: {
                OR: [
                  { username: { contains: q.toLowerCase() } },
                  { displayName: { contains: q, mode: 'insensitive' as const } },
                ],
              },
            }
          : {}),
      },
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
      skip: (page - 1) * MEMBER_PAGE,
      take: MEMBER_PAGE + 1,
      select: { role: true, joinedAt: true, user: { select: refSelect } },
    });
    return {
      items: rows.slice(0, MEMBER_PAGE).map((row) => ({
        user: toRef(row.user),
        role: row.role,
        joinedAt: row.joinedAt.toISOString(),
      })),
      page,
      hasMore: rows.length > MEMBER_PAGE,
    };
  }
  /**
   * Moderation removes a member. Nobody removes the owner; only the owner (or app staff)
   * removes moderators.
   */
  @Delete('channels/:slug/members/:username')
  @HttpCode(204)
  async removeMember(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation kann Mitglieder entfernen.');
    const user = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    const role = user ? await this.forum.role(channel.id, user.id) : null;
    if (!user || !role) throw new NotFoundException('Diese Person ist kein Mitglied.');
    if (role === 'OWNER') throw new ForbiddenException('Die Gründerin oder der Gründer bleibt.');
    if (role === 'MODERATOR' && !(await this.forum.manages(channel.id, session)))
      throw new ForbiddenException('Nur die Gründerin oder der Gründer entfernt Moderation.');
    const removed = await this.db.communityMember.deleteMany({
      where: { communityId: channel.id, userId: user.id },
    });
    if (removed.count)
      await this.db.$transaction([
        this.db.community.update({
          where: { id: channel.id },
          data: { memberCount: { decrement: 1 } },
        }),
        this.db.communityJoinRequest.deleteMany({
          where: { communityId: channel.id, userId: user.id },
        }),
        this.db.auditEvent.create({
          data: {
            userId: session.userId,
            action: 'community.member.removed:' + channel.slug + ':' + username,
          },
        }),
        this.db.communityModLog.create({
          data: {
            communityId: channel.id,
            actorId: session.userId,
            action: 'member_removed',
            targetUserId: user.id,
          },
        }),
      ]);
  }
  /** Active bans, newest first (moderators only). */
  @Get('channels/:slug/bans')
  async bans(@Req() req: Request, @Param('slug') slug: string): Promise<{ items: ForumBan[] }> {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation sieht Ausschlüsse.');
    const rows = await this.db.communityBan.findMany({
      where: { communityId: channel.id, OR: [{ until: null }, { until: { gt: new Date() } }] },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { user: { select: refSelect }, createdBy: { select: refSelect } },
    });
    return {
      items: rows.map((row) => ({
        user: toRef(row.user),
        reason: row.reason,
        until: row.until?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        by: row.createdBy ? toRef(row.createdBy) : null,
      })),
    };
  }
  /**
   * Excludes someone, member or not, permanently or for some days: the membership and any join
   * request end, and joining, posting, replying and voting stay closed while the ban lasts.
   * Nobody bans the owner; only the owner (or app staff in official communities) bans moderators.
   */
  @Put('channels/:slug/bans/:username')
  @HttpCode(204)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['days'],
      properties: { days: { type: 'integer', nullable: true }, reason: { type: 'string' } },
    },
  })
  async ban(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Param('username') username: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation kann Personen ausschließen.');
    const parsed = channelBanInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte wähle eine gültige Dauer.');
    const user = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    if (!user) throw new NotFoundException('Diese Person gibt es nicht.');
    if (user.id === session.userId)
      throw new BadRequestException('Du kannst dich nicht selbst ausschließen.');
    const role = await this.forum.role(channel.id, user.id);
    if (role === 'OWNER') throw new ForbiddenException('Die Gründerin oder der Gründer bleibt.');
    if (role === 'MODERATOR' && !(await this.forum.manages(channel.id, session)))
      throw new ForbiddenException('Nur die Gründerin oder der Gründer schließt Moderation aus.');
    await this.forum.limit(session.userId, 'ban', 60, 3600);
    const { days, reason } = parsed.data;
    const now = new Date();
    const until = days ? new Date(now.getTime() + days * 86_400_000) : null;
    await this.db.$transaction(async (tx) => {
      const key = { communityId_userId: { communityId: channel.id, userId: user.id } };
      await tx.communityBan.upsert({
        where: key,
        create: {
          communityId: channel.id,
          userId: user.id,
          reason,
          until,
          createdById: session.userId,
          createdAt: now,
        },
        update: { reason, until, createdById: session.userId, createdAt: now },
      });
      const removed = await tx.communityMember.deleteMany({
        where: { communityId: channel.id, userId: user.id },
      });
      if (removed.count)
        await tx.community.update({
          where: { id: channel.id },
          data: { memberCount: { decrement: 1 } },
        });
      await tx.communityJoinRequest.deleteMany({
        where: { communityId: channel.id, userId: user.id },
      });
      await tx.auditEvent.create({
        data: {
          userId: session.userId,
          action:
            'community.member.banned:' +
            channel.slug +
            ':' +
            username +
            ':' +
            (days ?? 'permanent'),
        },
      });
      await tx.communityModLog.create({
        data: {
          communityId: channel.id,
          actorId: session.userId,
          action: 'member_banned',
          targetUserId: user.id,
          detail: days ? String(days) : 'permanent',
        },
      });
    });
    await this.notifications.banNotice(user.id, channel.id, 'BANNED', until, reason ?? '');
  }
  /** Lifts a ban early; the person may join (or ask to join) again. */
  @Delete('channels/:slug/bans/:username')
  @HttpCode(204)
  async unban(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation kann Ausschlüsse aufheben.');
    const user = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    if (!user) throw new NotFoundException('Diese Person gibt es nicht.');
    const active = await this.forum.activeBan(channel.id, user.id);
    const lifted = await this.db.communityBan.deleteMany({
      where: { communityId: channel.id, userId: user.id },
    });
    // An expired ban already ended on its own; only lifting a running one is news.
    if (lifted.count && active)
      await this.notifications.banNotice(user.id, channel.id, 'LIFTED', null, '');
    if (lifted.count)
      await this.db.$transaction([
        this.db.auditEvent.create({
          data: {
            userId: session.userId,
            action: 'community.member.unbanned:' + channel.slug + ':' + username,
          },
        }),
        this.db.communityModLog.create({
          data: {
            communityId: channel.id,
            actorId: session.userId,
            action: 'member_unbanned',
            targetUserId: user.id,
          },
        }),
      ]);
  }

  @Delete('channels/:slug/membership')
  @HttpCode(204)
  async leaveChannel(@Req() req: Request, @Param('slug') slug: string) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    const role = await this.forum.role(channel.id, session.userId);
    if (role === 'OWNER')
      throw new BadRequestException('Als Gründer:in kannst du deine Community nicht verlassen.');
    const removed = await this.db.communityMember.deleteMany({
      where: { communityId: channel.id, userId: session.userId },
    });
    if (removed.count)
      await this.db.community.update({
        where: { id: channel.id },
        data: { memberCount: { decrement: 1 } },
      });
  }

  /** The owner appoints or removes moderators among the members. */
  @Put('channels/:slug/moderators/:username')
  @HttpCode(204)
  async setRole(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Param('username') username: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if ((await this.forum.role(channel.id, session.userId)) !== 'OWNER')
      throw new ForbiddenException('Nur die Gründerin oder der Gründer vergibt Rollen.');
    const parsed = forumRoleInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Rolle.');
    const user = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    const updated = user
      ? await this.db.communityMember.updateMany({
          where: { communityId: channel.id, userId: user.id, role: { not: 'OWNER' } },
          data: { role: parsed.data.role },
        })
      : { count: 0 };
    if (!updated.count) throw new NotFoundException('Nur Mitglieder können Moderator:in werden.');
    await this.db.auditEvent.create({
      data: {
        userId: session.userId,
        action: 'community.role:' + channel.slug + ':' + username + ':' + parsed.data.role,
      },
    });
    await this.forum.log(channel.id, session.userId, 'role', {
      targetUserId: user!.id,
      detail: parsed.data.role,
    });
  }
}
