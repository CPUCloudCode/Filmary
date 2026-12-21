import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import {
  shareInput,
  SHARE_RECIPIENTS_MAX,
  type RecommendationFriend,
  type RecommendationItem,
  type RecommendationPage,
  type ShareResult,
} from '@taleshelf/contracts';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import { friendshipKey, refSelect, toRef } from '../users/access.js';
import { CACHE, DB, type PrismaClient } from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { settingsOf } from '../notifications/notifications.module.js';
import { assertCanPublish } from '../users/sanctions.js';

/** People one person may notify per hour by sharing. */
const HOURLY_RECIPIENTS = 100;
const username = z.string().regex(/^[a-z][a-z0-9_]{2,23}$/);

/**
 * Sharing inside TaleShelf: a title, a community or a profile goes to accepted friends as an in-app
 * notice with an optional note. Blocks are respected both ways; switched-off notices are skipped.
 * A title shared with `recommend` also lands in the recipients' "Recommended by friends" list.
 */
@Injectable()
export class ShareService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  /**
   * Open recommendations grouped by title. Finished or dropped titles leave the list unless one
   * title is asked for (title page). Senders blocked either way are left out. `from` narrows the
   * titles to one friend; the friend overview always covers every open recommendation.
   */
  async recommendations(
    viewerId: string,
    language: string,
    { mediaId, from }: { mediaId?: string; from?: string } = {},
  ): Promise<RecommendationPage> {
    const [rows, blocks] = await Promise.all([
      this.db.mediaRecommendation.findMany({
        where: { recipientId: viewerId, dismissedAt: null, ...(mediaId ? { mediaId } : {}) },
        orderBy: { createdAt: 'desc' },
        take: 500,
        select: {
          mediaId: true,
          message: true,
          createdAt: true,
          sender: { select: refSelect },
        },
      }),
      this.db.block.findMany({
        where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
        select: { blockerId: true, blockedId: true },
      }),
    ]);
    const blocked = new Set(blocks.flatMap((row) => [row.blockerId, row.blockedId]));
    const groups = new Map<string, typeof rows>();
    for (const row of rows) {
      if (blocked.has(row.sender.id)) continue;
      groups.set(row.mediaId, [...(groups.get(row.mediaId) ?? []), row]);
    }
    const ids = [...groups.keys()];
    const [media, entries, names] = await Promise.all([
      ids.length
        ? this.db.media.findMany({ where: { id: { in: ids } }, include: mediaInclude(language) })
        : Promise.resolve([]),
      ids.length
        ? this.db.userMediaEntry.findMany({
            where: { userId: viewerId, mediaId: { in: ids } },
            select: { mediaId: true, status: true },
          })
        : Promise.resolve([]),
      this.catalog.genreLookup(language),
    ]);
    const cards = new Map(media.map((item) => [item.id, mediaCard(item, names)]));
    const statuses = new Map(entries.map((entry) => [entry.mediaId, entry.status]));
    const items = ids.flatMap((id): RecommendationItem[] => {
      const card = cards.get(id);
      const status = statuses.get(id) ?? null;
      if (!card || (!mediaId && (status === 'COMPLETED' || status === 'DROPPED'))) return [];
      // One line per sender: their newest note.
      const seen = new Set<string>();
      const senders = groups
        .get(id)!
        .filter((row) => !seen.has(row.sender.id) && !!seen.add(row.sender.id))
        .map((row) => ({
          user: toRef(row.sender),
          message: row.message,
          at: row.createdAt.toISOString(),
        }));
      return [{ media: card, senders, latestAt: senders[0]!.at, status }];
    });
    const friends = new Map<string, RecommendationFriend>();
    for (const item of items)
      for (const sender of item.senders) {
        const known = friends.get(sender.user.username);
        if (known) known.count += 1;
        else
          friends.set(sender.user.username, { user: sender.user, count: 1, latestAt: sender.at });
      }
    const shown = from
      ? items.filter((item) => item.senders.some((sender) => sender.user.username === from))
      : items;
    return { items: shown.slice(0, 60), total: shown.length, friends: [...friends.values()] };
  }
  /** Takes one title off the list; with `from` only that friend's recommendation of it. */
  async dismiss(viewerId: string, mediaId: string, from?: string) {
    if (!z.uuid().safeParse(mediaId).success) throw new NotFoundException();
    await this.db.mediaRecommendation.updateMany({
      where: {
        recipientId: viewerId,
        mediaId,
        dismissedAt: null,
        ...(from ? { sender: { username: from } } : {}),
      },
      data: { dismissedAt: new Date() },
    });
  }
  /** Takes everything one friend recommended off the list. */
  async dismissFrom(viewerId: string, from: string) {
    await this.db.mediaRecommendation.updateMany({
      where: { recipientId: viewerId, dismissedAt: null, sender: { username: from } },
      data: { dismissedAt: new Date() },
    });
  }

  private async target(kind: 'media' | 'community' | 'user', value: string) {
    const missing = new NotFoundException('Das lässt sich gerade nicht teilen.');
    if (kind === 'media') {
      if (!z.uuid().safeParse(value).success) throw missing;
      const media = await this.db.media.findUnique({ where: { id: value }, select: { id: true } });
      if (!media) throw missing;
      return { mediaId: media.id };
    }
    if (kind === 'community') {
      const community = await this.db.community.findUnique({
        where: { slug: value.toLowerCase() },
        select: { id: true },
      });
      if (!community) throw missing;
      return { communityId: community.id };
    }
    const user = await this.db.user.findUnique({
      where: { username: value.toLowerCase() },
      select: { id: true },
    });
    if (!user) throw missing;
    return { sharedUserId: user.id };
  }

  async share(senderId: string, body: unknown): Promise<ShareResult> {
    const parsed = shareInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        'Wähle bis zu ' + SHARE_RECIPIENTS_MAX + ' Freund:innen und höchstens 300 Zeichen.',
      );
    await assertCanPublish(this.db, senderId);
    const { kind, target, recipients, message, recommend } = parsed.data;
    const subject = await this.target(kind, target);
    const key = 'share:' + senderId;
    const used = Number(
      await this.redis.eval(
        "local n=redis.call('INCRBY',KEYS[1],ARGV[1]); if n==tonumber(ARGV[1]) then redis.call('EXPIRE',KEYS[1],3600) end; return n",
        1,
        key,
        String(recipients.length),
      ),
    );
    if (used > HOURLY_RECIPIENTS)
      throw new HttpException('Du hast gerade sehr viel geteilt. Bitte warte einen Moment.', 429);
    const users = await this.db.user.findMany({
      where: { username: { in: recipients }, id: { not: senderId } },
      select: { id: true, notificationSettings: true },
    });
    const [friendships, blocks] = await Promise.all([
      this.db.friendship.findMany({
        where: {
          pairKey: { in: users.map((user) => friendshipKey(senderId, user.id)) },
          acceptedAt: { not: null },
        },
        select: { pairKey: true },
      }),
      this.db.block.findMany({
        where: {
          OR: [
            { blockerId: senderId, blockedId: { in: users.map((user) => user.id) } },
            { blockedId: senderId, blockerId: { in: users.map((user) => user.id) } },
          ],
        },
        select: { blockerId: true, blockedId: true },
      }),
    ]);
    const friends = new Set(friendships.map((row) => row.pairKey));
    const blocked = new Set(blocks.flatMap((row) => [row.blockerId, row.blockedId]));
    const receivers = users.filter(
      (user) =>
        friends.has(friendshipKey(senderId, user.id)) &&
        !blocked.has(user.id) &&
        user.id !== subject.sharedUserId &&
        settingsOf(user.notificationSettings).SHARED.app,
    );
    if (receivers.length && subject.mediaId && recommend)
      await this.db.mediaRecommendation.createMany({
        data: receivers.map((user) => ({
          recipientId: user.id,
          senderId,
          mediaId: subject.mediaId!,
          message,
        })),
      });
    if (receivers.length)
      await this.db.notification.createMany({
        data: receivers.map((user) => ({
          userId: user.id,
          actorId: senderId,
          type: 'SHARED' as const,
          message: message || null,
          ...subject,
        })),
      });
    return { sent: receivers.length, skipped: recipients.length - receivers.length };
  }
}

