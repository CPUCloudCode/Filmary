import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  yearReviewInput,
  yearShareInput,
  type MediaCard,
  type WatchPlace,
  type SharedYearReview,
  type YearReview,
  type YearReviewAvailability,
  type YearReviewTitle,
  type YearShareStatus,
} from '@taleshelf/contracts';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import { DB, ENV, type Environment, type PrismaClient } from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import { localDay, userTimezone } from '../tracking/progress.js';
import { activeSanction } from '../users/sanctions.js';
import { refSelect, toRef } from '../users/access.js';
import { longestStreak, isoWeekday, yearReviewWindow } from './rules.js';

const closedMessage = 'Der Jahresrückblick öffnet im Dezember.';
import { bookYears, finishedBooks, summarizeBooks } from './books.js';

type Row = {
  mediaId: string;
  type: 'MOVIE' | 'TV';
  episodeId: string | null;
  minutes: number;
  day: string;
  /** DAY, MONTH or YEAR: inexact viewings count for the year (and month), not for days. */
  precision: string;
  watchedAt: Date;
  season: number | null;
  number: number | null;
  place: WatchPlace | null;
};

/**
 * Personal year in review, computed live from the own dated viewings in the account time zone.
 * Catch-up entries (backfill) have no real date and are left out on purpose.
 */
