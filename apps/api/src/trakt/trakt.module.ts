import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Module,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { syncApplyRequest, syncConflictsQuery, traktReviewRequest } from '@taleshelf/contracts';
import { z } from 'zod';
import {
  traktBadgeInput,
  traktImportInput,
  traktRunRequest,
  traktSettingsInput,
} from '@taleshelf/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { TraktSyncEngine } from './trakt-sync.js';
import { TraktService } from './trakt.service.js';
import { TraktReviewsService } from './trakt-reviews.js';
import { TraktLoginController } from './trakt-login.js';

export { TraktService } from './trakt.service.js';

@ApiTags('Data transfers')
@ApiCookieAuth()
@Controller('me/trakt')
class TraktController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(TraktService) private readonly trakt: TraktService,
    @Inject(TraktSyncEngine) private readonly sync: TraktSyncEngine,
    @Inject(TraktReviewsService) private readonly reviews: TraktReviewsService,
  ) {}
  @Get() async info(@Req() req: Request) {
    return this.sync.info((await this.auth.require(req)).userId);
  }
  @Get('connect')
  @ApiOperation({ summary: 'Starts the Trakt OAuth flow (PKCE) and redirects to Trakt' })
  async connect(@Req() req: Request, @Res() res: Response) {
    const session = await this.auth.session(req);
    if (!session)
      return res.redirect(
        '/api/auth/login?' + new URLSearchParams({ returnTo: '/settings?section=connections' }),
      );
    return res.redirect(
      await this.trakt.start(session.userId, String(req.cookies[this.auth.cookieName])),
    );
  }
  @Get('callback')
  @ApiOperation({ summary: 'OAuth redirect target registered at Trakt' })
  async callback(@Req() req: Request, @Res() res: Response) {
    const session = await this.auth.session(req);
    res.setHeader('referrer-policy', 'no-referrer');
    return res.redirect(
      await this.trakt.callback(
        session?.userId ?? null,
        session ? String(req.cookies[this.auth.cookieName]) : null,
        req.query as Record<string, unknown>,
      ),
    );
  }
  @Put()
  @ApiOperation({ summary: 'Saves the sync rules (directions, conflicts, schedule)' })
  async settings(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const input = traktSettingsInput.safeParse(body);
    if (!input.success) throw new BadRequestException('Ungültige Trakt-Einstellungen.');
    return this.sync.settings(session.userId, input.data);
  }
  @Put('badge')
  @ApiOperation({ summary: 'Shows or hides the Trakt badge on the public profile' })
  async badge(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const input = traktBadgeInput.safeParse(body);
    if (!input.success) throw new BadRequestException('Ungültige Abzeichen-Einstellung.');
    return this.sync.badge(session.userId, input.data.showBadge);
  }
  @Post('preview')
  @HttpCode(202)
  @ApiOperation({ summary: 'Prepares a sync and shows what would change on both sides' })
  async preview(@Req() req: Request) {
    return this.sync.preview((await this.auth.require(req)).userId);
  }
  @Get('conflicts') async conflicts(@Req() req: Request, @Query() query: unknown) {
    const userId = (await this.auth.require(req)).userId;
    const input = syncConflictsQuery.safeParse(query);
    if (!input.success) throw new BadRequestException('Ungültige Vorschau.');
    return this.sync.conflicts(userId, input.data.runId, input.data.after);
  }
  @Post('sync') @HttpCode(202) async run(@Req() req: Request, @Body() body: unknown) {
    const userId = (await this.auth.require(req)).userId;
    const input = syncApplyRequest.safeParse(body);
    if (!input.success) throw new BadRequestException('Bitte zuerst eine Vorschau erstellen.');
    return this.sync.requestSync(userId, input.data.runId, input.data.resolutions);
  }
  @Post('cancel') async cancel(@Req() req: Request, @Body() body: unknown) {
    const userId = (await this.auth.require(req)).userId;
    const input = traktRunRequest.safeParse(body);
    if (!input.success) throw new BadRequestException('Ungültiger Trakt-Abgleich.');
    return this.sync.cancel(userId, input.data.runId);
  }
  @Post('retry') @HttpCode(202) async retry(@Req() req: Request, @Body() body: unknown) {
    const userId = (await this.auth.require(req)).userId;
    const input = traktRunRequest.safeParse(body);
    if (!input.success) throw new BadRequestException('Ungültiger Trakt-Abgleich.');
    return this.sync.retry(userId, input.data.runId);
  }
  @Post('import')
  @HttpCode(202)
  @ApiOperation({ summary: 'Full account fetch as a reviewable import (lists, reviews, …)' })
  async import(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const input = traktImportInput.safeParse(body ?? {});
    if (!input.success) throw new BadRequestException('Ungültige Importoptionen.');
    return this.trakt.startImport(session.userId, input.data);
  }
  @Delete() @HttpCode(204) async disconnect(@Req() req: Request) {
    await this.trakt.disconnect((await this.auth.require(req)).userId);
  }
  @Get('reviews/:mediaId') async reviewVersions(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
  ) {
    const { userId } = await this.auth.require(req);
    const id = z.uuid().safeParse(mediaId);
    if (!id.success) throw new BadRequestException('Ungültiger Titel.');
    return this.reviews.preview(userId, id.data);
  }
  @Post('reviews/:mediaId') @HttpCode(204) async reviewAction(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ) {
    const { userId } = await this.auth.require(req);
    const id = z.uuid().safeParse(mediaId);
    const input = traktReviewRequest.safeParse(body);
    if (!id.success || !input.success)
      throw new BadRequestException('Ungültige Rezensionsauswahl.');
    await this.reviews.apply(userId, id.data, input.data);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [TraktController, TraktLoginController],
  providers: [TraktService, TraktSyncEngine, TraktReviewsService],
})
export class TraktModule {}
