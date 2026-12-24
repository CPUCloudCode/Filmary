import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  forumModerationInput,
  forumReportInput,
  forumReportResolution,
  type ForumModLogPage,
  type CommunityModAction,
  type ForumReport,
} from '@taleshelf/contracts';
import { AuthService, type AuthSession } from '../auth/auth.service.js';
import { refSelect, toRef } from '../users/access.js';
import { excerpt, PINNED_MAX } from './ranking.js';
import { CommunityService } from './community.service.js';
import { requestLanguage } from '../i18n.js';
import { threadBody, threadTitle, wordingSelect } from '../public-lists/wording.js';
import {
  lockReportTarget,
  publishReportOutcome,
  removeCommunityContent,
} from '../support/report-outcome.js';

const uuid = z.uuid();

@ApiTags('Community')
@Controller('community')
export class ModerationController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CommunityService) private readonly forum: CommunityService,
  ) {}
  private get db() {
    return this.forum.db;
  }

  @Post('posts/:id/moderation')
  @HttpCode(204)
  async moderatePost(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = forumModerationInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Aktion.');
    const row = await this.forum.postRow(id, session, true);
    const action = parsed.data.action;
    // App staff only remove and restore; pinning and locking stay with the community team.
    const allowed =
      action === 'remove' || action === 'restore'
        ? await this.forum.canModerateContent(row.communityId, session)
        : await this.forum.canModerate(row.communityId, session);
    if (!allowed) throw new ForbiddenException('Nur Moderation darf das.');
    const now = new Date();
    if (action === 'remove') {
      await this.removeContent('COMMUNITY_POST', id, session.userId, now);
      return;
    }
    if (action === 'pin') {
      const pinned = await this.db.communityPost.count({
        where: { communityId: row.communityId, pinnedAt: { not: null }, id: { not: id } },
      });
      if (pinned >= PINNED_MAX)
        throw new BadRequestException('Es sind bereits drei Beiträge angeheftet.');
    }
    const data =
      action === 'pin'
        ? { pinnedAt: now }
        : action === 'unpin'
          ? { pinnedAt: null }
          : action === 'lock'
            ? { lockedAt: now }
            : action === 'unlock'
              ? { lockedAt: null }
              : { removedAt: null };
    const counts = action === 'restore' && row.removedAt && !row.deletedAt ? 1 : 0;
    await this.db.$transaction([
      this.db.communityPost.update({ where: { id }, data }),
      ...(counts
        ? [
            this.db.community.update({
              where: { id: row.communityId },
              data: { postCount: { increment: counts } },
            }),
          ]
        : []),
      this.db.auditEvent.create({
        data: { userId: session.userId, action: 'community.post.' + action + ':' + id },
      }),
      this.db.communityModLog.create({
        data: {
          communityId: row.communityId,
          actorId: session.userId,
          action: ('post_' + action) as CommunityModAction,
          targetUserId: row.authorId,
          postId: id,
        },
      }),
    ]);
  }

  @Post('comments/:id/moderation')
  @HttpCode(204)
  async moderateComment(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = z
      .object({ action: z.enum(['remove', 'restore']) })
      .strict()
      .safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Aktion.');
    const row = await this.forum.commentRow(id, session, true);
    if (!(await this.forum.canModerateContent(row.post.communityId, session)))
      throw new ForbiddenException('Nur Moderation darf das.');
    if (parsed.data.action === 'remove') {
      await this.removeContent('COMMUNITY_COMMENT', id, session.userId, new Date());
      return;
    }
    await this.db.$transaction([
      this.db.communityComment.update({
        where: { id },
        data: { removedAt: null },
      }),
      this.db.auditEvent.create({
        data: {
          userId: session.userId,
          action: 'community.comment.' + parsed.data.action + ':' + id,
        },
      }),
      this.db.communityModLog.create({
        data: {
          communityId: row.post.communityId,
          actorId: session.userId,
          action: ('comment_' + parsed.data.action) as CommunityModAction,
          targetUserId: row.authorId,
          postId: row.postId,
          commentId: id,
        },
      }),
    ]);
  }

  private async removeContent(
    targetKind: 'COMMUNITY_POST' | 'COMMUNITY_COMMENT',
    targetId: string,
    actorId: string,
    now: Date,
  ) {
    const target = { targetKind, targetId };
    await this.db.$transaction(async (tx) => {
      await lockReportTarget(tx, target);
      await removeCommunityContent(tx, targetKind, targetId, actorId, now);
      await publishReportOutcome(tx, target, actorId, 'remove');
      await tx.communityReport.updateMany({
        where: {
          targetKey: (targetKind === 'COMMUNITY_COMMENT' ? 'comment:' : 'post:') + targetId,
          status: 'OPEN',
        },
        data: { status: 'RESOLVED', resolvedAt: now },
      });
    });
  }

  private async report(
    session: AuthSession,
    body: unknown,
    target: { communityId: string; postId: string; commentId?: string; authorId: string | null },
  ) {
    const parsed = forumReportInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte gib einen Grund an.');
    if (target.authorId === session.userId)
      throw new BadRequestException('Eigene Inhalte kannst du nicht melden.');
    await this.forum.limit(session.userId, 'report', 20, 3600);
    const targetKey = target.commentId ? 'comment:' + target.commentId : 'post:' + target.postId;
    await this.db.communityReport.upsert({
      where: { reporterId_targetKey: { reporterId: session.userId, targetKey } },
      create: {
        communityId: target.communityId,
        postId: target.postId,
        commentId: target.commentId ?? null,
        reporterId: session.userId,
        targetKey,
        reason: parsed.data.reason,
      },
      update: { reason: parsed.data.reason, status: 'OPEN', resolvedAt: null },
    });
  }
  @Post('posts/:id/report')
  @HttpCode(204)
  async reportPost(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const row = await this.forum.postRow(id, session);
    await this.report(session, body, {
      communityId: row.communityId,
      postId: id,
      authorId: row.authorId,
    });
  }
  @Post('comments/:id/report')
  @HttpCode(204)
  async reportComment(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const row = await this.forum.commentRow(id, session);
    await this.report(session, body, {
      communityId: row.post.communityId,
      postId: row.postId,
      commentId: id,
      authorId: row.authorId,
    });
  }

  /** Open reports of every channel the viewer moderates (app moderators see all). */
  @Get('reports')
  async reports(@Req() req: Request): Promise<{ items: ForumReport[] }> {
    const session = await this.auth.require(req);
    const global = session.staff.permissions.includes('community');
    const moderated = global
      ? null
      : (
          await this.db.communityMember.findMany({
            where: { userId: session.userId, role: { in: ['OWNER', 'MODERATOR'] } },
            select: { communityId: true },
          })
        ).map((row) => row.communityId);
    if (moderated && !moderated.length) return { items: [] };
    const language = requestLanguage(req);
    const rows = await this.db.communityReport.findMany({
      where: { status: 'OPEN', ...(moderated ? { communityId: { in: moderated } } : {}) },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: {
        reporter: { select: refSelect },
        community: { select: { slug: true, name: true } },
        post: {
          select: {
            id: true,
            title: true,
            body: true,
            author: { select: refSelect },
            publicList: { select: wordingSelect },
          },
        },
        comment: { select: { id: true, body: true, author: { select: refSelect } } },
      },
    });
    return {
      items: rows
        .filter((row) => row.post)
        .map((row): ForumReport => {
          const post = row.post!;
          const title = threadTitle(post, language);
          return {
            id: row.id,
            reason: row.reason,
            createdAt: row.createdAt.toISOString(),
            reporter: toRef(row.reporter),
            community: row.community,
            target: row.comment
              ? {
                  kind: 'comment',
                  postId: post.id,
                  commentId: row.comment.id,
                  title,
                  excerpt: excerpt(row.comment.body, 400),
                  author: row.comment.author ? toRef(row.comment.author) : null,
                }
              : {
                  kind: 'post',
                  postId: post.id,
                  title,
                  excerpt: excerpt(threadBody(post, language), 400),
                  author: post.author ? toRef(post.author) : null,
                },
          };
        }),
    };
  }
  @Post('reports/:id')
  @HttpCode(204)
  async resolve(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = forumReportResolution.safeParse(body);
    if (!parsed.success || !uuid.safeParse(id).success)
      throw new BadRequestException('Ungültige Aktion.');
    const report = await this.db.communityReport.findUnique({ where: { id } });
    if (!report) throw new NotFoundException('Meldung nicht gefunden.');
    if (!(await this.forum.canModerateContent(report.communityId, session)))
      throw new ForbiddenException('Nur Moderation darf das.');
    if (parsed.data.action === 'remove') {
      if (report.commentId) await this.moderateComment(req, report.commentId, { action: 'remove' });
      else if (report.postId) await this.moderatePost(req, report.postId, { action: 'remove' });
      return;
    }
    const targetId = report.commentId ?? report.postId;
    if (!targetId) throw new NotFoundException('Inhalt nicht gefunden.');
    const target = {
      targetKind: report.commentId ? ('COMMUNITY_COMMENT' as const) : ('COMMUNITY_POST' as const),
      targetId,
    };
    await this.db.$transaction(async (tx) => {
      await lockReportTarget(tx, target);
      const current = await tx.communityReport.findUnique({
        where: { id },
        select: { status: true },
      });
      if (current?.status !== 'OPEN') throw new NotFoundException('Meldung nicht gefunden.');
      await publishReportOutcome(tx, target, session.userId, 'dismiss');
      await tx.communityReport.updateMany({
        where: { targetKey: report.targetKey, status: 'OPEN' },
        data: { status: 'DISMISSED', resolvedAt: new Date() },
      });
      await tx.communityModLog.create({
        data: {
          communityId: report.communityId,
          actorId: session.userId,
          action: 'report_dismissed',
          postId: report.postId,
          commentId: report.commentId,
        },
      });
    });
  }

  /** What moderators did in this community, newest first (moderators and app staff only). */
  @Get('channels/:slug/log')
  async modLog(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Query('page') pageParam: unknown,
  ): Promise<ForumModLogPage> {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation sieht das Protokoll.');
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(200)
      .catch(1)
      .parse(pageParam ?? 1);
    const rows = await this.db.communityModLog.findMany({
      where: { communityId: channel.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * 50,
      take: 51,
      include: {
        actor: { select: refSelect },
        target: { select: refSelect },
        post: { select: { id: true, title: true, publicList: { select: wordingSelect } } },
      },
    });
    return {
      items: rows.slice(0, 50).map((row) => ({
        id: row.id,
        action: row.action as CommunityModAction,
        actor: row.actor ? toRef(row.actor) : null,
        target: row.target ? toRef(row.target) : null,
        post: row.post
          ? { id: row.post.id, title: threadTitle(row.post, requestLanguage(req)) }
          : null,
        commentId: row.commentId,
        detail: row.detail,
        createdAt: row.createdAt.toISOString(),
      })),
      page,
      hasMore: rows.length > 50,
    };
  }
}
