import {
  Module,
  Controller,
  Get,
  Put,
  Req,
  Body,
  Query,
  HttpCode,
  Inject,
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiTags, ApiQuery, ApiBody } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  activityReactionInput,
  activityReactions,
  type ActivityItem,
  type ActivityPage,
  type ActivityReactionKey,
  type ActivityReactionSummary,
} from '@taleshelf/contracts';
import {
  NotificationsModule,
  NotificationsService,
} from '../notifications/notifications.module.js';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import { DB, type PrismaClient } from '../platform.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import { groupEvents } from '../tracking/group.js';
import { refSelect, toRef, visibleTo, privacyOf, restrictVisibility } from '../users/access.js';

const PAGE = 30;
const EVENT_LIMIT = 240;
const STATUS_LIMIT = 60;
export const feedInput = z.object({
  scope: z.enum(['following', 'global', 'mine']).default('following'),
  before: z.iso.datetime().optional(),
});
type Audience = { userIds: string[] } | { publicUsers: true; excludeIds: string[] };
/**
 * Activity built from what already exists: grouped viewings (catch-up logging left out) and
 * list status changes. Titles a person marked as private never appear for others.
 */
@Injectable()
export class ActivityService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}
  /**
   * Reaction summaries per item. A viewing group collects the reactions of all its viewings, so
   * logging another episode later does not lose them. People blocked either way are left out.
   */
  private async reactionsFor(
    items: { id: string; kind: 'WATCH' | 'STATUS'; ids: string[] }[],
    viewerId: string | null,
  ) {
    const watchIds = items.filter((item) => item.kind === 'WATCH').flatMap((item) => item.ids);
    const listIds = items.filter((item) => item.kind === 'STATUS').map((item) => item.id);
    const out = new Map<string, ActivityReactionSummary[]>();
    if (!watchIds.length && !listIds.length) return out;
    const [rows, hidden] = await Promise.all([
      this.db.activityReaction.findMany({
        where: {
          OR: [
            ...(watchIds.length ? [{ watchEventId: { in: watchIds } }] : []),
            ...(listIds.length ? [{ listActivityId: { in: listIds } }] : []),
          ],
        },
        orderBy: { createdAt: 'desc' },
        select: {
          reaction: true,
          userId: true,
          watchEventId: true,
          listActivityId: true,
          user: { select: { displayName: true } },
        },
      }),
      this.blockedIds(viewerId),
    ]);
    const blocked = new Set(hidden);
    const owner = new Map<string, string>();
    for (const item of items) for (const id of item.ids) owner.set(id, item.id);
    const grouped = new Map<
      string,
      Map<ActivityReactionKey, { users: Set<string>; names: string[] }>
    >();
    for (const row of rows) {
      if (blocked.has(row.userId)) continue;
      const target = owner.get((row.watchEventId ?? row.listActivityId)!);
      if (!target) continue;
      const byReaction = grouped.get(target) ?? new Map();
      const key = row.reaction as ActivityReactionKey;
      const entry = byReaction.get(key) ?? { users: new Set<string>(), names: [] };
      if (!entry.users.has(row.userId)) {
        entry.users.add(row.userId);
        if (entry.names.length < 5) entry.names.push(row.user.displayName);
      }
      byReaction.set(key, entry);
      grouped.set(target, byReaction);
    }
    for (const [target, byReaction] of grouped)
      out.set(
        target,
        activityReactions.flatMap((reaction) => {
          const entry = byReaction.get(reaction);
          return entry
            ? [
                {
                  reaction,
                  count: entry.users.size,
                  mine: !!viewerId && entry.users.has(viewerId),
                  names: entry.names,
                },
              ]
            : [];
        }),
      );
    return out;
  }
  /** Whether the viewer may see (and react to) one activity of another person. */
  async canSee(viewerId: string, ownerId: string, mediaId: string) {
    if ((await this.blockedIds(viewerId)).includes(ownerId)) return false;
    const [person, entry] = await Promise.all([
      this.db.user.findUnique({ where: { id: ownerId }, select: refSelect }),
      this.db.userMediaEntry.findUnique({
        where: { userId_mediaId: { userId: ownerId, mediaId } },
        select: { visibility: true },
      }),
    ]);
    if (!person || !entry || entry.visibility === 'PRIVATE') return false;
    const [visible] = await visibleTo(this.db, viewerId, [
      {
        ...person,
        visibility: restrictVisibility(person.visibility, privacyOf(person.privacy).activity),
      },
    ]);
    if (!visible) return false;
    if (entry.visibility === 'FOLLOWERS') {
      const [friend] = await visibleTo(this.db, viewerId, [
        { ...person, visibility: 'FOLLOWERS' as const },
      ]);
      return !!friend;
    }
    return true;
  }
  /** Adds or removes one own reaction; the owner gets one bundled notice per item. */
  async react(viewerId: string, body: unknown) {
    const parsed = activityReactionInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Reaktion.');
    const { kind, id, reaction, on } = parsed.data;
    const target =
      kind === 'WATCH'
        ? await this.db.watchEvent.findUnique({
            where: { id },
            select: { userId: true, mediaId: true, backfill: true },
          })
        : await this.db.listActivity.findUnique({
            where: { id },
            select: { userId: true, mediaId: true },
          });
    if (!target || ('backfill' in target && target.backfill))
      throw new NotFoundException('Diese Aktivität gibt es nicht mehr.');
    if (target.userId === viewerId)
      throw new BadRequestException('Auf eigene Aktivität kannst du nicht reagieren.');
    if (!(await this.canSee(viewerId, target.userId, target.mediaId)))
      throw new ForbiddenException('Diese Aktivität ist für dich nicht sichtbar.');
    const column = kind === 'WATCH' ? { watchEventId: id } : { listActivityId: id };
    if (on) {
      const exists = await this.db.activityReaction.findFirst({
        where: { ...column, userId: viewerId, reaction },
        select: { id: true },
      });
      if (!exists)
        try {
          await this.db.activityReaction.create({
            data: { ...column, userId: viewerId, ownerId: target.userId, reaction },
          });
        } catch (error) {
          // A parallel identical click already stored it.
          if (!(typeof error === 'object' && error && 'code' in error && error.code === 'P2002'))
            throw error;
        }
    } else
      await this.db.activityReaction.deleteMany({
        where: { ...column, userId: viewerId, reaction },
      });
    const reactors = await this.db.activityReaction.findMany({
      where: column,
      distinct: ['userId'],
      select: { userId: true },
    });
    if (on)
      await this.notifications.bundledNotice(target.userId, viewerId, 'ACTIVITY_REACTION', {
        activityId: id,
        mediaId: target.mediaId,
        reactionCount: reactors.length,
      });
    else if (!reactors.length) await this.notifications.dropReactionNotice(target.userId, id);
  }
  async feed(
    viewerId: string | null,
    audience: Audience,
    before: Date | undefined,
    language: string,
  ): Promise<ActivityPage> {
    if ('userIds' in audience && audience.userIds.length === 0) return { items: [], next: null };
    const users =
      'userIds' in audience
        ? { userId: { in: audience.userIds } }
        : { user: { visibility: 'PUBLIC' as const }, userId: { notIn: audience.excludeIds } };
    const [events, statuses] = await Promise.all([
      this.db.watchEvent.findMany({
        where: { ...users, backfill: false, ...(before ? { watchedAt: { lt: before } } : {}) },
        orderBy: [{ watchedAt: 'desc' }, { id: 'asc' }],
        take: EVENT_LIMIT,
        select: {
          id: true,
          userId: true,
          mediaId: true,
          watchedAt: true,
          runtimeMinutes: true,
          batchId: true,
          backfill: true,
          episode: {
            select: {
              id: true,
              number: true,
              title: true,
              season: { select: { number: true } },
              translations: { where: { language }, select: { title: true } },
            },
          },
        },
      }),
      this.db.listActivity.findMany({
        where: { ...users, ...(before ? { createdAt: { lt: before } } : {}) },
        orderBy: { createdAt: 'desc' },
        take: STATUS_LIMIT,
      }),
    ]);
    const userIds = [...new Set([...events, ...statuses].map((row) => row.userId))];
    const mediaIds = [...new Set([...events, ...statuses].map((row) => row.mediaId))];
    const [people, entryRows, media, names] = await Promise.all([
      this.db.user.findMany({
        where: { id: { in: userIds } },
        select: { ...refSelect, timezone: true },
      }),
      this.db.userMediaEntry.findMany({
        where: {
          userId: { in: userIds.filter((id) => id !== viewerId) },
          mediaId: { in: mediaIds },
        },
        select: { userId: true, mediaId: true, visibility: true },
      }),
      this.db.media.findMany({
        where: { id: { in: mediaIds } },
        include: mediaInclude(language),
      }),
      this.catalog.genreLookup(language),
    ]);
    const visiblePeople = await visibleTo(
      this.db,
      viewerId,
      people.map((person) => ({
        ...person,
        visibility: restrictVisibility(person.visibility, privacyOf(person.privacy).activity),
      })),
    );
    const friends = new Set(
      (
        await visibleTo(
          this.db,
          viewerId,
          people.map((person) => ({ ...person, visibility: 'FOLLOWERS' as const })),
        )
      ).map((person) => person.id),
    );
    const allowed = new Set(visiblePeople.map((person) => person.id));
    const hidden = new Set(
      entryRows
        .filter(
          (row) =>
            row.visibility === 'PRIVATE' ||
            (row.visibility === 'FOLLOWERS' && !friends.has(row.userId)),
        )
        .map((row) => row.userId + ':' + row.mediaId),
    );
    const listed = new Set(entryRows.map((row) => row.userId + ':' + row.mediaId));
    for (const row of [...events, ...statuses]) {
      if (row.userId !== viewerId && !listed.has(row.userId + ':' + row.mediaId))
        hidden.add(row.userId + ':' + row.mediaId);
    }
    const byUser = new Map(people.map((person) => [person.id, person]));
    const cards = new Map(media.map((item) => [item.id, mediaCard(item, names)]));
    const times = new Map(events.map((event) => [event.id, event.watchedAt.getTime()]));
    const all: (Omit<ActivityItem, 'reactions'> & { oldest: number; ids: string[] })[] = [];
    for (const userId of userIds) {
      const person = byUser.get(userId);
      if (!person || !allowed.has(userId)) continue;
      const own = events.filter(
        (event) => event.userId === userId && !hidden.has(userId + ':' + event.mediaId),
      );
      for (const group of groupEvents(own, person.timezone)) {
        const mediaId = own.find((event) => event.id === group.id)!.mediaId;
        all.push({
          id: group.id,
          kind: 'WATCH',
          at: group.watchedAt,
          user: toRef(person),
          media: cards.get(mediaId)!,
          watch: { episode: group.episode, range: group.range, backfill: group.backfill },
          status: null,
          oldest: Math.min(...group.ids.map((id) => times.get(id) ?? Date.now())),
          ids: group.ids,
        });
      }
    }
    for (const row of statuses) {
      const person = byUser.get(row.userId);
      if (!person || !allowed.has(row.userId) || hidden.has(row.userId + ':' + row.mediaId))
        continue;
      all.push({
        id: row.id,
        kind: 'STATUS',
        at: row.createdAt.toISOString(),
        user: toRef(person),
        media: cards.get(row.mediaId)!,
        watch: null,
        status: row.status,
        oldest: row.createdAt.getTime(),
        ids: [row.id],
      });
    }
    // When a source hit its fetch limit, older items of the other source wait for the next page.
    let floor = 0;
    if (events.length === EVENT_LIMIT) floor = Math.max(floor, events.at(-1)!.watchedAt.getTime());
    if (statuses.length === STATUS_LIMIT)
      floor = Math.max(floor, statuses.at(-1)!.createdAt.getTime());
    const merged = all
      .filter((item) => item.media && new Date(item.at).getTime() >= floor)
      .sort((a, b) => b.at.localeCompare(a.at));
    const page = merged.slice(0, PAGE);
    const more = merged.length > PAGE || floor > 0;
    const reactions = await this.reactionsFor(page, viewerId);
    return {
      items: page.map(({ oldest: _oldest, ids: _ids, ...item }) => ({
        ...item,
        reactions: reactions.get(item.id) ?? [],
      })),
      next: more && page.length ? new Date(page.at(-1)!.oldest).toISOString() : null,
    };
  }
  /** People the viewer follows (and the viewer), restricted to profiles they may see. */
  async followingIds(viewerId: string) {
    const rows = await this.db.follow.findMany({
      where: { followerId: viewerId },
      select: { following: { select: { id: true, visibility: true } } },
    });
    const visible = await visibleTo(
      this.db,
      viewerId,
      rows.map((row) => row.following),
    );
    return [viewerId, ...visible.map((user) => user.id)];
  }
  async blockedIds(viewerId: string | null) {
    if (!viewerId) return [];
    const rows = await this.db.block.findMany({
      where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
      select: { blockerId: true, blockedId: true },
    });
    return rows.map((row) => (row.blockerId === viewerId ? row.blockedId : row.blockerId));
  }
}
@ApiTags('Activity')
@Controller('activity')
class ActivityController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ActivityService) private readonly activity: ActivityService,
  ) {}
  @Get()
  @ApiQuery({ name: 'scope', required: false, enum: ['following', 'global', 'mine'] })
  @ApiQuery({ name: 'before', required: false })
  async feed(@Req() req: Request, @Query() query: unknown) {
    const parsed = feedInput.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültiger Filter.');
    const session = await this.auth.session(req);
    const viewerId = session?.userId ?? null;
    const before = parsed.data.before ? new Date(parsed.data.before) : undefined;
    const language = requestLanguage(req);
    if (parsed.data.scope === 'global')
      return this.activity.feed(
        viewerId,
        { publicUsers: true, excludeIds: await this.activity.blockedIds(viewerId) },
        before,
        language,
      );
    if (!viewerId) throw new UnauthorizedException('Bitte melde dich an.');
    const userIds =
      parsed.data.scope === 'mine' ? [viewerId] : await this.activity.followingIds(viewerId);
    return this.activity.feed(viewerId, { userIds }, before, language);
  }
  /** Adds or removes an emoji reaction on someone else's activity item. */
  @Put('reactions')
  @HttpCode(204)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['kind', 'id', 'reaction', 'on'],
      properties: {
        kind: { type: 'string', enum: ['WATCH', 'STATUS'] },
        id: { type: 'string', format: 'uuid' },
        reaction: { type: 'string', enum: [...activityReactions] },
        on: { type: 'boolean' },
      },
    },
  })
  async react(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    await this.activity.react(session.userId, body);
  }
}
@Module({
  imports: [AuthModule, CatalogModule, NotificationsModule],
  controllers: [ActivityController],
  providers: [ActivityService],
  exports: [ActivityService],
})
export class ActivityModule {}
