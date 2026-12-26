import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Res,
  type OnModuleDestroy,
  type OnModuleInit,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { Prisma } from '@taleshelf/database';
import {
  CALENDAR_REQUEST_QUEUE,
  calendarFeedInput,
  calendarReleasesInput,
  defaultLocale,
  isLocale,
  tmdbLanguages,
  type CalendarFeedCreated,
  type CalendarFeedState,
  calendarSeasonInput,
  calendarWeekInput,
  calendarMineInput,
  type CalendarMine,
  type CalendarMineEvent,
  seasonKeyFor,
  seasonKeyPattern,
  calendarSeasons,
  runningSeriesWhere,
  type CalendarReleases,
  type CalendarSeasonPage,
  type CalendarShowEpisode,
  type CalendarUpcoming,
  type CalendarWeek,
  type WatchProvider,
} from '@taleshelf/contracts';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import { DB, ENV, LOG, type Environment, type Logger, type PrismaClient } from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { SpoilersModule, SpoilerService } from '../spoilers/spoilers.module.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import { localDay, userTimezone, waitingSeries } from '../tracking/progress.js';
import { activeSubscriptionIds } from '../streaming/active.js';
import { subscriptionCondition } from '../catalog/local-discovery.js';
import { PartiesModule, PartiesService } from '../parties/parties.module.js';
import { buildCalendar, icalLabels, partyTitle, type IcalEvent } from './ical.js';

const TRACKING = ['WATCHING', 'REWATCHING', 'PLANNING', 'ON_HOLD'] as const;
/** Tracked titles, plus completed running series: caught up, but new episodes still come. */
const tracking = {
  OR: [
    { status: { in: [...TRACKING] } },
    { status: 'COMPLETED' as const, media: runningSeriesWhere },
  ],
};
const SEASON_PAGE = 24;
const DAY = 86_400_000;
/** iCal window and size: recent episodes stay visible for a while, then drop out. */
const FEED_PAST_DAYS = 30;
const FEED_FUTURE_DAYS = 180;
const FEED_LIMIT = 1500;

function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException('Ungültige Kalenderanfrage.');
  return result.data;
}
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (day: string, days: number) =>
  isoDay(new Date(new Date(day + 'T00:00:00Z').getTime() + days * DAY));
const seasonOrder = (key: string) => {
  const match = seasonKeyPattern.exec(key)!;
  return (
    Number(match[1]) * 4 + calendarSeasons.indexOf(match[2] as (typeof calendarSeasons)[number])
  );
};
type Snapshot = Record<string, { s?: number[] }> | null;

/** Viewer context for "in my subscriptions": country, active services with name and logo. */
type Viewer = { region: string; services: Map<number, WatchProvider> } | null;

/**
 * Watch calendar. Reads only precomputed tables (filled by the worker); a request never calls
 * TMDB or TVmaze. Missing series schedules are requested from the worker in the background.
 */