@ApiTags('Sharing')
@ApiCookieAuth()
@Controller('share')
class ShareController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ShareService) private readonly shares: ShareService,
  ) {}
  /** Sends a title, community or profile to friends (in-app notice with an optional note). */
  @Post()
  @HttpCode(200)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['kind', 'target', 'recipients'],
      properties: {
        kind: { type: 'string', enum: ['media', 'community', 'user'] },
        target: { type: 'string' },
        recipients: { type: 'array', items: { type: 'string' }, maxItems: 20 },
        message: { type: 'string', maxLength: 300 },
        recommend: {
          type: 'boolean',
          description: "Titles only: also add it to the recipients' recommendations from friends.",
        },
      },
    },
  })
  async share(@Req() req: Request, @Body() body: unknown): Promise<ShareResult> {
    const { userId } = await this.auth.require(req);
    return this.shares.share(userId, body);
  }
}

@ApiTags('Sharing')
@ApiCookieAuth()
@Controller('me/recommendations')
class RecommendationsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ShareService) private readonly shares: ShareService,
  ) {}
  /**
   * Titles friends recommended to the viewer (open ones; `media` narrows to one title, `from` to
   * one friend by username).
   */
  @Get()
  @ApiQuery({ name: 'media', required: false })
  @ApiQuery({ name: 'from', required: false })
  async list(
    @Req() req: Request,
    @Query('media') media: unknown,
    @Query('from') from: unknown,
  ): Promise<RecommendationPage> {
    const { userId } = await this.auth.require(req);
    const parsed = z
      .object({ mediaId: z.uuid().optional(), from: username.optional() })
      .safeParse({ mediaId: media || undefined, from: from || undefined });
    if (!parsed.success) throw new BadRequestException('Ungültiger Filter.');
    return this.shares.recommendations(userId, requestLanguage(req), parsed.data);
  }
  /**
   * Marks the recommendations of one title as done; they leave the list. `from` limits it to one
   * friend's recommendation.
   */
  @Post(':mediaId/dismiss')
  @HttpCode(204)
  @ApiQuery({ name: 'from', required: false })
  async dismiss(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Query('from') from: unknown,
  ) {
    const { userId } = await this.auth.require(req);
    const parsed = username.optional().safeParse(from || undefined);
    if (!parsed.success) throw new BadRequestException('Ungültiger Filter.');
    await this.shares.dismiss(userId, mediaId, parsed.data);
  }
  /** Removes every open recommendation of one friend. */
  @Post('from/:username/dismiss')
  @HttpCode(204)
  async dismissFrom(@Req() req: Request, @Param('username') from: string) {
    const { userId } = await this.auth.require(req);
    const parsed = username.safeParse(from);
    if (!parsed.success) throw new NotFoundException();
    await this.shares.dismissFrom(userId, parsed.data);
  }
}

@Module({
  imports: [AuthModule, CatalogModule],
  controllers: [ShareController, RecommendationsController],
  providers: [ShareService],
})
export class ShareModule {}
