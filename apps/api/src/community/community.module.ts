import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  PayloadTooLargeException,
  Post,
  Put,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import {
  type SpoilerGate,
  channelBanInput,
  channelDeleteInput,
  channelIcon,
  channelInput,
  channelJoinInput,
  channelRequestDecision,
  channelRequestInput,
  channelSizes,
  channelUpdateInput,
  communityAccessModes,
  communityKinds,
  communityLanguages,
  libraryTag,
  communitySlug,
  forumCommentInput,
  forumCommentSorts,
  forumCommentUpdateInput,
  forumModerationInput,
  forumPollVoteInput,
  forumReportInput,
  forumReportResolution,
  forumRoleInput,
  forumSorts,
  forumVoteInput,
  forumWindows,
  postInput,
  postUpdateInput,
  type CommunityAccess,
  type CommunityKind,
  type ForumChannel,
  type ForumChannelDetail,
  type ForumChannelFacets,
  type ForumJoinRequest,
  type ForumMemberPage,
  type ForumModLogPage,
  type CommunityModAction,
  type ForumBan,
  type ForumComment,
  type ForumPoll,
  type ForumCommentPage,
  type ForumPost,
  type ForumPostDetail,
  type ForumPostPage,
  type ForumReference,
  type ForumReferenceInput,
  type ForumReport,
  type ForumRole,
  type ForumState,
  communityAccentOf,
} from '@filmary/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService, type AuthSession } from '../auth/auth.service.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import {
  NotificationsModule,
  NotificationsService,
} from '../notifications/notifications.module.js';
import { CACHE, DB, type PrismaClient } from '../platform.js';
import { withdrawPosts } from './withdraw.js';
import { imageInfo } from '../profile/image.js';
import { refSelect, toRef, type RefRecord } from '../users/access.js';
import {
  excerpt,
  hotScore,
  keepForContext,
  mentionsIn,
  threadOrder,
  windowStart,
} from './ranking.js';
import { assertCanPublish } from '../users/sanctions.js';
import { SpoilersModule, SpoilerService } from '../spoilers/spoilers.module.js';