@Injectable()
export class CalendarService implements OnModuleInit, OnModuleDestroy {
  private connection: Redis | null = null;
  private queue: Queue | null = null;
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(ENV) private readonly env: Environment,
    @Inject(LOG) private readonly log: Logger,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(SpoilerService) private readonly spoilers: SpoilerService,
    @Inject(PartiesService) private readonly parties: PartiesService,
  ) {}
  onModuleInit() {
    this.connection = new Redis(this.env.REDIS_URL, {
      maxRetriesPerRequest: null,
      connectTimeout: 5000,
    });
    this.queue = new Queue(CALENDAR_REQUEST_QUEUE, { connection: this.connection });
  }
  async onModuleDestroy() {
    await this.queue?.close();
    await this.connection?.quit().catch(() => undefined);
  }

  /** Asks the worker for a job; identical requests collapse into one job. */
  private request(name: string, data: Record<string, unknown>, key: string) {
    void this.queue
      ?.add(name, data, {
        jobId: name + '-' + createHash('sha256').update(key).digest('hex').slice(0, 24),
        removeOnComplete: true,
        removeOnFail: 20,
        attempts: 2,
      })
      .catch(() => this.log.warn('Calendar job request failed'));
  }

  async viewer(userId: string | null | undefined): Promise<Viewer> {
    if (!userId) return null;
    const [region, ids] = await Promise.all([
      this.catalog.regionFor(userId),
      activeSubscriptionIds(this.db, userId),
    ]);
    const rows = await this.db.streamingSubscription.findMany({
      where: { userId, providerId: { in: ids } },
      select: { providerId: true, name: true, logoPath: true },
    });
    return {
      region,
      services: new Map(
        rows.map((row) => [
          row.providerId,
          { id: row.providerId, name: row.name, logoPath: row.logoPath },
        ]),
      ),
    };
  }
  /** Own services listing the title as subscription/free offer; null when unknown. */
  private streaming(snapshot: unknown, viewer: Viewer): WatchProvider[] | null {
    if (!viewer?.services.size) return null;
    const offers = (snapshot as Snapshot)?.[viewer.region]?.s;
    if (!offers) return null;
    return offers.flatMap((id) => {
      const service = viewer.services.get(id);
      return service ? [service] : [];
    });
  }
  private async cards(ids: string[], language: string) {
    const [media, names] = await Promise.all([
      this.db.media.findMany({ where: { id: { in: ids } }, include: mediaInclude(language) }),
      this.catalog.genreLookup(language),
    ]);
    return new Map(
      media.map((item) => [
        item.id,
        { card: mediaCard(item, names), snapshot: item.watchProviders },
      ]),
    );
  }

  async week(userId: string, query: unknown, language: string): Promise<CalendarWeek> {
    const { days } = parse(calendarWeekInput, query);
    const timezone = await userTimezone(this.db, userId);
    const today = localDay(timezone);
    const tracked = await this.db.userMediaEntry.findMany({
      where: { userId, ...tracking },
      select: {
        mediaId: true,
        media: { select: { type: true, calendarCheckedAt: true, releaseDate: true } },
      },
    });
    const shows = tracked.filter((entry) => entry.media.type === 'TV');
    const movies = tracked.filter((entry) => entry.media.type === 'MOVIE');
    const ids = shows.map((entry) => entry.mediaId);
    const pending = shows.filter((entry) => !entry.media.calendarCheckedAt).map((e) => e.mediaId);
    if (pending.length)
      this.request('shows', { mediaIds: pending.slice(0, 50) }, [...pending].sort().join(','));
    // Movies that are long out need no release dates; upcoming and recent ones do.
    const recentLimit = Date.now() - 240 * DAY;
    const pendingMovies = movies
      .filter(
        (entry) =>
          !entry.media.calendarCheckedAt &&
          (!entry.media.releaseDate || entry.media.releaseDate.getTime() > recentLimit),
      )
      .map((entry) => entry.mediaId);
    if (pendingMovies.length)
      this.request(
        'movies',
        { mediaIds: pendingMovies.slice(0, 50) },
        [...pendingMovies].sort().join(','),
      );
    const from = addDays(today, -8);
    const to = addDays(today, days + 1);
    const episodes = ids.length
      ? await this.db.episode.findMany({
          where: {
            mediaId: { in: ids },
            season: { number: { gt: 0 } },
            OR: [
              { airsAt: { gte: new Date(from + 'T00:00:00Z'), lte: new Date(to + 'T23:59:59Z') } },
              {
                airsAt: null,
                airDate: { gte: new Date(from + 'T00:00:00Z'), lte: new Date(to + 'T00:00:00Z') },
              },
            ],
          },
          select: {
            id: true,
            mediaId: true,
            number: true,
            title: true,
            airDate: true,
            airsAt: true,
            season: { select: { number: true, episodeCount: true } },
            translations: { where: { language }, select: { title: true } },
            progress: { where: { userId }, select: { episodeId: true } },
          },
        })
      : [];
    const seriesIds = [...new Set(episodes.map((item) => item.mediaId))];
    const [cards, viewer, shielded, waiting] = await Promise.all([
      this.cards(seriesIds, language),
      this.viewer(userId),
      this.spoilers.shieldedSeries(userId, seriesIds),
      waitingSeries(this.db, userId, seriesIds),
    ]);
    const end = addDays(today, days);
    const recentFrom = addDays(today, -7);
    const board = new Map<string, CalendarShowEpisode[]>();
    for (let offset = 0; offset < days; offset++) board.set(addDays(today, offset), []);
    const recent: CalendarShowEpisode[] = [];
    for (const item of episodes) {
      const media = cards.get(item.mediaId);
      if (!media) continue;
      // An exact time decides the local day (e.g. a US late show is next morning in Europe).
      const day = item.airsAt ? localDay(timezone, item.airsAt) : isoDay(item.airDate!);
      const count = item.season.episodeCount ?? 0;
      const entry: CalendarShowEpisode = {
        media: media.card,
        episode: {
          id: item.id,
          season: item.season.number,
          number: item.number,
          title:
            shielded.has(item.mediaId) && !item.progress.length
              ? ''
              : item.translations[0]?.title || item.title,
          airDate: item.airDate ? isoDay(item.airDate) : null,
          airsAt: item.airsAt?.toISOString() ?? null,
          day,
          seen: item.progress.length > 0,
          premiere: item.number === 1,
          finale: count > 1 && item.number === count,
        },
        streaming: this.streaming(media.snapshot, viewer),
        waiting: waiting.has(item.mediaId) ? { until: waiting.get(item.mediaId) ?? null } : null,
      };
      if (day >= today && day < end) board.get(day)?.push(entry);
      else if (day >= recentFrom && day < today && !entry.episode.seen) recent.push(entry);
    }
    const { upcoming, undated } = await this.upcoming(
      ids,
      movies.map((entry) => entry.mediaId),
      { today, end, timezone, language },
      viewer,
    );
    const order = (a: CalendarShowEpisode, b: CalendarShowEpisode) =>
      (a.episode.airsAt ?? '~').localeCompare(b.episode.airsAt ?? '~') ||
      a.media.title.localeCompare(b.media.title) ||
      a.episode.season - b.episode.season ||
      a.episode.number - b.episode.number;
    return {
      timezone,
      today,
      days: [...board.entries()].map(([date, items]) => ({ date, items: items.sort(order) })),
      recent: recent.sort((a, b) => b.episode.day.localeCompare(a.episode.day) || order(a, b)),
      tracked: ids.length,
      trackedMovies: movies.length,
      upcoming,
      undated,
      pending: pending.length + pendingMovies.length,
      timesFromTvmaze: episodes.some((item) => item.airsAt),
    };
  }

  /**
   * Own month calendar: episodes of tracked series, local cinema/digital starts of tracked films,
   * own planned watch dates and invitations, each on its local day in the own time zone.
   */
  async mine(userId: string, query: unknown, language: string): Promise<CalendarMine> {
    const range = parse(calendarMineInput, query);
    const timezone = await userTimezone(this.db, userId);
    const today = localDay(timezone);
    // One day of margin on both sides: local days may start before/after UTC midnight.
    const from = new Date(addDays(range.from, -1) + 'T00:00:00Z');
    const to = new Date(addDays(range.to, 1) + 'T23:59:59Z');
    const inRange = (day: string) => day >= range.from && day <= range.to;
    const tracked = await this.db.userMediaEntry.findMany({
      where: { userId, ...tracking },
      select: { mediaId: true, media: { select: { type: true } } },
    });
    const showIds = tracked.filter((e) => e.media.type === 'TV').map((e) => e.mediaId);
    const movieIds = tracked.filter((e) => e.media.type === 'MOVIE').map((e) => e.mediaId);
    const [episodes, releases, plans, parties] = await Promise.all([
      showIds.length
        ? this.db.episode.findMany({
            where: {
              mediaId: { in: showIds },
              season: { number: { gt: 0 } },
              OR: [
                { airsAt: { gte: from, lte: to } },
                { airsAt: null, airDate: { gte: from, lte: to } },
              ],
            },
            orderBy: [{ airDate: 'asc' }, { number: 'asc' }],
            take: FEED_LIMIT,
            select: {
              id: true,
              mediaId: true,
              number: true,
              airDate: true,
              airsAt: true,
              season: { select: { number: true } },
              progress: { where: { userId }, select: { episodeId: true } },
            },
          })
        : Promise.resolve([]),
      movieIds.length
        ? this.db.mediaReleaseDate.findMany({
            where: {
              mediaId: { in: movieIds },
              region: await this.catalog.regionFor(userId),
              kind: { in: ['CINEMA', 'DIGITAL'] },
              date: { gte: from, lte: to },
            },
          })
        : Promise.resolve([]),
      this.db.userMediaEntry.findMany({
        where: { userId, status: { not: null }, plannedAt: { gte: from, lte: to } },
        select: { mediaId: true, plannedAt: true },
      }),
      this.parties.calendar(userId, from, to, language),
    ]);
    const cards = await this.cards(
      [...new Set([...episodes, ...releases, ...plans].map((row) => row.mediaId))],
      language,
    );
    const events: CalendarMineEvent[] = [];
    for (const item of episodes) {
      const media = cards.get(item.mediaId);
      if (!media || (!item.airsAt && !item.airDate)) continue;
      const day = item.airsAt ? localDay(timezone, item.airsAt) : isoDay(item.airDate!);
      if (!inRange(day)) continue;
      events.push({
        kind: 'EPISODE',
        id: 'episode-' + item.id,
        day,
        at: item.airsAt?.toISOString() ?? null,
        media: media.card,
        season: item.season.number,
        number: item.number,
        seen: item.progress.length > 0,
      });
    }
    for (const row of releases) {
      const media = cards.get(row.mediaId);
      const day = isoDay(row.date);
      if (!media || !inRange(day)) continue;
      events.push({
        kind: 'RELEASE',
        id: 'release-' + row.mediaId + '-' + row.kind,
        day,
        at: null,
        media: media.card,
        release: row.kind === 'CINEMA' ? 'CINEMA' : 'DIGITAL',
      });
    }
    for (const row of plans) {
      const media = cards.get(row.mediaId);
      if (!media || !row.plannedAt) continue;
      const day = localDay(timezone, row.plannedAt);
      if (!inRange(day)) continue;
      events.push({
        kind: 'PLAN',
        id: 'plan-' + row.mediaId,
        day,
        at: row.plannedAt.toISOString(),
        media: media.card,
      });
    }
    for (const party of parties) {
      if (!party.startsAt) {
        // A poll shows each offered date as a tentative entry.
        for (const option of party.options) {
          const day = localDay(timezone, new Date(option.startsAt));
          if (!inRange(day)) continue;
          events.push({
            kind: 'OPTION',
            id: 'option-' + option.id,
            day,
            at: option.startsAt,
            party,
            optionId: option.id,
          });
        }
        continue;
      }
      const day = localDay(timezone, new Date(party.startsAt));
      if (!inRange(day)) continue;
      events.push({ kind: 'PARTY', id: 'party-' + party.id, day, at: party.startsAt, party });
    }
    // Per day: timed entries in order, all-day ones (dates without a time) after them.
    events.sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        (a.at ?? '~').localeCompare(b.at ?? '~') ||
        a.id.localeCompare(b.id),
    );
    return {
      timezone,
      today,
      events,
      undated: parties.filter((party) => !party.startsAt),
    };
  }

  /**
   * Countdown for the own lists: per title the next date after the shown days. Movies count
   * down to the local cinema start, then the streaming start (account country); without local
   * data the global release date is used. Series use their next episode or announced season.
   */
  private async upcoming(
    showIds: string[],
    movieIds: string[],
    window: { today: string; end: string; timezone: string; language: string },
    viewer: Viewer,
  ): Promise<{ upcoming: CalendarUpcoming[]; undated: CalendarUpcoming[] }> {
    const { today, end, timezone, language } = window;
    const region = viewer?.region ?? this.catalog.region;
    const todayDate = new Date(today + 'T00:00:00Z');
    const [episodes, seasons, releases, movieMedia, showMedia] = await Promise.all([
      showIds.length
        ? this.db.$queryRaw<
            {
              mediaId: string;
              season: number;
              number: number;
              airDate: Date;
              airsAt: Date | null;
            }[]
          >`
            SELECT DISTINCT ON (e."mediaId") e."mediaId", s."number" AS "season", e."number",
                   e."airDate", e."airsAt"
            FROM "Episode" e JOIN "Season" s ON s."id" = e."seasonId"
            WHERE e."mediaId" = ANY(${showIds}::uuid[]) AND s."number" > 0
              AND e."airDate" >= ${todayDate}::date
            ORDER BY e."mediaId", e."airDate", s."number", e."number"`
        : Promise.resolve([]),
      showIds.length
        ? this.db.$queryRaw<{ mediaId: string; number: number; airDate: Date }[]>`
            SELECT DISTINCT ON ("mediaId") "mediaId", "number", "airDate" FROM "Season"
            WHERE "mediaId" = ANY(${showIds}::uuid[]) AND "number" > 0
              AND "airDate" >= ${todayDate}::date
            ORDER BY "mediaId", "airDate", "number"`
        : Promise.resolve([]),
      movieIds.length
        ? this.db.mediaReleaseDate.findMany({ where: { mediaId: { in: movieIds }, region } })
        : Promise.resolve([]),
      movieIds.length
        ? this.db.media.findMany({
            where: { id: { in: movieIds } },
            select: { id: true, releaseDate: true },
          })
        : Promise.resolve([]),
      showIds.length
        ? this.db.media.findMany({
            where: { id: { in: showIds } },
            select: { id: true, releaseDate: true },
          })
        : Promise.resolve([]),
    ]);
    type Draft = Omit<CalendarUpcoming, 'media' | 'streaming'> & { mediaId: string };
    const dated: Draft[] = [];
    const open: Draft[] = [];
    const base = { season: null, number: null, later: null };
    const future = (date: Date | null | undefined) => !!date && isoDay(date) >= today;
    for (const movie of movieMedia) {
      const local = (kind: string) =>
        releases.find((row) => row.mediaId === movie.id && row.kind === kind)?.date;
      const cinema = local('CINEMA');
      const digital = local('DIGITAL');
      const global = movie.releaseDate;
      if (future(cinema))
        dated.push({
          ...base,
          mediaId: movie.id,
          kind: 'CINEMA',
          date: isoDay(cinema!),
          later:
            digital && isoDay(digital) > isoDay(cinema!)
              ? { kind: 'DIGITAL', date: isoDay(digital) }
              : null,
        });
      else if (future(digital))
        dated.push({ ...base, mediaId: movie.id, kind: 'DIGITAL', date: isoDay(digital!) });
      else if (!cinema && !digital && future(global))
        dated.push({ ...base, mediaId: movie.id, kind: 'RELEASE', date: isoDay(global!) });
      else if (!cinema && !digital && !global)
        open.push({ ...base, mediaId: movie.id, kind: 'RELEASE', date: null });
    }
    for (const show of showMedia) {
      const episode = episodes.find((row) => row.mediaId === show.id);
      const season = seasons.find((row) => row.mediaId === show.id);
      const episodeDay = episode
        ? episode.airsAt
          ? localDay(timezone, episode.airsAt)
          : isoDay(episode.airDate)
        : null;
      const seasonDay = season ? isoDay(season.airDate) : null;
      // Days on the board are already visible there.
      if (episodeDay && (!seasonDay || episodeDay <= seasonDay)) {
        if (episodeDay < end) continue;
        dated.push({
          mediaId: show.id,
          date: episodeDay,
          kind:
            episode!.number === 1
              ? episode!.season === 1
                ? 'SERIES_PREMIERE'
                : 'SEASON_PREMIERE'
              : 'EPISODE',
          season: episode!.season,
          number: episode!.number,
          later: null,
        });
      } else if (seasonDay) {
        if (seasonDay < end) continue;
        dated.push({
          mediaId: show.id,
          date: seasonDay,
          kind: season!.number === 1 ? 'SERIES_PREMIERE' : 'SEASON_PREMIERE',
          season: season!.number,
          number: 1,
          later: null,
        });
      } else if (!show.releaseDate || isoDay(show.releaseDate) > today) {
        // Announced series that has not started yet and has no date.
        open.push({ ...base, mediaId: show.id, kind: 'SERIES_PREMIERE', date: null });
      }
    }
    const cards = await this.cards(
      [...dated, ...open].map((item) => item.mediaId),
      language,
    );
    const finish = (items: Draft[]) =>
      items.flatMap(({ mediaId, ...item }) => {
        const media = cards.get(mediaId);
        return media
          ? [{ ...item, media: media.card, streaming: this.streaming(media.snapshot, viewer) }]
          : [];
      });
    return {
      upcoming: finish(
        dated.sort((a, b) => a.date!.localeCompare(b.date!) || a.mediaId.localeCompare(b.mediaId)),
      ),
      undated: finish(open).sort((a, b) => a.media.title.localeCompare(b.media.title)),
    };
  }

  async season(
    query: unknown,
    language: string,
    userId: string | null,
  ): Promise<CalendarSeasonPage> {
    const input = parse(calendarSeasonInput, query);
    const season = input.season ?? seasonKeyFor(isoDay(new Date()));
    const available = (
      await this.db.calendarSeasonEntry.groupBy({ by: ['season'], _count: { _all: true } })
    )
      .map((row) => ({ season: row.season, count: row._count._all }))
      .sort((a, b) => seasonOrder(b.season) - seasonOrder(a.season));
    const viewer = await this.viewer(userId);
    let mine: string[] | null = null;
    if (input.mine) {
      const ids = [...(viewer?.services.keys() ?? [])];
      mine = ids.length
        ? (
            await this.db.$queryRaw<{ mediaId: string }[]>`
              SELECT c."mediaId" FROM "CalendarSeasonEntry" c JOIN "Media" m ON m."id" = c."mediaId"
              WHERE c."season" = ${season}
                AND ${subscriptionCondition(Prisma.sql`m."watchProviders"`, { region: viewer!.region, ids })}`
          ).map((row) => row.mediaId)
        : [];
    }
    const base = {
      season,
      ...(input.genre
        ? { media: { genres: { some: { genreId: 'tmdb:TV:' + input.genre } } } }
        : {}),
      ...(mine ? { mediaId: { in: mine } } : {}),
    };
    const where = { ...base, ...(input.kind ? { kind: input.kind } : {}) };
    const orderBy = {
      popularity: [{ rank: 'asc' as const }],
      start: [
        { startDate: { sort: 'asc' as const, nulls: 'last' as const } },
        { rank: 'asc' as const },
      ],
      next: [
        { nextEpisodeDate: { sort: 'asc' as const, nulls: 'last' as const } },
        { rank: 'asc' as const },
      ],
      title: [{ media: { title: 'asc' as const } }],
    }[input.sort];
    const [rows, total, kinds, latest] = await Promise.all([
      this.db.calendarSeasonEntry.findMany({
        where,
        orderBy,
        take: SEASON_PAGE,
        skip: (input.page - 1) * SEASON_PAGE,
      }),
      this.db.calendarSeasonEntry.count({ where }),
      this.db.calendarSeasonEntry.groupBy({ by: ['kind'], where: base, _count: { _all: true } }),
      this.db.calendarSeasonEntry.aggregate({ where: { season }, _max: { updatedAt: true } }),
    ]);
    const cards = await this.cards(
      rows.map((row) => row.mediaId),
      language,
    );
    const counts = { NEW: 0, RETURNING: 0, CONTINUING: 0 };
    for (const row of kinds) counts[row.kind as keyof typeof counts] = row._count._all;
    return {
      season,
      available,
      updatedAt: latest._max.updatedAt?.toISOString() ?? null,
      items: rows.flatMap((row) => {
        const media = cards.get(row.mediaId);
        if (!media) return [];
        return [
          {
            media: media.card,
            kind: row.kind as 'NEW' | 'RETURNING' | 'CONTINUING',
            startDate: row.startDate ? isoDay(row.startDate) : null,
            seasonNumber: row.seasonNumber,
            nextEpisode:
              row.nextEpisodeSeason !== null && row.nextEpisodeNumber !== null
                ? {
                    season: row.nextEpisodeSeason,
                    number: row.nextEpisodeNumber,
                    date: row.nextEpisodeDate ? isoDay(row.nextEpisodeDate) : null,
                  }
                : null,
            network: row.network ? { name: row.network, logoPath: row.networkLogo } : null,
            streaming: this.streaming(media.snapshot, viewer),
          },
        ];
      }),
      page: input.page,
      total,
      totalPages: Math.ceil(total / SEASON_PAGE),
      counts,
    };
  }

  async releases(
    query: unknown,
    language: string,
    userId: string | null,
  ): Promise<CalendarReleases> {
    const input = parse(calendarReleasesInput, query);
    const viewer = await this.viewer(userId);
    const region = viewer?.region ?? this.catalog.region;
    const known = await this.db.calendarRelease.count({ where: { region } });
    if (!known) {
      this.request('releases', {}, 'releases:' + region + ':' + isoDay(new Date()));
      return { region, updatedAt: null, pending: true, items: [] };
    }
    const rows = await this.db.calendarRelease.findMany({
      where: {
        region,
        date: { gte: new Date(Date.now() - 14 * DAY) },
        ...(input.kind ? { kind: input.kind } : {}),
      },
      orderBy: [{ date: 'asc' }, { rank: 'asc' }],
      take: 400,
    });
    const [cards, latest] = await Promise.all([
      this.cards([...new Set(rows.map((row) => row.mediaId))], language),
      this.db.calendarRelease.aggregate({ where: { region }, _max: { updatedAt: true } }),
    ]);
    const items = rows.flatMap((row) => {
      const media = cards.get(row.mediaId);
      if (!media) return [];
      return [
        {
          media: media.card,
          kind: row.kind as 'CINEMA' | 'DIGITAL',
          date: isoDay(row.date),
          streaming: this.streaming(media.snapshot, viewer),
        },
      ];
    });
    return {
      region,
      updatedAt: latest._max.updatedAt?.toISOString() ?? null,
      pending: false,
      items: input.mine ? items.filter((item) => item.streaming?.length) : items,
    };
  }
  /** Own iCal subscription without its secret (only the hash is stored). */
  async feedState(userId: string): Promise<CalendarFeedState> {
    const feed = await this.db.calendarFeed.findUnique({ where: { userId } });
    return {
      active: !!feed,
      includeMovies: feed?.includeMovies ?? true,
      createdAt: feed?.createdAt.toISOString() ?? null,
      lastUsedAt: feed?.lastUsedAt?.toISOString() ?? null,
    };
  }
  /** Creates or replaces the secret link; an older link stops working immediately. */
  async createFeed(userId: string, body: unknown): Promise<CalendarFeedCreated> {
    const input = parse(calendarFeedInput, body ?? {});
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const feed = await this.db.calendarFeed.upsert({
      where: { userId },
      create: { userId, tokenHash, includeMovies: input.includeMovies },
      update: {
        tokenHash,
        includeMovies: input.includeMovies,
        createdAt: new Date(),
        lastUsedAt: null,
      },
    });
    return {
      active: true,
      includeMovies: feed.includeMovies,
      createdAt: feed.createdAt.toISOString(),
      lastUsedAt: null,
      url: this.env.APP_ORIGIN + '/api/calendar/ical/' + token + '.ics',
    };
  }
  async deleteFeed(userId: string) {
    await this.db.calendarFeed.deleteMany({ where: { userId } });
  }

  /**
   * iCal document for a secret link, or null for an unknown/revoked one. Upcoming episodes of
   * the own tracked series (exact time when TVmaze knows it, else an all-day event) and, when
   * enabled, local cinema/digital starts of tracked films. Stable UIDs, so date changes update
   * existing entries instead of duplicating them.
   */
  async ical(file: string): Promise<string | null> {
    const match = /^([A-Za-z0-9_-]{43})\.ics$/.exec(file);
    if (!match) return null;
    const tokenHash = createHash('sha256').update(match[1]!).digest('hex');
    const feed = await this.db.calendarFeed.findUnique({
      where: { tokenHash },
      select: {
        userId: true,
        includeMovies: true,
        lastUsedAt: true,
        user: { select: { locale: true, timezone: true } },
      },
    });
    if (!feed) return null;
    const { userId } = feed;
    if (!feed.lastUsedAt || Date.now() - feed.lastUsedAt.getTime() > 3_600_000)
      await this.db.calendarFeed.update({ where: { userId }, data: { lastUsedAt: new Date() } });
    const locale = isLocale(feed.user.locale) ? feed.user.locale : defaultLocale;
    const language = tmdbLanguages[locale];
    const text = icalLabels(locale);
    const today = localDay(feed.user.timezone);
    const tracked = await this.db.userMediaEntry.findMany({
      where: { userId, ...tracking },
      select: { mediaId: true, media: { select: { type: true, calendarCheckedAt: true } } },
    });
    const showIds = tracked.filter((e) => e.media.type === 'TV').map((e) => e.mediaId);
    const movieIds = feed.includeMovies
      ? tracked.filter((e) => e.media.type === 'MOVIE').map((e) => e.mediaId)
      : [];
    const pending = tracked
      .filter((e) => e.media.type === 'TV' && !e.media.calendarCheckedAt)
      .map((e) => e.mediaId);
    if (pending.length)
      this.request('shows', { mediaIds: pending.slice(0, 50) }, [...pending].sort().join(','));
    const from = new Date(addDays(today, -FEED_PAST_DAYS) + 'T00:00:00Z');
    const to = new Date(addDays(today, FEED_FUTURE_DAYS) + 'T23:59:59Z');
    const [episodes, releases, parties, plans] = await Promise.all([
      showIds.length
        ? this.db.episode.findMany({
            where: {
              mediaId: { in: showIds },
              season: { number: { gt: 0 } },
              OR: [
                { airsAt: { gte: from, lte: to } },
                { airsAt: null, airDate: { gte: from, lte: to } },
              ],
            },
            orderBy: [{ airDate: 'asc' }, { number: 'asc' }],
            take: FEED_LIMIT,
            select: {
              id: true,
              mediaId: true,
              number: true,
              title: true,
              airDate: true,
              airsAt: true,
              runtimeMinutes: true,
              season: { select: { number: true, episodeCount: true } },
              translations: { where: { language }, select: { title: true } },
            },
          })
        : Promise.resolve([]),
      movieIds.length
        ? this.db.mediaReleaseDate.findMany({
            where: {
              mediaId: { in: movieIds },
              region: await this.catalog.regionFor(userId),
              kind: { in: ['CINEMA', 'DIGITAL'] },
              date: { gte: from, lte: new Date(addDays(today, 365) + 'T00:00:00Z') },
            },
          })
        : Promise.resolve([]),
      // Watch nights the person hosts or has not declined.
      this.db.watchParty.findMany({
        where: {
          cancelledAt: null,
          startsAt: { gte: from, lte: new Date(addDays(today, 365) + 'T23:59:59Z') },
          OR: [{ hostId: userId }, { guests: { some: { userId, response: { not: 'NO' } } } }],
        },
        take: 100,
        select: {
          id: true,
          mediaId: true,
          season: true,
          startsAt: true,
          kind: true,
          location: true,
          note: true,
          hostId: true,
          host: { select: { displayName: true } },
        },
      }),
      // Own planned watch dates.
      this.db.userMediaEntry.findMany({
        where: { userId, status: { not: null }, plannedAt: { gte: from, lte: to } },
        select: { mediaId: true, plannedAt: true },
        take: 300,
      }),
    ]);
    const media = await this.db.media.findMany({
      where: {
        id: {
          in: [
            ...new Set([...episodes, ...releases, ...parties, ...plans].map((row) => row.mediaId)),
          ],
        },
      },
      include: mediaInclude(language),
    });
    const titles = new Map(
      media.map((item) => [
        item.id,
        { title: item.translations[0]?.title || item.title, runtime: item.runtimeMinutes },
      ]),
    );
    const link = (id: string) => this.env.APP_ORIGIN + '/media/' + id;
    // Episode shield also applies to the subscribed calendar: no titles of upcoming episodes.
    const shielded = await this.spoilers.shieldedSeries(userId, [...titles.keys()]);
    const events: IcalEvent[] = [];
    for (const item of episodes) {
      const show = titles.get(item.mediaId);
      if (!show || (!item.airsAt && !item.airDate)) continue;
      const count = item.season.episodeCount ?? 0;
      const code =
        'S' +
        String(item.season.number).padStart(2, '0') +
        'E' +
        String(item.number).padStart(2, '0');
      const marker =
        item.number === 1
          ? item.season.number === 1
            ? text.premiere
            : text.seasonPremiere
          : count > 1 && item.number === count
            ? text.finale
            : null;
      const name = shielded.has(item.mediaId) ? '' : item.translations[0]?.title || item.title;
      events.push({
        uid: 'episode-' + item.id + '@taleshelf',
        summary: show.title + ' · ' + code + (marker ? ' · ' + marker : ''),
        description: [name, item.airsAt ? text.timeSource : text.dateOnly, link(item.mediaId)]
          .filter(Boolean)
          .join('\n'),
        url: link(item.mediaId),
        ...(item.airsAt
          ? { start: item.airsAt, minutes: item.runtimeMinutes ?? show.runtime ?? 30 }
          : { day: isoDay(item.airDate!) }),
      });
    }
    for (const row of releases) {
      const movie = titles.get(row.mediaId);
      if (!movie) continue;
      const label = row.kind === 'CINEMA' ? text.cinema : text.digital;
      events.push({
        uid: 'release-' + row.mediaId + '-' + row.kind.toLowerCase() + '@taleshelf',
        summary: movie.title + ' · ' + label,
        description: label + '\n' + link(row.mediaId),
        url: link(row.mediaId),
        day: isoDay(row.date),
      });
    }
    for (const party of parties) {
      const movie = titles.get(party.mediaId);
      if (!movie || !party.startsAt) continue;
      events.push({
        uid: 'party-' + party.id + '@taleshelf',
        summary:
          (party.kind === 'CINEMA' ? text.cinemaVisit : text.party) +
          ': ' +
          partyTitle(movie.title, party.season, locale) +
          (party.location ? ' · ' + party.location : ''),
        description: [
          party.hostId === userId ? '' : text.partyHost.replace('{name}', party.host.displayName),
          party.note,
          this.env.APP_ORIGIN + '/parties',
        ]
          .filter(Boolean)
          .join('\n'),
        url: this.env.APP_ORIGIN + '/parties',
        start: party.startsAt,
        minutes: movie.runtime ?? 120,
      });
    }
    for (const plan of plans) {
      const title = titles.get(plan.mediaId);
      if (!title || !plan.plannedAt) continue;
      events.push({
        uid: 'plan-' + plan.mediaId + '@taleshelf',
        summary: text.planned + ': ' + title.title,
        description: link(plan.mediaId),
        url: link(plan.mediaId),
        start: plan.plannedAt,
        minutes: title.runtime ?? 120,
      });
    }
    return buildCalendar(events, locale);
  }
}

