import { profileRecognition } from './recognition.js';
import { assertCanPublish } from '../users/sanctions.js';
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
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  ideaCommentInput,
  ideaInput,
  ideaPageInput,
  ideaStatuses,
  ideaVoteInput,
  IDEA_CANDIDATE_SCORE,
  openTicketStatuses,
  isProposalTarget,
  publicFaqQuery,
  supportMessageInput,
  supportPageInput,
  supportReplyMailInput,
  supportTicketInput,
  type Idea,
  type IdeaPage,
  type IdeaStatus,
  type ProfileRecognition,
} from '@taleshelf/contracts';
import { Prisma } from '@taleshelf/database';
import { AuthModule } from '../auth/auth.module.js';
import {
  parse,
  personSelect,
  SupportService,
  ticketInclude,
  toPerson,
  uuid,
} from './support.service.js';
import { StaffController } from './staff.controller.js';
import { StaffEditorialController } from './editorial.controller.js';
import { StaffDeletions } from './deletions.js';
import { ReleasesController } from './releases.controller.js';
import { linkAttachments, SupportAttachmentsController } from './attachments.js';

const pageInput = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1) });
const PAGE = 30;

@ApiTags('Support')
@Controller('support')
export class SupportController {
  constructor(@Inject(SupportService) private readonly support: SupportService) {}
  @Get('faqs') async faqs(@Query() query: unknown) {
    return this.support.publicFaqs(parse(publicFaqQuery, query).locale);
  }
  @Get('roadmap') async roadmap() {
    return this.support.roadmapItems({ published: true });
  }
  @Get('tickets') async tickets(@Req() req: Request, @Query() query: unknown) {
    const session = await this.support.auth.require(req);
    const input = parse(supportPageInput, query);
    const rows = await this.support.db.supportTicket.findMany({
      where: {
        requesterId: session.userId,
        ...(input.status === 'ACTIVE'
          ? { status: { in: [...openTicketStatuses] } }
          : input.status === 'RESOLVED' || input.status === 'CLOSED'
            ? { status: { in: ['RESOLVED', 'CLOSED'] } }
            : input.status
              ? { status: input.status }
              : {}),
      },
      include: ticketInclude,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip: (input.page - 1) * PAGE,
      take: PAGE + 1,
    });
    return {
      items: rows.slice(0, PAGE).map((r) => this.support.serialize(r, session.userId, false)),
      page: input.page,
      hasMore: rows.length > PAGE,
    };
  }
  @Post('tickets') async createTicket(@Req() req: Request, @Body() body: unknown) {
    const session = await this.support.auth.require(req);
    const { attachmentIds, ...input } = parse(supportTicketInput, body);
    await this.support.limit(session.userId, 'ticket', 10);
    return this.support.db.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.create({
        data: { ...input, requesterId: session.userId },
        select: { id: true, number: true },
      });
      await linkAttachments(tx, {
        ids: attachmentIds,
        uploaderId: session.userId,
        ticketId: ticket.id,
      });
      return ticket;
    });
  }
  @Get('tickets/:id') ticket(
    @Req() req: Request,
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    return this.support.detail(req, id, parse(pageInput, query).page);
  }
  @Put('tickets/:id/reply-mail') @HttpCode(204) async replyMail(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { userId } = await this.support.auth.require(req);
    const { enabled } = parse(supportReplyMailInput, body);
    const changed = await this.support.db.supportTicket.updateMany({
      where: { id: uuid(id), requesterId: userId },
      data: { notifyOnReply: enabled },
    });
    if (!changed.count) throw new NotFoundException('Ticket nicht gefunden.');
  }
  @Post('tickets/:id/messages') async message(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { row, session, staff } = await this.support.ticket(req, id);
    const { attachmentIds, ...input } = parse(supportMessageInput, body);
    if (input.internal && !staff)
      throw new ForbiddenException('Interne Notizen sind nur für zuständige Staff-Mitglieder.');
    if (row.kind === 'REPORT' && !staff)
      throw new ForbiddenException('Meldungen können nur von der Moderation ergänzt werden.');
    if (row.status === 'CLOSED')
      throw new ConflictException(
        'Dieses Ticket ist geschlossen. Bitte eröffne eine neue Anfrage.',
      );
    await this.support.limit(session.userId, 'message', 60);
    await this.support.db.$transaction(async (tx) => {
      const changed = await tx.supportTicket.updateMany({
        where: { id: row.id, version: row.version, status: { not: 'CLOSED' } },
        data: {
          updatedAt: new Date(),
          version: { increment: 1 },
          ...(!staff &&
          !isProposalTarget(row.targetKind) &&
          ['WAITING', 'RESOLVED'].includes(row.status)
            ? { status: 'OPEN' }
            : {}),
        },
      });
      if (!changed.count)
        throw new ConflictException('Ticket wurde inzwischen geändert. Bitte neu laden.');
      const message = await tx.supportMessage.create({
        data: { ...input, ticketId: row.id, authorId: session.userId },
        select: { id: true },
      });
      await linkAttachments(tx, {
        ids: attachmentIds,
        uploaderId: session.userId,
        ticketId: row.id,
        messageId: message.id,
        internal: input.internal,
      });
    });
    return { ok: true };
  }
  @Post('reports/users/:username') async reportUser(
    @Req() req: Request,
    @Param('username') username: string,
    @Body() body: unknown,
  ) {
    return this.support.reportUser(await this.support.auth.require(req), username, body);
  }
  @Get('ideas') async ideas(@Req() req: Request, @Query() query: unknown): Promise<IdeaPage> {
    const input = parse(ideaPageInput, query);
    const session = input.mine
      ? await this.support.auth.require(req)
      : await this.support.auth.session(req);
    const conditions = [Prisma.sql`i."hiddenAt" IS NULL`];
    if (input.status) conditions.push(Prisma.sql`i."status" = ${input.status}`);
    if (input.mine && session) conditions.push(Prisma.sql`i."authorId" = ${session.userId}::uuid`);
    if (input.candidates)
      conditions.push(
        Prisma.sql`i."status" = 'REVIEW' AND COALESCE((SELECT sum(v."value") FROM "ImprovementVote" v WHERE v."ideaId" = i."id"), 0) >= ${IDEA_CANDIDATE_SCORE}`,
      );
    if (input.q) {
      const like = '%' + input.q.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
      conditions.push(Prisma.sql`(i."title" ILIKE ${like} OR i."body" ILIKE ${like})`);
    }
    const order =
      input.sort === 'new'
        ? Prisma.sql`i."createdAt" DESC, i."id" DESC`
        : input.sort === 'discussed'
          ? Prisma.sql`(SELECT count(*) FROM "ImprovementComment" c WHERE c."ideaId" = i."id" AND c."hiddenAt" IS NULL) DESC, i."createdAt" DESC, i."id" DESC`
          : Prisma.sql`COALESCE((SELECT sum(v."value") FROM "ImprovementVote" v WHERE v."ideaId" = i."id"), 0) DESC, i."createdAt" DESC, i."id" DESC`;
    const [ids, counts] = await Promise.all([
      this.support.db.$queryRaw<{ id: string }[]>`
        SELECT i."id" FROM "ImprovementIdea" i
        WHERE ${Prisma.join(conditions, ' AND ')}
        ORDER BY ${order}
        LIMIT ${PAGE + 1} OFFSET ${(input.page - 1) * PAGE}`,
      this.support.db.improvementIdea.groupBy({
        by: ['status'],
        where: { hiddenAt: null },
        _count: true,
      }),
    ]);
    const rows = await this.support.db.improvementIdea.findMany({
      where: { id: { in: ids.slice(0, PAGE).map((r) => r.id) } },
      include: {
        author: { select: personSelect },
        _count: { select: { comments: { where: { hiddenAt: null } } } },
      },
    });
    const ordered = ids
      .slice(0, PAGE)
      .map((r) => rows.find((row) => row.id === r.id))
      .filter((row) => !!row);
    return {
      items: await this.serializeIdeas(ordered, session?.userId ?? null),
      page: input.page,
      hasMore: ids.length > PAGE,
      counts: Object.fromEntries(
        ideaStatuses.map((s) => [s, counts.find((c) => c.status === s)?._count ?? 0]),
      ) as Record<IdeaStatus, number>,
    };
  }
  private async serializeIdeas(
    rows: {
      id: string;
      authorId: string | null;
      title: string;
      body: string;
      anonymous: boolean;
      status: string;
      response: string;
      version: number;
      createdAt: Date;
      author: Parameters<typeof toPerson>[0];
      _count: { comments: number };
    }[],
    viewerId: string | null,
  ): Promise<Idea[]> {
    const ids = rows.map((r) => r.id);
    const [votes, ownVotes] = await Promise.all([
      this.support.db.improvementVote.groupBy({
        by: ['ideaId', 'value'],
        where: { ideaId: { in: ids } },
        _count: true,
      }),
      viewerId
        ? this.support.db.improvementVote.findMany({
            where: { ideaId: { in: ids }, userId: viewerId },
          })
        : [],
    ]);
    return rows.map((r) => {
      const upvotes = votes.find((v) => v.ideaId === r.id && v.value === 1)?._count ?? 0;
      const downvotes = votes.find((v) => v.ideaId === r.id && v.value === -1)?._count ?? 0;
      return {
        id: r.id,
        title: r.title,
        body: r.body,
        anonymous: r.anonymous,
        author: r.anonymous ? null : toPerson(r.author),
        status: r.status as Idea['status'],
        response: r.response,
        score: upvotes - downvotes,
        upvotes,
        downvotes,
        myVote: ownVotes.find((v) => v.ideaId === r.id)?.value ?? 0,
        version: r.version,
        createdAt: r.createdAt.toISOString(),
        commentCount: r._count.comments,
        isMine: viewerId === r.authorId,
      };
    });
  }
  @Post('ideas') async createIdea(@Req() req: Request, @Body() body: unknown) {
    const session = await this.support.auth.require(req);
    await assertCanPublish(this.support.db, session.userId);
    const input = parse(ideaInput, body);
    await this.support.limit(session.userId, 'idea', 5);
    return this.support.db.improvementIdea.create({
      data: { ...input, authorId: session.userId },
      select: { id: true },
    });
  }
  @Get('ideas/:id') async idea(@Req() req: Request, @Param('id') id: string) {
    const session = await this.support.auth.session(req);
    const row = await this.support.db.improvementIdea.findFirst({
      where: { id: uuid(id), hiddenAt: null },
      include: {
        author: { select: personSelect },
        _count: { select: { comments: { where: { hiddenAt: null } } } },
        roadmap: {
          where: { published: true },
          select: { id: true, title: true, status: true },
          orderBy: { position: 'asc' },
        },
      },
    });
    if (!row) throw new NotFoundException('Idee nicht gefunden.');
    const [idea] = await this.serializeIdeas([row], session?.userId ?? null);
    return {
      ...idea!,
      roadmap: row.roadmap.map((r) => ({ ...r, status: r.status as IdeaStatus })),
    };
  }
  @Put('ideas/:id/vote') async vote(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const session = await this.support.auth.require(req);
    const { value } = parse(ideaVoteInput, body);
    const idea = await this.support.db.improvementIdea.findFirst({
      where: { id: uuid(id), hiddenAt: null },
    });
    if (!idea) throw new NotFoundException();
    if (idea.authorId === session.userId)
      throw new BadRequestException('Für eigene Ideen kannst du nicht abstimmen.');
    await this.support.limit(session.userId, 'vote', 120);
    if (value === 0)
      await this.support.db.improvementVote.deleteMany({
        where: { ideaId: id, userId: session.userId },
      });
    else
      await this.support.db.improvementVote.upsert({
        where: { ideaId_userId: { ideaId: id, userId: session.userId } },
        create: { ideaId: id, userId: session.userId, value },
        update: { value },
      });
    return { ok: true };
  }
  @Post('ideas/:id/report') async reportIdea(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const session = await this.support.auth.require(req);
    const { reason } = parse(
      z.object({ reason: z.string().trim().min(5).max(1000) }).strict(),
      body,
    );
    const idea = await this.support.db.improvementIdea.findFirst({
      where: { id: uuid(id), hiddenAt: null },
    });
    if (!idea) throw new NotFoundException();
    if (idea.authorId === session.userId)
      throw new BadRequestException('Eigene Ideen kannst du nicht melden.');
    await this.support.limit(session.userId, 'report');
    const sourceKey = 'idea_report:' + session.userId + ':' + idea.id;
    return this.support.db.supportTicket.upsert({
      where: { sourceKey },
      create: {
        kind: 'REPORT',
        category: 'IDEA',
        title: 'Gemeldeter Verbesserungsvorschlag',
        body: reason,
        requesterId: session.userId,
        targetKind: 'IDEA',
        targetId: idea.id,
        sourceKey,
      },
      update: {},
      select: { id: true },
    });
  }
  @Get('ideas/:id/comments') async comments(
    @Req() req: Request,
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    const session = await this.support.auth.session(req);
    const { page } = parse(pageInput, query);
    const rows = await this.support.db.improvementComment.findMany({
      where: { ideaId: uuid(id), hiddenAt: null, idea: { hiddenAt: null } },
      include: { author: { select: personSelect } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * PAGE,
      take: PAGE + 1,
    });
    return {
      items: rows.slice(0, PAGE).map((r) => ({
        id: r.id,
        body: r.body,
        author: toPerson(r.author),
        createdAt: r.createdAt.toISOString(),
        canDelete: !!session && r.authorId === session.userId,
      })),
      page,
      hasMore: rows.length > PAGE,
    };
  }
  @Post('ideas/:id/comments') async comment(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const session = await this.support.auth.require(req);
    await assertCanPublish(this.support.db, session.userId);
    const input = parse(ideaCommentInput, body);
    if (
      !(await this.support.db.improvementIdea.findFirst({
        where: { id: uuid(id), hiddenAt: null },
      }))
    )
      throw new NotFoundException();
    await this.support.limit(session.userId, 'comment', 30);
    return this.support.db.improvementComment.create({
      data: { ...input, ideaId: id, authorId: session.userId },
      select: { id: true },
    });
  }
  @Delete('ideas/:id/comments/:commentId') @HttpCode(204) async deleteComment(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
  ) {
    const session = await this.support.auth.require(req);
    const deleted = await this.support.db.improvementComment.updateMany({
      where: { id: uuid(commentId), ideaId: uuid(id), authorId: session.userId },
      data: { hiddenAt: new Date(), body: '' },
    });
    if (!deleted.count) throw new NotFoundException();
  }
  @Post('ideas/:id/comments/:commentId/report') async reportComment(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @Body() body: unknown,
  ) {
    const session = await this.support.auth.require(req);
    const { reason } = parse(
      z.object({ reason: z.string().trim().min(5).max(1000) }).strict(),
      body,
    );
    const comment = await this.support.db.improvementComment.findFirst({
      where: { id: uuid(commentId), ideaId: uuid(id), hiddenAt: null },
    });
    if (!comment) throw new NotFoundException();
    if (comment.authorId === session.userId)
      throw new BadRequestException('Eigene Kommentare kannst du nicht melden.');
    await this.support.limit(session.userId, 'report');
    return this.support.db.supportTicket.upsert({
      where: { sourceKey: 'idea:' + session.userId + ':' + comment.id },
      create: {
        kind: 'REPORT',
        category: 'IDEA_COMMENT',
        title: 'Kommentar zu einer Idee',
        body: reason,
        requesterId: session.userId,
        targetKind: 'IDEA_COMMENT',
        targetId: comment.id,
        sourceKey: 'idea:' + session.userId + ':' + comment.id,
      },
      update: {},
      select: { id: true },
    });
  }
  @Get('recognition/:username') async recognition(
    @Req() req: Request,
    @Param('username') username: string,
  ): Promise<ProfileRecognition> {
    return profileRecognition(this.support, req, username);
  }
}
@Module({
  imports: [AuthModule],
  providers: [SupportService, StaffDeletions],
  controllers: [
    SupportController,
    SupportAttachmentsController,
    StaffController,
    StaffEditorialController,
    ReleasesController,
  ],
})
export class SupportModule {}
