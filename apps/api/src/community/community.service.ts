import type { Prisma } from '@taleshelf/database';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import {
  type EpisodeMark,
  type SpoilerGate,
  channelIcon,
  communitySlug,
  type CommunityModAction,
  type ForumPoll,
  type ForumPost,
  type ForumReference,
  type ForumReferenceInput,
  type ForumRole,
  type ForumState,
  communityAccentOf,
} from '@taleshelf/contracts';
import { type AuthSession } from '../auth/auth.service.js';
import { CatalogService } from '../catalog/catalog.module.js';
import { NotificationsService } from '../notifications/notifications.module.js';
import { CACHE, DB, type PrismaClient } from '../platform.js';
import { refSelect, toRef, type RefRecord } from '../users/access.js';
import { excerpt, mentionsIn } from './ranking.js';
import { SpoilerService } from '../spoilers/spoilers.module.js';
import { compareMarks, inheritedMarks, type CommentMarkRow } from '../spoilers/rules.js';
import { referenceInclude, toReference, type ReferenceRow } from './references.js';
import { communityReadScope, isStaff } from './channel-access.js';
import {
  threadBody,
  threadTitle,
  wordingSelect,
  type WordingRow,
} from '../public-lists/wording.js';
export { isStaff } from './channel-access.js';

