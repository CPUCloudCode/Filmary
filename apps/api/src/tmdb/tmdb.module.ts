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
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { syncApplyRequest, syncConflictsQuery } from '@taleshelf/contracts';
import {
  tmdbSettingsInput,
  tmdbRunRequest,
  tmdbBadgeInput,
  tmdbExtrasInput,
  tmdbEpisodeRatingPreview,
} from '@taleshelf/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { TmdbService } from './tmdb.service.js';
import { TmdbSyncEngine } from './sync-engine.js';

@ApiTags('TMDB connection')
@Controller('tmdb')
class TmdbController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(TmdbService) private readonly tmdb: TmdbService,
  ) {}
  @Get() async info(@Req() req: Request) {
    return this.tmdb.info((await this.auth.require(req)).userId);
  }
  @Post('connect') async connect(@Req() req: Request) {
    const session = await this.auth.require(req);
    return {
      url: await this.tmdb.start(session.userId, String(req.cookies[this.auth.cookieName])),
    };
  }
  @Get('callback') async callback(@Req() req: Request, @Res() res: Response) {
    const session = await this.auth.session(req);
    res.setHeader('referrer-policy', 'no-referrer');
    return res.redirect(
      await this.tmdb.callback(
        session?.userId ?? null,
        session ? String(req.cookies[this.auth.cookieName]) : null,
        req.query,
      ),
    );
  }
  @Post('lists/connect') async connectLists(@Req() req: Request) {
    const session = await this.auth.require(req);
    return {
      url: await this.tmdb.startLists(session.userId, String(req.cookies[this.auth.cookieName])),
    };
  }
  @Get('lists/callback') async listsCallback(@Req() req: Request, @Res() res: Response) {
    const session = await this.auth.session(req);
    res.setHeader('referrer-policy', 'no-referrer');
    return res.redirect(
      await this.tmdb.listsCallback(
        session?.userId ?? null,
        session ? String(req.cookies[this.auth.cookieName]) : null,
        req.query,
      ),
    );
  }
  @Delete('lists') async disconnectLists(@Req() req: Request) {
    return this.tmdb.disconnectLists((await this.auth.require(req)).userId);
  }
  @Put() async settings(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const input = tmdbSettingsInput.safeParse(body);
    if (!input.success) throw new BadRequestException('Ungültige TMDB-Einstellungen.');
    return this.tmdb.settings(session.userId, input.data);
  }
  @Put('badge') async badge(@Req() req: Request, @Body() body: unknown) {
    const userId = (await this.auth.require(req)).userId;
    const input = tmdbBadgeInput.safeParse(body);
    if (!input.success) throw new BadRequestException('Ungültige Abzeichen-Einstellung.');
    return this.tmdb.badge(userId, input.data.showBadge);
  }
  @Post('preview') @HttpCode(202) async preview(@Req() req: Request) {
    return this.tmdb.preview((await this.auth.require(req)).userId);
  }
  @Get('conflicts') async conflicts(@Req() req: Request, @Query() query: unknown) {
    const userId = (await this.auth.require(req)).userId;
    const input = syncConflictsQuery.safeParse(query);
    if (!input.success) throw new BadRequestException('Ungültige Vorschau.');
    return this.tmdb.conflicts(userId, input.data.runId, input.data.after);
  }
  @Post('sync') @HttpCode(202) async sync(@Req() req: Request, @Body() body: unknown) {
    const userId = (await this.auth.require(req)).userId;
    const input = syncApplyRequest.safeParse(body);
    if (!input.success) throw new BadRequestException('Bitte zuerst eine Vorschau erstellen.');
    return this.tmdb.requestSync(userId, input.data.runId, input.data.resolutions);
  }
  @Post('cancel') async cancel(@Req() req: Request, @Body() body: unknown) {
    const userId = (await this.auth.require(req)).userId;
    const input = tmdbRunRequest.safeParse(body);
    if (!input.success) throw new BadRequestException('Ungültiger TMDB-Abgleich.');
    return this.tmdb.cancel(userId, input.data.runId);
  }
  @Post('retry') @HttpCode(202) async retry(@Req() req: Request, @Body() body: unknown) {
    const userId = (await this.auth.require(req)).userId;
    const input = tmdbRunRequest.safeParse(body);
    if (!input.success) throw new BadRequestException('Ungültiger TMDB-Abgleich.');
    return this.tmdb.retry(userId, input.data.runId);
  }
  @Get('overview') async overview(@Req() req: Request) {
    return this.tmdb.overview((await this.auth.require(req)).userId);
  }
  @Get('episode-rating/:id') async episodeRating(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.tmdb.episodeRating((await this.auth.require(req)).userId, id);
  }
  @Put('episode-rating/:id') @HttpCode(204) async writeEpisodeRating(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const userId = (await this.auth.require(req)).userId;
    const preview = tmdbEpisodeRatingPreview.safeParse(body);
    if (!preview.success) throw new BadRequestException('Bitte zuerst die Folgenbewertung prüfen.');
    await this.tmdb.writeEpisodeRating(userId, id, preview.data);
  }
  @Post('extras') @HttpCode(202) async extras(@Req() req: Request, @Body() body: unknown) {
    const userId = (await this.auth.require(req)).userId;
    const input = tmdbExtrasInput.safeParse(body ?? {});
    if (!input.success) throw new BadRequestException('Ungültige Auswahl.');
    return this.tmdb.importExtras(userId, input.data);
  }
  @Delete() @HttpCode(204) async disconnect(@Req() req: Request) {
    await this.tmdb.disconnect((await this.auth.require(req)).userId);
  }
}
@Module({
  imports: [AuthModule],
  controllers: [TmdbController],
  providers: [TmdbService, TmdbSyncEngine],
  exports: [TmdbService],
})
export class TmdbModule {}
