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
import { ApiBody, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  communitySlug,
  forumPollVoteInput,
  forumSorts,
  forumVoteInput,
  forumWindows,
  postInput,
  postUpdateInput,
  type ForumPostDetail,
  type ForumPostPage,
} from '@taleshelf/contracts';
import { AuthService } from '../auth/auth.service.js';
import { requestLanguage } from '../i18n.js';
import { withdrawPosts } from './withdraw.js';
import { hotScore, PINNED_MAX, windowStart } from './ranking.js';
import { assertCanPublish } from '../users/sanctions.js';
import { CommunityService } from './community.service.js';
import { threadBody, wordingContains } from '../public-lists/wording.js';

const PAGE = 20;
const HOT_POOL = 500;
const listQuery = z
  .object({
    community: communitySlug.optional(),
    feed: z.enum(['all', 'joined', 'saved']).default('all'),
    sort: z.enum(forumSorts).default('hot'),
    t: z.enum(forumWindows).default('week'),
    page: z.coerce.number().int().min(1).max(100).default(1),
    media: z.uuid().optional(),
    book: z.uuid().optional(),
    person: z
      .string()
      .regex(/^[1-9][0-9]{0,11}$/)
      .optional(),
    author: z
      .string()
      .regex(/^[a-z][a-z0-9_]{2,23}$/)
      .optional(),
    q: z.string().trim().max(80).optional(),
  })
  .strict();