const uuid = z.uuid();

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
  publicList: ({ id: string; status: string; kind: string } & WordingRow) | null;
};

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

  /** Series a thread is about, with the episode the thread itself presupposes (if any). */
  threadSeries(row: PostRow) {
    const series = new Map<string, { media: SpoilerGate['media']; until: EpisodeMark | null }>();
    for (const ref of row.references) {
      if (!ref.media || ref.media.type !== 'TV') continue;
      series.set(ref.media.id, {
        media: {
          id: ref.media.id,
          title: ref.media.translations[0]?.title || ref.media.title,
          posterPath: ref.media.translations[0]?.posterPath ?? ref.media.posterPath,
        },
        until:
          ref.spoilerSeason !== null && ref.spoilerEpisode !== null
            ? { season: ref.spoilerSeason, episode: ref.spoilerEpisode }
            : null,
      });
    }
    return series;
  }

  /**
   * Database fields for a comment's own episode requirement: a series of the thread and an
   * existing episode after the one the thread already presupposes.
   */
  async commentSpoiler(row: PostRow, spoiler: { mediaId: string; until: EpisodeMark } | null) {
    if (!spoiler) return { spoilerMediaId: null, spoilerSeason: null, spoilerEpisode: null };
    const series = this.threadSeries(row).get(spoiler.mediaId);
    if (!series)
      throw new BadRequestException('Wähle eine Serie, um die es in diesem Beitrag geht.');
    if (series.until && compareMarks(spoiler.until, series.until) <= 0)
      throw new BadRequestException(
        'Die Folge muss nach der liegen, die der Beitrag schon voraussetzt.',
      );
    if (!(await this.spoilers.assertMarks([spoiler])))
      throw new BadRequestException('Diese Folge gibt es bei der Serie nicht.');
    return {
      spoilerMediaId: spoiler.mediaId,
      spoilerSeason: spoiler.until.season,
      spoilerEpisode: spoiler.until.episode,
    };
  }

  /**
   * Per comment the viewer has not reached: the requirement to show instead of its text. A
   * comment inherits the requirements of every comment above it. Authors always see their own
   * comments; `reveal` lists comments the viewer asked to see anyway.
   */
  async commentGates(
    row: PostRow,
    comments: (CommentMarkRow & { authorId: string | null })[],
    viewerId: string | null,
    reveal: Set<string>,
  ) {
    const marks = inheritedMarks(comments);
    const gates = new Map<string, SpoilerGate>();
    if (!marks.size) return gates;
    const series = this.threadSeries(row);
    // A series may have left the thread's references after the comment was written.
    const missing = [...new Set([...marks.values()].flat().map((mark) => mark.mediaId))].filter(
      (id) => !series.has(id),
    );
    if (missing.length)
      for (const media of await this.db.media.findMany({
        where: { id: { in: missing } },
        select: { id: true, title: true, posterPath: true },
      }))
        series.set(media.id, { media, until: null });
    const pending: { commentId: string; media: SpoilerGate['media']; until: EpisodeMark }[] = [];
    for (const comment of comments) {
      if (reveal.has(comment.id) || (viewerId && comment.authorId === viewerId)) continue;
      for (const mark of marks.get(comment.id) ?? []) {
        const media = series.get(mark.mediaId)?.media;
        if (media) pending.push({ commentId: comment.id, media, until: mark.until });
      }
    }
    const result = await this.spoilers.evaluate(viewerId, pending);
    pending.forEach((item, index) => {
      const gate = result[index];
      if (gate && !gates.has(item.commentId)) gates.set(item.commentId, gate);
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
  /** Validates references and snapshots people from TMDB; titles and books must exist locally. */
  async resolveReferences(input: ForumReferenceInput[], language: string, allowMarks = false) {
    const out: {
      position: number;
      mediaId?: string;
      spoilerSeason?: number;
      spoilerEpisode?: number;
      personTmdbId?: string;
      personName?: string;
      personImage?: string | null;
      bookId?: string;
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
    const bookIds = input.filter((item) => item.kind === 'book').map((item) => item.id);
    const knownBooks = new Set(
      bookIds.length
        ? (
            await this.db.bookWork.findMany({
              where: { id: { in: bookIds } },
              select: { id: true },
            })
          ).map((row) => row.id)
        : [],
    );
    for (const [position, item] of input.entries()) {
      if (item.kind === 'book') {
        if (!knownBooks.has(item.id)) throw new BadRequestException('Unbekanntes Buch.');
        out.push({ position, bookId: item.id });
      } else if (item.kind === 'media') {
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
    return !!(await this.db.community.findFirst({
      where: { id: communityId, ...communityReadScope(session?.userId ?? null, isStaff(session)) },
      select: { id: true },
    }));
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
  closedScope(session: AuthSession | null): Prisma.CommunityPostWhereInput {
    return { community: communityReadScope(session?.userId ?? null, isStaff(session)) };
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
    language: string,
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
        title: open ? threadTitle(row, language) : '',
        excerpt:
          state === 'VISIBLE' && !row.spoiler && open ? excerpt(threadBody(row, language)) : '',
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
            ? row.references
                .map((item) => toReference(item, language))
                .filter((item): item is ForumReference => !!item)
            : [],
        listId: row.publicList?.status === 'PUBLISHED' ? row.publicList.id : null,
        officialList: row.publicList?.kind === 'OFFICIAL',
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
        publicList: { select: { id: true, status: true, kind: true, ...wordingSelect } },
      },
    });
  }

  async postRow(id: string, session: AuthSession | null, moderation = false) {
    if (!uuid.safeParse(id).success) throw new NotFoundException('Beitrag nicht gefunden.');
    const found = await this.db.communityPost.findUnique({
      where: { id },
      include: { publicList: { select: { status: true } } },
    });
    if (!found) throw new NotFoundException('Beitrag nicht gefunden.');
    const { publicList, ...row } = found;
    await this.assertReadable(row.communityId, session, moderation);
    // The discussion of a list goes with it, instead of staying as a tombstone.
    if (publicList && publicList.status !== 'PUBLISHED' && !(session && isStaff(session)))
      throw new NotFoundException('Beitrag nicht gefunden.');
    return row;
  }

  /** The post of a published list follows the list; it is not edited or withdrawn by itself. */
  async assertOwnPost(id: string) {
    if (await this.db.publicList.count({ where: { postId: id } }))
      throw new ForbiddenException(
        'Dieser Beitrag gehört zu einer Liste. Ändere die Liste selbst.',
      );
  }

  async commentRow(id: string, session: AuthSession | null, moderation = false) {
    if (!uuid.safeParse(id).success) throw new NotFoundException('Kommentar nicht gefunden.');
    const row = await this.db.communityComment.findUnique({
      where: { id },
      include: { post: { select: { communityId: true, deletedAt: true, removedAt: true } } },
    });
    if (!row) throw new NotFoundException('Kommentar nicht gefunden.');
    await this.assertReadable(row.post.communityId, session, moderation);
    return row;
  }
}
