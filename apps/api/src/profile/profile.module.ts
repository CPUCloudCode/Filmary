import {
  Module,
  Controller,
  Get,
  Patch,
  Put,
  Delete,
  Req,
  Body,
  Param,
  Inject,
  HttpCode,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { ApiTags, ApiCookieAuth, ApiBody, ApiConsumes } from '@nestjs/swagger';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import {
  BIO_MAX,
  imageKind,
  preferencesInput,
  criteriaSettingsInput,
  criteriaSettingsOf,
  profileInput,
  type FriendItem,
} from '@taleshelf/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import type { Prisma } from '@taleshelf/database';
import { DB, type PrismaClient } from '../platform.js';
import { imageSelect, refSelect, toProfile, toRef } from '../users/access.js';
import { imageInfo } from './image.js';
import { DataResetController } from './data-reset.js';
import { assertCanPublish } from '../users/sanctions.js';

const reserved = [
  'admin',
  'api',
  'auth',
  'support',
  'taleshelf',
  'filmary',
  'settings',
  'moderator',
  'me',
];
const limits = {
  AVATAR: { bytes: 1024 * 1024, min: 64, max: 2048 },
  BANNER: { bytes: 3 * 1024 * 1024, min: 320, max: 4096 },
} as const;
@ApiTags('Profiles')
@ApiCookieAuth()
@Controller('me')
class ProfileController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DB) private readonly db: PrismaClient,
  ) {}
  private async profile(userId: string) {
    return toProfile(
      await this.db.user.findUniqueOrThrow({ where: { id: userId }, include: imageSelect }),
    );
  }
  @Get() async get(@Req() req: Request) {
    const session = await this.auth.require(req);
    return this.profile(session.userId);
  }
  @Patch()
  @ApiBody({
    schema: {
      type: 'object',
      required: ['username', 'displayName', 'bio', 'visibility'],
      properties: {
        username: { type: 'string', pattern: '^[a-z][a-z0-9_]+$', minLength: 3, maxLength: 24 },
        displayName: { type: 'string', maxLength: 60 },
        bio: { type: 'string', maxLength: BIO_MAX },
        visibility: { type: 'string', enum: ['PRIVATE', 'FOLLOWERS', 'PUBLIC'] },
      },
    },
  })
  async update(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = profileInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte prüfe Handle, Namen und Biografie.');
    if (reserved.includes(parsed.data.username))
      throw new BadRequestException('Dieser Handle ist reserviert.');
    // A timeout still allows privacy changes, but not new public name, handle or bio.
    const current = await this.db.user.findUniqueOrThrow({
      where: { id: session.userId },
      select: { username: true, displayName: true, bio: true },
    });
    if (
      current.username !== parsed.data.username ||
      current.displayName !== parsed.data.displayName ||
      current.bio !== parsed.data.bio
    )
      await assertCanPublish(this.db, session.userId);
    try {
      await this.db.user.update({
        where: { id: session.userId },
        data: { ...parsed.data, audit: { create: { action: 'profile.updated' } } },
      });
      return this.profile(session.userId);
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === 'P2002')
        throw new ConflictException('Dieser Handle ist bereits vergeben.');
      throw error;
    }
  }
  @Patch('preferences')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        accent: { type: 'string' },
        timezone: { type: 'string', example: 'Europe/Berlin' },
        scoreFormat: {
          type: 'string',
          enum: ['POINT_100', 'POINT_10_DECIMAL', 'POINT_10', 'POINT_5_DECIMAL', 'POINT_5'],
        },
      },
    },
  })
  async preferences(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = preferencesInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Einstellung.');
    await this.db.user.update({ where: { id: session.userId }, data: parsed.data });
    return this.profile(session.userId);
  }
  /**
   * Own criteria, weights and hidden criteria per set, replaced as a whole. Removing an own
   * criterion also removes its values from every entry of that set, so a deleted criterion
   * never comes back with old values (its random key is never reused).
   */
  @Put('criteria')
  async criteria(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = criteriaSettingsInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Ungültige Kriterien.');
    await this.db.$transaction(async (tx) => {
      const [user] = await tx.$queryRaw<{ criteriaSettings: unknown }[]>`
        SELECT "criteriaSettings" FROM "User" WHERE id = ${session.userId}::uuid FOR UPDATE`;
      const before = criteriaSettingsOf(user?.criteriaSettings);
      const next = criteriaSettingsOf(parsed.data);
      for (const kind of ['MOVIE', 'TV', 'BOOK'] as const) {
        const kept = new Set(next[kind].custom.map((item) => item.key));
        const removed = before[kind].custom.map((item) => item.key).filter((key) => !kept.has(key));
        if (!removed.length) continue;
        if (kind === 'BOOK')
          await tx.$executeRaw`
            UPDATE "BookEntry" SET criteria = criteria - ${removed}::text[]
            WHERE "userId" = ${session.userId}::uuid AND criteria ?| ${removed}::text[]`;
        else
          await tx.$executeRaw`
            UPDATE "UserMediaEntry" e SET criteria = e.criteria - ${removed}::text[]
            FROM "Media" m
            WHERE e."userId" = ${session.userId}::uuid AND m.id = e."mediaId"
              AND m.type = ${kind}::"MediaType" AND e.criteria ?| ${removed}::text[]`;
      }
      await tx.user.update({
        where: { id: session.userId },
        data: { criteriaSettings: next as unknown as Prisma.InputJsonValue },
      });
    });
    return this.profile(session.userId);
  }
  /** Raw image body (WebP, JPEG or PNG), cropped and scaled in the browser beforehand. */
  @Put('images/:kind')
  @ApiConsumes('image/webp', 'image/jpeg', 'image/png')
  async upload(@Req() req: Request, @Param('kind') kindParam: string) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const kind = imageKind.safeParse(kindParam);
    if (!kind.success) throw new BadRequestException('Unbekannte Bildart.');
    const key = kind.data === 'avatar' ? 'AVATAR' : 'BANNER';
    const data = req.body as unknown;
    if (!Buffer.isBuffer(data) || data.length === 0)
      throw new BadRequestException('Bitte lade ein WebP-, JPEG- oder PNG-Bild hoch.');
    if (data.length > limits[key].bytes)
      throw new PayloadTooLargeException('Das Bild ist zu groß.');
    const info = imageInfo(data);
    if (!info || info.mime !== req.get('content-type'))
      throw new BadRequestException('Bitte lade ein WebP-, JPEG- oder PNG-Bild hoch.');
    const { min, max } = limits[key];
    if (info.width < min || info.height < min || info.width > max || info.height > max)
      throw new BadRequestException('Das Bild hat ungeeignete Abmessungen.');
    const version = createHash('sha256').update(data).digest('hex').slice(0, 16);
    const bytes = new Uint8Array(data);
    await this.db.$transaction([
      this.db.userImage.upsert({
        where: { userId_kind: { userId: session.userId, kind: key } },
        create: { userId: session.userId, kind: key, mime: info.mime, data: bytes, version },
        update: { mime: info.mime, data: bytes, version },
      }),
      this.db.auditEvent.create({
        data: { userId: session.userId, action: 'profile.image.' + kind.data },
      }),
    ]);
    return this.profile(session.userId);
  }
  @Delete('images/:kind') async removeImage(@Req() req: Request, @Param('kind') kindParam: string) {
    const session = await this.auth.require(req);
    const kind = imageKind.safeParse(kindParam);
    if (!kind.success) throw new BadRequestException('Unbekannte Bildart.');
    await this.db.userImage.deleteMany({
      where: { userId: session.userId, kind: kind.data === 'avatar' ? 'AVATAR' : 'BANNER' },
    });
    return this.profile(session.userId);
  }
  @Get('blocks') async blocks(@Req() req: Request) {
    const session = await this.auth.require(req);
    const rows = await this.db.block.findMany({
      where: { blockerId: session.userId },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: { blocked: { select: refSelect } },
    });
    return { items: rows.map((row) => toRef(row.blocked)) };
  }
  @Get('friends') async friends(@Req() req: Request): Promise<{ items: FriendItem[] }> {
    const session = await this.auth.require(req);
    const rows = await this.db.friendship.findMany({
      where: {
        OR: [
          { requesterId: session.userId },
          // Quietly declined requests are gone for the recipient.
          { recipientId: session.userId, declinedAt: null },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
      include: { requester: { select: refSelect }, recipient: { select: refSelect } },
    });
    const rank = { INCOMING: 0, OUTGOING: 1, FRIENDS: 2 } as const;
    return {
      items: rows
        .map((row): FriendItem => ({
          user: toRef(row.requesterId === session.userId ? row.recipient : row.requester),
          state: row.acceptedAt
            ? 'FRIENDS'
            : row.requesterId === session.userId
              ? 'OUTGOING'
              : 'INCOMING',
        }))
        // Open requests first; otherwise newest first.
        .sort((a, b) => rank[a.state] - rank[b.state]),
    };
  }
  @Delete('blocks/:username') @HttpCode(204) async unblock(
    @Req() req: Request,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    const target = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    if (target)
      await this.db.block.deleteMany({
        where: { blockerId: session.userId, blockedId: target.id },
      });
  }
  @Get('audit') async audit(@Req() req: Request) {
    const session = await this.auth.require(req);
    if (!session.roles.includes('admin'))
      throw new ForbiddenException('Administratorrolle erforderlich.');
    return this.db.auditEvent.findMany({
      take: 100,
      orderBy: { createdAt: 'desc' },
      select: { id: true, action: true, createdAt: true },
    });
  }
}
@Module({ imports: [AuthModule], controllers: [ProfileController, DataResetController] })
export class ProfileModule {}
