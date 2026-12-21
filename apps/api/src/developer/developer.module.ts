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
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiExcludeController, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  developerClientInput,
  developerClientSettings,
  developerTesterLimit,
  developerTokenInput,
} from '@taleshelf/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { SessionlessWrite } from '../auth/session-write.guard.js';
import { DB, type PrismaClient } from '../platform.js';
import { clientId, oauthResponse, OAuthError, proof } from './credentials.js';
import { DeveloperService } from './developer.service.js';
import { OAuthService } from './oauth.service.js';

function validate<T>(schema: z.ZodType<T>, value: unknown, message = 'Ungültige Eingabe.') {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BadRequestException(message);
  return parsed.data;
}

@ApiTags('Developer settings')
@Controller('developer')
class DeveloperController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DeveloperService) private readonly developers: DeveloperService,
  ) {}

  @Get('apps') async list(@Req() req: Request) {
    return this.developers.list((await this.auth.require(req)).userId);
  }

  @Post('apps') async create(@Req() req: Request, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.developers.create(
      userId,
      validate(developerClientInput, body, 'Prüfe Name, Callback-URLs und Berechtigungen.'),
    );
  }

  @Patch('apps/:id') async update(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { userId } = await this.auth.require(req);
    return this.developers.update(
      userId,
      validate(clientId, id),
      validate(developerClientSettings, body),
    );
  }

  @Delete('apps/:id')
  @HttpCode(204)
  async remove(@Req() req: Request, @Param('id') id: string) {
    await this.developers.remove((await this.auth.require(req)).userId, validate(clientId, id));
  }

  @Post('apps/:id/secret')
  @HttpCode(200)
  async rotate(@Req() req: Request, @Param('id') id: string) {
    return this.developers.rotate((await this.auth.require(req)).userId, validate(clientId, id));
  }

  @Post('apps/:id/testers') async invite(@Req() req: Request, @Param('id') id: string) {
    return this.developers.invite((await this.auth.require(req)).userId, validate(clientId, id));
  }

  @Delete('apps/:id/testers/:slot')
  @HttpCode(204)
  async removeTester(@Req() req: Request, @Param('id') id: string, @Param('slot') slot: string) {
    await this.developers.removeTester(
      (await this.auth.require(req)).userId,
      validate(clientId, id),
      validate(
        z.coerce
          .number()
          .int()
          .min(1)
          .max(developerTesterLimit - 1),
        slot,
      ),
    );
  }

  @Get('testers/invitation') async invitation(
    @Req() req: Request,
    @Query('invite') invite: unknown,
  ) {
    await this.auth.require(req);
    return this.developers.invitation(validate(proof, invite));
  }

  @Post('testers/accept')
  @HttpCode(204)
  async accept(@Req() req: Request, @Body('invite') invite: unknown) {
    await this.developers.acceptInvite(
      (await this.auth.require(req)).userId,
      validate(proof, invite),
    );
  }

  @Get('tokens') async tokens(@Req() req: Request) {
    return this.developers.tokens((await this.auth.require(req)).userId);
  }

  @Post('tokens') async createToken(@Req() req: Request, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.developers.createToken(
      userId,
      validate(developerTokenInput, body, 'Prüfe Name, Laufzeit und Berechtigungen.'),
    );
  }

  @Delete('tokens/:id')
  @HttpCode(204)
  async revokeToken(@Req() req: Request, @Param('id') id: string) {
    await this.developers.revokeToken(
      (await this.auth.require(req)).userId,
      validate(clientId, id),
    );
  }

  @Get('connections') async connections(@Req() req: Request) {
    return this.developers.connections((await this.auth.require(req)).userId);
  }

  @Delete('connections/:id')
  @HttpCode(204)
  async disconnect(@Req() req: Request, @Param('id') id: string) {
    await this.developers.disconnect((await this.auth.require(req)).userId, validate(clientId, id));
  }
}

@ApiExcludeController()
@Controller('.well-known')
class OAuthMetadataController {
  constructor(@Inject(OAuthService) private readonly oauth: OAuthService) {}

  @Get('oauth-authorization-server') metadata() {
    return this.oauth.metadata();
  }
}