@ApiTags('Calendar')
@Controller('calendar')
class CalendarController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CalendarService) private readonly calendar: CalendarService,
  ) {}
  /** Own series: upcoming episodes per day and recently aired, unwatched ones. */
  @Get('week') async week(@Req() req: Request, @Query() query: unknown) {
    const { userId } = await this.auth.require(req);
    return this.calendar.week(userId, query, requestLanguage(req));
  }
  /** Own month calendar: releases of own titles, own plans and invitations in a range. */
  @Get('mine') async mine(@Req() req: Request, @Query() query: unknown): Promise<CalendarMine> {
    const { userId } = await this.auth.require(req);
    return this.calendar.mine(userId, query, requestLanguage(req));
  }
  /** Season chart; public, "mine" uses the signed-in viewer's subscriptions. */
  @Get('season') async season(@Req() req: Request, @Query() query: unknown) {
    const session = await this.auth.session(req);
    return this.calendar.season(query, requestLanguage(req), session?.userId ?? null);
  }
  /** Own iCal subscription state; the secret link itself is only shown at creation. */
  @Get('feed') async feed(@Req() req: Request): Promise<CalendarFeedState> {
    const { userId } = await this.auth.require(req);
    return this.calendar.feedState(userId);
  }
  /** Creates or rotates the secret iCal link. */
  @Post('feed') @HttpCode(200) async createFeed(
    @Req() req: Request,
    @Body() body: unknown,
  ): Promise<CalendarFeedCreated> {
    const { userId } = await this.auth.require(req);
    return this.calendar.createFeed(userId, body);
  }
  @Delete('feed') async deleteFeed(@Req() req: Request) {
    const { userId } = await this.auth.require(req);
    await this.calendar.deleteFeed(userId);
    return { ok: true };
  }
  /** Public by secret link (calendar apps send no cookies); revoked links answer 404. */
  @Get('ical/:file') async ical(@Param('file') file: string, @Res() res: Response) {
    const body = await this.calendar.ical(file);
    if (!body) throw new NotFoundException('Kalender nicht gefunden.');
    res
      .status(200)
      .set({
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': 'inline; filename="taleshelf.ics"',
        'cache-control': 'private, max-age=900',
        'x-robots-tag': 'noindex',
      })
      .send(body);
  }
  /** Movie releases in the viewer's (or the default) country. */
  @Get('releases') async releases(@Req() req: Request, @Query() query: unknown) {
    const session = await this.auth.session(req);
    return this.calendar.releases(query, requestLanguage(req), session?.userId ?? null);
  }
}

@Module({
  imports: [AuthModule, CatalogModule, SpoilersModule, PartiesModule],
  controllers: [CalendarController],
  providers: [CalendarService],
})
export class CalendarModule {}
