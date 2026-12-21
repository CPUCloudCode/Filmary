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
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  forumCommentInput,
  forumCommentSorts,
  forumCommentUpdateInput,
  forumVoteInput,
  type ForumComment,
  type ForumCommentPage,
  type ForumState,
} from '@taleshelf/contracts';
import { AuthService } from '../auth/auth.service.js';
import { requestLanguage } from '../i18n.js';
import { NotificationsService } from '../notifications/notifications.module.js';
import { refSelect, toRef } from '../users/access.js';
import { keepForContext, threadOrder } from './ranking.js';
import { assertCanPublish } from '../users/sanctions.js';
import { CommunityService } from './community.service.js';

const COMMENTS_MAX = 1500;
/** Depth is unlimited for people; this only stops runaway automation. */
const DEPTH_MAX = 500;

@ApiTags('Community')
@Controller('community')
export class CommentsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CommunityService) private readonly forum: CommunityService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}
  private get db() {
    return this.forum.db;
  }

  @Get('posts/:id/comments')
  @ApiQuery({ name: 'sort', required: false, enum: forumCommentSorts })
  async comments(
    @Req() req: Request,
    @Param('id') id: string,
    @Query('sort') sortParam: unknown,
    @Query('reveal') reveal?: string,
    @Query('revealComments') revealComments?: string,
  ): Promise<ForumCommentPage> {
    const sort = z.enum(forumCommentSorts).catch('best').parse(sortParam);
    const session = await this.auth.session(req);
    const viewerId = session?.userId ?? null;
    const post = await this.forum.postRow(id, session);
    const hidden = await this.forum.hiddenFor(viewerId);
    if (post.authorId && hidden.has(post.authorId))
      throw new NotFoundException('Beitrag nicht gefunden.');
    const [full] = await this.forum.postRows({ id }, requestLanguage(req));
    // Replies inherit the thread's episode requirements.
    if (reveal !== '1' && (await this.forum.gates([full!], viewerId)).has(id))
      return { items: [], truncated: false, withheld: true };
    const revealed = new Set(
      (revealComments ?? '')
        .split(',')
        .filter((value) => z.uuid().safeParse(value).success)
        .slice(0, 100),
    );
    const rows = await this.db.communityComment.findMany({
      where: { postId: id },
      orderBy: { createdAt: 'asc' },
      take: 5000,
      include: { author: { select: refSelect } },
    });
    const stateOf = (row: (typeof rows)[number]): ForumState =>
      row.removedAt
        ? 'REMOVED'
        : row.deletedAt
          ? 'DELETED'
          : row.authorId && hidden.has(row.authorId)
            ? 'HIDDEN'
            : 'VISIBLE';
    const readable = new Set(rows.filter((row) => stateOf(row) === 'VISIBLE').map((row) => row.id));
    const keep = keepForContext(rows, readable);
    const ordered = threadOrder(
      rows.filter((row) => keep.has(row.id)),
      sort,
    );
    const shown = ordered.slice(0, COMMENTS_MAX);
    const votes = viewerId
      ? await this.db.communityCommentVote.findMany({
          where: { userId: viewerId, commentId: { in: shown.map((row) => row.id) } },
          select: { commentId: true, value: true },
        })
      : [];
    const myVotes = new Map(votes.map((vote) => [vote.commentId, vote.value]));
    const series = this.forum.threadSeries(full!);
    const gates = await this.forum.commentGates(
      full!,
      rows.map((row) => ({
        id: row.id,
        parentId: row.parentId,
        authorId: row.authorId,
        mediaId: row.spoilerMediaId,
        season: row.spoilerSeason,
        episode: row.spoilerEpisode,
      })),
      viewerId,
      revealed,
    );
    return {
      items: shown.map((row): ForumComment => {
        const state = stateOf(row);
        const visible = state === 'VISIBLE';
        const withheld = visible ? (gates.get(row.id) ?? null) : null;
        const markMedia = row.spoilerMediaId
          ? (series.get(row.spoilerMediaId)?.media ?? withheld?.media)
          : undefined;
        return {
          id: row.id,
          parentId: row.parentId,
          author: visible && row.author ? toRef(row.author) : null,
          body: visible && !withheld ? row.body : '',
          spoilerMark:
            visible && row.spoilerSeason !== null && row.spoilerEpisode !== null && markMedia
              ? {
                  media: { id: markMedia.id, title: markMedia.title },
                  until: { season: row.spoilerSeason, episode: row.spoilerEpisode },
                }
              : null,
          withheld,
          state,
          depth: row.depth,
          score: row.score,
          myVote: (myVotes.get(row.id) ?? 0) as -1 | 0 | 1,
          createdAt: row.createdAt.toISOString(),
          editedAt: row.editedAt?.toISOString() ?? null,
          byPoster: visible && !!row.authorId && row.authorId === post.authorId,
          canEdit: visible && !!viewerId && row.authorId === viewerId,
        };
      }),
      truncated: ordered.length > shown.length,
    };
  }

  @Post('posts/:id/comments')
  async comment(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const parsed = forumCommentInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte schreib einen Kommentar.');
    const post = await this.forum.postRow(id, session);
    if (post.deletedAt || post.removedAt)
      throw new BadRequestException('Dieser Beitrag ist nicht mehr aktiv.');
    await this.forum.assertNotBanned(post.communityId, session.userId);
    if (post.lockedAt && !(await this.forum.canModerate(post.communityId, session)))
      throw new ForbiddenException('Dieser Beitrag ist gesperrt.');
    const parent = parsed.data.parentId
      ? await this.db.communityComment.findFirst({
          where: { id: parsed.data.parentId, postId: id },
        })
      : null;
    if (parsed.data.parentId && (!parent || parent.deletedAt || parent.removedAt))
      throw new BadRequestException('Auf diesen Kommentar kann nicht mehr geantwortet werden.');
    if (parent && parent.depth + 1 > DEPTH_MAX)
      throw new BadRequestException('Dieser Gesprächsfaden ist zu tief verschachtelt.');
    // Blocking works both ways: no replies to or from people on either block list.
    const addressee = parent ? parent.authorId : post.authorId;
    if (
      addressee &&
      addressee !== session.userId &&
      (await this.forum.blocks(session.userId, addressee))
    )
      throw new ForbiddenException('Hier kannst du nicht antworten.');
    const [full] = await this.forum.postRows({ id }, requestLanguage(req));
    const spoiler = await this.forum.commentSpoiler(full!, parsed.data.spoiler ?? null);
    await this.forum.limit(session.userId, 'comment', 30, 600);
    await this.forum.limit(session.userId, 'comment-day', 300, 86_400);
    const now = new Date();
    const [created] = await this.db.$transaction([
      this.db.communityComment.create({
        data: {
          postId: id,
          parentId: parent?.id ?? null,
          authorId: session.userId,
          body: parsed.data.body,
          depth: parent ? parent.depth + 1 : 0,
          ...spoiler,
        },
        include: { author: { select: refSelect } },
      }),
      this.db.communityPost.update({
        where: { id },
        data: { commentCount: { increment: 1 }, lastActivityAt: now },
      }),
    ]);
    if (addressee && addressee !== session.userId)
      await this.notifications.notify(
        addressee,
        session.userId,
        parent ? 'COMMENT_REPLY' : 'POST_REPLY',
        { postId: id, commentId: created.id },
      );
    await this.forum.mention(
      session.userId,
      parsed.data.body,
      { postId: id, commentId: created.id },
      [addressee],
    );
    return {
      id: created.id,
      parentId: created.parentId,
      author: created.author ? toRef(created.author) : null,
      body: created.body,
      state: 'VISIBLE',
      depth: created.depth,
      score: 0,
      myVote: 0,
      createdAt: created.createdAt.toISOString(),
      editedAt: null,
      byPoster: post.authorId === session.userId,
      canEdit: true,
      spoilerMark:
        parsed.data.spoiler && spoiler.spoilerMediaId
          ? {
              media: {
                id: spoiler.spoilerMediaId,
                title: this.forum.threadSeries(full!).get(spoiler.spoilerMediaId)!.media.title,
              },
              until: parsed.data.spoiler.until,
            }
          : null,
      withheld: null,
    } satisfies ForumComment;
  }

  @Patch('comments/:id')
  @HttpCode(204)
  async updateComment(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const parsed = forumCommentUpdateInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte schreib einen Kommentar.');
    const row = await this.forum.commentRow(id, session);
    if (row.authorId !== session.userId || row.deletedAt || row.removedAt)
      throw new ForbiddenException('Nur eigene Kommentare lassen sich bearbeiten.');
    await this.forum.assertNotBanned(row.post.communityId, session.userId);
    const spoiler =
      parsed.data.spoiler === undefined
        ? {}
        : await this.forum.commentSpoiler(
            (await this.forum.postRows({ id: row.postId }, requestLanguage(req)))[0]!,
            parsed.data.spoiler,
          );
    await this.db.communityComment.update({
      where: { id },
      data: { body: parsed.data.body, editedAt: new Date(), ...spoiler },
    });
    await this.forum.mention(
      session.userId,
      parsed.data.body,
      { postId: row.postId, commentId: id },
      [],
      row.body,
    );
  }

  @Delete('comments/:id')
  @HttpCode(204)
  async deleteComment(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    const row = await this.forum.commentRow(id, session);
    if (row.authorId !== session.userId) throw new ForbiddenException('Nicht dein Kommentar.');
    await this.db.communityComment.update({
      where: { id },
      data: { deletedAt: row.deletedAt ?? new Date(), body: '' },
    });
  }

  @Put('comments/:id/vote')
  async voteComment(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = forumVoteInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Stimme.');
    const row = await this.forum.commentRow(id, session);
    if (row.deletedAt || row.removedAt)
      throw new BadRequestException('Kommentar ist nicht mehr aktiv.');
    if (row.authorId === session.userId)
      throw new BadRequestException('Eigene Kommentare kannst du nicht bewerten.');
    await this.forum.assertNotBanned(row.post.communityId, session.userId);
    await this.forum.limit(session.userId, 'vote', 300, 3600);
    const score = await this.db.$transaction(async (tx) => {
      const key = { commentId_userId: { commentId: id, userId: session.userId } };
      const before = (await tx.communityCommentVote.findUnique({ where: key }))?.value ?? 0;
      const value = parsed.data.value;
      if (before === value) return null;
      if (value === 0) await tx.communityCommentVote.delete({ where: key });
      else
        await tx.communityCommentVote.upsert({
          where: key,
          create: { commentId: id, userId: session.userId, value },
          update: { value, createdAt: new Date() },
        });
      return (
        await tx.communityComment.update({
          where: { id },
          data: {
            score: { increment: value - before },
            upvotes: { increment: (value === 1 ? 1 : 0) - (before === 1 ? 1 : 0) },
          },
          select: { score: true },
        })
      ).score;
    });
    return { score: score ?? row.score, myVote: parsed.data.value };
  }
}