@ApiTags('Community')
@Controller('community')
export class PostsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CommunityService) private readonly forum: CommunityService,
  ) {}
  private get db() {
    return this.forum.db;
  }

  @Get('posts')
  async posts(@Req() req: Request, @Query() query: unknown): Promise<ForumPostPage> {
    const parsed = listQuery.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Abfrage.');
    const session = await this.auth.session(req);
    const viewerId = session?.userId ?? null;
    const language = requestLanguage(req);
    const { community, feed, sort, t, page, media, person, book, author, q } = parsed.data;
    const channel = community ? await this.forum.channel(community) : null;
    const hidden = await this.forum.hiddenFor(viewerId);
    const authorRow = author
      ? await this.db.user.findUnique({ where: { username: author }, select: { id: true } })
      : null;
    if (author && (!authorRow || hidden.has(authorRow.id)))
      return { items: [], page, hasMore: false };
    if (feed !== 'all' && !viewerId) return { items: [], page, hasMore: false };
    const since = sort === 'top' ? windowStart(t) : null;
    // The thread of a list exists from the start. Outside its community (and what somebody saved
    // on purpose) it only counts once somebody wrote something there.
    const quietLists = !!channel || feed === 'saved';
    const where = {
      deletedAt: null,
      removedAt: null,
      AND: [
        this.forum.closedScope(session),
        ...(quietLists
          ? []
          : [
              {
                OR: [
                  { publicList: { is: null } },
                  { comments: { some: { deletedAt: null, removedAt: null } } },
                ],
              },
            ]),
      ],
      ...(channel ? { communityId: channel.id } : {}),
      ...(feed === 'joined' && !channel
        ? { community: { members: { some: { userId: viewerId! } } } }
        : {}),
      ...(feed === 'saved' ? { saves: { some: { userId: viewerId! } } } : {}),
      ...(media ? { references: { some: { mediaId: media } } } : {}),
      ...(person ? { references: { some: { personTmdbId: person } } } : {}),
      ...(book ? { references: { some: { bookId: book } } } : {}),
      ...(authorRow ? { authorId: authorRow.id } : {}),
      ...(hidden.size ? { NOT: { authorId: { in: [...hidden] } } } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: 'insensitive' as const } },
              { body: { contains: q, mode: 'insensitive' as const } },
              { publicList: wordingContains(q) },
            ],
          }
        : {}),
      ...(since ? { createdAt: { gte: since } } : {}),
    };
    // Pinned threads lead a channel's first page in hot/new order.
    const pinnedFirst = !!channel && page === 1 && (sort === 'hot' || sort === 'new') && !q;
    const pinned = pinnedFirst
      ? await this.forum.postRows({ ...where, pinnedAt: { not: null } }, language, {
          orderBy: { pinnedAt: 'desc' },
          take: PINNED_MAX,
        })
      : [];
    const base =
      channel && (sort === 'hot' || sort === 'new') ? { ...where, pinnedAt: null } : where;
    let rows;
    let hasMore;
    if (sort === 'hot') {
      const pool = await this.forum.postRows(base, language, {
        orderBy: { createdAt: 'desc' },
        take: HOT_POOL,
      });
      pool.sort((a, b) => hotScore(b.score, b.createdAt) - hotScore(a.score, a.createdAt));
      rows = pool.slice((page - 1) * PAGE, page * PAGE);
      hasMore = pool.length > page * PAGE;
    } else {
      const found = await this.forum.postRows(base, language, {
        orderBy:
          sort === 'new'
            ? [{ createdAt: 'desc' as const }]
            : sort === 'active'
              ? [{ lastActivityAt: 'desc' as const }]
              : [{ score: 'desc' as const }, { createdAt: 'desc' as const }],
        skip: (page - 1) * PAGE,
        take: PAGE + 1,
      });
      rows = found.slice(0, PAGE);
      hasMore = found.length > PAGE;
    }
    const items = await this.forum.toPosts([...pinned, ...rows], viewerId, language);
    // A search must not reveal what a post hidden by the own spoiler protection contains.
    return { items: q ? items.filter((item) => !item.withheld.length) : items, page, hasMore };
  }

  @Post('posts')
  @ApiBody({ schema: { type: 'object', required: ['community', 'title'] } })
  async createPost(@Req() req: Request, @Body() body: unknown): Promise<ForumPostDetail> {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const parsed = postInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        'Bitte gib einen Titel (3–200 Zeichen) und gültige Angaben an.',
      );
    const channel = await this.forum.channel(parsed.data.community);
    await this.forum.limit(session.userId, 'post', 8, 3600);
    const references = await this.forum.resolveReferences(
      parsed.data.references,
      requestLanguage(req),
      true,
    );
    await this.forum.assertNotBanned(channel.id, session.userId);
    if (channel.access !== 'OPEN' && !(await this.forum.role(channel.id, session.userId)))
      throw new ForbiddenException('Tritt der Community bei, um hier zu schreiben.');
    await this.forum.join(channel.id, session.userId);
    const [post] = await this.db.$transaction([
      this.db.communityPost.create({
        data: {
          communityId: channel.id,
          authorId: session.userId,
          title: parsed.data.title,
          body: parsed.data.body.trim(),
          flair: parsed.data.flair,
          spoiler: parsed.data.spoiler,
          references: { create: references },
          ...(parsed.data.poll
            ? {
                poll: {
                  create: {
                    closesAt: parsed.data.poll.days
                      ? new Date(Date.now() + parsed.data.poll.days * 86_400_000)
                      : null,
                    options: {
                      create: parsed.data.poll.options.map((label, position) => ({
                        label,
                        position,
                      })),
                    },
                  },
                },
              }
            : {}),
        },
        select: { id: true },
      }),
      this.db.community.update({
        where: { id: channel.id },
        data: { postCount: { increment: 1 } },
      }),
    ]);
    await this.forum.mention(session.userId, parsed.data.title + '\n' + parsed.data.body, {
      postId: post.id,
    });
    return this.post(req, post.id);
  }

  /** Bookmark a thread; only the viewer sees their saved list. */
  @Put('posts/:id/save')
  @HttpCode(204)
  async save(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    await this.forum.postRow(id, session);
    await this.db.communitySave.createMany({
      data: [{ userId: session.userId, postId: id }],
      skipDuplicates: true,
    });
  }
  @Delete('posts/:id/save')
  @HttpCode(204)
  async unsave(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    await this.db.communitySave.deleteMany({ where: { userId: session.userId, postId: id } });
  }

  /** One vote per person; it can be changed until the poll closes. */
  @Put('posts/:id/poll')
  async votePoll(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = forumPollVoteInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Antwort.');
    const row = await this.forum.postRow(id, session);
    if (row.deletedAt || row.removedAt)
      throw new BadRequestException('Beitrag ist nicht mehr aktiv.');
    await this.forum.assertNotBanned(row.communityId, session.userId);
    const poll = await this.db.communityPoll.findUnique({
      where: { postId: id },
      include: { options: { select: { id: true } } },
    });
    if (!poll || !poll.options.some((option) => option.id === parsed.data.optionId))
      throw new BadRequestException('Ungültige Antwort.');
    if (poll.closesAt && poll.closesAt.getTime() <= Date.now())
      throw new BadRequestException('Diese Umfrage ist beendet.');
    await this.forum.limit(session.userId, 'poll', 60, 3600);
    await this.db.communityPollVote.upsert({
      where: { postId_userId: { postId: id, userId: session.userId } },
      create: { postId: id, userId: session.userId, optionId: parsed.data.optionId },
      update: { optionId: parsed.data.optionId, createdAt: new Date() },
    });
    return (await this.forum.polls([row], session.userId)).get(id)!;
  }

  /** `?reveal=1` shows a thread withheld for spoilers, on the viewer's explicit request. */
  @Get('posts/:id')
  async post(
    @Req() req: Request,
    @Param('id') id: string,
    @Query('reveal') reveal?: string,
  ): Promise<ForumPostDetail> {
    const session = await this.auth.session(req);
    const viewerId = session?.userId ?? null;
    const row = await this.forum.postRow(id, session);
    const hidden = await this.forum.hiddenFor(viewerId);
    if (row.authorId && hidden.has(row.authorId))
      throw new NotFoundException('Beitrag nicht gefunden.');
    const language = requestLanguage(req);
    const [full] = await this.forum.postRows({ id }, language);
    const [item] = await this.forum.toPosts(
      [full!],
      viewerId,
      language,
      new Set(reveal === '1' ? [id] : []),
    );
    const [canModerate, ban] = await Promise.all([
      this.forum.canModerate(row.communityId, session),
      this.forum.activeBan(row.communityId, viewerId),
    ]);
    const visible = item!.state === 'VISIBLE';
    return {
      ...item!,
      body: visible && !item!.withheld.length ? threadBody(full!, language) : '',
      canEdit: visible && !!viewerId && !ban && row.authorId === viewerId && !full!.publicList,
      canModerate,
      canReply: visible && !!viewerId && !ban && (!row.lockedAt || canModerate),
    };
  }

  @Patch('posts/:id')
  async updatePost(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const row = await this.forum.postRow(id, session);
    if (row.authorId !== session.userId || row.deletedAt || row.removedAt)
      throw new ForbiddenException('Nur eigene Beiträge lassen sich bearbeiten.');
    await this.forum.assertOwnPost(id);
    await this.forum.assertNotBanned(row.communityId, session.userId);
    const parsed = postUpdateInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Änderung.');
    const { references, ...rest } = parsed.data;
    const resolved = references
      ? await this.forum.resolveReferences(references, requestLanguage(req), true)
      : null;
    await this.db.$transaction([
      ...(resolved ? [this.db.communityReference.deleteMany({ where: { postId: id } })] : []),
      this.db.communityPost.update({
        where: { id },
        data: {
          ...rest,
          ...(rest.body !== undefined ? { body: rest.body.trim() } : {}),
          editedAt: new Date(),
          ...(resolved ? { references: { create: resolved } } : {}),
        },
      }),
    ]);
    if (rest.body !== undefined)
      await this.forum.mention(
        session.userId,
        rest.body,
        { postId: id },
        [],
        row.title + '\n' + row.body,
      );
    return this.post(req, id);
  }

  /** Withdrawing keeps the thread (and its replies) but clears what the author wrote. */
  @Delete('posts/:id')
  @HttpCode(204)
  async deletePost(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    const row = await this.forum.postRow(id, session);
    if (row.authorId !== session.userId) throw new ForbiddenException('Nicht dein Beitrag.');
    if (row.deletedAt) return;
    await this.forum.assertOwnPost(id);
    await this.db.$transaction((tx) => withdrawPosts(tx, session.userId, [id]));
  }

  @Put('posts/:id/vote')
  async votePost(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = forumVoteInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Stimme.');
    const row = await this.forum.postRow(id, session);
    if (row.deletedAt || row.removedAt)
      throw new BadRequestException('Beitrag ist nicht mehr aktiv.');
    if (row.authorId === session.userId)
      throw new BadRequestException('Eigene Beiträge kannst du nicht bewerten.');
    await this.forum.assertNotBanned(row.communityId, session.userId);
    await this.forum.limit(session.userId, 'vote', 300, 3600);
    const score = await this.db.$transaction(async (tx) => {
      const key = { postId_userId: { postId: id, userId: session.userId } };
      const before = (await tx.communityPostVote.findUnique({ where: key }))?.value ?? 0;
      const value = parsed.data.value;
      if (before === value) return null;
      if (value === 0) await tx.communityPostVote.delete({ where: key });
      else
        await tx.communityPostVote.upsert({
          where: key,
          create: { postId: id, userId: session.userId, value },
          update: { value, createdAt: new Date() },
        });
      const updated = await tx.communityPost.update({
        where: { id },
        data: {
          score: { increment: value - before },
          upvotes: { increment: (value === 1 ? 1 : 0) - (before === 1 ? 1 : 0) },
        },
        select: { score: true },
      });
      return updated.score;
    });
    return { score: score ?? row.score, myVote: parsed.data.value };
  }
}