const PAGE = 20;
/** Community pictures: square, at most 1 MB, 64–2048 px (cropped to 512 px in the browser). */
const CHANNEL_IMAGE = { bytes: 1024 * 1024, min: 64, max: 2048 } as const;
const HOT_POOL = 500;
const COMMENTS_MAX = 1500;
/** Depth is unlimited for people; this only stops runaway automation. */
const DEPTH_MAX = 500;
const PINNED_MAX = 3;
const OWNED_MAX = 10;
const RESERVED = new Set([
  'all',
  'popular',
  'new',
  'home',
  'mod',
  'mods',
  'moderation',
  'admin',
  'filmary',
  'filmary',
  'submit',
  'create',
  'search',
  'settings',
  'community',
  'help',
  'support',
]);
const uuid = z.uuid();
/** A declined join request blocks a new one for a week. */
const REQUEST_COOLDOWN_MS = 7 * 86_400_000;
const MEMBER_PAGE = 50;
const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  length: number,
) => Promise<Buffer>;
/** Join passwords are stored as salted scrypt hashes only. */
async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 32);
  return 'scrypt$' + salt.toString('base64url') + '$' + key.toString('base64url');
}
async function passwordMatches(password: string, stored: string | null) {
  const [scheme, salt, key] = (stored ?? '').split('$');
  if (scheme !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64url');
  const actual = await scrypt(password, Buffer.from(salt, 'base64url'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
/**
 * App staff. They moderate official communities (which have no owner) and handle reports
 * everywhere; in communities of other people they are ordinary visitors otherwise.
 */
const isStaff = (session: AuthSession | null) =>
  !!session?.roles.some(
    (role) => role === 'admin' || role === 'moderator' || role === 'community_expert',
  );
const sizeRange = {
  small: { lt: 50 },
  medium: { gte: 50, lt: 500 },
  large: { gte: 500 },
} as const;
const listQuery = z
  .object({
    community: communitySlug.optional(),
    feed: z.enum(['all', 'joined', 'saved']).default('all'),
    sort: z.enum(forumSorts).default('hot'),
    t: z.enum(forumWindows).default('week'),
    page: z.coerce.number().int().min(1).max(100).default(1),
    media: z.uuid().optional(),
    person: z
      .string()
      .regex(/^[1-9][0-9]{0,11}$/)
      .optional(),
    author: z
      .string()
      .regex(/^[a-z][a-z0-9_]{2,23}$/)
      .optional(),
    q: z.string().trim().max(80).optional(),
  })
  .strict();
const channelQuery = z
  .object({
    sort: z.enum(['popular', 'new', 'active', 'joined']).default('popular'),
    q: z.string().trim().max(60).optional(),
    /** Official communities whose translated name matches `q` (names are translated in the app). */
    also: z
      .string()
      .regex(/^[a-z0-9_]{2,24}(,[a-z0-9_]{2,24}){0,5}$/)
      .optional(),
    page: z.coerce.number().int().min(1).max(50).default(1),
    kind: z.enum(communityKinds).optional(),
    tag: libraryTag.optional(),
    media: z.uuid().optional(),
    access: z.enum(['open', 'closed']).optional(),
    language: z.enum(communityLanguages).optional(),
    size: z.enum(channelSizes).optional(),
  })
  .strict();

const mediaSelect = (language: string) =>
  ({
    id: true,
    type: true,
    title: true,
    posterPath: true,
    releaseDate: true,
    translations: { where: { language }, select: { title: true, posterPath: true } },
  }) as const;
type MediaRow = {
  id: string;
  type: 'MOVIE' | 'TV';
  title: string;
  posterPath: string | null;
  releaseDate: Date | null;
  translations: { title: string; posterPath: string | null }[];
};
type ReferenceRow = {
  position: number;
  spoilerSeason: number | null;
  spoilerEpisode: number | null;
  mediaId: string | null;
  personTmdbId: string | null;
  personName: string | null;
  personImage: string | null;
  media: MediaRow | null;
};
function toReference(row: ReferenceRow): ForumReference | null {
  if (row.media)
    return {
      kind: 'media',
      media: {
        id: row.media.id,
        type: row.media.type,
        title: row.media.translations[0]?.title || row.media.title,
        posterPath: row.media.translations[0]?.posterPath ?? row.media.posterPath,
        releaseDate: row.media.releaseDate?.toISOString().slice(0, 10) ?? null,
      },
      until:
        row.spoilerSeason !== null && row.spoilerEpisode !== null
          ? { season: row.spoilerSeason, episode: row.spoilerEpisode }
          : null,
    };
  if (row.personTmdbId && row.personName)
    return {
      kind: 'person',
      person: { id: row.personTmdbId, name: row.personName, profilePath: row.personImage },
    };
  return null;
}
type PostRow = {
  id: string;
  title: string;
  body: string;
  flair: ForumPost['flair'];
  spoiler: boolean;
  score: number;
  commentCount: number;
  createdAt: Date;
  editedAt: Date | null;
  pinnedAt: Date | null;
  lockedAt: Date | null;
  deletedAt: Date | null;
  removedAt: Date | null;
  author: RefRecord | null;
  community: {
    slug: string;
    name: string;
    accent: string;
    icon: string;
    image: { version: string } | null;
  };
  references: ReferenceRow[];
};
const referenceInclude = (language: string) => ({
  orderBy: { position: 'asc' as const },
  include: { media: { select: mediaSelect(language) } },
});

@Injectable()
export class CommunityService {
  constructor(
    @Inject(DB) readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(NotificationsService) private readonly notifier: NotificationsService,
    @Inject(SpoilerService) private readonly spoilers: SpoilerService,
  ) {}

  /**
   * Episode requirements of each visible post the viewer has not met. Authors always see their
   * own threads; `reveal` lists posts the viewer explicitly asked to see anyway.
   */
  async gates(rows: PostRow[], viewerId: string | null, reveal = new Set<string>()) {
    const pending: {
      postId: string;
      requirement: Parameters<SpoilerService['evaluate']>[1][number];
    }[] = [];
    for (const row of rows) {
      if (row.removedAt || row.deletedAt || reveal.has(row.id)) continue;
      if (viewerId && row.author?.id === viewerId) continue;
      for (const ref of row.references) {
        if (!ref.media || ref.media.type !== 'TV') continue;
        if (ref.spoilerSeason === null || ref.spoilerEpisode === null) continue;
        pending.push({
          postId: row.id,
          requirement: {
            media: {
              id: ref.media.id,
              title: ref.media.translations[0]?.title || ref.media.title,
              posterPath: ref.media.translations[0]?.posterPath ?? ref.media.posterPath,
            },
            until: { season: ref.spoilerSeason, episode: ref.spoilerEpisode },
          },
        });
      }
    }
    const result = await this.spoilers.evaluate(
      viewerId,
      pending.map((item) => item.requirement),
    );
    const gates = new Map<string, SpoilerGate[]>();
    pending.forEach((item, index) => {
      const gate = result[index];
      if (gate) gates.set(item.postId, [...(gates.get(item.postId) ?? []), gate]);
    });
    return gates;
  }

  /** Per-person budget for writing actions (posts, comments, channels, reports). */
  async limit(userId: string, action: string, max: number, seconds: number) {
    const key = 'forum:' + action + ':' + userId;
    const count = Number(
      await this.redis.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
        1,
        key,
        String(seconds),
      ),
    );
    if (count > max)
      throw new HttpException('Du warst gerade sehr aktiv. Bitte warte einen Moment.', 429);
  }
  /** People the viewer blocked or who blocked the viewer: their content is hidden both ways. */
  async hiddenFor(viewerId: string | null) {
    if (!viewerId) return new Set<string>();
    const rows = await this.db.block.findMany({
      where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
      select: { blockerId: true, blockedId: true },
    });
    return new Set(rows.map((row) => (row.blockerId === viewerId ? row.blockedId : row.blockerId)));
  }
  async blocks(a: string, b: string) {
    return (
      (await this.db.block.count({
        where: {
          OR: [
            { blockerId: a, blockedId: b },
            { blockerId: b, blockedId: a },
          ],
        },
      })) > 0
    );
  }
  /** Validates references and snapshots people from TMDB; titles must exist locally. */
  async resolveReferences(input: ForumReferenceInput[], language: string, allowMarks = false) {
    const out: {
      position: number;
      mediaId?: string;
      spoilerSeason?: number;
      spoilerEpisode?: number;
      personTmdbId?: string;
      personName?: string;
      personImage?: string | null;
    }[] = [];
    const mediaIds = input.filter((item) => item.kind === 'media').map((item) => item.id);
    const marks = input.flatMap((item) =>
      item.kind === 'media' && item.until ? [{ mediaId: item.id, until: item.until }] : [],
    );
    if (!allowMarks && marks.length)
      throw new BadRequestException('Spoiler-Angaben gibt es nur bei Beiträgen.');
    if (!(await this.spoilers.assertMarks(marks)))
      throw new BadRequestException('Diese Folge gibt es bei dem Titel nicht.');
    const known = new Set(
      (await this.db.media.findMany({ where: { id: { in: mediaIds } }, select: { id: true } })).map(
        (row) => row.id,
      ),
    );
    for (const [position, item] of input.entries()) {
      if (item.kind === 'media') {
        if (!known.has(item.id)) throw new BadRequestException('Unbekannter Titel.');
        out.push({
          position,
          mediaId: item.id,
          ...(item.until
            ? { spoilerSeason: item.until.season, spoilerEpisode: item.until.episode }
            : {}),
        });
      } else {
        let person;
        try {
          person = await this.catalog.personPreview(item.id, language);
        } catch {
          throw new ServiceUnavailableException('Die Personendaten sind gerade nicht verfügbar.');
        }
        out.push({
          position,
          personTmdbId: String(person.id),
          personName: person.name.slice(0, 120),
          personImage: person.profilePath,
        });
      }
    }
    return out;
  }
  async role(communityId: string, userId: string | null): Promise<ForumRole | null> {
    if (!userId) return null;
    const member = await this.db.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId } },
      select: { role: true },
    });
    return member?.role ?? null;
  }
  /** Records what a moderator did; read by the community's moderation log. */
  async log(
    communityId: string,
    actorId: string,
    action: CommunityModAction,
    extra: {
      targetUserId?: string | null;
      postId?: string;
      commentId?: string;
      detail?: string;
    } = {},
  ) {
    await this.db.communityModLog.create({
      data: {
        communityId,
        actorId,
        action,
        targetUserId: extra.targetUserId ?? null,
        postId: extra.postId ?? null,
        commentId: extra.commentId ?? null,
        detail: (extra.detail ?? '').slice(0, 200),
      },
    });
  }
  /** App staff acting in an official community, which the app team runs like its owner. */
  async team(communityId: string, session: AuthSession | null) {
    if (!isStaff(session)) return false;
    const community = await this.db.community.findUnique({
      where: { id: communityId },
      select: { official: true },
    });
    return !!community?.official;
  }
  /** Closed communities show their threads to members only (official ones also to staff). */
  async readable(communityId: string, session: AuthSession | null) {
    const community = await this.db.community.findUnique({
      where: { id: communityId },
      select: { access: true, official: true },
    });
    if (!community) return false;
    if (community.access === 'OPEN' || (community.official && isStaff(session))) return true;
    return !!(await this.role(communityId, session?.userId ?? null));
  }
  /**
   * `moderation` lets app staff reach reported content of closed communities for the
   * moderation actions themselves (never for reading the community).
   */
  async assertReadable(communityId: string, session: AuthSession | null, moderation = false) {
    if (moderation && isStaff(session)) return;
    if (!(await this.readable(communityId, session)))
      throw new ForbiddenException(
        'Diese Community ist geschlossen. Tritt ihr bei, um ihre Beiträge zu sehen.',
      );
  }
  /** Post filter: open communities plus closed ones the viewer belongs to. */
  closedScope(session: AuthSession | null) {
    return {
      community: {
        OR: [
          { access: 'OPEN' },
          ...(isStaff(session) ? [{ official: true }] : []),
          ...(session ? [{ members: { some: { userId: session.userId } } }] : []),
        ],
      },
    };
  }
  /** Owner and moderators of the community (app staff in official communities). */
  async canModerate(communityId: string, session: AuthSession | null) {
    if (!session) return false;
    const role = await this.role(communityId, session.userId);
    if (role === 'OWNER' || role === 'MODERATOR') return true;
    return this.team(communityId, session);
  }
  /** Removing posts and comments and answering reports: community moderation or app staff. */
  async canModerateContent(communityId: string, session: AuthSession | null) {
    return isStaff(session) || (await this.canModerate(communityId, session));
  }
  /** Access, password and moderators: the owner (app staff in official communities). */
  async manages(communityId: string, session: AuthSession | null) {
    if (!session) return false;
    if ((await this.role(communityId, session.userId)) === 'OWNER') return true;
    return this.team(communityId, session);
  }
  /** The person's ban in this community while it lasts. */
  async activeBan(communityId: string, userId: string | null) {
    if (!userId) return null;
    const ban = await this.db.communityBan.findUnique({
      where: { communityId_userId: { communityId, userId } },
      select: { until: true, reason: true },
    });
    if (!ban || (ban.until && ban.until.getTime() <= Date.now())) return null;
    return ban;
  }
  async assertNotBanned(communityId: string, userId: string) {
    const ban = await this.activeBan(communityId, userId);
    if (ban)
      throw new ForbiddenException(
        ban.until
          ? 'Du bist vorübergehend aus dieser Community ausgeschlossen.'
          : 'Du bist aus dieser Community ausgeschlossen.',
      );
  }
  async channel(slug: string) {
    const parsed = communitySlug.safeParse(slug);
    const channel = parsed.success
      ? await this.db.community.findUnique({ where: { slug: parsed.data } })
      : null;
    if (!channel) throw new NotFoundException('Community nicht gefunden.');
    return channel;
  }
  /** Joins once; the member counter moves only for new memberships. */
  async join(communityId: string, userId: string) {
    const created = await this.db.communityMember.createMany({
      data: [{ communityId, userId }],
      skipDuplicates: true,
    });
    if (created.count)
      await this.db.community.update({
        where: { id: communityId },
        data: { memberCount: { increment: 1 } },
      });
  }

  async toPosts(
    rows: PostRow[],
    viewerId: string | null,
    reveal = new Set<string>(),
  ): Promise<ForumPost[]> {
    const votes = viewerId
      ? await this.db.communityPostVote.findMany({
          where: { userId: viewerId, postId: { in: rows.map((row) => row.id) } },
          select: { postId: true, value: true },
        })
      : [];
    const myVotes = new Map(votes.map((vote) => [vote.postId, vote.value]));
    const ids = rows.map((row) => row.id);
    const [saves, polls, gates] = await Promise.all([
      viewerId
        ? this.db.communitySave.findMany({
            where: { userId: viewerId, postId: { in: ids } },
            select: { postId: true },
          })
        : [],
      this.polls(rows, viewerId),
      this.gates(rows, viewerId, reveal),
    ]);
    const saved = new Set(saves.map((row) => row.postId));
    return rows.map((row) => {
      const state: ForumState = row.removedAt ? 'REMOVED' : row.deletedAt ? 'DELETED' : 'VISIBLE';
      const withheld = gates.get(row.id) ?? [];
      const open = !withheld.length;
      return {
        id: row.id,
        community: {
          slug: row.community.slug,
          name: row.community.name,
          accent: communityAccentOf(row.community.accent),
          icon: channelIcon.catch('clapperboard').parse(row.community.icon),
          image: row.community.image
            ? '/api/community/channels/' +
              row.community.slug +
              '/image?v=' +
              row.community.image.version
            : null,
        },
        author: state === 'VISIBLE' && row.author ? toRef(row.author) : null,
        title: open ? row.title : '',
        excerpt: state === 'VISIBLE' && !row.spoiler && open ? excerpt(row.body) : '',
        flair: row.flair,
        spoiler: row.spoiler,
        score: row.score,
        commentCount: row.commentCount,
        myVote: (myVotes.get(row.id) ?? 0) as -1 | 0 | 1,
        createdAt: row.createdAt.toISOString(),
        editedAt: row.editedAt?.toISOString() ?? null,
        pinned: !!row.pinnedAt,
        locked: !!row.lockedAt,
        state,
        references:
          state === 'VISIBLE'
            ? row.references.map(toReference).filter((item): item is ForumReference => !!item)
            : [],
        saved: saved.has(row.id),
        poll: state === 'VISIBLE' && open ? (polls.get(row.id) ?? null) : null,
        withheld,
      };
    });
  }
  /**
   * Poll results for a page of posts. Counts stay hidden until the viewer voted, the poll
   * closed, or for the author, so early numbers cannot steer the vote.
   */
  async polls(rows: { id: string; authorId?: string | null }[], viewerId: string | null) {
    const ids = rows.map((row) => row.id);
    const out = new Map<string, ForumPoll>();
    if (!ids.length) return out;
    const polls = await this.db.communityPoll.findMany({
      where: { postId: { in: ids } },
      include: { options: { orderBy: { position: 'asc' } } },
    });
    if (!polls.length) return out;
    const pollIds = polls.map((poll) => poll.postId);
    const [counts, mine] = await Promise.all([
      this.db.communityPollVote.groupBy({
        by: ['optionId'],
        where: { postId: { in: pollIds } },
        _count: { _all: true },
      }),
      viewerId
        ? this.db.communityPollVote.findMany({
            where: { userId: viewerId, postId: { in: pollIds } },
            select: { postId: true, optionId: true },
          })
        : [],
    ]);
    const votes = new Map(counts.map((row) => [row.optionId, row._count._all]));
    const myVotes = new Map(mine.map((row) => [row.postId, row.optionId]));
    const authors = new Map(
      rows.map((row) => [row.id, (row as { authorId?: string | null }).authorId]),
    );
    const now = Date.now();
    for (const poll of polls) {
      const myVote = myVotes.get(poll.postId) ?? null;
      const closed = !!poll.closesAt && poll.closesAt.getTime() <= now;
      const reveal = closed || !!myVote || (!!viewerId && authors.get(poll.postId) === viewerId);
      const total = poll.options.reduce((sum, option) => sum + (votes.get(option.id) ?? 0), 0);
      out.set(poll.postId, {
        options: poll.options.map((option) => ({
          id: option.id,
          label: option.label,
          votes: reveal ? (votes.get(option.id) ?? 0) : null,
        })),
        total,
        myVote,
        closesAt: poll.closesAt?.toISOString() ?? null,
        closed,
      });
    }
    return out;
  }
  /**
   * Tells people mentioned as @name, once per text: never the author, nobody across a block and
   * nobody who already gets a reply notice for the same text.
   */
  async mention(
    actorId: string,
    text: string,
    target: { postId: string; commentId?: string },
    skip: (string | null)[] = [],
    before = '',
  ) {
    const already = new Set(mentionsIn(before));
    const handles = mentionsIn(text).filter((handle) => !already.has(handle));
    if (!handles.length) return;
    // Closed communities only tell people who can open the thread.
    const post = await this.db.communityPost.findUnique({
      where: { id: target.postId },
      select: { community: { select: { id: true, access: true } } },
    });
    const closed = post && post.community.access !== 'OPEN' ? post.community.id : null;
    const users = await this.db.user.findMany({
      where: {
        username: { in: handles },
        id: { notIn: [actorId, ...skip.filter((id): id is string => !!id)] },
        ...(closed ? { communityMemberships: { some: { communityId: closed } } } : {}),
      },
      select: { id: true },
    });
    for (const user of users)
      if (!(await this.blocks(actorId, user.id)))
        await this.notifier.notify(user.id, actorId, 'MENTION', target);
  }
  postRows(where: object, language: string, extra: object = {}): Promise<PostRow[]> {
    return this.db.communityPost.findMany({
      where,
      ...extra,
      include: {
        author: { select: refSelect },
        community: {
          select: {
            slug: true,
            name: true,
            accent: true,
            icon: true,
            image: { select: { version: true } },
          },
        },
        references: referenceInclude(language),
      },
    });
  }
}

