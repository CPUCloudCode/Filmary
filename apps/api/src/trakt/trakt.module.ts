import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Module,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { traktImportInput, traktRunRequest, traktSettingsInput } from '@filmary/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { TraktSyncEngine } from './trakt-sync.js';
import { TraktService } from './trakt.service.js';

export { TraktService } from './trakt.service.js';

@ApiTags('Data transfers')
@ApiCookieAuth()
@Controller('me/trakt')
class TraktController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(TraktService) private readonly trakt: TraktService,
    @Inject(TraktSyncEngine) private readonly sync: TraktSyncEngine,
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
    return res.redirect(await this.trakt.start(session.userId));
  }
  @Get('callback')
  @ApiOperation({ summary: 'OAuth redirect target registered at Trakt' })
  async callback(@Req() req: Request, @Res() res: Response) {
    const session = await this.auth.session(req);
    return res.redirect(
      await this.trakt.callback(session?.userId ?? null, req.query as Record<string, unknown>),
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
  @Post('preview')
  @HttpCode(202)
  @ApiOperation({ summary: 'Prepares a sync and shows what would change on both sides' })
  async preview(@Req() req: Request) {
    return this.sync.preview((await this.auth.require(req)).userId);
  }
  @Post('sync') @HttpCode(202) async run(@Req() req: Request, @Body() body: unknown) {
    const userId = (await this.auth.require(req)).userId;
    const input = traktRunRequest.safeParse(body);
    if (!input.success) throw new BadRequestException('Bitte zuerst eine Vorschau erstellen.');
    return this.sync.requestSync(userId, input.data.runId);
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
}

@Module({
  imports: [AuthModule],
  controllers: [TraktController],
  providers: [TraktService, TraktSyncEngine],
})
export class TraktModule {}