@ApiExcludeController()
@Controller('oauth')
class OAuthController {
  constructor(@Inject(OAuthService) private readonly oauth: OAuthService) {}

  @Get('authorize') authorize(@Req() req: Request, @Res() res: Response) {
    return oauthResponse(res, () => this.oauth.authorize(req, res));
  }

  @Get('continue') continue(@Req() req: Request, @Res() res: Response) {
    return this.oauth.continue(req, res);
  }

  @Get('consent') preview(@Req() req: Request) {
    return this.oauth.preview(req);
  }

  @Post('consent') @HttpCode(200) consent(@Req() req: Request, @Body() body: unknown) {
    return this.oauth.consent(req, body);
  }

  @SessionlessWrite()
  @Post('token')
  @HttpCode(200)
  token(@Req() req: Request, @Res() res: Response) {
    res.setHeader('pragma', 'no-cache');
    return oauthResponse(res, () => this.oauth.token(req));
  }

  @SessionlessWrite()
  @Post('revoke')
  @HttpCode(200)
  async revoke(@Req() req: Request, @Res() res: Response) {
    return oauthResponse(res, async () => {
      await this.oauth.revoke(req);
      return {};
    });
  }
}

const pageInput = z.object({
  limit: z
    .string()
    .regex(/^[1-9]\d{0,2}$/)
    .transform(Number)
    .pipe(z.number().max(100))
    .optional(),
  cursor: z.string().max(85).optional(),
});

function pagination(query: unknown) {
  const page = pageInput.safeParse(query);
  if (!page.success) throw new OAuthError('invalid_request');
  const limit = page.data.limit ?? 50;
  if (!page.data.cursor) return { limit, cursor: null };
  const [stamp, id, extra] = page.data.cursor.split('_');
  if (
    extra !== undefined ||
    !z.iso.datetime().safeParse(stamp).success ||
    !clientId.safeParse(id).success
  )
    throw new OAuthError('invalid_request');
  return { limit, cursor: { at: new Date(stamp!), id: id! } };
}

function serializePage<T extends { id: string }>(
  rows: T[],
  limit: number,
  date: (item: T) => Date,
) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    next_cursor: rows.length > limit && last ? date(last).toISOString() + '_' + last.id : null,
  };
}

@ApiTags('Developer API v1')
@Controller('v1/me')
class PersonalDataController {
  constructor(
    @Inject(OAuthService) private readonly oauth: OAuthService,
    @Inject(DB) private readonly db: PrismaClient,
  ) {}

  @Get('library') library(@Req() req: Request, @Res() res: Response) {
    return oauthResponse(res, async () => {
      const userId = await this.oauth.resource(req, 'library:read');
      const { limit, cursor } = pagination(req.query);
      const rows = await this.db.userMediaEntry.findMany({
        where: {
          userId,
          ...(cursor
            ? {
                OR: [
                  { updatedAt: { lt: cursor.at } },
                  { updatedAt: cursor.at, id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: {
          id: true,
          mediaId: true,
          status: true,
          rating: true,
          favorite: true,
          updatedAt: true,
        },
      });
      return serializePage(rows, limit, (item) => item.updatedAt);
    });
  }

  @Get('history') history(@Req() req: Request, @Res() res: Response) {
    return oauthResponse(res, async () => {
      const userId = await this.oauth.resource(req, 'history:read');
      const { limit, cursor } = pagination(req.query);
      const rows = await this.db.watchEvent.findMany({
        where: {
          userId,
          ...(cursor
            ? {
                OR: [
                  { watchedAt: { lt: cursor.at } },
                  { watchedAt: cursor.at, id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ watchedAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: {
          id: true,
          mediaId: true,
          episodeId: true,
          watchedAt: true,
          datePrecision: true,
          backfill: true,
        },
      });
      return serializePage(rows, limit, (item) => item.watchedAt);
    });
  }
}

@Module({
  imports: [AuthModule],
  controllers: [
    DeveloperController,
    OAuthMetadataController,
    OAuthController,
    PersonalDataController,
  ],
  providers: [DeveloperService, OAuthService],
})
export class DeveloperModule {}
