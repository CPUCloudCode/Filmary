import {
  Module,
  Controller,
  Get,
  Put,
  Patch,
  Delete,
  Req,
  Res,
  Param,
  Query,
  Inject,
  HttpCode,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { ApiTags, ApiQuery } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  auraBreakdown,
  auraLevel,
  COMPARE_MINIMUM,
  imageKind,
  type AuraSignal,
  type AuraSummary,
  type TasteComparison,
  type ProfileVersus,
  type MilestoneSummary,
  type PrivacySection,
  type ProfileShelf,
  type PublicProfile,
  type UserPage,
  type BookStats,
  type CommunityRanking,
  type RankMetric,
  hardcoverBadge,
  rankMetrics,
  RANK_MIN_POPULATION,
  shareBelow,
  statsLayoutOf,
  favoritesLayoutOf,
  shelfStyleOf,
} from '@taleshelf/contracts';
import { bookStats } from '../books/stats.js';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import { DB, type PrismaClient } from '../platform.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { compareRatings, topGenres, type ComparedEntry, type Pair } from './compare.js';
import { versusLibrary, versusPeople, versusRounds } from './versus.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { requestLanguage } from '../i18n.js';
import { LibraryModule, LibraryService } from '../library/library.module.js';
import { StatsCache } from '../library/stats-cache.js';
import { ListsModule, ListsService } from '../lists/lists.module.js';
import { ActivityModule, ActivityService } from '../activity/activity.module.js';
import { favoriteEntityOrderBy, serializeFavorite } from '../favorites/favorites.module.js';
import { ShelfModule, ShelfService } from '../shelf/shelf.module.js';
import { MilestonesModule, MilestonesService } from '../milestones/milestones.module.js';
import {
  NotificationsModule,
  NotificationsService,
} from '../notifications/notifications.module.js';
import {
  accentOf,
  canView,
  imageUrl,
  refSelect,
  toRef,
  visibleTo,
  sectionAccess,
  entryAudience,
  friendshipKey,
  privacyOf,
} from './access.js';
import { profileVerification } from '../verification/badges.js';

