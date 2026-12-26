import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  Optional,
  Query,
  Req,
} from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  auraBreakdown,
  type AuraSignal,
  rankingCategories,
  rankingQueryInput,
  titleRankingCategories,
  titleRankingQueryInput,
  type TitleRankingCategory,
  type TitleRankingPage,
  type TitleRankingQuery,
  trackingStatus,
  type RankingCategory,
  type RankingQuery,
  type SiteStats,
  type SiteStatsDailyPoint,
  type SiteStatsMonthlyPoint,
  type TrackingStatus,
  type UserRankingItem,
  type UserRankingPage,
} from '@taleshelf/contracts';
import {
  buildAnalyticsRefresh,
  buildSiteCommunityStats,
  nextNightlyRefresh,
  type RawDailySignalPoint,
  storedSiteCommunityStats,
  type SiteCommunityDailyRow,
  type SiteCommunitySignalRow,
  type SiteStatsSignalRow,
  type UserRankingSignalRow,
} from '@taleshelf/utils';
import { refreshMediaStats } from '@taleshelf/database';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import { DB, type PrismaClient } from '../platform.js';
import { privacyOf, refSelect, toRef, visibleTo } from '../users/access.js';
import { verifiedUserIds } from '../verification/badges.js';

const RANKING_PAGE_SIZE = 50;

const categoryRankField: Record<
  RankingCategory,
  | 'watchTimeRank'
  | 'moviesRank'
  | 'showsRank'
  | 'episodesRank'
  | 'ratingsRank'
  | 'reviewsRank'
  | 'auraRank'
> = {
  watchTime: 'watchTimeRank',
  movies: 'moviesRank',
  shows: 'showsRank',
  episodes: 'episodesRank',
  ratings: 'ratingsRank',
  reviews: 'reviewsRank',
  aura: 'auraRank',
};
/** Sort key behind each rank, so ties keep a stable, meaningful order. */
const categoryValueField: Record<RankingCategory, 'watchMinutes' | 'auraPoints'> = {
  watchTime: 'watchMinutes',
  movies: 'watchMinutes',
  shows: 'watchMinutes',
  episodes: 'watchMinutes',
  ratings: 'watchMinutes',
  reviews: 'watchMinutes',
  aura: 'auraPoints',
};

/**
 * Adds Aura points to the ranking rows: counts from `UserAuraSignal` for exactly these members,
 * points from the shared contracts formula (the profile uses the same one).
 */
export async function withAuraPoints<T extends { userId: string }>(
  db: Pick<PrismaClient, '$queryRaw'>,
  rows: T[],
): Promise<(T & { auraPoints: number })[]> {
  if (!rows.length) return [];
  const signals = await db.$queryRaw<(AuraSignal & { userId: string })[]>`
    SELECT * FROM "UserAuraSignal" WHERE "userId" = ANY(${rows.map((row) => row.userId)}::uuid[])`;
  const points = new Map(signals.map((row) => [row.userId, auraBreakdown(row).points]));
  return rows.map((row) => ({ ...row, auraPoints: points.get(row.userId) ?? 0 }));
}

const titleRankField: Record<
  TitleRankingCategory,
  'watchedRank' | 'scoreRank' | 'favoritesRank' | 'membersRank'
> = {
  watched: 'watchedRank',
  score: 'scoreRank',
  favorites: 'favoritesRank',
  members: 'membersRank',
};

function isPublicRankingEligible(user: { visibility: string; privacy: unknown }) {
  if (user.visibility !== 'PUBLIC') return false;
  const privacy = privacyOf(user.privacy);
  return privacy.library === 'PUBLIC' && privacy.stats === 'PUBLIC';
}

