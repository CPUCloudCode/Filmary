import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Module,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  publishedListArchiveInput,
  publishedListCreateInput,
  publishedListQuery,
  publishedListTagQuery,
  publishedListTitleQuery,
  publishedListUpdateInput,
  publishedListVoteInput,
} from '@taleshelf/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { CommunityModule } from '../community/community.module.js';
import { requestLanguage } from '../i18n.js';
import type { Viewer } from '../viewing-routes/viewing-routes.service.js';
import { PublicListsService } from './public-lists.service.js';

const pageQuery = publishedListQuery.pick({ page: true });
const similarQuery = z.object({ title: z.string().trim().max(80) }).strict();
const sourceQuery = z.object({ kind: z.enum(['media', 'book']), id: z.uuid() }).strict();
function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    // Own rules carry a German sentence, everything else a generic hint.
    const custom = result.error.issues.find((issue) => issue.code === 'custom');
    throw new BadRequestException(custom?.message ?? 'Bitte prüfe deine Angaben.');
  }
  return result.data;
}
const viewerOf = (session: { userId: string; roles: string[] }): Viewer => ({
  userId: session.userId,
  admin: session.roles.includes('admin'),
  moderator: session.roles.includes('moderator'),
});

@ApiTags('public-lists')
@Controller('public-lists')
class PublicListsController {
  constructor(
    @Inject(PublicListsService) private readonly lists: PublicListsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}
  private async viewer(req: Request) {
    return viewerOf(await this.auth.require(req));
  }
  private async moderator(req: Request) {
    const viewer = await this.viewer(req);
    if (!viewer.admin && !viewer.moderator)
      throw new ForbiddenException('Moderationsrolle erforderlich.');
    return viewer;
  }

  @Get()
  @ApiOperation({ summary: 'Published lists, with own progress for signed-in members' })
  async list(@Req() req: Request, @Query() query: unknown) {
    const input = parse(publishedListQuery, query);
    const session = await this.auth.session(req);
    return this.lists.list(input, session?.userId ?? null, requestLanguage(req));
  }
  @Get('tags')
  @ApiOperation({ summary: 'Tags of the published lists that match a search, the most used first' })
  async tags(@Req() req: Request, @Query() query: unknown) {
    const input = parse(publishedListTagQuery, query);
    const session = await this.auth.session(req);
    return { items: await this.lists.tags(input, session?.userId ?? null) };
  }
  @Get('title')
  @ApiOperation({ summary: 'Published lists that contain a film, a series or a book' })
  async title(@Req() req: Request, @Query() query: unknown) {
    const input = parse(publishedListTitleQuery, query);
    const session = await this.auth.session(req);
    return this.lists.forTitle(input, session?.userId ?? null, requestLanguage(req));
  }
  @Get('home')
  @ApiOperation({ summary: 'Lists for the own home page, by progress, taste and votes' })
  async home(@Req() req: Request) {
    const { userId } = await this.viewer(req);
    return this.lists.home(userId, requestLanguage(req));
  }
  @Get('saved')
  @ApiOperation({ summary: 'Own saved lists' })
  async saved(@Req() req: Request, @Query() query: unknown) {
    const { userId } = await this.viewer(req);
    return this.lists.saved(userId, parse(pageQuery, query).page, requestLanguage(req));
  }
  @Get('similar')
  @ApiOperation({ summary: 'Official lists with a similar title' })
  async similar(@Req() req: Request, @Query() query: unknown) {
    await this.viewer(req);
    const { title } = parse(similarQuery, query);
    return { items: await this.lists.similar([title], requestLanguage(req)) };
  }
  @Get('publication')
  @ApiOperation({ summary: 'Whether an own list is published or in review' })
  async publication(@Req() req: Request, @Query() query: unknown) {
    const { userId } = await this.viewer(req);
    return this.lists.publication(userId, parse(sourceQuery, query));
  }
  @Get('proposals/mine') async mine(@Req() req: Request, @Query() query: unknown) {
    const { userId } = await this.viewer(req);
    return this.lists.proposals(parse(pageQuery, query).page, requestLanguage(req), userId);
  }
  @Get('proposals/queue') async queue(@Req() req: Request, @Query() query: unknown) {
    await this.moderator(req);
    return this.lists.proposals(parse(pageQuery, query).page, requestLanguage(req));
  }
  @Get('proposals/:id') async proposal(@Req() req: Request, @Param('id') id: string) {
    return this.lists.proposal(id, await this.viewer(req), requestLanguage(req));
  }
  @Put('proposals/:id') async update(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { userId } = await this.viewer(req);
    return this.lists.update(userId, id, parse(publishedListUpdateInput, body));
  }
  @Delete('proposals/:id')
  @ApiOperation({ summary: 'Withdraw an own open proposal' })
  async withdrawProposal(@Req() req: Request, @Param('id') id: string) {
    await this.lists.withdrawProposal((await this.viewer(req)).userId, id);
    return { ok: true };
  }
  @Post('proposals/:id/reviews')
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve, request changes or reject the current revision' })
  async review(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const viewer = await this.moderator(req);
    await this.lists.vote(viewer, id, parse(publishedListVoteInput, body));
    return this.lists.proposal(id, viewer, requestLanguage(req));
  }
  @Get(':id') async detail(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.session(req);
    return this.lists.detail(id, session && viewerOf(session), requestLanguage(req));
  }
  @Post()
  @ApiOperation({
    summary: 'Propose a list or a change; new titles on an own published list go live directly',
  })
  async submit(@Req() req: Request, @Body() body: unknown) {
    const { userId } = await this.viewer(req);
    return this.lists.submit(userId, parse(publishedListCreateInput, body));
  }
  @Put(':id/save')
  @ApiOperation({ summary: 'Save a published list; only the member sees it' })
  async save(@Req() req: Request, @Param('id') id: string) {
    await this.lists.save((await this.viewer(req)).userId, id, true);
    return { saved: true };
  }
  @Delete(':id/save')
  async unsave(@Req() req: Request, @Param('id') id: string) {
    await this.lists.save((await this.viewer(req)).userId, id, false);
    return { saved: false };
  }
  @Delete(':id')
  @ApiOperation({ summary: 'Take down an own published list with its discussion' })
  async withdraw(@Req() req: Request, @Param('id') id: string) {
    await this.lists.archive(await this.viewer(req), id, null);
    return { ok: true };
  }
  @Post(':id/archive')
  @HttpCode(200)
  @ApiOperation({ summary: 'Take a published list down, with a reason for its author' })
  async archive(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const viewer = await this.moderator(req);
    await this.lists.archive(viewer, id, parse(publishedListArchiveInput, body).reason);
    return this.lists.detail(id, viewer, requestLanguage(req));
  }
}

@Module({
  imports: [AuthModule, CatalogModule, CommunityModule],
  controllers: [PublicListsController],
  providers: [PublicListsService],
  exports: [PublicListsService],
})
export class PublicListsModule {}
