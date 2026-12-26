import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Module,
  Post,
  Put,
  Query,
  Req,
  Res,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiProduces, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { mailRetention } from '@taleshelf/config';
import { z } from 'zod';
import {
  appOnlyNotificationTypes,
  defaultNotificationSettings,
  digestHourInput,
  episodeCode,
  isLocale,
  notificationChannelSettings,
  notificationTypes,
  notificationReadInput,
  notificationSettings,
  type NotificationCount,
  type NotificationItem,
  type NotificationPage,
  type NotificationPreferences,
  type NotificationSettings,
  type NotificationType,
} from '@taleshelf/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import {
  communityReadScope,
  isStaff,
  liveCommunityContent,
  type CommunityViewer,
} from '../community/channel-access.js';
import { SpoilersModule, SpoilerService } from '../spoilers/spoilers.module.js';
import {
  CACHE,
  DB,
  ENV,
  LOG,
  type Environment,
  type Logger,
  type PrismaClient,
} from '../platform.js';
import { friendshipKey, refSelect, toRef } from '../users/access.js';
import { requestLanguage } from '../i18n.js';
import { textFor, threadTitle, wordingSelect } from '../public-lists/wording.js';
import { LiveNotices } from './live.js';
import { maskEmail, renderMail, type GuestMailKind, type MailJob, type MailType } from './mail.js';

export const MAIL_QUEUE = 'notification-mail';
const PAGE = 30;
/** One notice per person, type and recipient a day, so follow/unfollow loops cannot flood anyone. */
const COOLDOWN_SECONDS = 24 * 3600;
/** Read notifications are kept for 90 days. */
const RETENTION_MS = 90 * 24 * 3600 * 1000;

/** Stored choices per type; types added later start with their defaults instead of resetting all. */
export function settingsOf(value: unknown): NotificationSettings {
  const stored = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return Object.fromEntries(
    notificationTypes.map((type) => {
      const parsed = notificationChannelSettings.safeParse(stored[type]);
      return [type, parsed.success ? parsed.data : defaultNotificationSettings[type]];
    }),
  ) as NotificationSettings;
}
/** A reply notice points at its thread; each reply is its own notice. */
export type NoticeTarget = { postId: string; commentId?: string };

function readableNotices(session: NonNullable<CommunityViewer>) {
  return {
    userId: session.userId,
    AND: [
      {
        OR: [
          { postId: null },
          {
            post: {
              ...liveCommunityContent,
              community: communityReadScope(session.userId, isStaff(session)),
            },
          },
        ],
      },
      { OR: [{ commentId: null }, { comment: liveCommunityContent }] },
    ],
  };
}