type RankingRecord = Omit<UserRankingItem, 'rank' | 'user' | 'verified'> & {
  user: Parameters<typeof toRef>[0];
};
function rankingItem(row: RankingRecord, rank: number): UserRankingItem {
  return {
    rank,
    user: toRef(row.user),
    watchMinutes: row.watchMinutes,
    movieMinutes: row.movieMinutes,
    tvMinutes: row.tvMinutes,
    moviesCount: row.moviesCount,
    showsCount: row.showsCount,
    episodesCount: row.episodesCount,
    entriesCount: row.entriesCount,
    ratingsCount: row.ratingsCount,
    meanScore: row.meanScore,
    reviewsCount: row.reviewsCount,
    auraPoints: row.auraPoints,
    verified: false,
  };
}
/** Marks verified accounts among ranking items (badge next to the name). */
async function withVerified(db: PrismaClient, items: (UserRankingItem & { userId: string })[]) {
  const verified = await verifiedUserIds(
    db,
    items.map((item) => item.userId),
  );
  return items.map(({ userId, ...item }): UserRankingItem => ({
    ...item,
    verified: verified.has(userId),
  }));
}

@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Optional() @Inject(CatalogService) private readonly catalog?: CatalogService,
  ) {}

  /**
   * Populates `SiteStatsSnapshot`, `SiteStatsHistory`, and `UserRanking` from the read-only
   * aggregate views. Scheduled nightly at 02:00 UTC by the worker, and run once if uninitialized.
   */
  private pending: Promise<Awaited<ReturnType<AnalyticsService['runRefresh']>>> | null = null;

  /**
   * Fallback for an empty or stale snapshot on first read; the worker keeps the tables fresh
   * at startup and nightly at 02:00 UTC. Concurrent requests share one run.
   */
  refresh(now = Date.now()) {
    this.pending ??= this.runRefresh(now).finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  private async runRefresh(now: number) {
    const [siteRows, communityRows, communityDays, dailyRows, rankingRows] = await Promise.all([
      this.db.$queryRaw<SiteStatsSignalRow[]>`SELECT * FROM "SiteStatsSignal"`,
      this.db.$queryRaw<SiteCommunitySignalRow[]>`SELECT * FROM "SiteCommunitySignal"`,
      this.db.$queryRaw<SiteCommunityDailyRow[]>`SELECT * FROM "SiteCommunityDailySignal"`,
      this.db.$queryRaw<RawDailySignalPoint[]>`SELECT * FROM "SiteStatsDailySignal"`,
      this.db.$queryRaw<UserRankingSignalRow[]>`SELECT * FROM "UserRankingSignal"`,
    ]);
    const { snapshot, history, ranked, day, updatedAt } = buildAnalyticsRefresh(
      siteRows[0],
      buildSiteCommunityStats(communityRows[0], communityDays, now),
      dailyRows,
      await withAuraPoints(this.db, rankingRows),
      now,
    );
    const rankedIds = ranked.map((row) => row.userId);
    const [saved] = await this.db.$transaction([
      this.db.siteStatsSnapshot.upsert({
        where: { id: 'global' },
        create: { id: 'global', ...snapshot },
        update: snapshot,
      }),
      this.db.siteStatsHistory.upsert({
        where: { day },
        create: { day, ...history },
        update: history,
      }),
      this.db.userRanking.deleteMany({
        where: rankedIds.length ? { userId: { notIn: rankedIds } } : {},
      }),
      ...ranked.map((row) =>
        this.db.userRanking.upsert({
          where: { userId: row.userId },
          create: { ...row, updatedAt },
          update: { ...row, updatedAt },
        }),
      ),
    ]);
    return saved;
  }

  private async ensureSnapshot(viewerId: string | null) {
    let snapshot = await this.db.siteStatsSnapshot.findUnique({ where: { id: 'global' } });
    // Missing altogether, or stored before the community numbers were part of it.
    if (!snapshot || !storedSiteCommunityStats(snapshot.community)) return this.refresh();
    // If the worker booted on an empty database before the first entry was added, seed once.
    if (
      snapshot.entriesTotal === 0 &&
      (await this.db.userMediaEntry.count({ where: { status: { not: null } }, take: 1 })) > 0
    )
      return this.refresh();
    // If a newly active public user is not yet in the precomputed ranking table, seed once.
    if (viewerId) {
      const existing = await this.db.userRanking.findUnique({
        where: { userId: viewerId },
        select: { userId: true },
      });
      if (!existing) {
        const [viewer, hasPublicEntry] = await Promise.all([
          this.db.user.findUnique({
            where: { id: viewerId },
            select: { visibility: true, privacy: true },
          }),
          this.db.userMediaEntry.count({
            where: {
              userId: viewerId,
              visibility: 'PUBLIC',
              updatedAt: { gt: snapshot.updatedAt },
              OR: [{ status: { not: null } }, { rating: { not: null } }],
            },
            take: 1,
          }),
        ]);
        if (viewer && isPublicRankingEligible(viewer) && hasPublicEntry > 0)
          snapshot = await this.refresh();
      }
    }
    return snapshot;
  }

  async siteStats(viewerId: string | null, language = 'de-DE'): Promise<SiteStats> {
    const snapshot = await this.ensureSnapshot(viewerId);
    const [names, historyRows, leaderRows] = await Promise.all([
      this.catalog
        ? this.catalog.genreLookup(language)
        : Promise.resolve(new Map<string, string>()),
      this.db.siteStatsHistory.findMany({ orderBy: { day: 'desc' }, take: 90 }),
      this.db.userRanking.findMany({
        where: { watchTimeRank: { not: null } },
        orderBy: [{ watchTimeRank: 'asc' }, { watchMinutes: 'desc' }, { userId: 'asc' }],
        take: 15,
        include: { user: { select: refSelect } },
      }),
    ]);
    const stillPublic = leaderRows.filter((row) => isPublicRankingEligible(row.user));
    const allowedUsers = new Set(
      (
        await visibleTo(
          this.db,
          viewerId,
          stillPublic.map((row) => ({ id: row.userId, visibility: 'PUBLIC' as const })),
        )
      ).map((user) => user.id),
    );
    const leaders = await withVerified(
      this.db,
      stillPublic
        .filter((row) => allowedUsers.has(row.userId))
        .slice(0, 5)
        .map((row) => ({ ...rankingItem(row, row.watchTimeRank!), userId: row.userId })),
    );
    const rawGenres = Array.isArray(snapshot.genres)
      ? (snapshot.genres as { id: string; entries: number; meanScore: number | null }[])
      : [];
    const genreMap = new Map<
      string,
      { id: string; name: string; entries: number; weightedSum: number; ratedEntries: number }
    >();
    for (const item of rawGenres) {
      const name = names.get(item.id) ?? item.id;
      const existing = genreMap.get(name);
      if (existing) {
        existing.entries += item.entries;
        if (item.meanScore !== null) {
          existing.weightedSum += item.meanScore * item.entries;
          existing.ratedEntries += item.entries;
        }
      } else {
        genreMap.set(name, {
          id: item.id,
          name,
          entries: item.entries,
          weightedSum: item.meanScore !== null ? item.meanScore * item.entries : 0,
          ratedEntries: item.meanScore !== null ? item.entries : 0,
        });
      }
    }
    const genres = [...genreMap.values()]
      .map((item) => ({
        id: item.id,
        name: item.name,
        entries: item.entries,
        meanScore: item.ratedEntries > 0 ? Math.round(item.weightedSum / item.ratedEntries) : null,
      }))
      .sort((a, b) => b.entries - a.entries || a.name.localeCompare(b.name))
      .slice(0, 12);
    const rawStatuses = Array.isArray(snapshot.statuses)
      ? (snapshot.statuses as {
          status: TrackingStatus;
          count: number;
          movies: number;
          shows: number;
        }[])
      : [];
    const statusByKey = new Map(rawStatuses.map((item) => [item.status, item]));
    const statuses = trackingStatus.options.map((status) => ({
      status,
      count: statusByKey.get(status)?.count ?? 0,
      movies: statusByKey.get(status)?.movies ?? 0,
      shows: statusByKey.get(status)?.shows ?? 0,
    }));
    const rawScores = Array.isArray(snapshot.scores)
      ? (snapshot.scores as { bucket: number; count: number }[])
      : [];
    const scoreByBucket = new Map(rawScores.map((item) => [item.bucket, item.count]));
    const scores = Array.from({ length: 10 }, (_, index) => {
      const bucket = (index + 1) * 10;
      return { bucket, count: scoreByBucket.get(bucket) ?? 0 };
    });
    return {
      totals: {
        users: snapshot.usersTotal,
        users30d: snapshot.users30d,
        publicUsers: snapshot.publicUsers,
        media: snapshot.mediaTotal,
        moviesCatalog: snapshot.moviesCatalog,
        showsCatalog: snapshot.showsCatalog,
        episodesCatalog: snapshot.episodesCatalog,
        entries: snapshot.entriesTotal,
        entries30d: snapshot.entries30d,
        movieEntries: snapshot.movieEntries,
        tvEntries: snapshot.tvEntries,
        favorites: snapshot.favoritesTotal,
        movieViews: snapshot.movieViewsTotal,
        episodeViews: snapshot.episodeViewsTotal,
        views30d: snapshot.views30d,
        watchMinutes: snapshot.watchMinutesTotal,
        movieMinutes: snapshot.movieMinutesTotal,
        tvMinutes: snapshot.tvMinutesTotal,
        watchMinutes30d: snapshot.watchMinutes30d,
        ratings: snapshot.ratingsTotal,
        meanScore: snapshot.meanScore,
      },
      community:
        storedSiteCommunityStats(snapshot.community) ?? buildSiteCommunityStats(undefined, []),
      scores,
      statuses,
      genres,
      daily: (Array.isArray(snapshot.daily)
        ? snapshot.daily
        : []) as unknown as SiteStatsDailyPoint[],
      monthly: (Array.isArray(snapshot.monthly)
        ? snapshot.monthly
        : []) as unknown as SiteStatsMonthlyPoint[],
      history: historyRows.reverse().map((row) => ({
        day: row.day.toISOString().slice(0, 10),
        usersTotal: row.usersTotal,
        entriesTotal: row.entriesTotal,
        movieViewsTotal: row.movieViewsTotal,
        episodeViewsTotal: row.episodeViewsTotal,
        watchMinutesTotal: row.watchMinutesTotal,
        ratingsTotal: row.ratingsTotal,
        reviewsTotal: row.reviewsTotal,
        postsTotal: row.postsTotal,
      })),
      leaders,
      updatedAt: snapshot.updatedAt.toISOString(),
      nextUpdateAt: nextNightlyRefresh().toISOString(),
    };
  }

  private pendingTitles: Promise<number> | null = null;
  /** Seeds `MediaStats` once if the worker has not filled it yet but public entries exist. */
  private async ensureMediaStats() {
    const [stats, entry] = await Promise.all([
      this.db.mediaStats.findFirst({ select: { updatedAt: true }, orderBy: { updatedAt: 'desc' } }),
      this.db.userMediaEntry.findFirst({ where: { visibility: 'PUBLIC' }, select: { id: true } }),
    ]);
    if (stats || !entry) return stats?.updatedAt ?? null;
    this.pendingTitles ??= refreshMediaStats(this.db).finally(() => {
      this.pendingTitles = null;
    });
    await this.pendingTitles;
    return (
      (
        await this.db.mediaStats.findFirst({
          select: { updatedAt: true },
          orderBy: { updatedAt: 'desc' },
        })
      )?.updatedAt ?? null
    );
  }

  async titleRankings(query: TitleRankingQuery, language: string): Promise<TitleRankingPage> {
    const updatedAt = await this.ensureMediaStats();
    const { type, category, page } = query;
    const rankField = titleRankField[category];
    const where = { type, [rankField]: { not: null } };
    const totalRanked = await this.db.mediaStats.count({ where });
    const totalPages = Math.max(1, Math.ceil(totalRanked / RANKING_PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const [rows, names] = await Promise.all([
      this.db.mediaStats.findMany({
        where,
        orderBy: [{ [rankField]: 'asc' }, { watchers: 'desc' }, { mediaId: 'asc' }],
        skip: (safePage - 1) * RANKING_PAGE_SIZE,
        take: RANKING_PAGE_SIZE,
        include: { media: { include: mediaInclude(language) } },
      }),
      this.catalog
        ? this.catalog.genreLookup(language)
        : Promise.resolve(new Map<string, string>()),
    ]);
    return {
      type,
      category,
      items: rows.map((row) => ({
        rank: row[rankField]!,
        media: mediaCard(row.media, names),
        members: row.members,
        watchers: row.watchers,
        views: row.views,
        ratings: row.ratings,
        meanScore: row.meanScore,
        weightedScore: row.weightedScore,
        favorites: row.favorites,
      })),
      page: safePage,
      totalPages,
      totalRanked,
      updatedAt: updatedAt?.toISOString() ?? null,
    };
  }

  async rankings(viewerId: string | null, query: RankingQuery): Promise<UserRankingPage> {
    const snapshot = await this.ensureSnapshot(viewerId);
    const { category, page } = query;
    const rankField = categoryRankField[category];
    const rows = await this.db.userRanking.findMany({
      where: { [rankField]: { not: null } },
      orderBy: [
        { [rankField]: 'asc' },
        { [categoryValueField[category]]: 'desc' },
        { userId: 'asc' },
      ],
      take: 1000,
      include: { user: { select: refSelect } },
    });
    const currentlyPublic = rows.filter((row) => isPublicRankingEligible(row.user));
    const allowedIds = new Set(
      (
        await visibleTo(
          this.db,
          viewerId,
          currentlyPublic.map((row) => ({ id: row.userId, visibility: 'PUBLIC' as const })),
        )
      ).map((user) => user.id),
    );
    const visibleItems = currentlyPublic
      .filter((row) => allowedIds.has(row.userId))
      .map((row) => ({ ...rankingItem(row, row[rankField]!), userId: row.userId }));
    let me: UserRankingPage['me'] = null;
    if (viewerId) {
      const viewer = await this.db.user.findUnique({
        where: { id: viewerId },
        select: { visibility: true, privacy: true },
      });
      const eligible = viewer ? isPublicRankingEligible(viewer) : false;
      const ownRow = currentlyPublic.find((row) => row.userId === viewerId);
      me = {
        eligible,
        item: ownRow
          ? ((
              await withVerified(this.db, [
                { ...rankingItem(ownRow, ownRow[rankField]!), userId: ownRow.userId },
              ])
            )[0] ?? null)
          : null,
      };
    }
    const totalRanked = visibleItems.length;
    const totalPages = Math.max(1, Math.ceil(totalRanked / RANKING_PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    return {
      category,
      items: await withVerified(
        this.db,
        visibleItems.slice((safePage - 1) * RANKING_PAGE_SIZE, safePage * RANKING_PAGE_SIZE),
      ),
      page: safePage,
      totalPages,
      totalRanked,
      me,
      updatedAt: snapshot.updatedAt.toISOString(),
      nextUpdateAt: nextNightlyRefresh().toISOString(),
    };
  }
}

@ApiTags('Analytics')
@Controller()
class AnalyticsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
  ) {}

  @Get('site-stats')
  async siteStats(@Req() req: Request): Promise<SiteStats> {
    const session = await this.auth.session(req);
    return this.analytics.siteStats(session?.userId ?? null, requestLanguage(req));
  }

  @Get('rankings/titles')
  @ApiQuery({ name: 'type', required: false, enum: ['MOVIE', 'TV'] })
  @ApiQuery({ name: 'category', required: false, enum: titleRankingCategories })
  @ApiQuery({ name: 'page', required: false, type: Number })
  titleRankings(@Req() req: Request, @Query() query: unknown): Promise<TitleRankingPage> {
    const parsed = titleRankingQueryInput.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Ranglisten-Abfrage.');
    return this.analytics.titleRankings(parsed.data, requestLanguage(req));
  }

  @Get('rankings')
  @ApiQuery({ name: 'category', required: false, enum: rankingCategories })
  @ApiQuery({ name: 'page', required: false, type: Number })
  async rankings(@Req() req: Request, @Query() query: unknown): Promise<UserRankingPage> {
    const parsed = rankingQueryInput.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Ranglisten-Abfrage.');
    const session = await this.auth.session(req);
    return this.analytics.rankings(session?.userId ?? null, parsed.data);
  }
}

@Module({
  imports: [AuthModule, CatalogModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