const handle = z.string().regex(/^[a-z][a-z0-9_]{2,23}$/);
const PEOPLE_PAGE = 60;
/** Open outgoing friend requests per person; protects others from request spam. */
const MAX_OPEN_REQUESTS = 50;
const acceptedWith = (userId: string) => ({
  acceptedAt: { not: null },
  OR: [{ requesterId: userId }, { recipientId: userId }],
});
const ownerSelect = {
  ...refSelect,
  scoreFormat: true,
  createdAt: true,
  statsLayout: true,
  favoritesLayout: true,
  shelfStyle: true,
  earlyAccess: true,
} as const;
/** Public face of profiles. Every route resolves the owner through the same visibility rule. */
@ApiTags('People')
@Controller('users')
class UsersController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(LibraryService) private readonly library: LibraryService,
    @Inject(StatsCache) private readonly statsCache: StatsCache,
    @Inject(ListsService) private readonly lists: ListsService,
    @Inject(ActivityService) private readonly activity: ActivityService,
    @Inject(MilestonesService) private readonly milestones: MilestonesService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(ShelfService) private readonly shelves: ShelfService,
  ) {}
  /** Resolves a visible profile; hidden, blocked and unknown profiles all look the same (404). */
  private async owner(req: Request, username: string, section?: PrivacySection, shell = false) {
    if (!handle.safeParse(username).success) throw new NotFoundException('Profil nicht gefunden.');
    const session = await this.auth.session(req);
    const viewerId = session?.userId ?? null;
    const owner = await this.db.user.findUnique({ where: { username }, select: ownerSelect });
    if (
      !owner ||
      !(await canView(
        this.db,
        viewerId,
        shell && owner.visibility === 'FOLLOWERS' ? { ...owner, visibility: 'PUBLIC' } : owner,
      ))
    )
      throw new NotFoundException('Profil nicht gefunden.');
    const access = await sectionAccess(this.db, viewerId, owner);
    if (section && !access[section])
      throw new ForbiddenException('Dieser Bereich ist nicht für dich freigegeben.');
    return { owner, viewerId, isSelf: owner.id === viewerId, access, session };
  }
  @Get()
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  async search(@Req() req: Request, @Query() query: unknown): Promise<UserPage> {
    const parsed = z
      .object({
        q: z.string().trim().max(60).optional(),
        page: z.coerce.number().int().min(1).max(50).default(1),
      })
      .safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Suche.');
    const session = await this.auth.session(req);
    const viewerId = session?.userId ?? null;
    const q = parsed.data.q;
    const candidates = await this.db.user.findMany({
      where: {
        visibility: { not: 'PRIVATE' },
        ...(q
          ? {
              OR: [
                { username: { contains: q.toLowerCase() } },
                { displayName: { contains: q, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      },
      orderBy: q ? { username: 'asc' } : { createdAt: 'desc' },
      take: 600,
      select: refSelect,
    });
    const visible = (
      await visibleTo(
        this.db,
        viewerId,
        candidates.map((user) => ({ ...user, visibility: 'PUBLIC' as const })),
      )
    ).filter((user) => user.id !== viewerId);
    const size = 30;
    const page = parsed.data.page;
    return {
      items: visible.slice((page - 1) * size, page * size).map((user) => ({
        ...toRef(user),
        bio:
          candidates.find((candidate) => candidate.id === user.id)?.visibility === 'PUBLIC'
            ? user.bio.slice(0, 160)
            : '',
      })),
      page,
      totalPages: Math.max(1, Math.ceil(visible.length / size)),
    };
  }
  /** Avatar or banner bytes; same visibility as the profile, immutable when versioned. */
  @Get(':id/images/:kind') async image(
    @Req() req: Request,
    @Res() res: Response,
    @Param('id') id: string,
    @Param('kind') kindParam: string,
  ) {
    const kind = imageKind.safeParse(kindParam);
    if (!kind.success || !z.uuid().safeParse(id).success) throw new NotFoundException();
    const session = await this.auth.session(req);
    const user = await this.db.user.findUnique({
      where: { id },
      select: { id: true, visibility: true },
    });
    if (
      !user ||
      !(await canView(
        this.db,
        session?.userId ?? null,
        kind.data === 'avatar' && user.visibility === 'FOLLOWERS'
          ? { ...user, visibility: 'PUBLIC' }
          : user,
      ))
    )
      throw new NotFoundException();
    const image = await this.db.userImage.findUnique({
      where: { userId_kind: { userId: id, kind: kind.data === 'avatar' ? 'AVATAR' : 'BANNER' } },
    });
    if (!image) throw new NotFoundException();
    res.setHeader('content-type', image.mime);
    res.setHeader(
      'cache-control',
      req.query.v === image.version ? 'private, max-age=31536000, immutable' : 'private, no-cache',
    );
    res.setHeader('content-security-policy', "default-src 'none'; sandbox");
    res.setHeader('content-disposition', 'inline');
    // The support and staff apps on their own (same-site) origin show avatars too.
    res.setHeader('cross-origin-resource-policy', 'same-site');
    res.end(Buffer.from(image.data));
  }
  @Get(':username') async profile(
    @Req() req: Request,
    @Param('username') username: string,
  ): Promise<PublicProfile> {
    const { owner, viewerId, isSelf, access } = await this.owner(req, username, undefined, true);
    const [followers, following, friends, relation, friendship] = await Promise.all([
      access.social ? this.db.follow.count({ where: { followingId: owner.id } }) : 0,
      access.social ? this.db.follow.count({ where: { followerId: owner.id } }) : 0,
      access.social ? this.db.friendship.count({ where: acceptedWith(owner.id) }) : 0,
      viewerId && !isSelf
        ? Promise.all([
            this.db.follow.findUnique({
              where: { followerId_followingId: { followerId: viewerId, followingId: owner.id } },
            }),
            this.db.follow.findUnique({
              where: { followerId_followingId: { followerId: owner.id, followingId: viewerId } },
            }),
            this.db.block.findUnique({
              where: { blockerId_blockedId: { blockerId: viewerId, blockedId: owner.id } },
            }),
          ])
        : Promise.resolve([null, null, null] as const),
      viewerId && !isSelf
        ? this.db.friendship.findUnique({ where: { pairKey: friendshipKey(viewerId, owner.id) } })
        : null,
    ]);
    // Role badge from a connected Hardcover account, unless switched off in the settings.
    const hardcover = await this.db.hardcoverConnection.findUnique({
      where: { userId: owner.id },
      select: { roles: true, supporter: true, showBadge: true },
    });
    const tmdb = await this.db.tmdbConnection.findUnique({
      where: { userId: owner.id },
      select: { showBadge: true, needsReauth: true },
    });
    const trakt = await this.db.traktConnection.findUnique({
      where: { userId: owner.id },
      select: { showBadge: true, needsReauth: true, tier: true },
    });
    return {
      ...toRef(owner),
      access,
      hardcoverBadge: hardcover?.showBadge
        ? hardcoverBadge(hardcover.roles, hardcover.supporter)
        : null,
      tmdbBadge:
        !!tmdb?.showBadge && !tmdb.needsReauth && (await canView(this.db, viewerId, owner)),
      traktBadge:
        trakt?.showBadge && !trakt.needsReauth && (await canView(this.db, viewerId, owner))
          ? (trakt.tier as PublicProfile['traktBadge'])
          : null,
      earlyAccess: (await canView(this.db, viewerId, owner)) ? owner.earlyAccess : null,
      verification: (await canView(this.db, viewerId, owner))
        ? await profileVerification(this.db, owner.id)
        : null,
      accent: accentOf(owner.accent),
      bio: (await canView(this.db, viewerId, owner)) ? owner.bio : '',
      bannerUrl: (await canView(this.db, viewerId, owner))
        ? imageUrl(owner.id, owner.images, 'BANNER')
        : null,
      visibility: owner.visibility,
      scoreFormat: owner.scoreFormat,
      statsLayout: statsLayoutOf(owner.statsLayout),
      favoritesLayout: favoritesLayoutOf(owner.favoritesLayout),
      shelfStyle: shelfStyleOf(owner.shelfStyle),
      createdAt: owner.createdAt.toISOString(),
      isSelf,
      followers,
      following,
      friends,
      relation: {
        following: !!relation[0],
        followedBy: !!relation[1],
        blocking: !!relation[2],
        // A quietly declined request looks unanswered to its sender and is gone for the recipient.
        friendship: !friendship
          ? 'NONE'
          : friendship.acceptedAt
            ? 'FRIENDS'
            : friendship.requesterId === viewerId
              ? 'OUTGOING'
              : friendship.declinedAt
                ? 'NONE'
                : 'INCOMING',
      },
    };
  }
  @Put(':username/follow') @HttpCode(204) async follow(
    @Req() req: Request,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    const { owner, isSelf } = await this.owner(req, username, undefined, true);
    if (isSelf) throw new BadRequestException('Du kannst dir nicht selbst folgen.');
    const created = await this.db.follow.createMany({
      data: [{ followerId: session.userId, followingId: owner.id }],
      skipDuplicates: true,
    });
    if (created.count) await this.notifications.notify(owner.id, session.userId, 'FOLLOW');
  }
  /** Accepts an open (or quietly declined) request and tells the person who asked. */
  private async accept(friendshipId: string, requesterId: string, recipientId: string) {
    const result = await this.db.friendship.updateMany({
      where: { id: friendshipId, recipientId, acceptedAt: null },
      data: { acceptedAt: new Date(), declinedAt: null },
    });
    if (!result.count) return false;
    await this.notifications.settle(recipientId, requesterId, 'FRIEND_REQUEST');
    await this.notifications.notify(requesterId, recipientId, 'FRIEND_ACCEPTED');
    return true;
  }
  @Put(':username/friendship') @HttpCode(204) async requestFriend(
    @Req() req: Request,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    const { owner, isSelf } = await this.owner(req, username, undefined, true);
    if (isSelf) throw new BadRequestException('Du kannst dir nicht selbst eine Anfrage schicken.');
    const pairKey = friendshipKey(session.userId, owner.id);
    const existing = await this.db.friendship.findUnique({ where: { pairKey } });
    if (existing?.acceptedAt) return;
    // They asked first: asking back means yes, even after declining quietly.
    if (existing && existing.recipientId === session.userId) {
      await this.accept(existing.id, existing.requesterId, session.userId);
      return;
    }
    if (existing) return;
    const open = await this.db.friendship.count({
      where: { requesterId: session.userId, acceptedAt: null },
    });
    if (open >= MAX_OPEN_REQUESTS)
      throw new BadRequestException(
        'Du hast zu viele offene Freundschaftsanfragen. Warte, bis einige beantwortet sind.',
      );
    const created = await this.db.friendship.createMany({
      data: [{ pairKey, requesterId: session.userId, recipientId: owner.id }],
      skipDuplicates: true,
    });
    if (created.count) await this.notifications.notify(owner.id, session.userId, 'FRIEND_REQUEST');
  }
  @Patch(':username/friendship') @HttpCode(204) async acceptFriend(
    @Req() req: Request,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    const owner = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    if (!owner || !(await canView(this.db, session.userId, { ...owner, visibility: 'PUBLIC' })))
      throw new NotFoundException('Anfrage nicht gefunden.');
    const request = await this.db.friendship.findFirst({
      where: { requesterId: owner.id, recipientId: session.userId, acceptedAt: null },
      select: { id: true },
    });
    if (!request || !(await this.accept(request.id, owner.id, session.userId)))
      throw new NotFoundException('Anfrage nicht gefunden.');
  }
  @Delete(':username/friendship') @HttpCode(204) async removeFriend(
    @Req() req: Request,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    const owner = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    if (!owner) return;
    const pairKey = friendshipKey(session.userId, owner.id);
    const row = await this.db.friendship.findUnique({ where: { pairKey } });
    if (!row) return;
    if (!row.acceptedAt && row.recipientId === session.userId) {
      // Declining stays quiet: the sender is not told and cannot re-send.
      await this.db.friendship.updateMany({
        where: { id: row.id, acceptedAt: null },
        data: { declinedAt: new Date() },
      });
      await this.notifications.settle(session.userId, owner.id, 'FRIEND_REQUEST');
      return;
    }
    // Withdrawing an own request or ending a friendship.
    await this.db.friendship.deleteMany({ where: { pairKey } });
    // A withdrawn request no longer counts on the bell of the person who was asked.
    if (!row.acceptedAt)
      await this.notifications.settle(owner.id, session.userId, 'FRIEND_REQUEST');
  }
  @Delete(':username/follow') @HttpCode(204) async unfollow(
    @Req() req: Request,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    const owner = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    if (owner)
      await this.db.follow.deleteMany({
        where: { followerId: session.userId, followingId: owner.id },
      });
  }
  /** Blocking hides both profiles from each other and ends following in both directions. */
  @Put(':username/block') @HttpCode(204) async block(
    @Req() req: Request,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    const owner = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    if (!owner || owner.id === session.userId) return;
    await this.db.$transaction([
      this.db.block.upsert({
        where: { blockerId_blockedId: { blockerId: session.userId, blockedId: owner.id } },
        create: { blockerId: session.userId, blockedId: owner.id },
        update: {},
      }),
      this.db.follow.deleteMany({
        where: {
          OR: [
            { followerId: session.userId, followingId: owner.id },
            { followerId: owner.id, followingId: session.userId },
          ],
        },
      }),
      this.db.friendship.deleteMany({
        where: { pairKey: friendshipKey(session.userId, owner.id) },
      }),
    ]);
    await this.notifications.forget(session.userId, owner.id);
  }
  @Delete(':username/block') @HttpCode(204) async unblock(
    @Req() req: Request,
    @Param('username') username: string,
  ) {
    const session = await this.auth.require(req);
    const owner = await this.db.user.findUnique({ where: { username }, select: { id: true } });
    if (owner)
      await this.db.block.deleteMany({ where: { blockerId: session.userId, blockedId: owner.id } });
  }
  private async people(
    req: Request,
    username: string,
    direction: 'followers' | 'following' | 'friends',
  ) {
    const { owner, viewerId } = await this.owner(req, username, 'social');
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(100)
      .default(1)
      .parse(req.query.page ?? 1);
    const users =
      direction === 'friends'
        ? (
            await this.db.friendship.findMany({
              where: acceptedWith(owner.id),
              orderBy: { acceptedAt: 'desc' },
              take: 2000,
              select: {
                requesterId: true,
                requester: { select: refSelect },
                recipient: { select: refSelect },
              },
            })
          ).map((row) => (row.requesterId === owner.id ? row.recipient : row.requester))
        : (
            await this.db.follow.findMany({
              where:
                direction === 'followers' ? { followingId: owner.id } : { followerId: owner.id },
              orderBy: { createdAt: 'desc' },
              take: 2000,
              select: {
                follower: { select: refSelect },
                following: { select: refSelect },
              },
            })
          ).map((row) => (direction === 'followers' ? row.follower : row.following));
    // Only people the viewer may see are listed.
    const visible = await visibleTo(this.db, viewerId, users);
    return {
      items: visible
        .slice((page - 1) * PEOPLE_PAGE, page * PEOPLE_PAGE)
        .map((user) => ({ ...toRef(user), bio: '' })),
      page,
      totalPages: Math.max(1, Math.ceil(visible.length / PEOPLE_PAGE)),
    } satisfies UserPage;
  }
  @Get(':username/followers') followers(@Req() req: Request, @Param('username') username: string) {
    return this.people(req, username, 'followers');
  }
  @Get(':username/following') following(@Req() req: Request, @Param('username') username: string) {
    return this.people(req, username, 'following');
  }
  @Get(':username/friends') friendsOf(@Req() req: Request, @Param('username') username: string) {
    return this.people(req, username, 'friends');
  }
  @Get(':username/library') async libraryList(
    @Req() req: Request,
    @Param('username') username: string,
    @Query() query: unknown,
  ) {
    const favoriteOnly = z.object({ favorite: z.literal('true') }).safeParse(query).success;
    const { owner, viewerId, isSelf, access } = await this.owner(
      req,
      username,
      favoriteOnly ? 'favorites' : 'library',
    );
    const result = await this.library.list(
      owner.id,
      query,
      requestLanguage(req),
      !isSelf,
      await entryAudience(this.db, viewerId, owner.id),
    );
    if (!isSelf)
      result.items = result.items.map((entry) => ({
        ...entry,
        ...(!access.favorites ? { favorite: false } : {}),
        ...(!access.library
          ? {
              shared: undefined,
              status: null,
              rating: null,
              startedAt: null,
              completedAt: null,
              progress: undefined,
              watchCount: undefined,
              rewatchCount: 0,
            }
          : {}),
      }));
    return result;
  }
  @Get(':username/facets') async facets(
    @Req() req: Request,
    @Param('username') username: string,
    @Query('type') typeParam: unknown,
  ) {
    const { owner, viewerId, isSelf, access } = await this.owner(req, username, 'library');
    const type = z.enum(['MOVIE', 'TV']).optional().safeParse(typeParam);
    if (!type.success) throw new BadRequestException('Ungültiger Medientyp.');
    const result = await this.library.facets(
      owner.id,
      type.data,
      requestLanguage(req),
      !isSelf,
      await entryAudience(this.db, viewerId, owner.id),
    );
    if (!access.favorites) result.favorites = 0;
    return result;
  }
  /**
   * Taste comparison with a visible profile. Needs a signed-in viewer and the library section;
   * the other side only contributes titles released to the viewer (same rule as the library).
   */
  @Get(':username/compare') async compare(
    @Req() req: Request,
    @Param('username') username: string,
  ): Promise<TasteComparison> {
    const session = await this.auth.require(req);
    const { owner, viewerId, isSelf } = await this.owner(req, username, 'library');
    if (isSelf) throw new BadRequestException('Vergleiche dich mit einem anderen Profil.');
    const language = requestLanguage(req);
    const audience = await entryAudience(this.db, viewerId, owner.id);
    const select = { mediaId: true, rating: true, media: { select: { type: true } } } as const;
    const [mineRows, theirRows] = await Promise.all([
      this.db.userMediaEntry.findMany({
        where: { userId: session.userId, status: { not: null } },
        select,
      }),
      this.db.userMediaEntry.findMany({
        where: { userId: owner.id, status: { not: null }, visibility: { in: audience } },
        select,
      }),
    ]);
    const flat = (rows: typeof mineRows): ComparedEntry[] =>
      rows.map((row) => ({ mediaId: row.mediaId, type: row.media.type, rating: row.rating }));
    // Favourite-only rows have no status but still mean "already known" for suggestions.
    const known = await this.db.userMediaEntry.findMany({
      where: { userId: session.userId, status: null },
      select: { mediaId: true },
    });
    const mine = flat(mineRows);
    const result = compareRatings(mine, flat(theirRows), new Set(known.map((row) => row.mediaId)));
    const ids = [
      ...new Set([
        ...result.agree.map((pair) => pair.mediaId),
        ...result.disagree.map((pair) => pair.mediaId),
        ...result.forYou.map((item) => item.mediaId),
      ]),
    ];
    const allIds = [...new Set([...mineRows, ...theirRows].map((row) => row.mediaId))];
    const [media, names, genreRows] = await Promise.all([
      ids.length
        ? this.db.media.findMany({ where: { id: { in: ids } }, include: mediaInclude(language) })
        : Promise.resolve([]),
      this.catalog.genreLookup(language),
      allIds.length
        ? this.db.mediaGenre.findMany({
            where: { mediaId: { in: allIds } },
            select: { mediaId: true, genreId: true },
          })
        : Promise.resolve([]),
    ]);
    const cards = new Map(media.map((item) => [item.id, mediaCard(item, names)]));
    const genres = new Map<string, string[]>();
    for (const row of genreRows) {
      const name = names.get(row.genreId);
      if (!name) continue;
      const list = genres.get(row.mediaId) ?? [];
      if (!list.includes(name)) list.push(name);
      genres.set(row.mediaId, list);
    }
    const mineTop = topGenres(
      genres,
      mineRows.map((row) => row.mediaId),
    );
    const theirTop = topGenres(
      genres,
      theirRows.map((row) => row.mediaId),
    );
    const titles = (pairs: Pair[]) =>
      pairs.flatMap((pair) => {
        const card = cards.get(pair.mediaId);
        return card ? [{ media: card, mine: pair.mine, theirs: pair.theirs }] : [];
      });
    return {
      user: toRef(owner),
      sharedTitles: result.sharedTitles,
      sharedRated: result.sharedRated,
      byType: result.byType,
      minimum: COMPARE_MINIMUM,
      match: result.match,
      offset: result.offset,
      agree: titles(result.agree),
      disagree: titles(result.disagree),
      forYou: result.forYou.flatMap((item) => {
        const card = cards.get(item.mediaId);
        return card ? [{ media: card, theirs: item.theirs }] : [];
      }),
      genres: {
        shared: mineTop.filter((genre) => theirTop.includes(genre)),
        mine: mineTop,
        theirs: theirTop,
      },
    };
  }
  /**
   * Playful duel with a visible profile: head-to-head numbers (stats release), library overlap
   * and mutual tips (library release, released titles only) and favourite people (favourites).
   */
  @Get(':username/versus') async versus(
    @Req() req: Request,
    @Param('username') username: string,
  ): Promise<ProfileVersus> {
    const session = await this.auth.require(req);
    const { owner, viewerId, isSelf, access } = await this.owner(req, username);
    if (isSelf) throw new BadRequestException('Vergleiche dich mit einem anderen Profil.');
    const language = requestLanguage(req);
    const audience = await entryAudience(this.db, viewerId, owner.id);
    const me = await this.db.user.findUniqueOrThrow({
      where: { id: session.userId },
      select: refSelect,
    });
    const [mineStats, theirStats] = await Promise.all([
      this.statsCache.get(session.userId, language),
      access.stats
        ? this.statsCache.get(owner.id, language, { publicOnly: true, audience })
        : Promise.resolve(null),
    ]);
    const select = { mediaId: true, status: true, rating: true, favorite: true } as const;
    const listed = { OR: [{ status: { not: null } }, { favorite: true }] };
    const [mineRows, theirRows, mineEntities, theirEntities] = await Promise.all([
      access.library
        ? this.db.userMediaEntry.findMany({ where: { userId: session.userId, ...listed }, select })
        : Promise.resolve([]),
      access.library
        ? this.db.userMediaEntry.findMany({
            where: { userId: owner.id, ...listed, visibility: { in: audience } },
            select,
          })
        : Promise.resolve([]),
      access.favorites
        ? this.db.favoriteEntity.findMany({
            where: { userId: session.userId },
            orderBy: favoriteEntityOrderBy,
            take: 500,
          })
        : Promise.resolve([]),
      access.favorites
        ? this.db.favoriteEntity.findMany({
            where: { userId: owner.id },
            orderBy: favoriteEntityOrderBy,
            take: 500,
          })
        : Promise.resolve([]),
    ]);
    const overlap = access.library ? versusLibrary(mineRows, theirRows, access.favorites) : null;
    const ids = overlap
      ? [
          ...new Set([
            ...overlap.bothPlanned,
            ...overlap.bothFavorites,
            ...overlap.tipsForMe.map((tip) => tip.mediaId),
            ...overlap.tipsForThem.map((tip) => tip.mediaId),
          ]),
        ]
      : [];
    const [media, names] = await Promise.all([
      ids.length
        ? this.db.media.findMany({ where: { id: { in: ids } }, include: mediaInclude(language) })
        : Promise.resolve([]),
      this.catalog.genreLookup(language),
    ]);
    const cards = new Map(media.map((item) => [item.id, mediaCard(item, names)]));
    const cardsOf = (list: string[]) =>
      list.flatMap((id) => (cards.has(id) ? [cards.get(id)!] : []));
    const tipsOf = (list: { mediaId: string; score: number }[]) =>
      list.flatMap((tip) =>
        cards.has(tip.mediaId) ? [{ media: cards.get(tip.mediaId)!, score: tip.score }] : [],
      );
    const people = access.favorites ? versusPeople(mineEntities, theirEntities) : null;
    return {
      me: toRef(me),
      them: toRef(owner),
      access: { stats: access.stats, library: access.library, favorites: access.favorites },
      rounds: versusRounds(mineStats, theirStats, access.favorites),
      library: overlap
        ? {
            mine: overlap.mine,
            theirs: overlap.theirs,
            shared: overlap.shared,
            bothPlanned: cardsOf(overlap.bothPlanned),
            tipsForMe: tipsOf(overlap.tipsForMe),
            tipsForThem: tipsOf(overlap.tipsForThem),
            bothFavorites: cardsOf(overlap.bothFavorites),
          }
        : null,
      people: people
        ? {
            shared: people.shared.map(serializeFavorite),
            mineOnly: people.mineOnly,
            theirsOnly: people.theirsOnly,
            discover: people.discover.map(serializeFavorite),
          }
        : null,
    };
  }
  @Get(':username/stats')
  @ApiQuery({ name: 'type', required: false, enum: ['MOVIE', 'TV'] })
  async stats(
    @Req() req: Request,
    @Param('username') username: string,
    @Query('type') typeParam: unknown,
  ) {
    const { owner, viewerId, isSelf, access } = await this.owner(req, username, 'stats');
    const type = z.enum(['MOVIE', 'TV']).optional().safeParse(typeParam);
    if (!type.success) throw new BadRequestException('Ungültiger Medientyp.');
    const result = await this.statsCache.get(owner.id, requestLanguage(req), {
      publicOnly: !isSelf,
      audience: await entryAudience(this.db, viewerId, owner.id),
      type: type.data,
    });
    if (!access.library) {
      result.boxOffice.best = null;
      result.boxOffice.worst = null;
    }
    if (!access.favorites) result.favorites = 0;
    return result;
  }
  /** Reading statistics; like film statistics they need the stats section, books their audience. */
  @Get(':username/book-stats') async bookStats(
    @Req() req: Request,
    @Param('username') username: string,
  ): Promise<BookStats> {
    const { owner, viewerId } = await this.owner(req, username, 'stats');
    const result = await bookStats(
      this.db,
      owner.id,
      await entryAudience(this.db, viewerId, owner.id),
    );
    const access = await sectionAccess(this.db, viewerId, owner);
    if (!access.favorites) result.favorites = 0;
    return result;
  }
  /**
   * Where the visible figures fall among all members with a value. Reads one precomputed row per
   * figure (anonymous percentile limits, refreshed nightly), so the cost does not grow with users.
   */
  @Get(':username/ranking') async ranking(
    @Req() req: Request,
    @Param('username') username: string,
  ): Promise<CommunityRanking> {
    const { owner, viewerId, isSelf } = await this.owner(req, username, 'stats');
    const audience = await entryAudience(this.db, viewerId, owner.id);
    const [stats, books, rows] = await Promise.all([
      this.statsCache.get(owner.id, requestLanguage(req), { publicOnly: !isSelf, audience }),
      bookStats(this.db, owner.id, audience),
      this.db.statsDistribution.findMany(),
    ]);
    const values: Record<RankMetric, number | null> = {
      movies: stats.byType.MOVIE.unique,
      episodes: stats.byType.TV.unique,
      minutes: stats.watchMinutes,
      rated: stats.rated,
      books: books.completed,
      // Means compare only from ten ratings on, like the distribution behind them.
      meanScore: stats.rated >= 10 ? stats.meanScore : null,
    };
    const byMetric = new Map(rows.map((row) => [row.metric, row]));
    return {
      ranks: rankMetrics.flatMap((metric) => {
        const value = values[metric];
        if (value === null || value <= 0) return [];
        const row = byMetric.get(metric);
        const population = row?.population ?? 0;
        return [
          {
            metric,
            value,
            below:
              row && population >= RANK_MIN_POPULATION ? shareBelow(row.thresholds, value) : null,
            population,
          },
        ];
      }),
      updatedAt:
        rows.length > 0
          ? new Date(Math.max(...rows.map((row) => row.updatedAt.getTime()))).toISOString()
          : null,
    };
  }
  /** Badges follow the statistics release; lists and followers also need their own section. */
  @Get(':username/milestones') async userMilestones(
    @Req() req: Request,
    @Param('username') username: string,
  ): Promise<MilestoneSummary> {
    const { owner, viewerId, isSelf, access, session } = await this.owner(req, username, 'stats');
    return this.milestones.summary(owner.id, {
      publicOnly: !isSelf,
      audience: await entryAudience(this.db, viewerId, owner.id),
      viewer: session,
      lists: access.lists,
      social: access.social,
    });
  }
  /**
   * Aura of a profile: same audience as the profile itself, because every input is public content
   * or resonance on it (see `UserAuraSignal`). The rank comes from the nightly ranking and is only
   * shown while the profile may appear there.
   */
  @Get(':username/aura') async aura(
    @Req() req: Request,
    @Param('username') username: string,
  ): Promise<AuraSummary> {
    const { owner } = await this.owner(req, username);
    const [[signal], ranking] = await Promise.all([
      this.db.$queryRaw<AuraSignal[]>`
        SELECT * FROM "UserAuraSignal" WHERE "userId" = ${owner.id}::uuid`,
      this.db.userRanking.findUnique({
        where: { userId: owner.id },
        select: { auraRank: true },
      }),
    ]);
    const { parts, points } = auraBreakdown(signal ?? {});
    const privacy = privacyOf(owner.privacy);
    const listed =
      owner.visibility === 'PUBLIC' && privacy.library === 'PUBLIC' && privacy.stats === 'PUBLIC';
    return {
      points,
      ...auraLevel(points),
      parts,
      rank: listed ? (ranking?.auraRank ?? null) : null,
    };
  }
  @Get(':username/favorites') async favorites(
    @Req() req: Request,
    @Param('username') username: string,
  ) {
    const { owner } = await this.owner(req, username, 'favorites');
    const rows = await this.db.favoriteEntity.findMany({
      where: { userId: owner.id },
      orderBy: favoriteEntityOrderBy,
      take: 500,
    });
    return { items: rows.map(serializeFavorite) };
  }
  /** The four films, series and books on the shelf; as visible as the favourites. */
  @Get(':username/shelf') async shelf(
    @Req() req: Request,
    @Param('username') username: string,
  ): Promise<ProfileShelf> {
    const { owner, viewerId, access } = await this.owner(req, username, 'favorites');
    return this.shelves.read(owner, {
      userId: viewerId,
      library: access.library,
      language: requestLanguage(req),
    });
  }
  @Get(':username/lists') async customLists(
    @Req() req: Request,
    @Param('username') username: string,
  ) {
    const { owner, viewerId, isSelf } = await this.owner(req, username, 'lists');
    return {
      items: await this.lists.summaries(
        owner.id,
        !isSelf,
        await entryAudience(this.db, viewerId, owner.id),
      ),
    };
  }
  @Get(':username/lists/:id') async customList(
    @Req() req: Request,
    @Param('username') username: string,
    @Param('id') id: string,
  ) {
    const { owner, viewerId, isSelf, access } = await this.owner(req, username, 'lists');
    return this.lists.detail(
      owner.id,
      id,
      requestLanguage(req),
      !isSelf,
      await entryAudience(this.db, viewerId, owner.id),
      access.library,
    );
  }
  @Get(':username/activity') async userActivity(
    @Req() req: Request,
    @Param('username') username: string,
    @Query('before') beforeParam: unknown,
  ) {
    const { owner, viewerId } = await this.owner(req, username, 'activity');
    const before = z.iso.datetime().optional().safeParse(beforeParam);
    if (!before.success) throw new BadRequestException('Ungültiger Zeitpunkt.');
    return this.activity.feed(
      viewerId,
      { userIds: [owner.id] },
      before.data ? new Date(before.data) : undefined,
      requestLanguage(req),
    );
  }
}
@Module({
  imports: [
    AuthModule,
    LibraryModule,
    ListsModule,
    ActivityModule,
    MilestonesModule,
    NotificationsModule,
    CatalogModule,
    ShelfModule,
  ],
  controllers: [UsersController],
})
export class UsersModule {}