@Injectable()
export class NotificationsService implements OnModuleDestroy {
  private readonly queue: Queue<MailJob> | null;
  private readonly connection: Redis | null;
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Environment,
    @Inject(LOG) private readonly log: Logger,
    @Inject(SpoilerService) private readonly spoilers: SpoilerService,
  ) {
    this.connection = env.SMTP_HOST
      ? new Redis(env.REDIS_URL, { maxRetriesPerRequest: null, connectTimeout: 5000 })
      : null;
    this.queue = this.connection
      ? new Queue<MailJob>(MAIL_QUEUE, { connection: this.connection })
      : null;
  }
  async onModuleDestroy() {
    await this.queue?.close();
    await this.connection?.quit().catch(() => undefined);
  }
  get mailAvailable() {
    return this.queue !== null;
  }
  /** Personal invitation to someone without an account; the worker checks it is still open. */
  async queueInviteMail(job: MailJob & { inviteeId: string }) {
    if (!this.queue) throw new Error('Mail delivery is not configured');
    await this.queue.add('PARTY_INVITE', job, {
      attempts: 5,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: true,
      removeOnFail: mailRetention,
    });
  }

  /** Code mail of a verification request; the worker checks it still applies at delivery. */
  async queueVerificationMail(job: MailJob & { verificationId: string }) {
    if (!this.queue) throw new Error('Mail delivery is not configured');
    await this.queue.add('VERIFICATION_CODE', job, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 10_000 },
      removeOnComplete: true,
      removeOnFail: mailRetention,
    });
  }

  /**
   * A mail a link guest asked for. Reminders wait until an hour before the night under a job id
   * per start time, so a new time adds a new one and `replace` refreshes the queued one.
   */
  async queueGuestMail(
    job: MailJob & {
      inviteeId: string;
      guestMail: { kind: GuestMailKind; startsAt: string | null };
    },
    schedule?: { delay: number; jobId: string; replace?: boolean },
  ) {
    if (!this.queue) throw new Error('Mail delivery is not configured');
    if (schedule?.replace) await this.queue.remove(schedule.jobId).catch(() => 0);
    await this.queue.add('PARTY_GUEST', job, {
      attempts: 5,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: true,
      removeOnFail: mailRetention,
      ...(schedule ? { delay: schedule.delay, jobId: schedule.jobId } : {}),
    });
  }

  /**
   * Tells `userId` about something `actorId` did, in the app and/or by e-mail as the recipient
   * chose. Never throws: a failed notice must not undo the social action that caused it.
   */
  /**
   * In-app notices that bundle while unread: reactions per activity item, join requests per
   * community. A newer event refreshes the existing notice instead of adding another one.
   */
  async bundledNotice(
    userId: string,
    actorId: string,
    type: 'ACTIVITY_REACTION' | 'COMMUNITY_REQUEST' | 'COMMUNITY_ACCEPTED',
    data: {
      activityId?: string;
      mediaId?: string;
      communityId?: string;
      reactionCount?: number;
    },
  ) {
    if (userId === actorId) return;
    const recipient = await this.db.user.findUnique({
      where: { id: userId },
      select: { notificationSettings: true },
    });
    if (!recipient || !settingsOf(recipient.notificationSettings)[type].app) return;
    const key =
      type === 'ACTIVITY_REACTION'
        ? { activityId: data.activityId ?? null }
        : { communityId: data.communityId ?? null };
    const open =
      type === 'COMMUNITY_ACCEPTED'
        ? null
        : await this.db.notification.findFirst({
            where: { userId, type, readAt: null, ...key },
            select: { id: true },
          });
    const fields = {
      actorId,
      mediaId: data.mediaId ?? null,
      activityId: data.activityId ?? null,
      communityId: data.communityId ?? null,
      reactionCount: data.reactionCount ?? null,
    };
    if (open)
      await this.db.notification.update({
        where: { id: open.id },
        data: { ...fields, createdAt: new Date() },
      });
    else await this.db.notification.create({ data: { userId, type, ...fields } });
  }
  /**
   * Tells someone they were banned from a community or that a ban was lifted early. A system
   * notice without actor: who moderated stays out of it, as on the community page. A newer ban
   * event replaces an unread one for the same community.
   */
  async banNotice(
    userId: string,
    communityId: string,
    event: 'BANNED' | 'LIFTED',
    until: Date | null,
    reason: string,
  ) {
    try {
      const recipient = await this.db.user.findUnique({
        where: { id: userId },
        select: { notificationSettings: true },
      });
      if (!recipient || !settingsOf(recipient.notificationSettings).COMMUNITY_BAN.app) return;
      await this.db.$transaction([
        this.db.notification.deleteMany({
          where: { userId, type: 'COMMUNITY_BAN', communityId, readAt: null },
        }),
        this.db.notification.create({
          data: {
            userId,
            type: 'COMMUNITY_BAN',
            communityId,
            banEvent: event,
            banUntil: event === 'BANNED' ? until : null,
            message: event === 'BANNED' && reason ? reason.slice(0, 300) : null,
          },
        }),
      ]);
    } catch (error) {
      this.log.warn(
        { type: 'COMMUNITY_BAN', errorType: (error as Error).name },
        'Notification not delivered',
      );
    }
  }
  /**
   * Watch circles: an invitation (to the invitee) or an accepted one (to whoever invited).
   * A newer one replaces an unread notice of the same circle and event.
   */
  async circleNotice(
    userId: string,
    actorId: string,
    circleId: string,
    event: 'INVITE' | 'JOINED' | 'PROGRESS',
    mediaId?: string,
  ) {
    if (userId === actorId) return;
    try {
      const recipient = await this.db.user.findUnique({
        where: { id: userId },
        select: { notificationSettings: true },
      });
      if (!recipient || !settingsOf(recipient.notificationSettings).WATCH_CIRCLE.app) return;
      await this.db.$transaction([
        // A new invitation replaces an unread one; joins only replace the same person's.
        this.db.notification.deleteMany({
          where: {
            userId,
            type: 'WATCH_CIRCLE',
            circleId,
            circleEvent: event,
            readAt: null,
            ...(event === 'JOINED' ? { actorId } : {}),
            // Progress replaces an unread note on the same series, whoever moved it on.
            ...(event === 'PROGRESS' ? { mediaId } : {}),
          },
        }),
        this.db.notification.create({
          data: {
            userId,
            actorId,
            type: 'WATCH_CIRCLE',
            circleId,
            circleEvent: event,
            ...(event === 'PROGRESS' && mediaId ? { mediaId } : {}),
          },
        }),
      ]);
    } catch (error) {
      this.log.warn(
        { type: 'WATCH_CIRCLE', errorType: (error as Error).name },
        'Notification not delivered',
      );
    }
  }
  /**
   * Shared lists: an invitation (to the invitee) or an accepted one (to the owner). A newer one
   * replaces an unread notice of the same list and event (joins: of the same person).
   */
  async listNotice(userId: string, actorId: string, listId: string, event: 'INVITE' | 'JOINED') {
    if (userId === actorId) return;
    try {
      const recipient = await this.db.user.findUnique({
        where: { id: userId },
        select: { notificationSettings: true },
      });
      if (!recipient || !settingsOf(recipient.notificationSettings).SHARED_LIST.app) return;
      await this.db.$transaction([
        this.db.notification.deleteMany({
          where: {
            userId,
            type: 'SHARED_LIST',
            listId,
            listEvent: event,
            readAt: null,
            ...(event === 'JOINED' ? { actorId } : {}),
          },
        }),
        this.db.notification.create({
          data: { userId, actorId, type: 'SHARED_LIST', listId, listEvent: event },
        }),
      ]);
    } catch (error) {
      this.log.warn(
        { type: 'SHARED_LIST', errorType: (error as Error).name },
        'Notification not delivered',
      );
    }
  }
  /** Decision on the recipient's verification request, or a revoked verification. */
  async verificationNotice(
    userId: string,
    event: 'APPROVED' | 'REJECTED' | 'REVOKED' | 'UNLOCKED',
  ) {
    try {
      const recipient = await this.db.user.findUnique({
        where: { id: userId },
        select: { notificationSettings: true },
      });
      if (!recipient || !settingsOf(recipient.notificationSettings).VERIFICATION.app) return;
      // Decisions stay anonymous towards the requester, like community moderation.
      await this.db.notification.create({
        data: { userId, actorId: null, type: 'VERIFICATION', verificationEvent: event },
      });
    } catch (error) {
      this.log.warn(
        { type: 'VERIFICATION', errorType: (error as Error).name },
        'Notification not delivered',
      );
    }
  }
  /** Someone left a shared list or was taken off it: notices about that list go. */
  async dropListNotices(userId: string, listId: string) {
    await this.db.notification.deleteMany({ where: { userId, type: 'SHARED_LIST', listId } });
  }
  /**
   * A friend noted the recipient as watching along on one of their viewings. One notice per
   * viewing: noting someone again does not repeat it.
   */
  async watchTagNotice(userId: string, actorId: string, watchEventId: string, mediaId: string) {
    if (userId === actorId) return;
    try {
      const recipient = await this.db.user.findUnique({
        where: { id: userId },
        select: { notificationSettings: true },
      });
      if (!recipient || !settingsOf(recipient.notificationSettings).WATCH_TAG.app) return;
      const existing = await this.db.notification.findFirst({
        where: { userId, type: 'WATCH_TAG', watchEventId },
        select: { id: true },
      });
      if (existing) return;
      await this.db.notification.create({
        data: { userId, actorId, type: 'WATCH_TAG', watchEventId, mediaId },
      });
    } catch (error) {
      this.log.warn(
        { type: 'WATCH_TAG', errorType: (error as Error).name },
        'Notification not delivered',
      );
    }
  }
  /** A friend took the recipient off a viewing: an unread notice about it goes. */
  async dropWatchTag(userId: string, watchEventId: string) {
    await this.db.notification.deleteMany({
      where: { userId, type: 'WATCH_TAG', watchEventId, readAt: null },
    });
  }
  /** Removes an unread reaction notice once nobody reacts to that item any more. */
  async dropReactionNotice(userId: string, activityId: string) {
    await this.db.notification.deleteMany({
      where: { userId, type: 'ACTIVITY_REACTION', activityId, readAt: null },
    });
  }
  async notify(userId: string, actorId: string, type: MailType, target?: NoticeTarget) {
    if (userId === actorId) return;
    try {
      // Replies are distinct content and come with their own rate limit; social events repeat.
      const fresh = target
        ? 'OK'
        : await this.redis.set(
            ['notice', type, userId, actorId].join(':'),
            '1',
            'EX',
            COOLDOWN_SECONDS,
            'NX',
          );
      if (fresh !== 'OK') return;
      const [recipient, actor] = await Promise.all([
        this.db.user.findUnique({
          where: { id: userId },
          select: { notificationSettings: true, email: true, locale: true },
        }),
        this.db.user.findUnique({
          where: { id: actorId },
          select: { displayName: true, username: true },
        }),
      ]);
      if (!recipient || !actor) return;
      const channels = settingsOf(recipient.notificationSettings)[type];
      const thread = target
        ? await this.db.communityPost.findFirst({
            where: {
              id: target.postId,
              ...liveCommunityContent,
              community: communityReadScope(userId),
              ...(target.commentId
                ? { comments: { some: { id: target.commentId, ...liveCommunityContent } } }
                : {}),
            },
            select: { title: true, community: { select: { slug: true } } },
          })
        : null;
      if (target && !thread) return;
      if (channels.app)
        await this.db.notification.create({
          data: {
            userId,
            actorId,
            type,
            postId: target?.postId ?? null,
            commentId: target?.commentId ?? null,
          },
        });
      if (channels.email && recipient.email && this.queue) {
        const withheld = thread && target ? await this.withheld(userId, [target.postId]) : null;
        await this.queue.add(
          type,
          {
            ...renderMail({
              to: recipient.email,
              locale: isLocale(recipient.locale) ? recipient.locale : 'de',
              type,
              actor,
              origin: this.env.APP_ORIGIN,
              thread:
                thread && target
                  ? {
                      postId: target.postId,
                      commentId: target.commentId ?? null,
                      title: thread.title,
                      community: thread.community.slug,
                      withheld: withheld?.get(target.postId),
                    }
                  : undefined,
            }),
            recipientId: userId,
            ...(target ? { postId: target.postId, commentId: target.commentId } : {}),
          },
          {
            attempts: 5,
            backoff: { type: 'exponential', delay: 30_000 },
            // The job carries an address: keep nothing around longer than needed.
            removeOnComplete: true,
            removeOnFail: mailRetention,
          },
        );
      }
    } catch (error) {
      this.log.warn({ type, errorType: (error as Error).name }, 'Notification not delivered');
    }
  }
  /**
   * Threads whose episode requirements the recipient has not met, with the first unmet episode
   * code: their titles are left out of notices and e-mails (same rule as the community feed).
   */
  async withheld(userId: string, postIds: string[]) {
    const out = new Map<string, string>();
    if (!postIds.length) return out;
    const refs = await this.db.communityReference.findMany({
      where: {
        postId: { in: postIds },
        spoilerSeason: { not: null },
        spoilerEpisode: { not: null },
        media: { type: 'TV' },
        post: { OR: [{ authorId: null }, { authorId: { not: userId } }] },
      },
      select: {
        postId: true,
        spoilerSeason: true,
        spoilerEpisode: true,
        media: { select: { id: true, title: true, posterPath: true } },
      },
    });
    const gates = await this.spoilers.evaluate(
      userId,
      refs.map((ref) => ({
        media: ref.media!,
        until: { season: ref.spoilerSeason!, episode: ref.spoilerEpisode! },
      })),
    );
    refs.forEach((ref, index) => {
      const gate = gates[index];
      if (gate && ref.postId && !out.has(ref.postId)) out.set(ref.postId, episodeCode(gate.until));
    });
    return out;
  }
  /** Marks the recipient's notices of one kind from one person as read (e.g. once answered). */
  async settle(userId: string, actorId: string, type: NotificationType) {
    await this.db.notification.updateMany({
      where: { userId, actorId, type, readAt: null },
      data: { readAt: new Date() },
    });
  }
  /** Removes everything two people sent each other (blocking). */
  async forget(a: string, b: string) {
    await this.db.notification.deleteMany({
      where: {
        OR: [
          { userId: a, actorId: b },
          { userId: b, actorId: a },
        ],
      },
    });
  }
}