@ApiTags('Community')
@Controller('community')
class CommunityController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CommunityService) private readonly forum: CommunityService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}
  private get db() {
    return this.forum.db;
  }

  /* ---------- channels ---------- */

  private async channelOut(
    rows: Awaited<ReturnType<CommunityController['channelRows']>>,
    viewerId: string | null,
  ): Promise<ForumChannel[]> {
    const memberships = viewerId
      ? await this.db.communityMember.findMany({
          where: { userId: viewerId, communityId: { in: rows.map((row) => row.id) } },
          select: { communityId: true, role: true },
        })
      : [];
    const roles = new Map(memberships.map((row) => [row.communityId, row.role]));
    const requests = viewerId
      ? await this.db.communityJoinRequest.findMany({
          where: { userId: viewerId, communityId: { in: rows.map((row) => row.id) } },
          select: { communityId: true, declinedAt: true },
        })
      : [];
    const requested = new Map(requests.map((row) => [row.communityId, row.declinedAt]));
    const now = Date.now();
    return rows.map((row) => {
      const references = row.references
        .map(toReference)
        .filter((item): item is ForumReference => !!item);
      const declinedAt = requested.get(row.id);
      return {
        slug: row.slug,
        name: row.name,
        description: row.description,
        kind: (communityKinds as readonly string[]).includes(row.kind)
          ? (row.kind as CommunityKind)
          : 'GENERAL',
        tags: row.tags,
        language: (communityLanguages as readonly string[]).includes(row.language ?? '')
          ? (row.language as ForumChannel['language'])
          : null,
        access: (communityAccessModes as readonly string[]).includes(row.access)
          ? (row.access as CommunityAccess)
          : 'OPEN',
        request:
          declinedAt === undefined || roles.has(row.id)
            ? null
            : declinedAt === null
              ? ('PENDING' as const)
              : now - declinedAt.getTime() < REQUEST_COOLDOWN_MS
                ? ('DECLINED' as const)
                : null,
        references,
        accent: communityAccentOf(row.accent),
        icon: channelIcon.catch('clapperboard').parse(row.icon),
        image: row.image
          ? '/api/community/channels/' + row.slug + '/image?v=' + row.image.version
          : null,
        memberCount: row.memberCount,
        postCount: row.postCount,
        createdAt: row.createdAt.toISOString(),
        official: row.official,
        role: roles.get(row.id) ?? null,
        reference: references[0] ?? null,
      };
    });
  }
  private channelRows(where: object, language: string, extra: object = {}) {
    return this.db.community.findMany({
      where,
      ...extra,
      include: {
        references: referenceInclude(language),
        image: { select: { version: true } },
      },
    });
  }

  @Get('channels')
  @ApiQuery({ name: 'sort', required: false, enum: ['popular', 'new', 'joined'] })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  async channels(@Req() req: Request, @Query() query: unknown) {
    const parsed = channelQuery.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Suche.');
    const session = await this.auth.session(req);
    const { sort, q, also, page, kind, tag, media, access, language, size } = parsed.data;
    if (sort === 'joined' && !session) return { items: [], page, hasMore: false };
    const where = {
      ...(kind ? { kind } : {}),
      ...(tag ? { tags: { has: tag } } : {}),
      ...(media ? { references: { some: { mediaId: media } } } : {}),
      ...(access ? { access: access === 'open' ? 'OPEN' : { not: 'OPEN' } } : {}),
      ...(language ? { language } : {}),
      ...(size ? { memberCount: sizeRange[size] } : {}),
      ...(q
        ? {
            OR: [
              { slug: { contains: q.toLowerCase() } },
              { name: { contains: q, mode: 'insensitive' as const } },
              { description: { contains: q, mode: 'insensitive' as const } },
              { tags: { has: q.toLowerCase().replace(/^#/, '') } },
              ...(also ? [{ official: true, slug: { in: also.split(',') } }] : []),
            ],
          }
        : {}),
      ...(sort === 'joined' ? { members: { some: { userId: session!.userId } } } : {}),
    };
    const rows = await this.channelRows(where, requestLanguage(req), {
      orderBy:
        sort === 'new'
          ? [{ createdAt: 'desc' as const }]
          : sort === 'active'
            ? [{ postCount: 'desc' as const }, { memberCount: 'desc' as const }]
            : [
                // Official communities first, so newcomers always find a place to post.
                { official: 'desc' as const },
                { memberCount: 'desc' as const },
                { postCount: 'desc' as const },
              ],
      skip: (page - 1) * 30,
      take: 31,
    });
    const page1 = rows.slice(0, 30);
    // Searches rank by how well the name matches; the chosen order breaks ties.
    if (q) {
      const term = q.toLowerCase().replace(/^c\//, '');
      const officialHit = new Set(also?.split(',') ?? []);
      const rank = (row: (typeof rows)[number]) => {
        const slug = row.slug;
        const name = row.name.toLowerCase();
        if (slug === term || name === term) return 0;
        if (slug.startsWith(term) || name.startsWith(term) || officialHit.has(slug)) return 1;
        if (slug.includes(term) || name.includes(term)) return 2;
        if (row.tags.includes(term)) return 3;
        return 4;
      };
      page1.sort((a, b) => rank(a) - rank(b));
    }
    return {
      items: await this.channelOut(page1, session?.userId ?? null),
      page,
      hasMore: rows.length > 30,
    };
  }

  /** Counts behind the filters of the community directory. */
  @Get('channels/facets')
  async channelFacets(): Promise<ForumChannelFacets> {
    const [kinds, tags, languages, open, closed] = await Promise.all([
      this.db.community.groupBy({ by: ['kind'], _count: { _all: true } }),
      this.db.$queryRaw<{ name: string; count: number }[]>`
        SELECT t AS "name", count(*)::int AS "count"
        FROM "Community" c, unnest(c."tags") AS t
        GROUP BY t ORDER BY count(*) DESC, t LIMIT 40`,
      this.db.community.groupBy({
        by: ['language'],
        where: { language: { not: null } },
        _count: { _all: true },
      }),
      this.db.community.count({ where: { access: 'OPEN' } }),
      this.db.community.count({ where: { access: { not: 'OPEN' } } }),
    ]);
    return {
      kinds: kinds
        .filter((row) => (communityKinds as readonly string[]).includes(row.kind))
        .map((row) => ({ kind: row.kind as CommunityKind, count: row._count._all }))
        .sort((a, b) => b.count - a.count),
      tags,
      languages: languages
        .map((row) => ({ language: row.language!, count: row._count._all }))
        .sort((a, b) => b.count - a.count),
      access: { open, closed },
    };
  }

  @Post('channels')
  @ApiBody({ schema: { type: 'object', required: ['slug', 'name'] } })
  async createChannel(@Req() req: Request, @Body() body: unknown): Promise<ForumChannelDetail> {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const parsed = channelInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        'Bitte prüfe Kurzname (3–24 Zeichen: a–z, 0–9, _), Namen und Beschreibung.',
      );
    if (RESERVED.has(parsed.data.slug))
      throw new BadRequestException('Dieser Kurzname ist reserviert.');
    const owned = await this.db.communityMember.count({
      where: { userId: session.userId, role: 'OWNER' },
    });
    if (owned >= OWNED_MAX)
      throw new BadRequestException('Du leitest bereits die maximale Anzahl an Communities.');
    await this.forum.limit(session.userId, 'channel', 3, 86_400);
    const subjects =
      parsed.data.references ?? (parsed.data.reference ? [parsed.data.reference] : []);
    const references = subjects.length
      ? await this.forum.resolveReferences(subjects, requestLanguage(req))
      : [];
    const passwordHash =
      parsed.data.access === 'PASSWORD' && parsed.data.password
        ? await hashPassword(parsed.data.password)
        : null;
    try {
      await this.db.community.create({
        data: {
          slug: parsed.data.slug,
          name: parsed.data.name,
          description: parsed.data.description,
          rules: parsed.data.rules,
          accent: parsed.data.accent,
          icon: parsed.data.icon,
          kind: parsed.data.kind,
          tags: parsed.data.tags,
          language: parsed.data.language,
          access: parsed.data.access,
          passwordHash,
          creatorId: session.userId,
          memberCount: 1,
          members: { create: { userId: session.userId, role: 'OWNER' } },
          references: { create: references },
        },
      });
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === 'P2002')
        throw new BadRequestException('Diesen Kurznamen gibt es schon.');
      throw error;
    }
    await this.db.auditEvent.create({
      data: { userId: session.userId, action: 'community.created:' + parsed.data.slug },
    });
    const created = await this.forum.channel(parsed.data.slug);
    await this.forum.log(created.id, session.userId, 'created');
    return this.channelDetail(req, parsed.data.slug);
  }

  @Get('channels/:slug')
  async channelDetail(
    @Req() req: Request,
    @Param('slug') slug: string,
  ): Promise<ForumChannelDetail> {
    const session = await this.auth.session(req);
    const channel = await this.forum.channel(slug);
    const [rows, moderators, canModerate, canManage, team, ban] = await Promise.all([
      this.channelRows({ id: channel.id }, requestLanguage(req)),
      this.db.communityMember.findMany({
        where: { communityId: channel.id, role: { in: ['OWNER', 'MODERATOR'] } },
        orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
        take: 20,
        select: { role: true, user: { select: refSelect } },
      }),
      this.forum.canModerate(channel.id, session),
      this.forum.manages(channel.id, session),
      this.forum.team(channel.id, session),
      this.forum.activeBan(channel.id, session?.userId ?? null),
    ]);
    const [summary] = await this.channelOut(rows, session?.userId ?? null);
    return {
      ...summary!,
      rules: channel.rules,
      moderators: moderators.map((row) => ({ ...toRef(row.user), role: row.role })),
      canModerate,
      canManage,
      locked: channel.access !== 'OPEN' && !summary!.role && !team,
      ban: ban ? { until: ban.until?.toISOString() ?? null, reason: ban.reason } : null,
      openReports: canModerate
        ? await this.db.communityReport.count({
            where: { communityId: channel.id, status: 'OPEN' },
          })
        : null,
      openRequests:
        canModerate && channel.access === 'REQUEST'
          ? await this.db.communityJoinRequest.count({
              where: { communityId: channel.id, declinedAt: null },
            })
          : null,
    };
  }

  @Patch('channels/:slug')
  async updateChannel(@Req() req: Request, @Param('slug') slug: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation kann die Community bearbeiten.');
    const parsed = channelUpdateInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Angaben.');
    const { references, access, password, ...rest } = parsed.data;
    const manager = await this.forum.manages(channel.id, session);
    if ((access !== undefined || password !== undefined) && !manager)
      throw new ForbiddenException('Nur die Gründerin oder der Gründer ändert den Zugang.');
    const nextAccess = access ?? channel.access;
    if (nextAccess === 'PASSWORD' && !password && !channel.passwordHash)
      throw new BadRequestException('Bitte vergib ein Passwort.');
    const resolved = references
      ? await this.forum.resolveReferences(references, requestLanguage(req))
      : null;
    // The log names only what really changed (the settings form always sends every field).
    const refKey = (list: { mediaId?: string | null; personTmdbId?: string | null }[]) =>
      list.map((item) => item.mediaId ?? 'p' + item.personTmdbId).join(',');
    const before = resolved
      ? await this.db.communityReference.findMany({
          where: { communityId: channel.id },
          orderBy: { position: 'asc' },
          select: { mediaId: true, personTmdbId: true },
        })
      : [];
    const current = channel as unknown as Record<string, unknown>;
    const changed = Object.entries(rest)
      .filter(([key, value]) =>
        Array.isArray(value)
          ? JSON.stringify(value) !== JSON.stringify(current[key])
          : value !== current[key],
      )
      .map(([key]) => key);
    if (resolved && refKey(resolved) !== refKey(before)) changed.push('references');
    const accessChanged =
      (access !== undefined && access !== channel.access) || password !== undefined;
    await this.db.$transaction([
      ...(resolved
        ? [
            this.db.communityReference.deleteMany({ where: { communityId: channel.id } }),
            this.db.communityReference.createMany({
              data: resolved.map((item) => ({ ...item, communityId: channel.id })),
            }),
          ]
        : []),
      this.db.community.update({
        where: { id: channel.id },
        data: {
          ...rest,
          ...(access !== undefined || password !== undefined
            ? {
                access: nextAccess,
                passwordHash:
                  nextAccess !== 'PASSWORD'
                    ? null
                    : password
                      ? await hashPassword(password)
                      : channel.passwordHash,
              }
            : {}),
        },
      }),
      // Requests only make sense while the community admits on request.
      ...(nextAccess !== 'REQUEST'
        ? [this.db.communityJoinRequest.deleteMany({ where: { communityId: channel.id } })]
        : []),
      ...(changed.length
        ? [
            this.db.communityModLog.create({
              data: {
                communityId: channel.id,
                actorId: session.userId,
                action: 'settings',
                detail: changed.join(','),
              },
            }),
          ]
        : []),
      ...(accessChanged
        ? [
            this.db.communityModLog.create({
              data: {
                communityId: channel.id,
                actorId: session.userId,
                action: 'access',
                detail: nextAccess + (password ? ' password' : ''),
              },
            }),
          ]
        : []),
      ...(accessChanged
        ? [
            this.db.auditEvent.create({
              data: {
                userId: session.userId,
                action: 'community.access:' + channel.slug + ':' + nextAccess,
              },
            }),
          ]
        : []),
    ]);
    return this.channelDetail(req, slug);
  }

  /** Public picture bytes; immutable when requested with the current version. */
  @Get('channels/:slug/image')
  async channelImage(@Req() req: Request, @Res() res: Response, @Param('slug') slug: string) {
    if (!communitySlug.safeParse(slug).success) throw new NotFoundException();
    const image = await this.db.communityImage.findFirst({ where: { community: { slug } } });
    if (!image) throw new NotFoundException();
    res.setHeader('content-type', image.mime);
    res.setHeader(
      'cache-control',
      req.query.v === image.version ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
    res.setHeader('content-security-policy', "default-src 'none'; sandbox");
    res.setHeader('content-disposition', 'inline');
    res.setHeader('x-content-type-options', 'nosniff');
    res.end(Buffer.from(image.data));
  }
  /** Raw image body (WebP, JPEG or PNG), cropped to a square in the browser beforehand. */
  @Put('channels/:slug/image')
  @ApiConsumes('image/webp', 'image/jpeg', 'image/png')
  async uploadChannelImage(@Req() req: Request, @Param('slug') slug: string) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation kann die Community bearbeiten.');
    const data = req.body as unknown;
    if (!Buffer.isBuffer(data) || data.length === 0)
      throw new BadRequestException('Bitte lade ein WebP-, JPEG- oder PNG-Bild hoch.');
    if (data.length > CHANNEL_IMAGE.bytes)
      throw new PayloadTooLargeException('Das Bild ist zu groß.');
    const info = imageInfo(data);
    if (!info || info.mime !== req.get('content-type'))
      throw new BadRequestException('Bitte lade ein WebP-, JPEG- oder PNG-Bild hoch.');
    const { min, max } = CHANNEL_IMAGE;
    if (info.width < min || info.height < min || info.width > max || info.height > max)
      throw new BadRequestException('Das Bild hat ungeeignete Abmessungen.');
    await this.forum.limit(session.userId, 'channel-image', 20, 3600);
    const version = createHash('sha256').update(data).digest('hex').slice(0, 16);
    const bytes = new Uint8Array(data);
    await this.db.$transaction([
      this.db.communityImage.upsert({
        where: { communityId: channel.id },
        create: { communityId: channel.id, mime: info.mime, data: bytes, version },
        update: { mime: info.mime, data: bytes, version },
      }),
      this.db.auditEvent.create({
        data: { userId: session.userId, action: 'community.image:' + channel.slug },
      }),
      this.db.communityModLog.create({
        data: {
          communityId: channel.id,
          actorId: session.userId,
          action: 'image',
          detail: 'upload',
        },
      }),
    ]);
    return this.channelDetail(req, slug);
  }
  @Delete('channels/:slug/image')
  async removeChannelImage(@Req() req: Request, @Param('slug') slug: string) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation kann die Community bearbeiten.');
    const removedImage = await this.db.communityImage.deleteMany({
      where: { communityId: channel.id },
    });
    if (removedImage.count)
      await this.forum.log(channel.id, session.userId, 'image', { detail: 'remove' });
    return this.channelDetail(req, slug);
  }

  /** Joins an open community, or a password community with its password. */
  @Put('channels/:slug/membership')
  @HttpCode(204)
  @ApiBody({
    required: false,
    schema: { type: 'object', properties: { password: { type: 'string' } } },
  })
  async joinChannel(@Req() req: Request, @Param('slug') slug: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (await this.forum.role(channel.id, session.userId)) return;
    await this.forum.assertNotBanned(channel.id, session.userId);
    // Only the app team skips the gate, and only in the official communities it runs.
    const team = channel.official && isStaff(session);
    if (channel.access === 'REQUEST' && !team)
      throw new ForbiddenException('Diese Community nimmt Mitglieder nur auf Anfrage auf.');
    if (channel.access === 'PASSWORD' && !team) {
      const parsed = channelJoinInput.safeParse(body ?? {});
      if (!parsed.success || !parsed.data.password)
        throw new BadRequestException('Bitte gib das Passwort der Community ein.');
      await this.forum.limit(session.userId, 'join-password:' + channel.id, 10, 3600);
      if (!(await passwordMatches(parsed.data.password, channel.passwordHash)))
        throw new ForbiddenException('Das Passwort stimmt nicht.');
    }
    await this.forum.join(channel.id, session.userId);
  }

  /** Asks to join a community that admits on request; owner and moderators are told. */
  @Post('channels/:slug/requests')
  @HttpCode(204)
  @ApiBody({ schema: { type: 'object', properties: { message: { type: 'string' } } } })
  async requestJoin(@Req() req: Request, @Param('slug') slug: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (channel.access !== 'REQUEST')
      throw new BadRequestException('Dieser Community kannst du direkt beitreten.');
    if (await this.forum.role(channel.id, session.userId))
      throw new BadRequestException('Du bist schon Mitglied.');
    await this.forum.assertNotBanned(channel.id, session.userId);
    const parsed = channelRequestInput.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException('Die Nachricht ist zu lang.');
    const existing = await this.db.communityJoinRequest.findUnique({
      where: { communityId_userId: { communityId: channel.id, userId: session.userId } },
    });
    if (existing?.declinedAt && Date.now() - existing.declinedAt.getTime() < REQUEST_COOLDOWN_MS)
      throw new BadRequestException(
        'Deine letzte Anfrage wurde abgelehnt. Du kannst es nach einer Woche erneut versuchen.',
      );
    await this.forum.limit(session.userId, 'join-request', 10, 86_400);
    await this.db.communityJoinRequest.upsert({
      where: { communityId_userId: { communityId: channel.id, userId: session.userId } },
      create: { communityId: channel.id, userId: session.userId, message: parsed.data.message },
      update: { message: parsed.data.message, createdAt: new Date(), declinedAt: null },
    });
    const team = await this.db.communityMember.findMany({
      where: { communityId: channel.id, role: { in: ['OWNER', 'MODERATOR'] } },
      select: { userId: true },
    });
    for (const member of team)
      if (!(await this.forum.blocks(member.userId, session.userId)))
        await this.notifications.bundledNotice(member.userId, session.userId, 'COMMUNITY_REQUEST', {
          communityId: channel.id,
        });
  }
  /** Withdraws the own open request. */
  @Delete('channels/:slug/requests')
  @HttpCode(204)
  async withdrawRequest(@Req() req: Request, @Param('slug') slug: string) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    await this.db.communityJoinRequest.deleteMany({
      where: { communityId: channel.id, userId: session.userId, declinedAt: null },
    });
  }
  /** Open join requests, oldest first (moderators only). */
  @Get('channels/:slug/requests')
  async joinRequests(
    @Req() req: Request,
    @Param('slug') slug: string,
  ): Promise<{ items: ForumJoinRequest[] }> {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation sieht Beitrittsanfragen.');
    const rows = await this.db.communityJoinRequest.findMany({
      where: { communityId: channel.id, declinedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { message: true, createdAt: true, user: { select: refSelect } },
    });
    return {
      items: rows.map((row) => ({
        user: toRef(row.user),
        message: row.message,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }
  /** Accepts (joins and tells the person) or declines a join request. */
  @Post('channels/:slug/requests/:username')
  @HttpCode(204)
  @ApiBody({
    schema: { type: 'object', required: ['accept'], properties: { accept: { type: 'boolean' } } },
  })
  async decideRequest(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Param('username') username: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation beantwortet Beitrittsanfragen.');
    const parsed = channelRequestDecision.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Entscheidung.');
    const user = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    const request = user
      ? await this.db.communityJoinRequest.findUnique({
          where: { communityId_userId: { communityId: channel.id, userId: user.id } },
        })
      : null;
    if (!user || !request || request.declinedAt)
      throw new NotFoundException('Diese Anfrage gibt es nicht mehr.');
    if (parsed.data.accept) {
      if (await this.forum.activeBan(channel.id, user.id))
        throw new BadRequestException('Diese Person ist aus der Community ausgeschlossen.');
      await this.forum.join(channel.id, user.id);
      await this.db.communityJoinRequest.delete({
        where: { communityId_userId: { communityId: channel.id, userId: user.id } },
      });
      await this.notifications.bundledNotice(user.id, session.userId, 'COMMUNITY_ACCEPTED', {
        communityId: channel.id,
      });
    } else
      await this.db.communityJoinRequest.update({
        where: { communityId_userId: { communityId: channel.id, userId: user.id } },
        data: { declinedAt: new Date() },
      });
    await this.db.auditEvent.create({
      data: {
        userId: session.userId,
        action:
          'community.request.' + (parsed.data.accept ? 'accepted:' : 'declined:') + channel.slug,
      },
    });
    await this.forum.log(
      channel.id,
      session.userId,
      parsed.data.accept ? 'request_accepted' : 'request_declined',
      { targetUserId: user.id },
    );
  }

  /** Members with roles: everyone for open communities, members and staff for closed ones. */
  @Get('channels/:slug/members')
  async members(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Query('page') pageParam: unknown,
    @Query('q') qParam: unknown,
  ): Promise<ForumMemberPage> {
    const session = await this.auth.session(req);
    const channel = await this.forum.channel(slug);
    await this.forum.assertReadable(channel.id, session);
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(200)
      .catch(1)
      .parse(pageParam ?? 1);
    const q = z
      .string()
      .trim()
      .max(40)
      .catch('')
      .parse(qParam ?? '');
    const hidden = await this.forum.hiddenFor(session?.userId ?? null);
    const rows = await this.db.communityMember.findMany({
      where: {
        communityId: channel.id,
        ...(hidden.size ? { userId: { notIn: [...hidden] } } : {}),
        ...(q
          ? {
              user: {
                OR: [
                  { username: { contains: q.toLowerCase() } },
                  { displayName: { contains: q, mode: 'insensitive' as const } },
                ],
              },
            }
          : {}),
      },
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
      skip: (page - 1) * MEMBER_PAGE,
      take: MEMBER_PAGE + 1,
      select: { role: true, joinedAt: true, user: { select: refSelect } },
    });
    return {
      items: rows.slice(0, MEMBER_PAGE).map((row) => ({
        user: toRef(row.user),
        role: row.role,
        joinedAt: row.joinedAt.toISOString(),
      })),
      page,
      hasMore: rows.length > MEMBER_PAGE,
    };
  }
  /**
   * Moderation removes a member. Nobody removes the owner; only the owner (or app staff)
   * removes moderators.
   */
  @Delete('channels/:slug/members/:username')
  @HttpCode(204)
  async removeMember(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation kann Mitglieder entfernen.');
    const user = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    const role = user ? await this.forum.role(channel.id, user.id) : null;
    if (!user || !role) throw new NotFoundException('Diese Person ist kein Mitglied.');
    if (role === 'OWNER') throw new ForbiddenException('Die Gründerin oder der Gründer bleibt.');
    if (role === 'MODERATOR' && !(await this.forum.manages(channel.id, session)))
      throw new ForbiddenException('Nur die Gründerin oder der Gründer entfernt Moderation.');
    const removed = await this.db.communityMember.deleteMany({
      where: { communityId: channel.id, userId: user.id },
    });
    if (removed.count)
      await this.db.$transaction([
        this.db.community.update({
          where: { id: channel.id },
          data: { memberCount: { decrement: 1 } },
        }),
        this.db.communityJoinRequest.deleteMany({
          where: { communityId: channel.id, userId: user.id },
        }),
        this.db.auditEvent.create({
          data: {
            userId: session.userId,
            action: 'community.member.removed:' + channel.slug + ':' + username,
          },
        }),
        this.db.communityModLog.create({
          data: {
            communityId: channel.id,
            actorId: session.userId,
            action: 'member_removed',
            targetUserId: user.id,
          },
        }),
      ]);
  }
  /** Active bans, newest first (moderators only). */
  @Get('channels/:slug/bans')
  async bans(@Req() req: Request, @Param('slug') slug: string): Promise<{ items: ForumBan[] }> {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation sieht Ausschlüsse.');
    const rows = await this.db.communityBan.findMany({
      where: { communityId: channel.id, OR: [{ until: null }, { until: { gt: new Date() } }] },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { user: { select: refSelect }, createdBy: { select: refSelect } },
    });
    return {
      items: rows.map((row) => ({
        user: toRef(row.user),
        reason: row.reason,
        until: row.until?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        by: row.createdBy ? toRef(row.createdBy) : null,
      })),
    };
  }
  /**
   * Excludes someone, member or not, permanently or for some days: the membership and any join
   * request end, and joining, posting, replying and voting stay closed while the ban lasts.
   * Nobody bans the owner; only the owner (or app staff in official communities) bans moderators.
   */
  @Put('channels/:slug/bans/:username')
  @HttpCode(204)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['days'],
      properties: { days: { type: 'integer', nullable: true }, reason: { type: 'string' } },
    },
  })
  async ban(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Param('username') username: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation kann Personen ausschließen.');
    const parsed = channelBanInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte wähle eine gültige Dauer.');
    const user = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    if (!user) throw new NotFoundException('Diese Person gibt es nicht.');
    if (user.id === session.userId)
      throw new BadRequestException('Du kannst dich nicht selbst ausschließen.');
    const role = await this.forum.role(channel.id, user.id);
    if (role === 'OWNER') throw new ForbiddenException('Die Gründerin oder der Gründer bleibt.');
    if (role === 'MODERATOR' && !(await this.forum.manages(channel.id, session)))
      throw new ForbiddenException('Nur die Gründerin oder der Gründer schließt Moderation aus.');
    await this.forum.limit(session.userId, 'ban', 60, 3600);
    const { days, reason } = parsed.data;
    const now = new Date();
    const until = days ? new Date(now.getTime() + days * 86_400_000) : null;
    await this.db.$transaction(async (tx) => {
      const key = { communityId_userId: { communityId: channel.id, userId: user.id } };
      await tx.communityBan.upsert({
        where: key,
        create: {
          communityId: channel.id,
          userId: user.id,
          reason,
          until,
          createdById: session.userId,
          createdAt: now,
        },
        update: { reason, until, createdById: session.userId, createdAt: now },
      });
      const removed = await tx.communityMember.deleteMany({
        where: { communityId: channel.id, userId: user.id },
      });
      if (removed.count)
        await tx.community.update({
          where: { id: channel.id },
          data: { memberCount: { decrement: 1 } },
        });
      await tx.communityJoinRequest.deleteMany({
        where: { communityId: channel.id, userId: user.id },
      });
      await tx.auditEvent.create({
        data: {
          userId: session.userId,
          action:
            'community.member.banned:' +
            channel.slug +
            ':' +
            username +
            ':' +
            (days ?? 'permanent'),
        },
      });
      await tx.communityModLog.create({
        data: {
          communityId: channel.id,
          actorId: session.userId,
          action: 'member_banned',
          targetUserId: user.id,
          detail: days ? String(days) : 'permanent',
        },
      });
    });
  }
  /** Lifts a ban early; the person may join (or ask to join) again. */
  @Delete('channels/:slug/bans/:username')
  @HttpCode(204)
  async unban(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation kann Ausschlüsse aufheben.');
    const user = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    if (!user) throw new NotFoundException('Diese Person gibt es nicht.');
    const lifted = await this.db.communityBan.deleteMany({
      where: { communityId: channel.id, userId: user.id },
    });
    if (lifted.count)
      await this.db.$transaction([
        this.db.auditEvent.create({
          data: {
            userId: session.userId,
            action: 'community.member.unbanned:' + channel.slug + ':' + username,
          },
        }),
        this.db.communityModLog.create({
          data: {
            communityId: channel.id,
            actorId: session.userId,
            action: 'member_unbanned',
            targetUserId: user.id,
          },
        }),
      ]);
  }
  /**
   * The founder (or app moderation) dissolves a community with all its threads. The short name
   * must be typed again as confirmation.
   */
  @Delete('channels/:slug')
  @HttpCode(204)
  async deleteChannel(@Req() req: Request, @Param('slug') slug: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (channel.official)
      throw new ForbiddenException('Offizielle Communities lassen sich nicht löschen.');
    const global = session.roles.some(
      (role) => role === 'admin' || role === 'moderator' || role === 'community_expert',
    );
    if (!global && (await this.forum.role(channel.id, session.userId)) !== 'OWNER')
      throw new ForbiddenException(
        'Nur die Gründerin oder der Gründer kann die Community löschen.',
      );
    const parsed = channelDeleteInput.safeParse(body);
    if (!parsed.success || parsed.data.confirm !== channel.slug)
      throw new BadRequestException('Bitte bestätige mit dem Kurznamen der Community.');
    await this.db.$transaction([
      this.db.community.delete({ where: { id: channel.id } }),
      this.db.auditEvent.create({
        data: { userId: session.userId, action: 'community.deleted:' + channel.slug },
      }),
    ]);
  }

  @Delete('channels/:slug/membership')
  @HttpCode(204)
  async leaveChannel(@Req() req: Request, @Param('slug') slug: string) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    const role = await this.forum.role(channel.id, session.userId);
    if (role === 'OWNER')
      throw new BadRequestException('Als Gründer:in kannst du deine Community nicht verlassen.');
    const removed = await this.db.communityMember.deleteMany({
      where: { communityId: channel.id, userId: session.userId },
    });
    if (removed.count)
      await this.db.community.update({
        where: { id: channel.id },
        data: { memberCount: { decrement: 1 } },
      });
  }

  /** The owner appoints or removes moderators among the members. */
  @Put('channels/:slug/moderators/:username')
  @HttpCode(204)
  async setRole(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Param('username') username: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if ((await this.forum.role(channel.id, session.userId)) !== 'OWNER')
      throw new ForbiddenException('Nur die Gründerin oder der Gründer vergibt Rollen.');
    const parsed = forumRoleInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Rolle.');
    const user = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    const updated = user
      ? await this.db.communityMember.updateMany({
          where: { communityId: channel.id, userId: user.id, role: { not: 'OWNER' } },
          data: { role: parsed.data.role },
        })
      : { count: 0 };
    if (!updated.count) throw new NotFoundException('Nur Mitglieder können Moderator:in werden.');
    await this.db.auditEvent.create({
      data: {
        userId: session.userId,
        action: 'community.role:' + channel.slug + ':' + username + ':' + parsed.data.role,
      },
    });
    await this.forum.log(channel.id, session.userId, 'role', {
      targetUserId: user!.id,
      detail: parsed.data.role,
    });
  }

  /* ---------- posts ---------- */

  @Get('posts')
  async posts(@Req() req: Request, @Query() query: unknown): Promise<ForumPostPage> {
    const parsed = listQuery.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Abfrage.');
    const session = await this.auth.session(req);
    const viewerId = session?.userId ?? null;
    const language = requestLanguage(req);
    const { community, feed, sort, t, page, media, person, author, q } = parsed.data;
    const channel = community ? await this.forum.channel(community) : null;
    const hidden = await this.forum.hiddenFor(viewerId);
    const authorRow = author
      ? await this.db.user.findUnique({ where: { username: author }, select: { id: true } })
      : null;
    if (author && (!authorRow || hidden.has(authorRow.id)))
      return { items: [], page, hasMore: false };
    if (feed !== 'all' && !viewerId) return { items: [], page, hasMore: false };
    const since = sort === 'top' ? windowStart(t) : null;
    const where = {
      deletedAt: null,
      removedAt: null,
      AND: [this.forum.closedScope(session)],
      ...(channel ? { communityId: channel.id } : {}),
      ...(feed === 'joined' && !channel
        ? { community: { members: { some: { userId: viewerId! } } } }
        : {}),
      ...(feed === 'saved' ? { saves: { some: { userId: viewerId! } } } : {}),
      ...(media ? { references: { some: { mediaId: media } } } : {}),
      ...(person ? { references: { some: { personTmdbId: person } } } : {}),
      ...(authorRow ? { authorId: authorRow.id } : {}),
      ...(hidden.size ? { NOT: { authorId: { in: [...hidden] } } } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: 'insensitive' as const } },
              { body: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
      ...(since ? { createdAt: { gte: since } } : {}),
    };
    // Pinned threads lead a channel's first page in hot/new order.
    const pinnedFirst = !!channel && page === 1 && (sort === 'hot' || sort === 'new') && !q;
    const pinned = pinnedFirst
      ? await this.forum.postRows({ ...where, pinnedAt: { not: null } }, language, {
          orderBy: { pinnedAt: 'desc' },
          take: PINNED_MAX,
        })
      : [];
    const base =
      channel && (sort === 'hot' || sort === 'new') ? { ...where, pinnedAt: null } : where;
    let rows;
    let hasMore;
    if (sort === 'hot') {
      const pool = await this.forum.postRows(base, language, {
        orderBy: { createdAt: 'desc' },
        take: HOT_POOL,
      });
      pool.sort((a, b) => hotScore(b.score, b.createdAt) - hotScore(a.score, a.createdAt));
      rows = pool.slice((page - 1) * PAGE, page * PAGE);
      hasMore = pool.length > page * PAGE;
    } else {
      const found = await this.forum.postRows(base, language, {
        orderBy:
          sort === 'new'
            ? [{ createdAt: 'desc' as const }]
            : sort === 'active'
              ? [{ lastActivityAt: 'desc' as const }]
              : [{ score: 'desc' as const }, { createdAt: 'desc' as const }],
        skip: (page - 1) * PAGE,
        take: PAGE + 1,
      });
      rows = found.slice(0, PAGE);
      hasMore = found.length > PAGE;
    }
    const items = await this.forum.toPosts([...pinned, ...rows], viewerId);
    // A search must not reveal what a post hidden by the own spoiler protection contains.
    return { items: q ? items.filter((item) => !item.withheld.length) : items, page, hasMore };
  }

  @Post('posts')
  @ApiBody({ schema: { type: 'object', required: ['community', 'title'] } })
  async createPost(@Req() req: Request, @Body() body: unknown): Promise<ForumPostDetail> {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const parsed = postInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        'Bitte gib einen Titel (3–200 Zeichen) und gültige Angaben an.',
      );
    const channel = await this.forum.channel(parsed.data.community);
    await this.forum.limit(session.userId, 'post', 8, 3600);
    const references = await this.forum.resolveReferences(
      parsed.data.references,
      requestLanguage(req),
      true,
    );
    await this.forum.assertNotBanned(channel.id, session.userId);
    if (channel.access !== 'OPEN' && !(await this.forum.role(channel.id, session.userId)))
      throw new ForbiddenException('Tritt der Community bei, um hier zu schreiben.');
    await this.forum.join(channel.id, session.userId);
    const [post] = await this.db.$transaction([
      this.db.communityPost.create({
        data: {
          communityId: channel.id,
          authorId: session.userId,
          title: parsed.data.title,
          body: parsed.data.body.trim(),
          flair: parsed.data.flair,
          spoiler: parsed.data.spoiler,
          references: { create: references },
          ...(parsed.data.poll
            ? {
                poll: {
                  create: {
                    closesAt: parsed.data.poll.days
                      ? new Date(Date.now() + parsed.data.poll.days * 86_400_000)
                      : null,
                    options: {
                      create: parsed.data.poll.options.map((label, position) => ({
                        label,
                        position,
                      })),
                    },
                  },
                },
              }
            : {}),
        },
        select: { id: true },
      }),
      this.db.community.update({
        where: { id: channel.id },
        data: { postCount: { increment: 1 } },
      }),
    ]);
    await this.forum.mention(session.userId, parsed.data.title + '\n' + parsed.data.body, {
      postId: post.id,
    });
    return this.post(req, post.id);
  }

  /** Bookmark a thread; only the viewer sees their saved list. */
  @Put('posts/:id/save')
  @HttpCode(204)
  async save(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    await this.postRow(id, session);
    await this.db.communitySave.createMany({
      data: [{ userId: session.userId, postId: id }],
      skipDuplicates: true,
    });
  }
  @Delete('posts/:id/save')
  @HttpCode(204)
  async unsave(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    await this.db.communitySave.deleteMany({ where: { userId: session.userId, postId: id } });
  }

  /** One vote per person; it can be changed until the poll closes. */
  @Put('posts/:id/poll')
  async votePoll(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = forumPollVoteInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Antwort.');
    const row = await this.postRow(id, session);
    if (row.deletedAt || row.removedAt)
      throw new BadRequestException('Beitrag ist nicht mehr aktiv.');
    await this.forum.assertNotBanned(row.communityId, session.userId);
    const poll = await this.db.communityPoll.findUnique({
      where: { postId: id },
      include: { options: { select: { id: true } } },
    });
    if (!poll || !poll.options.some((option) => option.id === parsed.data.optionId))
      throw new BadRequestException('Ungültige Antwort.');
    if (poll.closesAt && poll.closesAt.getTime() <= Date.now())
      throw new BadRequestException('Diese Umfrage ist beendet.');
    await this.forum.limit(session.userId, 'poll', 60, 3600);
    await this.db.communityPollVote.upsert({
      where: { postId_userId: { postId: id, userId: session.userId } },
      create: { postId: id, userId: session.userId, optionId: parsed.data.optionId },
      update: { optionId: parsed.data.optionId, createdAt: new Date() },
    });
    return (await this.forum.polls([row], session.userId)).get(id)!;
  }

  private async postRow(id: string, session: AuthSession | null, moderation = false) {
    if (!uuid.safeParse(id).success) throw new NotFoundException('Beitrag nicht gefunden.');
    const row = await this.db.communityPost.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Beitrag nicht gefunden.');
    await this.forum.assertReadable(row.communityId, session, moderation);
    return row;
  }

  /** `?reveal=1` shows a thread withheld for spoilers, on the viewer's explicit request. */
  @Get('posts/:id')
  async post(
    @Req() req: Request,
    @Param('id') id: string,
    @Query('reveal') reveal?: string,
  ): Promise<ForumPostDetail> {
    const session = await this.auth.session(req);
    const viewerId = session?.userId ?? null;
    const row = await this.postRow(id, session);
    const hidden = await this.forum.hiddenFor(viewerId);
    if (row.authorId && hidden.has(row.authorId))
      throw new NotFoundException('Beitrag nicht gefunden.');
    const [full] = await this.forum.postRows({ id }, requestLanguage(req));
    const [item] = await this.forum.toPosts([full!], viewerId, new Set(reveal === '1' ? [id] : []));
    const [canModerate, ban] = await Promise.all([
      this.forum.canModerate(row.communityId, session),
      this.forum.activeBan(row.communityId, viewerId),
    ]);
    const visible = item!.state === 'VISIBLE';
    return {
      ...item!,
      body: visible && !item!.withheld.length ? row.body : '',
      canEdit: visible && !!viewerId && !ban && row.authorId === viewerId,
      canModerate,
      canReply: visible && !!viewerId && !ban && (!row.lockedAt || canModerate),
    };
  }

  @Patch('posts/:id')
  async updatePost(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const row = await this.postRow(id, session);
    if (row.authorId !== session.userId || row.deletedAt || row.removedAt)
      throw new ForbiddenException('Nur eigene Beiträge lassen sich bearbeiten.');
    await this.forum.assertNotBanned(row.communityId, session.userId);
    const parsed = postUpdateInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Änderung.');
    const { references, ...rest } = parsed.data;
    const resolved = references
      ? await this.forum.resolveReferences(references, requestLanguage(req), true)
      : null;
    await this.db.$transaction([
      ...(resolved ? [this.db.communityReference.deleteMany({ where: { postId: id } })] : []),
      this.db.communityPost.update({
        where: { id },
        data: {
          ...rest,
          ...(rest.body !== undefined ? { body: rest.body.trim() } : {}),
          editedAt: new Date(),
          ...(resolved ? { references: { create: resolved } } : {}),
        },
      }),
    ]);
    if (rest.body !== undefined)
      await this.forum.mention(
        session.userId,
        rest.body,
        { postId: id },
        [],
        row.title + '\n' + row.body,
      );
    return this.post(req, id);
  }

  /** Withdrawing keeps the thread (and its replies) but clears what the author wrote. */
  @Delete('posts/:id')
  @HttpCode(204)
  async deletePost(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    const row = await this.postRow(id, session);
    if (row.authorId !== session.userId) throw new ForbiddenException('Nicht dein Beitrag.');
    if (row.deletedAt) return;
    await this.db.$transaction((tx) => withdrawPosts(tx, session.userId, [id]));
  }

  @Put('posts/:id/vote')
  async votePost(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = forumVoteInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Stimme.');
    const row = await this.postRow(id, session);
    if (row.deletedAt || row.removedAt)
      throw new BadRequestException('Beitrag ist nicht mehr aktiv.');
    if (row.authorId === session.userId)
      throw new BadRequestException('Eigene Beiträge kannst du nicht bewerten.');
    await this.forum.assertNotBanned(row.communityId, session.userId);
    await this.forum.limit(session.userId, 'vote', 300, 3600);
    const score = await this.db.$transaction(async (tx) => {
      const key = { postId_userId: { postId: id, userId: session.userId } };
      const before = (await tx.communityPostVote.findUnique({ where: key }))?.value ?? 0;
      const value = parsed.data.value;
      if (before === value) return null;
      if (value === 0) await tx.communityPostVote.delete({ where: key });
      else
        await tx.communityPostVote.upsert({
          where: key,
          create: { postId: id, userId: session.userId, value },
          update: { value, createdAt: new Date() },
        });
      const updated = await tx.communityPost.update({
        where: { id },
        data: {
          score: { increment: value - before },
          upvotes: { increment: (value === 1 ? 1 : 0) - (before === 1 ? 1 : 0) },
        },
        select: { score: true },
      });
      return updated.score;
    });
    return { score: score ?? row.score, myVote: parsed.data.value };
  }

  @Post('posts/:id/moderation')
  @HttpCode(204)
  async moderatePost(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = forumModerationInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Aktion.');
    const row = await this.postRow(id, session, true);
    const action = parsed.data.action;
    // App staff only remove and restore; pinning and locking stay with the community team.
    const allowed =
      action === 'remove' || action === 'restore'
        ? await this.forum.canModerateContent(row.communityId, session)
        : await this.forum.canModerate(row.communityId, session);
    if (!allowed) throw new ForbiddenException('Nur Moderation darf das.');
    const now = new Date();
    if (action === 'pin') {
      const pinned = await this.db.communityPost.count({
        where: { communityId: row.communityId, pinnedAt: { not: null }, id: { not: id } },
      });
      if (pinned >= PINNED_MAX)
        throw new BadRequestException('Es sind bereits drei Beiträge angeheftet.');
    }
    const data =
      action === 'pin'
        ? { pinnedAt: now }
        : action === 'unpin'
          ? { pinnedAt: null }
          : action === 'lock'
            ? { lockedAt: now }
            : action === 'unlock'
              ? { lockedAt: null }
              : action === 'remove'
                ? { removedAt: row.removedAt ?? now, pinnedAt: null }
                : { removedAt: null };
    const counts =
      action === 'remove' && !row.removedAt && !row.deletedAt
        ? -1
        : action === 'restore' && row.removedAt && !row.deletedAt
          ? 1
          : 0;
    await this.db.$transaction([
      this.db.communityPost.update({ where: { id }, data }),
      ...(counts
        ? [
            this.db.community.update({
              where: { id: row.communityId },
              data: { postCount: { increment: counts } },
            }),
          ]
        : []),
      ...(action === 'remove'
        ? [
            this.db.communityReport.updateMany({
              where: { targetKey: 'post:' + id, status: 'OPEN' },
              data: { status: 'RESOLVED', resolvedAt: now },
            }),
          ]
        : []),
      this.db.auditEvent.create({
        data: { userId: session.userId, action: 'community.post.' + action + ':' + id },
      }),
      this.db.communityModLog.create({
        data: {
          communityId: row.communityId,
          actorId: session.userId,
          action: ('post_' + action) as CommunityModAction,
          targetUserId: row.authorId,
          postId: id,
        },
      }),
    ]);
  }

  /* ---------- comments ---------- */

  @Get('posts/:id/comments')
  @ApiQuery({ name: 'sort', required: false, enum: forumCommentSorts })
  async comments(
    @Req() req: Request,
    @Param('id') id: string,
    @Query('sort') sortParam: unknown,
    @Query('reveal') reveal?: string,
  ): Promise<ForumCommentPage> {
    const sort = z.enum(forumCommentSorts).catch('best').parse(sortParam);
    const session = await this.auth.session(req);
    const viewerId = session?.userId ?? null;
    const post = await this.postRow(id, session);
    const hidden = await this.forum.hiddenFor(viewerId);
    if (post.authorId && hidden.has(post.authorId))
      throw new NotFoundException('Beitrag nicht gefunden.');
    // Replies inherit the thread's episode requirements.
    if (reveal !== '1') {
      const [full] = await this.forum.postRows({ id }, requestLanguage(req));
      if ((await this.forum.gates([full!], viewerId)).has(id))
        return { items: [], truncated: false, withheld: true };
    }
    const rows = await this.db.communityComment.findMany({
      where: { postId: id },
      orderBy: { createdAt: 'asc' },
      take: 5000,
      include: { author: { select: refSelect } },
    });
    const stateOf = (row: (typeof rows)[number]): ForumState =>
      row.removedAt
        ? 'REMOVED'
        : row.deletedAt
          ? 'DELETED'
          : row.authorId && hidden.has(row.authorId)
            ? 'HIDDEN'
            : 'VISIBLE';
    const readable = new Set(rows.filter((row) => stateOf(row) === 'VISIBLE').map((row) => row.id));
    const keep = keepForContext(rows, readable);
    const ordered = threadOrder(
      rows.filter((row) => keep.has(row.id)),
      sort,
    );
    const shown = ordered.slice(0, COMMENTS_MAX);
    const votes = viewerId
      ? await this.db.communityCommentVote.findMany({
          where: { userId: viewerId, commentId: { in: shown.map((row) => row.id) } },
          select: { commentId: true, value: true },
        })
      : [];
    const myVotes = new Map(votes.map((vote) => [vote.commentId, vote.value]));
    return {
      items: shown.map((row): ForumComment => {
        const state = stateOf(row);
        const visible = state === 'VISIBLE';
        return {
          id: row.id,
          parentId: row.parentId,
          author: visible && row.author ? toRef(row.author) : null,
          body: visible ? row.body : '',
          state,
          depth: row.depth,
          score: row.score,
          myVote: (myVotes.get(row.id) ?? 0) as -1 | 0 | 1,
          createdAt: row.createdAt.toISOString(),
          editedAt: row.editedAt?.toISOString() ?? null,
          byPoster: visible && !!row.authorId && row.authorId === post.authorId,
          canEdit: visible && !!viewerId && row.authorId === viewerId,
        };
      }),
      truncated: ordered.length > shown.length,
    };
  }

  @Post('posts/:id/comments')
  async comment(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const parsed = forumCommentInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte schreib einen Kommentar.');
    const post = await this.postRow(id, session);
    if (post.deletedAt || post.removedAt)
      throw new BadRequestException('Dieser Beitrag ist nicht mehr aktiv.');
    await this.forum.assertNotBanned(post.communityId, session.userId);
    if (post.lockedAt && !(await this.forum.canModerate(post.communityId, session)))
      throw new ForbiddenException('Dieser Beitrag ist gesperrt.');
    const parent = parsed.data.parentId
      ? await this.db.communityComment.findFirst({
          where: { id: parsed.data.parentId, postId: id },
        })
      : null;
    if (parsed.data.parentId && (!parent || parent.deletedAt || parent.removedAt))
      throw new BadRequestException('Auf diesen Kommentar kann nicht mehr geantwortet werden.');
    if (parent && parent.depth + 1 > DEPTH_MAX)
      throw new BadRequestException('Dieser Gesprächsfaden ist zu tief verschachtelt.');
    // Blocking works both ways: no replies to or from people on either block list.
    const addressee = parent ? parent.authorId : post.authorId;
    if (
      addressee &&
      addressee !== session.userId &&
      (await this.forum.blocks(session.userId, addressee))
    )
      throw new ForbiddenException('Hier kannst du nicht antworten.');
    await this.forum.limit(session.userId, 'comment', 30, 600);
    await this.forum.limit(session.userId, 'comment-day', 300, 86_400);
    const now = new Date();
    const [created] = await this.db.$transaction([
      this.db.communityComment.create({
        data: {
          postId: id,
          parentId: parent?.id ?? null,
          authorId: session.userId,
          body: parsed.data.body,
          depth: parent ? parent.depth + 1 : 0,
        },
        include: { author: { select: refSelect } },
      }),
      this.db.communityPost.update({
        where: { id },
        data: { commentCount: { increment: 1 }, lastActivityAt: now },
      }),
    ]);
    if (addressee && addressee !== session.userId)
      await this.notifications.notify(
        addressee,
        session.userId,
        parent ? 'COMMENT_REPLY' : 'POST_REPLY',
        { postId: id, commentId: created.id },
      );
    await this.forum.mention(
      session.userId,
      parsed.data.body,
      { postId: id, commentId: created.id },
      [addressee],
    );
    return {
      id: created.id,
      parentId: created.parentId,
      author: created.author ? toRef(created.author) : null,
      body: created.body,
      state: 'VISIBLE',
      depth: created.depth,
      score: 0,
      myVote: 0,
      createdAt: created.createdAt.toISOString(),
      editedAt: null,
      byPoster: post.authorId === session.userId,
      canEdit: true,
    } satisfies ForumComment;
  }

  private async commentRow(id: string, session: AuthSession | null, moderation = false) {
    if (!uuid.safeParse(id).success) throw new NotFoundException('Kommentar nicht gefunden.');
    const row = await this.db.communityComment.findUnique({
      where: { id },
      include: { post: { select: { communityId: true, deletedAt: true, removedAt: true } } },
    });
    if (!row) throw new NotFoundException('Kommentar nicht gefunden.');
    await this.forum.assertReadable(row.post.communityId, session, moderation);
    return row;
  }

  @Patch('comments/:id')
  @HttpCode(204)
  async updateComment(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const parsed = forumCommentUpdateInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte schreib einen Kommentar.');
    const row = await this.commentRow(id, session);
    if (row.authorId !== session.userId || row.deletedAt || row.removedAt)
      throw new ForbiddenException('Nur eigene Kommentare lassen sich bearbeiten.');
    await this.forum.assertNotBanned(row.post.communityId, session.userId);
    await this.db.communityComment.update({
      where: { id },
      data: { body: parsed.data.body, editedAt: new Date() },
    });
    await this.forum.mention(
      session.userId,
      parsed.data.body,
      { postId: row.postId, commentId: id },
      [],
      row.body,
    );
  }

  @Delete('comments/:id')
  @HttpCode(204)
  async deleteComment(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    const row = await this.commentRow(id, session);
    if (row.authorId !== session.userId) throw new ForbiddenException('Nicht dein Kommentar.');
    await this.db.communityComment.update({
      where: { id },
      data: { deletedAt: row.deletedAt ?? new Date(), body: '' },
    });
  }

  @Put('comments/:id/vote')
  async voteComment(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = forumVoteInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Stimme.');
    const row = await this.commentRow(id, session);
    if (row.deletedAt || row.removedAt)
      throw new BadRequestException('Kommentar ist nicht mehr aktiv.');
    if (row.authorId === session.userId)
      throw new BadRequestException('Eigene Kommentare kannst du nicht bewerten.');
    await this.forum.assertNotBanned(row.post.communityId, session.userId);
    await this.forum.limit(session.userId, 'vote', 300, 3600);
    const score = await this.db.$transaction(async (tx) => {
      const key = { commentId_userId: { commentId: id, userId: session.userId } };
      const before = (await tx.communityCommentVote.findUnique({ where: key }))?.value ?? 0;
      const value = parsed.data.value;
      if (before === value) return null;
      if (value === 0) await tx.communityCommentVote.delete({ where: key });
      else
        await tx.communityCommentVote.upsert({
          where: key,
          create: { commentId: id, userId: session.userId, value },
          update: { value, createdAt: new Date() },
        });
      return (
        await tx.communityComment.update({
          where: { id },
          data: {
            score: { increment: value - before },
            upvotes: { increment: (value === 1 ? 1 : 0) - (before === 1 ? 1 : 0) },
          },
          select: { score: true },
        })
      ).score;
    });
    return { score: score ?? row.score, myVote: parsed.data.value };
  }

  @Post('comments/:id/moderation')
  @HttpCode(204)
  async moderateComment(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = z
      .object({ action: z.enum(['remove', 'restore']) })
      .strict()
      .safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Aktion.');
    const row = await this.commentRow(id, session, true);
    if (!(await this.forum.canModerateContent(row.post.communityId, session)))
      throw new ForbiddenException('Nur Moderation darf das.');
    const now = new Date();
    await this.db.$transaction([
      this.db.communityComment.update({
        where: { id },
        data: { removedAt: parsed.data.action === 'remove' ? (row.removedAt ?? now) : null },
      }),
      ...(parsed.data.action === 'remove'
        ? [
            this.db.communityReport.updateMany({
              where: { targetKey: 'comment:' + id, status: 'OPEN' },
              data: { status: 'RESOLVED', resolvedAt: now },
            }),
          ]
        : []),
      this.db.auditEvent.create({
        data: {
          userId: session.userId,
          action: 'community.comment.' + parsed.data.action + ':' + id,
        },
      }),
      this.db.communityModLog.create({
        data: {
          communityId: row.post.communityId,
          actorId: session.userId,
          action: ('comment_' + parsed.data.action) as CommunityModAction,
          targetUserId: row.authorId,
          postId: row.postId,
          commentId: id,
        },
      }),
    ]);
  }

  /* ---------- reports ---------- */

  private async report(
    session: AuthSession,
    body: unknown,
    target: { communityId: string; postId: string; commentId?: string; authorId: string | null },
  ) {
    const parsed = forumReportInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte gib einen Grund an.');
    if (target.authorId === session.userId)
      throw new BadRequestException('Eigene Inhalte kannst du nicht melden.');
    await this.forum.limit(session.userId, 'report', 20, 3600);
    const targetKey = target.commentId ? 'comment:' + target.commentId : 'post:' + target.postId;
    await this.db.communityReport.upsert({
      where: { reporterId_targetKey: { reporterId: session.userId, targetKey } },
      create: {
        communityId: target.communityId,
        postId: target.postId,
        commentId: target.commentId ?? null,
        reporterId: session.userId,
        targetKey,
        reason: parsed.data.reason,
      },
      update: { reason: parsed.data.reason, status: 'OPEN', resolvedAt: null },
    });
  }
  @Post('posts/:id/report')
  @HttpCode(204)
  async reportPost(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const row = await this.postRow(id, session);
    await this.report(session, body, {
      communityId: row.communityId,
      postId: id,
      authorId: row.authorId,
    });
  }
  @Post('comments/:id/report')
  @HttpCode(204)
  async reportComment(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const row = await this.commentRow(id, session);
    await this.report(session, body, {
      communityId: row.post.communityId,
      postId: row.postId,
      commentId: id,
      authorId: row.authorId,
    });
  }

  /** Open reports of every channel the viewer moderates (app moderators see all). */
  @Get('reports')
  async reports(@Req() req: Request): Promise<{ items: ForumReport[] }> {
    const session = await this.auth.require(req);
    const global = session.roles.some((role) => role === 'admin' || role === 'moderator');
    const moderated = global
      ? null
      : (
          await this.db.communityMember.findMany({
            where: { userId: session.userId, role: { in: ['OWNER', 'MODERATOR'] } },
            select: { communityId: true },
          })
        ).map((row) => row.communityId);
    if (moderated && !moderated.length) return { items: [] };
    const rows = await this.db.communityReport.findMany({
      where: { status: 'OPEN', ...(moderated ? { communityId: { in: moderated } } : {}) },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: {
        reporter: { select: refSelect },
        community: { select: { slug: true, name: true } },
        post: { select: { id: true, title: true, body: true, author: { select: refSelect } } },
        comment: { select: { id: true, body: true, author: { select: refSelect } } },
      },
    });
    return {
      items: rows
        .filter((row) => row.post)
        .map((row): ForumReport => {
          const post = row.post!;
          return {
            id: row.id,
            reason: row.reason,
            createdAt: row.createdAt.toISOString(),
            reporter: toRef(row.reporter),
            community: row.community,
            target: row.comment
              ? {
                  kind: 'comment',
                  postId: post.id,
                  commentId: row.comment.id,
                  title: post.title,
                  excerpt: excerpt(row.comment.body, 400),
                  author: row.comment.author ? toRef(row.comment.author) : null,
                }
              : {
                  kind: 'post',
                  postId: post.id,
                  title: post.title,
                  excerpt: excerpt(post.body, 400),
                  author: post.author ? toRef(post.author) : null,
                },
          };
        }),
    };
  }
  @Post('reports/:id')
  @HttpCode(204)
  async resolve(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = forumReportResolution.safeParse(body);
    if (!parsed.success || !uuid.safeParse(id).success)
      throw new BadRequestException('Ungültige Aktion.');
    const report = await this.db.communityReport.findUnique({ where: { id } });
    if (!report) throw new NotFoundException('Meldung nicht gefunden.');
    if (!(await this.forum.canModerateContent(report.communityId, session)))
      throw new ForbiddenException('Nur Moderation darf das.');
    if (parsed.data.action === 'remove') {
      if (report.commentId) await this.moderateComment(req, report.commentId, { action: 'remove' });
      else if (report.postId) await this.moderatePost(req, report.postId, { action: 'remove' });
    }
    await this.db.communityReport.updateMany({
      where: { targetKey: report.targetKey, status: 'OPEN' },
      data: {
        status: parsed.data.action === 'remove' ? 'RESOLVED' : 'DISMISSED',
        resolvedAt: new Date(),
      },
    });
    if (parsed.data.action === 'dismiss')
      await this.forum.log(report.communityId, session.userId, 'report_dismissed', {
        ...(report.postId ? { postId: report.postId } : {}),
        ...(report.commentId ? { commentId: report.commentId } : {}),
      });
  }

  /** What moderators did in this community, newest first (moderators and app staff only). */
  @Get('channels/:slug/log')
  async modLog(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Query('page') pageParam: unknown,
  ): Promise<ForumModLogPage> {
    const session = await this.auth.require(req);
    const channel = await this.forum.channel(slug);
    if (!(await this.forum.canModerate(channel.id, session)))
      throw new ForbiddenException('Nur Moderation sieht das Protokoll.');
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(200)
      .catch(1)
      .parse(pageParam ?? 1);
    const rows = await this.db.communityModLog.findMany({
      where: { communityId: channel.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * 50,
      take: 51,
      include: {
        actor: { select: refSelect },
        target: { select: refSelect },
        post: { select: { id: true, title: true } },
      },
    });
    return {
      items: rows.slice(0, 50).map((row) => ({
        id: row.id,
        action: row.action as CommunityModAction,
        actor: row.actor ? toRef(row.actor) : null,
        target: row.target ? toRef(row.target) : null,
        post: row.post ? { id: row.post.id, title: row.post.title } : null,
        commentId: row.commentId,
        detail: row.detail,
        createdAt: row.createdAt.toISOString(),
      })),
      page,
      hasMore: rows.length > 50,
    };
  }
}

@Module({
  imports: [AuthModule, CatalogModule, NotificationsModule, SpoilersModule],
  controllers: [CommunityController],
  providers: [CommunityService],
  exports: [CommunityService],
})
export class CommunityModule {}