@Injectable()
export class YearReviewService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(ENV) private readonly env: Environment,
  ) {}

  /** Open in December only, in the account time zone (UTC without an account). */
  async availability(userId: string | null): Promise<YearReviewAvailability> {
    const timezone = userId ? await userTimezone(this.db, userId) : 'UTC';
    return yearReviewWindow(localDay(timezone), this.env.YEAR_REVIEW_ALWAYS_OPEN);
  }
  async requireOpen(userId: string) {
    if (!(await this.availability(userId)).open) throw new ForbiddenException(closedMessage);
  }

  /**
   * `publicTitles`: top lists only rank titles the owner keeps public in the library (share
   * links); totals, months and genres stay aggregate.
   */
  async review(
    userId: string,
    query: unknown,
    language: string,
    publicTitles = false,
  ): Promise<YearReview> {
    const parsed = yearReviewInput.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültiges Jahr.');
    const timezone = await userTimezone(this.db, userId);
    const today = localDay(timezone);
    // Outside December the review (and every share link of it) stays closed.
    if (!yearReviewWindow(today, this.env.YEAR_REVIEW_ALWAYS_OPEN).open)
      throw new ForbiddenException(closedMessage);
    const current = Number(today.slice(0, 4));
    const year = parsed.data.year ?? current;
    const [books, readYears, years, rows, previous, completedShows, reviews, undated] =
      await Promise.all([
        finishedBooks(this.db, userId, year),
        bookYears(this.db, userId),
        this.db.$queryRaw<{ year: number }[]>`
        SELECT DISTINCT EXTRACT(YEAR FROM "watchedAt" AT TIME ZONE ${timezone})::int AS "year"
        FROM "WatchEvent" WHERE "userId" = ${userId}::uuid AND "backfill" = false
        ORDER BY 1 DESC`,
        this.db.$queryRaw<Row[]>`
        SELECT w."mediaId", m."type", w."episodeId", w."runtimeMinutes" AS "minutes",
               to_char((w."watchedAt" AT TIME ZONE ${timezone})::date, 'YYYY-MM-DD') AS "day",
               w."watchedAt", s."number" AS "season", e."number", w."place",
               w."datePrecision" AS "precision"
        FROM "WatchEvent" w
        JOIN "Media" m ON m."id" = w."mediaId"
        LEFT JOIN "Episode" e ON e."id" = w."episodeId"
        LEFT JOIN "Season" s ON s."id" = e."seasonId"
        WHERE w."userId" = ${userId}::uuid AND w."backfill" = false
          AND (w."watchedAt" AT TIME ZONE ${timezone}) >= make_date(${year}::int, 1, 1)
          AND (w."watchedAt" AT TIME ZONE ${timezone}) < make_date(${year + 1}::int, 1, 1)
        ORDER BY w."watchedAt"`,
        this.db.$queryRaw<{ minutes: number; views: number }[]>`
        SELECT coalesce(sum("runtimeMinutes"), 0)::int AS "minutes", count(*)::int AS "views"
        FROM "WatchEvent"
        WHERE "userId" = ${userId}::uuid AND "backfill" = false
          AND ("watchedAt" AT TIME ZONE ${timezone}) >= make_date(${year - 1}::int, 1, 1)
          AND ("watchedAt" AT TIME ZONE ${timezone}) < make_date(${year}::int, 1, 1)`,
        this.db.userMediaEntry.count({
          where: {
            userId,
            media: { type: 'TV' },
            completedAt: {
              gte: new Date(Date.UTC(year, 0, 1)),
              lt: new Date(Date.UTC(year + 1, 0, 1)),
            },
          },
        }),
        this.db.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS "count" FROM "Review"
        WHERE "authorId" = ${userId}::uuid AND "published" = true AND "hiddenAt" IS NULL
          AND ("publishedAt" AT TIME ZONE ${timezone}) >= make_date(${year}::int, 1, 1)
          AND ("publishedAt" AT TIME ZONE ${timezone}) < make_date(${year + 1}::int, 1, 1)`,
        // Without a real date nothing can be placed in a year; the page says how much that is.
        this.db.$queryRaw<{ movies: number; episodes: number }[]>`
        SELECT count(DISTINCT w."mediaId") FILTER (
                 WHERE w."episodeId" IS NULL AND NOT EXISTS (
                   SELECT 1 FROM "WatchEvent" d
                   WHERE d."userId" = w."userId" AND d."mediaId" = w."mediaId" AND NOT d."backfill")
               )::int AS "movies",
               count(*) FILTER (WHERE w."episodeId" IS NOT NULL)::int AS "episodes"
        FROM "WatchEvent" w
        WHERE w."userId" = ${userId}::uuid AND w."backfill" = true`,
      ]);

    const months = Array.from({ length: 12 }, (_, index) => ({
      month: index + 1,
      minutes: 0,
      views: 0,
    }));
    const weekdays = Array.from({ length: 7 }, (_, index) => ({
      weekday: index + 1,
      minutes: 0,
      views: 0,
    }));
    const days = new Map<string, { minutes: number; views: number }>();
    const titles = new Map<string, { type: 'MOVIE' | 'TV'; minutes: number; views: number }>();
    const episodes = new Set<string>();
    let movieViews = 0;
    let episodeViews = 0;
    let minutes = 0;
    let unknownRuntime = 0;
    for (const row of rows) {
      const value = Math.max(0, row.minutes);
      minutes += value;
      if (value === 0) unknownRuntime++;
      if (row.episodeId) {
        episodeViews++;
        episodes.add(row.episodeId);
      } else movieViews++;
      if (row.precision !== 'YEAR') {
        const month = months[Number(row.day.slice(5, 7)) - 1]!;
        month.minutes += value;
        month.views++;
      }
      const title = titles.get(row.mediaId) ?? { type: row.type, minutes: 0, views: 0 };
      title.minutes += value;
      title.views++;
      titles.set(row.mediaId, title);
      if (row.precision !== 'DAY') continue;
      const weekday = weekdays[isoWeekday(row.day) - 1]!;
      weekday.minutes += value;
      weekday.views++;
      const day = days.get(row.day) ?? { minutes: 0, views: 0 };
      day.minutes += value;
      day.views++;
      days.set(row.day, day);
    }
    let busiestDay: YearReview['busiestDay'] = null;
    for (const [date, value] of days)
      if (
        !busiestDay ||
        value.minutes > busiestDay.minutes ||
        (value.minutes === busiestDay.minutes && value.views > busiestDay.views)
      )
        busiestDay = { date, ...value };

    const ids = [...titles.keys()];
    const [media, names, entries, genreRows] = await Promise.all([
      ids.length
        ? this.db.media.findMany({ where: { id: { in: ids } }, include: mediaInclude(language) })
        : Promise.resolve([]),
      this.catalog.genreLookup(language),
      ids.length
        ? this.db.userMediaEntry.findMany({
            where: { userId, mediaId: { in: ids } },
            select: { mediaId: true, rating: true, visibility: true },
          })
        : Promise.resolve([]),
      ids.length
        ? this.db.mediaGenre.findMany({
            where: { mediaId: { in: ids } },
            select: { mediaId: true, genreId: true },
          })
        : Promise.resolve([]),
    ]);
    const cards = new Map<string, MediaCard>(
      media.map((item) => [item.id, mediaCard(item, names)]),
    );
    const ratings = new Map(entries.map((entry) => [entry.mediaId, entry.rating]));
    const toTitle = (id: string): YearReviewTitle | null => {
      const card = cards.get(id);
      const value = titles.get(id)!;
      return card
        ? {
            media: card,
            minutes: value.minutes,
            views: value.views,
            rating: ratings.get(id) ?? null,
          }
        : null;
    };
    const ofType = (type: 'MOVIE' | 'TV') => ids.filter((id) => titles.get(id)!.type === type);
    const shareable = new Set(
      entries.filter((entry) => entry.visibility === 'PUBLIC').map((entry) => entry.mediaId),
    );
    const rankable = (type: 'MOVIE' | 'TV') =>
      ofType(type).filter((id) => !publicTitles || shareable.has(id));
    const topShows = rankable('TV')
      .sort(
        (a, b) =>
          titles.get(b)!.minutes - titles.get(a)!.minutes ||
          titles.get(b)!.views - titles.get(a)!.views,
      )
      .slice(0, 5)
      .flatMap((id) => toTitle(id) ?? []);
    // Films: the own favourites of the year first (current score), then the most watched.
    const topMovies = rankable('MOVIE')
      .sort(
        (a, b) =>
          (ratings.get(b) ?? -1) - (ratings.get(a) ?? -1) ||
          titles.get(b)!.views - titles.get(a)!.views ||
          titles.get(b)!.minutes - titles.get(a)!.minutes,
      )
      .slice(0, 5)
      .flatMap((id) => toTitle(id) ?? []);
    const genres = new Map<string, { minutes: number; titles: number }>();
    for (const row of genreRows) {
      const name = names.get(row.genreId);
      if (!name) continue;
      const value = genres.get(name) ?? { minutes: 0, titles: 0 };
      value.minutes += titles.get(row.mediaId)!.minutes;
      value.titles++;
      genres.set(name, value);
    }
    const moment = (row: Row | undefined) => {
      const card = row && cards.get(row.mediaId);
      return row && card
        ? {
            media: card,
            date: row.day,
            episode:
              row.season !== null && row.number !== null
                ? { season: row.season, number: row.number }
                : null,
          }
        : null;
    };
    const placeCounts = new Map<WatchPlace, number>();
    for (const row of rows)
      if (row.place) placeCounts.set(row.place, (placeCounts.get(row.place) ?? 0) + 1);
    const previousYear = previous[0];
    return {
      year,
      years: [...new Set([...years.map((row) => row.year), ...readYears, current])].sort(
        (a, b) => b - a,
      ),
      timezone,
      partial: year === current,
      totals: {
        minutes,
        movieViews,
        episodeViews,
        movies: ofType('MOVIE').length,
        shows: ofType('TV').length,
        episodes: episodes.size,
        activeDays: days.size,
        longestStreak: longestStreak([...days.keys()]),
        completedShows,
        reviews: reviews[0]?.count ?? 0,
        unknownRuntime,
      },
      previous:
        previousYear && previousYear.views > 0
          ? { minutes: previousYear.minutes, views: previousYear.views }
          : null,
      months,
      weekdays,
      busiestDay,
      first: moment(rows[0]),
      last: moment(rows[rows.length - 1]),
      topShows,
      topMovies,
      genres: [...genres.entries()]
        .map(([name, value]) => ({ name, ...value }))
        .sort((a, b) => b.minutes - a.minutes || b.titles - a.titles)
        .slice(0, 6),
      places: [...placeCounts.entries()]
        .map(([place, views]) => ({ place, views }))
        .sort((a, b) => b.views - a.views),
      books: summarizeBooks(year, books),
      undated: undated[0] ?? { movies: 0, episodes: 0 },
    };
  }
}

/**
 * Opt-in share links: one unguessable, revocable link per person and year that shows a reduced
 * year in review to anyone holding it (no ratings, no single viewing dates, public titles only).
 */
@Injectable()
export class YearShareService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(YearReviewService) private readonly reviews: YearReviewService,
  ) {}
  private year(value: unknown) {
    const parsed = yearShareInput.safeParse({ year: Number(value) });
    if (!parsed.success) throw new BadRequestException('Ungültiges Jahr.');
    return parsed.data.year;
  }
  async status(userId: string, yearValue: unknown): Promise<YearShareStatus> {
    const year = this.year(yearValue);
    const share = await this.db.yearReviewShare.findUnique({
      where: { userId_year: { userId, year } },
    });
    return {
      year,
      token: share?.token ?? null,
      createdAt: share?.createdAt.toISOString() ?? null,
    };
  }
  async create(userId: string, body: unknown): Promise<YearShareStatus> {
    const parsed = yearShareInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültiges Jahr.');
    const { year } = parsed.data;
    await this.reviews.requireOpen(userId);
    const share = await this.db.yearReviewShare.upsert({
      where: { userId_year: { userId, year } },
      create: { userId, year, token: randomBytes(32).toString('base64url') },
      update: {},
    });
    return { year, token: share.token, createdAt: share.createdAt.toISOString() };
  }
  async remove(userId: string, yearValue: unknown) {
    await this.db.yearReviewShare.deleteMany({ where: { userId, year: this.year(yearValue) } });
  }
  /** Public view behind a link; unknown, revoked or suspended links look the same (404). */
  async shared(token: string, language: string): Promise<SharedYearReview> {
    const missing = new NotFoundException('Dieser Jahresrückblick ist nicht (mehr) geteilt.');
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw missing;
    const share = await this.db.yearReviewShare.findUnique({
      where: { token },
      select: { userId: true, year: true, user: { select: refSelect } },
    });
    if (!share) throw missing;
    const suspended = await this.db.userSanction.count({
      where: { userId: share.userId, ...activeSanction('SUSPEND') },
    });
    if (suspended) throw missing;
    const review = await this.reviews.review(share.userId, { year: share.year }, language, true);
    const owner = toRef(share.user);
    const totals = {
      minutes: review.totals.minutes,
      movieViews: review.totals.movieViews,
      episodeViews: review.totals.episodeViews,
      movies: review.totals.movies,
      shows: review.totals.shows,
      episodes: review.totals.episodes,
      activeDays: review.totals.activeDays,
      longestStreak: review.totals.longestStreak,
      completedShows: review.totals.completedShows,
      reviews: review.totals.reviews,
    };
    const strip = ({ media, minutes, views }: YearReviewTitle) => ({ media, minutes, views });
    return {
      // Avatars of non-public profiles are not served to strangers.
      owner: share.user.visibility === 'PUBLIC' ? owner : { ...owner, avatarUrl: null },
      year: review.year,
      partial: review.partial,
      totals,
      months: review.months,
      genres: review.genres,
      topShows: review.topShows.map(strip),
      topMovies: review.topMovies.map(strip),
      books: { finished: review.books.finished, pages: review.books.pages },
    };
  }
}

@ApiTags('Year in review')
@ApiCookieAuth()
@Controller('year-review')
class YearReviewController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(YearReviewService) private readonly reviews: YearReviewService,
    @Inject(YearShareService) private readonly shares: YearShareService,
  ) {}
  /** Whether the year in review is open (December only); works without an account. */
  @Get('availability') async availability(@Req() req: Request): Promise<YearReviewAvailability> {
    const session = await this.auth.session(req);
    return this.reviews.availability(session?.userId ?? null);
  }
  /** Own year in review; private, never shown to others. Closed outside December. */
  @Get() async review(@Req() req: Request, @Query() query: unknown): Promise<YearReview> {
    const { userId } = await this.auth.require(req);
    return this.reviews.review(userId, query, requestLanguage(req));
  }
  /** Whether the own year is shared, with the token of its link. */
  @Get('share') async shareStatus(
    @Req() req: Request,
    @Query('year') year: unknown,
  ): Promise<YearShareStatus> {
    const { userId } = await this.auth.require(req);
    return this.shares.status(userId, year);
  }
  /** Creates the share link of a year (or returns the existing one). */
  @Post('share')
  @HttpCode(200)
  @ApiBody({
    schema: { type: 'object', required: ['year'], properties: { year: { type: 'integer' } } },
  })
  async share(@Req() req: Request, @Body() body: unknown): Promise<YearShareStatus> {
    const { userId } = await this.auth.require(req);
    return this.shares.create(userId, body);
  }
  /** Revokes the share link of a year; the old link stops working immediately. */
  @Delete('share')
  @HttpCode(204)
  async unshare(@Req() req: Request, @Query('year') year: unknown) {
    const { userId } = await this.auth.require(req);
    await this.shares.remove(userId, year);
  }
  /** Public, reduced year in review behind a share link (no sign-in needed). */
  @Get('shared/:token') async shared(
    @Req() req: Request,
    @Param('token') token: string,
  ): Promise<SharedYearReview> {
    return this.shares.shared(token, requestLanguage(req));
  }
}

@Module({
  imports: [AuthModule, CatalogModule],
  controllers: [YearReviewController],
  providers: [YearReviewService, YearShareService],
})
export class YearReviewModule {}