const listQuery = z.object({ before: z.iso.datetime().optional() }).strict();

@ApiTags('Notifications')
@ApiCookieAuth()
@Controller('me/notifications')
class NotificationsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(LiveNotices) private readonly live: LiveNotices,
  ) {}

  @Get()
  @ApiQuery({ name: 'before', required: false, description: 'nextCursor of the previous page' })
  async list(@Req() req: Request, @Query() query: unknown): Promise<NotificationPage> {
    const session = await this.auth.require(req);
    const parsed = listQuery.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Seite.');
    const userId = session.userId;
    const language = requestLanguage(req);
    if (!parsed.data.before)
      await this.db.notification.deleteMany({
        where: {
          userId,
          readAt: { not: null },
          createdAt: { lt: new Date(Date.now() - RETENTION_MS) },
        },
      });
    const rows = await this.db.notification.findMany({
      where: {
        ...readableNotices(session),
        ...(parsed.data.before ? { createdAt: { lt: new Date(parsed.data.before) } } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE + 1,
      include: {
        actor: { select: refSelect },
        post: {
          select: {
            title: true,
            community: { select: { slug: true } },
            publicList: { select: wordingSelect },
          },
        },
        media: { select: { id: true, title: true, posterPath: true, type: true } },
        community: { select: { slug: true, name: true } },
        sharedUser: { select: { username: true, displayName: true } },
        circle: { select: { id: true, name: true } },
        list: { select: { id: true, name: true } },
        route: { select: { id: true, ...wordingSelect } },
        listProposal: { select: { id: true, listId: true, promotion: true, ...wordingSelect } },
        watchEvent: {
          select: {
            id: true,
            watchedAt: true,
            datePrecision: true,
            backfill: true,
            episodeId: true,
            withFriends: true,
          },
        },
        party: {
          select: {
            id: true,
            startsAt: true,
            season: true,
            guests: { select: { userId: true, proposedAt: true } },
            invitees: { select: { name: true, proposedAt: true } },
          },
        },
        bookContribution: {
          select: {
            id: true,
            workId: true,
            work: { select: { title: true } },
            bookAuthor: { select: { name: true } },
            media: { select: { title: true } },
          },
        },
      },
    });
    const page = rows.slice(0, PAGE);
    const withheld = await this.notifications.withheld(userId, [
      ...new Set(page.flatMap((row) => (row.postId ? [row.postId] : []))),
    ]);
    const requestRows = page.filter((row) => row.type === 'FRIEND_REQUEST');
    const friendships = requestRows.length
      ? await this.db.friendship.findMany({
          where: {
            pairKey: {
              in: requestRows.flatMap((row) =>
                row.actorId ? [friendshipKey(userId, row.actorId)] : [],
              ),
            },
          },
        })
      : [];
    const byPair = new Map(friendships.map((row) => [row.pairKey, row]));
    // Viewings taken over already: "Auch eintragen" turns into "In deinem Tagebuch".
    const tagRows = page.filter((row) => row.type === 'WATCH_TAG' && row.watchEventId);
    const joined = new Set(
      tagRows.length
        ? (
            await this.db.watchEvent.findMany({
              where: {
                userId,
                joinedFromId: { in: tagRows.map((row) => row.watchEventId!) },
              },
              select: { joinedFromId: true },
            })
          ).map((row) => row.joinedFromId)
        : [],
    );
    return {
      items: page.map((row): NotificationItem => {
        let request: NotificationItem['request'] = null;
        if (row.type === 'FRIEND_REQUEST' && row.actorId) {
          const friendship = byPair.get(friendshipKey(userId, row.actorId));
          request = friendship?.acceptedAt
            ? 'ACCEPTED'
            : friendship && friendship.requesterId === row.actorId && !friendship.declinedAt
              ? 'PENDING'
              : 'CLOSED';
        }
        return {
          id: row.id,
          type: row.type,
          actor: row.actor ? toRef(row.actor) : null,
          createdAt: row.createdAt.toISOString(),
          read: row.readAt !== null,
          request,
          proposal:
            row.type === 'BOOK_PROPOSAL' && row.bookContribution
              ? {
                  id: row.bookContribution.id,
                  bookId: row.bookContribution.workId,
                  title:
                    row.bookContribution.work?.title ??
                    row.bookContribution.media?.title ??
                    row.bookContribution.bookAuthor?.name ??
                    '',
                  event: (row.proposalEvent ?? 'PUBLISHED') as 'PUBLISHED',
                }
              : null,
          route:
            row.type === 'ROUTE_PROPOSAL' && row.route
              ? {
                  id: row.route.id,
                  title: textFor(row.route, language).title,
                  event: (row.proposalEvent ?? 'PUBLISHED') as 'PUBLISHED',
                }
              : null,
          publishedList:
            row.type === 'LIST_PROPOSAL' && row.listProposal
              ? {
                  proposalId: row.listProposal.id,
                  listId: row.listProposal.listId,
                  title: textFor(row.listProposal, language).title,
                  event:
                    row.listProposal.promotion && row.proposalEvent === 'PUBLISHED'
                      ? 'PROMOTED'
                      : ((row.proposalEvent ?? 'PUBLISHED') as 'PUBLISHED'),
                }
              : null,
          target:
            row.postId && row.post
              ? {
                  postId: row.postId,
                  title: withheld.has(row.postId) ? '' : threadTitle(row.post, language),
                  community: row.post.community.slug,
                  commentId: row.commentId,
                  withheld: withheld.has(row.postId),
                }
              : null,
          media: row.media
            ? {
                id: row.media.id,
                title: row.media.title,
                posterPath: row.media.posterPath,
                type: row.media.type,
              }
            : null,
          provider:
            row.providerId !== null && row.providerName
              ? { id: row.providerId, name: row.providerName, logoPath: row.providerLogo }
              : null,
          season: row.seasonNumber,
          digest:
            row.type === 'DAILY_EPISODES' && row.episodeCount !== null
              ? { episodes: row.episodeCount, series: row.seriesCount ?? 1 }
              : null,
          reactions: row.type === 'ACTIVITY_REACTION' ? (row.reactionCount ?? 1) : null,
          community:
            row.type !== 'SHARED' && row.community
              ? { slug: row.community.slug, name: row.community.name }
              : null,
          watch:
            row.type === 'WATCH_TAG' && row.watchEvent
              ? {
                  id: row.watchEvent.id,
                  watchedAt: row.watchEvent.watchedAt.toISOString(),
                  datePrecision: row.watchEvent.datePrecision as 'DAY',
                  backfill: row.watchEvent.backfill,
                  // Still noted on it, and a film viewing (episodes follow their own progress).
                  joinable:
                    !row.watchEvent.episodeId && row.watchEvent.withFriends.includes(userId),
                  joined: joined.has(row.watchEvent.id),
                }
              : null,
          circle:
            row.type === 'WATCH_CIRCLE' && row.circle
              ? {
                  id: row.circle.id,
                  name: row.circle.name,
                  event:
                    row.circleEvent === 'JOINED' || row.circleEvent === 'PROGRESS'
                      ? row.circleEvent
                      : ('INVITE' as const),
                }
              : null,
          list:
            row.type === 'SHARED_LIST' && row.list
              ? {
                  id: row.list.id,
                  name: row.list.name,
                  event: row.listEvent === 'JOINED' ? ('JOINED' as const) : ('INVITE' as const),
                }
              : null,
          verification:
            row.type === 'VERIFICATION'
              ? {
                  event:
                    row.verificationEvent === 'REJECTED' || row.verificationEvent === 'REVOKED'
                      ? row.verificationEvent
                      : ('APPROVED' as const),
                }
              : null,
          ban:
            row.type === 'COMMUNITY_BAN'
              ? {
                  event: row.banEvent === 'LIFTED' ? 'LIFTED' : 'BANNED',
                  until: row.banUntil?.toISOString() ?? null,
                  reason: row.message ?? '',
                }
              : null,
          party:
            row.type === 'WATCH_PARTY' && row.party
              ? {
                  id: row.party.id,
                  event: (row.partyEvent ?? 'INVITE') as 'INVITE',
                  response: (row.partyResponse ?? null) as 'YES' | null,
                  season: row.party.season,
                  startsAt: row.party.startsAt?.toISOString() ?? null,
                  // A suggestion shows the guest's current date (it may have changed since).
                  proposedAt:
                    row.partyEvent !== 'PROPOSAL'
                      ? null
                      : row.actorId
                        ? (row.party.guests
                            .find((guest) => guest.userId === row.actorId)
                            ?.proposedAt?.toISOString() ?? null)
                        : (row.party.invitees
                            .find((invitee) => invitee.name === row.message)
                            ?.proposedAt?.toISOString() ?? null),
                  guestName: row.actorId ? null : (row.message ?? null),
                }
              : null,
          shared:
            row.type !== 'SHARED'
              ? null
              : row.media
                ? {
                    kind: 'media',
                    title: row.media.title,
                    href: '/media/' + row.media.id,
                    message: row.message ?? '',
                  }
                : row.community
                  ? {
                      kind: 'community',
                      title: row.community.name,
                      href: '/community/c/' + row.community.slug,
                      message: row.message ?? '',
                    }
                  : row.sharedUser
                    ? {
                        kind: 'user',
                        title: row.sharedUser.displayName,
                        href: '/u/' + row.sharedUser.username,
                        message: row.message ?? '',
                      }
                    : null,
        };
      }),
      nextCursor: rows.length > PAGE ? page.at(-1)!.createdAt.toISOString() : null,
    };
  }

  @Get('count') async count(@Req() req: Request): Promise<NotificationCount> {
    const session = await this.auth.require(req);
    const [unread, requests] = await Promise.all([
      this.db.notification.count({ where: { ...readableNotices(session), readAt: null } }),
      this.db.friendship.count({
        where: { recipientId: session.userId, acceptedAt: null, declinedAt: null },
      }),
    ]);
    return { unread, requests };
  }

  /**
   * Server-sent events for an open tab: `notice` with `new` or `change` whenever the own
   * notifications or friend requests changed. Without free capacity the answer is 204, which
   * ends the browser's attempts; the tab then relies on its regular refresh.
   */
  @Get('stream')
  @ApiProduces('text/event-stream')
  async stream(@Req() req: Request, @Res() res: Response) {
    const { userId } = await this.auth.require(req);
    if (!this.live.open(userId, res)) res.status(204).end();
  }

  /** Marks the given notifications, or all of them, as read. */
  @Post('read')
  @HttpCode(204)
  @ApiBody({
    schema: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string', format: 'uuid' } } },
    },
  })
  async read(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = notificationReadInput.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException('Ungültige Auswahl.');
    await this.db.notification.updateMany({
      where: {
        userId: session.userId,
        readAt: null,
        ...(parsed.data.ids ? { id: { in: parsed.data.ids } } : {}),
      },
      data: { readAt: new Date() },
    });
  }

  /**
   * Deletes the given own notifications, or all of them. Friend requests themselves stay open
   * (they live in the friendship, not in the notification).
   */
  @Post('delete')
  @HttpCode(204)
  @ApiBody({
    schema: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string', format: 'uuid' } } },
    },
  })
  async remove(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = notificationReadInput.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException('Ungültige Auswahl.');
    await this.db.notification.deleteMany({
      where: {
        userId: session.userId,
        ...(parsed.data.ids ? { id: { in: parsed.data.ids } } : {}),
      },
    });
  }

  private async preferences(userId: string): Promise<NotificationPreferences> {
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { notificationSettings: true, email: true, digestHour: true },
    });
    return {
      settings: settingsOf(user.notificationSettings),
      email: maskEmail(user.email),
      mailAvailable: this.notifications.mailAvailable,
      digestHour: user.digestHour,
    };
  }
  @Get('settings') async settings(@Req() req: Request) {
    const session = await this.auth.require(req);
    return this.preferences(session.userId);
  }
  @Put('settings')
  @ApiBody({
    schema: {
      type: 'object',
      description: 'Per type: { app: boolean, email: boolean }',
      required: ['FRIEND_REQUEST', 'FRIEND_ACCEPTED', 'FOLLOW'],
    },
  })
  async saveSettings(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = notificationSettings.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Benachrichtigungseinstellungen.');
    // System notices are delivered in the app only.
    for (const type of appOnlyNotificationTypes) parsed.data[type].email = false;
    await this.db.user.update({
      where: { id: session.userId },
      data: {
        notificationSettings: parsed.data,
        audit: { create: { action: 'notifications.settings' } },
      },
    });
    return this.preferences(session.userId);
  }
  /** Local hour of the daily episode reminder (the reminder itself is switched in settings). */
  @Put('settings/digest')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['hour'],
      properties: { hour: { type: 'integer', minimum: 0, maximum: 23 } },
    },
  })
  async saveDigest(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = digestHourInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Uhrzeit.');
    await this.db.user.update({
      where: { id: session.userId },
      data: { digestHour: parsed.data.hour },
    });
    return this.preferences(session.userId);
  }
}

@Module({
  imports: [AuthModule, SpoilersModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, LiveNotices],
  exports: [NotificationsService],
})
export class NotificationsModule {}
