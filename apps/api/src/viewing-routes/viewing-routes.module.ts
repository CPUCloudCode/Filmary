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
  viewingRouteArchiveInput,
  viewingRouteCreateInput,
  viewingRouteListInput,
  viewingRouteUpdateInput,
  viewingRouteVoteInput,
} from '@taleshelf/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import { ViewingRoutesService, type Viewer } from './viewing-routes.service.js';

const FALLBACK = 'Bitte prüfe deine Angaben.';
function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    // Own rules carry a German sentence, everything else a generic hint.
    const custom = result.error.issues.find((issue) => issue.code === 'custom');
    throw new BadRequestException(custom?.message ?? FALLBACK);
  }
  return result.data;
}
const viewerOf = (session: { userId: string; roles: string[] }): Viewer => ({
  userId: session.userId,
  admin: session.roles.includes('admin'),
  moderator: session.roles.includes('moderator'),
});

@ApiTags('viewing-routes')
@Controller('viewing-routes')
class ViewingRoutesController {
  constructor(
    @Inject(ViewingRoutesService) private readonly routes: ViewingRoutesService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}
  private async moderator(req: Request) {
    const viewer = viewerOf(await this.auth.require(req));
    if (!viewer.admin && !viewer.moderator)
      throw new ForbiddenException('Moderationsrolle erforderlich.');
    return viewer;
  }

  @Get()
  @ApiOperation({ summary: 'Published viewing routes, with progress for signed-in members' })
  async list(@Req() req: Request, @Query() query: unknown) {
    const { page, q } = parse(viewingRouteListInput, query);
    const session = await this.auth.session(req);
    return this.routes.list(page, q, session?.userId ?? null, requestLanguage(req));
  }
  @Get('mine') async mine(@Req() req: Request, @Query() query: unknown) {
    const { userId } = await this.auth.require(req);
    return this.routes.proposals(
      parse(viewingRouteListInput, query).page,
      requestLanguage(req),
      userId,
    );
  }
  @Get('queue') async queue(@Req() req: Request, @Query() query: unknown) {
    await this.moderator(req);
    return this.routes.proposals(parse(viewingRouteListInput, query).page, requestLanguage(req));
  }
  @Get('title/:mediaId')
  @ApiOperation({ summary: 'Published routes that lead to a film or series, or pass it' })
  async title(@Req() req: Request, @Param('mediaId') mediaId: string) {
    const session = await this.auth.session(req);
    return this.routes.forTitle(mediaId, session?.userId ?? null, requestLanguage(req));
  }
  @Get(':id') async detail(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.session(req);
    return this.routes.detail(id, session && viewerOf(session), requestLanguage(req));
  }
  @Post() async create(@Req() req: Request, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.routes.create(userId, parse(viewingRouteCreateInput, body));
  }
  @Put(':id') async update(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.routes.update(userId, id, parse(viewingRouteUpdateInput, body));
  }
  @Delete(':id')
  @ApiOperation({ summary: 'Withdraw an own open proposal' })
  async withdraw(@Req() req: Request, @Param('id') id: string) {
    await this.routes.withdraw((await this.auth.require(req)).userId, id);
    return { ok: true };
  }
  @Post(':id/reviews')
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve, request changes or reject the current revision' })
  async review(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const viewer = await this.moderator(req);
    await this.routes.vote(viewer, id, parse(viewingRouteVoteInput, body));
    return this.routes.detail(id, viewer, requestLanguage(req));
  }
  @Post(':id/archive')
  @HttpCode(200)
  @ApiOperation({ summary: 'Take a published route down, with a reason for its author' })
  async archive(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const viewer = await this.moderator(req);
    await this.routes.archive(viewer, id, parse(viewingRouteArchiveInput, body).reason);
    return this.routes.detail(id, viewer, requestLanguage(req));
  }
}

@Module({
  imports: [AuthModule, CatalogModule],
  controllers: [ViewingRoutesController],
  providers: [ViewingRoutesService],
})
export class ViewingRoutesModule {}
