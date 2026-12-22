import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
  Injectable,
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { map } from 'rxjs';
import {
  bookmarkInput,
  COMEBACK_RECAP_EPISODES,
  capsuleInput,
  savedViewInput,
  tonightInput,
  type ComebackEpisodes,
  type ComebackItem,
  type ComebackState,
  type SavedLibraryView,
  type SeriesBookmark,
  type TheoryCapsule,
  type TonightPick,
  type TonightResult,
  type WatchProvider,
} from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import { DB, type PrismaClient } from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import { laterEpisode, redactRatings } from './rules.js';
import { localDay, notSnoozed, userTimezone, waitingSeries } from '../tracking/progress.js';
import { StreamingModule, StreamingService } from '../streaming/streaming.module.js';
import { viewingRouteProgress } from '../viewing-routes/steps.js';
import {
  doubleFeature,
  movieDirectors,
  PROGRAM_BREAK_MINUTES,
  type ProgramFilm,
} from './program.js';

/** Provider lookups per suggestion request; beyond that the result is marked incomplete. */
const MAX_PROVIDER_LOOKUPS = 24;
const MAX_PROGRAM_CANDIDATES = 24;
/** Days without a dated viewing after which a running series counts as paused. */
const COMEBACK_DAYS = 14;
const DAY = 86_400_000;

type NextEpisode = { id: string; season: number; number: number; runtimeMinutes: number | null };
type LastWatch = { mediaId: string; watchedAt: Date; season: number; number: number };

/** Whole calendar days between two YYYY-MM-DD values. */
const dayDiff = (from: string, to: string) =>
  Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY);

function serializeBookmark(row: {
  recap: string;
  curious: string;
  reason: string;
  seasonNumber: number | null;
  episodeNumber: number | null;
  updatedAt: Date;
}): SeriesBookmark {
  return {
    recap: row.recap,
    curious: row.curious,
    reason: row.reason,
    at:
      row.seasonNumber !== null && row.episodeNumber !== null
        ? { season: row.seasonNumber, number: row.episodeNumber }
        : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function validId(id: string) {
  if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige ID.');
}
function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException('Bitte prüfe deine Angaben.');
  return result.data;
}

@Injectable()
class BlindRatingsInterceptor implements NestInterceptor {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}
  async intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<Request>();
    if (req.method !== 'GET' || /\/api\/(auth|health|me)(\/|$)/.test(req.path))
      return next.handle();
    const session = await this.auth.session(req);
    if (!session) return next.handle();
    const user = await this.db.user.findUnique({
      where: { id: session.userId },
      select: { blindRatings: true },
    });
    if (!user?.blindRatings) return next.handle();
    const [entries, episodes] = await Promise.all([
      this.db.userMediaEntry.findMany({
        where: { userId: session.userId, rating: { not: null } },
        select: {
          mediaId: true,
          media: {
            select: {
              references: { where: { provider: 'tmdb' }, select: { type: true, externalId: true } },
            },
          },
        },
      }),
      this.db.episodeProgress.findMany({
        where: { userId: session.userId, rating: { not: null } },
        select: { episodeId: true },
      }),
    ]);
    const rated = new Set(
      entries.flatMap((e) => [
        e.mediaId,
        ...e.media.references.map((ref) => ref.type + ':' + ref.externalId),
      ]),
    );
    const episodeRated = new Set(episodes.map((e) => e.episodeId));
    const mediaId = req.path.match(/\/catalog\/([0-9a-f-]{36})(?:\/|$)/)?.[1];
    return next
      .handle()
      .pipe(map((value: unknown) => redactRatings(value, rated, episodeRated, mediaId)));
  }
}

@ApiTags('Personal watch tools')
@ApiCookieAuth()
@Controller('me/watch-tools')
class WatchToolsController {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(StreamingService) private readonly streaming: StreamingService,
  ) {}

  @Get('views') async views(@Req() req: Request): Promise<{ items: SavedLibraryView[] }> {
    const { userId } = await this.auth.require(req);
    const rows = await this.db.savedLibraryView.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        ...parse(savedViewInput, { name: row.name, version: row.version, filters: row.filters }),
      })),
    };
  }
  @Post('views') async saveView(
    @Req() req: Request,
    @Body() body: unknown,
  ): Promise<SavedLibraryView> {
    const { userId } = await this.auth.require(req);
    const input = parse(savedViewInput, body);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId}::uuid FOR UPDATE`;
      if ((await tx.savedLibraryView.count({ where: { userId } })) >= 50)
        throw new ConflictException('Du kannst bis zu 50 Ansichten speichern.');
      const row = await tx.savedLibraryView.create({ data: { userId, ...input } });
      return { id: row.id, ...input };
    });
  }
  @Delete('views/:id') async deleteView(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    validId(id);
    if (!(await this.db.savedLibraryView.deleteMany({ where: { id, userId } })).count)
      throw new NotFoundException('Ansicht nicht gefunden.');
    return { ok: true };
  }

  @Get('routes/:id') async route(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    return viewingRouteProgress(this.db, this.catalog, userId, id, requestLanguage(req));
  }

  @Get('tonight') async tonight(
    @Req() req: Request,
    @Query() query: unknown,
  ): Promise<TonightResult> {
    const { userId } = await this.auth.require(req);
    const input = parse(tonightInput, query);
    const type = input.mode ? 'MOVIE' : input.type;
    const watched: Prisma.MediaWhereInput | undefined =
      input.mode === 'discover'
        ? {
            OR: [
              { watches: { some: { userId } } },
              { entries: { some: { userId, status: { in: ['COMPLETED', 'REWATCHING'] } } } },
            ],
          }
        : undefined;
    const watchedCredits = watched
      ? await this.db.media.findMany({
          where: { type: 'MOVIE', ...watched },
          select: { people: true },
        })
      : [];
    const pastDirectors = watchedCredits.map((row) => movieDirectors(row.people));
    const knownDirectors = new Set(
      pastDirectors.flatMap((directors) => directors.map(({ id }) => id)),
    );
    const language = requestLanguage(req);
    const entries = await this.db.userMediaEntry.findMany({
      where: {
        userId,
        status: input.mode ? 'PLANNING' : { in: ['PLANNING', 'WATCHING', 'REWATCHING'] },
        ...(await notSnoozed(this.db, userId)),
        ...(input.exclude ? { mediaId: { notIn: input.exclude } } : {}),
        ...(type ? { media: { type, ...(watched ? { NOT: watched } : {}) } } : {}),
      },
      // Scan only small candidate fields; cast/crew JSON and translations are loaded for
      // the final (at most three) picks below, not for every title in a large library.
      select: {
        id: true,
        mediaId: true,
        status: true,
        rating: true,
        priority: true,
        media: { select: { type: true, runtimeMinutes: true, releaseDate: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const names = await this.catalog.genreLookup(language);
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { blindRatings: true },
    });
    const seriesIds = entries.filter((e) => e.media.type === 'TV').map((e) => e.mediaId);
    const [nextEpisodes, waiting] = await Promise.all([
      this.nextEpisodes(userId, seriesIds),
      waitingSeries(this.db, userId, seriesIds),
    ]);
    // With active subscriptions (and unless switched off) only titles included in one of them
    // qualify; unknown provider data never counts as included.
    const context =
      input.mine === 'false'
        ? { activeIds: new Set<number>(), region: '' }
        : await this.streaming.context(userId);
    const mine = context.activeIds.size > 0;
    let lookups = 0;
    let inspected = 0;
    const programFilms: ProgramFilm[] = [];
    const result: TonightResult = { items: [], incomplete: false, mine };
    // Existing watching entries first, then own priority, then oldest plans; no popularity or
    // rating bias (the sort is stable, so the creation order stays within each group).
    entries.sort(
      (a, b) =>
        Number(a.status === 'PLANNING') - Number(b.status === 'PLANNING') ||
        b.priority - a.priority,
    );
    for (const entry of entries) {
      if (result.items.length >= 3) break;
      if (waiting.has(entry.mediaId)) continue;
      const episode = entry.media.type === 'TV' ? nextEpisodes.get(entry.mediaId) : null;
      const minutes =
        entry.media.type === 'TV' ? episode?.runtimeMinutes : entry.media.runtimeMinutes;
      if (!minutes || minutes <= 0 || (entry.media.type === 'TV' && !episode)) {
        result.incomplete = true;
        continue;
      }
      if (
        entry.media.type === 'MOVIE' &&
        (!entry.media.releaseDate || entry.media.releaseDate > new Date())
      )
        continue;
      if (minutes > input.minutes - (input.mode === 'double' ? PROGRAM_BREAK_MINUTES + 1 : 0))
        continue;
      if (input.mode && inspected++ >= MAX_PROGRAM_CANDIDATES) {
        result.incomplete = true;
        break;
      }
      let streaming: WatchProvider[] | undefined;
      if (mine) {
        if (lookups >= MAX_PROVIDER_LOOKUPS) {
          result.incomplete = true;
          break;
        }
        lookups++;
        streaming =
          (await this.streaming.matches([entry.mediaId], context, language)).get(entry.mediaId) ??
          undefined;
        if (!streaming?.length) continue;
      }
      const selectedMedia = await this.db.media.findUniqueOrThrow({
        where: { id: entry.mediaId },
        include: mediaInclude(language),
      });
      const card = mediaCard(selectedMedia, names);
      // This endpoint is private and bypasses the global public response interceptor.
      if (user.blindRatings && entry.rating === null) {
        card.communityRating = null;
        card.voteCount = null;
      }
      const pick: TonightPick = {
        media: card,
        minutes,
        episode: episode
          ? { id: episode.id, season: episode.season, number: episode.number }
          : null,
        reason:
          entry.status !== 'PLANNING' ? 'continue' : entry.priority === 3 ? 'priority' : 'planned',
        ...(streaming ? { streaming } : {}),
      };
      if (input.mode === 'double') {
        programFilms.push({
          pick,
          directors: movieDirectors(selectedMedia.people),
          genres: selectedMedia.genres.map((genre) => genre.genreId),
        });
        continue;
      }
      if (input.mode === 'discover') {
        const director = movieDirectors(selectedMedia.people).find(
          ({ id }) => !knownDirectors.has(id),
        );
        if (!director) continue;
        result.discovery = {
          director: director.name,
          historyIncomplete: pastDirectors.some((directors) => directors.length === 0),
        };
        result.items.push(pick);
        break;
      }
      result.items.push(pick);
    }
    if (input.mode === 'double')
      return { ...result, ...doubleFeature(programFilms, input.minutes) };
    return result;
  }

  /**
   * First aired, unwatched regular episode per series. An unimported earlier season is a
   * barrier: never jump over unknown episodes (null then).
   */
  private async nextEpisodes(userId: string, mediaIds: string[]) {
    const result = new Map<string, NextEpisode | null>();
    if (!mediaIds.length) return result;
    const seasons = await this.db.season.findMany({
      where: { mediaId: { in: mediaIds }, number: { gt: 0 } },
      orderBy: { number: 'asc' },
      select: {
        mediaId: true,
        number: true,
        episodesImportedAt: true,
        episodes: {
          where: { airDate: { lte: new Date() }, progress: { none: { userId } } },
          orderBy: { number: 'asc' },
          take: 1,
          select: { id: true, number: true, runtimeMinutes: true },
        },
      },
    });
    for (const season of seasons) {
      if (result.has(season.mediaId)) continue;
      if (!season.episodesImportedAt) result.set(season.mediaId, null);
      else if (season.episodes[0])
        result.set(season.mediaId, { ...season.episodes[0], season: season.number });
    }
    return result;
  }
  /** Latest dated own viewing of a regular episode per series (catch-up entries excluded). */
  private async lastWatches(userId: string, mediaIds: string[]) {
    if (!mediaIds.length) return new Map<string, LastWatch>();
    const rows = await this.db.$queryRaw<LastWatch[]>`
      SELECT DISTINCT ON (w."mediaId") w."mediaId", w."watchedAt", s."number" AS "season",
             e."number"
      FROM "WatchEvent" w
      JOIN "Episode" e ON e."id" = w."episodeId"
      JOIN "Season" s ON s."id" = e."seasonId"
      WHERE w."userId" = ${userId}::uuid AND w."mediaId" = ANY(${mediaIds}::uuid[])
        AND w."backfill" = false AND w."datePrecision" = 'DAY' AND s."number" > 0
      ORDER BY w."mediaId", w."watchedAt" DESC, s."number" DESC, e."number" DESC`;
    return new Map(rows.map((row) => [row.mediaId, row]));
  }
  private furthest(userId: string, mediaId: string) {
    return this.db.episodeProgress.findFirst({
      where: { userId, episode: { mediaId, season: { number: { gt: 0 } } } },
      orderBy: [{ episode: { season: { number: 'desc' } } }, { episode: { number: 'desc' } }],
      select: { episode: { select: { number: true, season: { select: { number: true } } } } },
    });
  }
  private async requireSeries(mediaId: string) {
    const media = await this.db.media.findUnique({
      where: { id: mediaId },
      select: { type: true },
    });
    if (!media) throw new NotFoundException('Titel nicht gefunden.');
    if (media.type !== 'TV') throw new BadRequestException('Nur für Serien verfügbar.');
  }

  /** Own re-entry state of one series: last viewing, next episode and private notes. */
  @Get('comeback/:mediaId') async comeback(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
  ): Promise<ComebackState> {
    const { userId } = await this.auth.require(req);
    validId(mediaId);
    await this.requireSeries(mediaId);
    const [entry, bookmark, furthest, last, next, timezone] = await Promise.all([
      this.db.userMediaEntry.findUnique({
        where: { userId_mediaId: { userId, mediaId } },
        select: { status: true },
      }),
      this.db.seriesBookmark.findUnique({ where: { userId_mediaId: { userId, mediaId } } }),
      this.furthest(userId, mediaId),
      this.lastWatches(userId, [mediaId]).then((map) => map.get(mediaId) ?? null),
      this.nextEpisodes(userId, [mediaId]).then((map) => map.get(mediaId) ?? null),
      userTimezone(this.db, userId),
    ]);
    return {
      status: entry?.status ?? null,
      last: last
        ? { season: last.season, number: last.number, watchedAt: last.watchedAt.toISOString() }
        : null,
      furthest: furthest
        ? { season: furthest.episode.season.number, number: furthest.episode.number }
        : null,
      next: next ? { id: next.id, season: next.season, number: next.number } : null,
      pausedDays: last
        ? Math.max(0, dayDiff(localDay(timezone, last.watchedAt), localDay(timezone)))
        : null,
      bookmark: bookmark ? serializeBookmark(bookmark) : null,
    };
  }
  /**
   * TMDB descriptions of the last watched regular episodes, as a refresher. Only episodes with
   * own progress, so nothing beyond the viewer's position is shown; localized texts are fetched
   * for the seasons involved when they are missing.
   */
  @Get('comeback/:mediaId/episodes') async comebackEpisodes(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
  ): Promise<ComebackEpisodes> {
    const { userId } = await this.auth.require(req);
    validId(mediaId);
    await this.requireSeries(mediaId);
    const language = requestLanguage(req);
    const load = () =>
      this.db.episodeProgress.findMany({
        where: { userId, episode: { mediaId, season: { number: { gt: 0 } } } },
        orderBy: [{ episode: { season: { number: 'desc' } } }, { episode: { number: 'desc' } }],
        take: COMEBACK_RECAP_EPISODES,
        select: {
          episode: {
            select: {
              id: true,
              number: true,
              title: true,
              overview: true,
              stillPath: true,
              season: { select: { number: true } },
              translations: { where: { language }, select: { title: true, overview: true } },
            },
          },
        },
      });
    let rows = await load();
    const missing = [
      ...new Set(
        rows
          .filter((row) => !row.episode.translations.length)
          .map((row) => row.episode.season.number),
      ),
    ];
    if (language !== this.catalog.canonicalLanguage && missing.length) {
      // Loading a season stores its translated episode texts (cached by the catalog).
      for (const season of missing)
        await this.catalog.season(mediaId, String(season), language).catch(() => null);
      rows = await load();
    }
    return {
      items: rows.reverse().map(({ episode }) => ({
        id: episode.id,
        season: episode.season.number,
        number: episode.number,
        title: episode.translations[0]?.title || episode.title,
        overview: episode.translations[0]?.overview || episode.overview,
        stillPath: episode.stillPath,
      })),
    };
  }
  /** Saves the notes together with the current furthest watched regular episode. */
  @Put('comeback/:mediaId') async saveBookmark(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ): Promise<SeriesBookmark> {
    const { userId } = await this.auth.require(req);
    validId(mediaId);
    const input = parse(bookmarkInput, body);
    await this.requireSeries(mediaId);
    const furthest = await this.furthest(userId, mediaId);
    const position = {
      seasonNumber: furthest?.episode.season.number ?? null,
      episodeNumber: furthest?.episode.number ?? null,
    };
    const row = await this.db.seriesBookmark.upsert({
      where: { userId_mediaId: { userId, mediaId } },
      create: { userId, mediaId, ...input, ...position },
      update: { ...input, ...position },
    });
    return serializeBookmark(row);
  }
  @Delete('comeback/:mediaId') async deleteBookmark(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
  ) {
    const { userId } = await this.auth.require(req);
    validId(mediaId);
    await this.db.seriesBookmark.deleteMany({ where: { userId, mediaId } });
    return { ok: true };
  }
  /**
   * Series to get back into: paused ones and running ones without a dated viewing for
   * COMEBACK_DAYS days, as long as an aired next episode is known. Most recent pause first.
   */
  @Get('comeback') async comebackList(@Req() req: Request): Promise<{ items: ComebackItem[] }> {
    const { userId } = await this.auth.require(req);
    const language = requestLanguage(req);
    const entries = await this.db.userMediaEntry.findMany({
      where: {
        userId,
        status: { in: ['WATCHING', 'REWATCHING', 'ON_HOLD'] },
        media: { type: 'TV' },
        ...(await notSnoozed(this.db, userId)),
      },
      select: { mediaId: true, status: true, rating: true },
    });
    const waiting = await waitingSeries(
      this.db,
      userId,
      entries.map((entry) => entry.mediaId),
    );
    const ids = entries.map((entry) => entry.mediaId).filter((id) => !waiting.has(id));
    const [last, next, notes, timezone] = await Promise.all([
      this.lastWatches(userId, ids),
      this.nextEpisodes(userId, ids),
      this.db.seriesBookmark.findMany({
        where: { userId, mediaId: { in: ids } },
        select: { mediaId: true },
      }),
      userTimezone(this.db, userId),
    ]);
    const today = localDay(timezone);
    const withNotes = new Set(notes.map((row) => row.mediaId));
    const picked = entries
      .map((entry) => {
        const watch = last.get(entry.mediaId) ?? null;
        const pausedDays = watch
          ? Math.max(0, dayDiff(localDay(timezone, watch.watchedAt), today))
          : null;
        return { entry, watch, pausedDays, next: next.get(entry.mediaId) ?? null };
      })
      .filter(
        (item) =>
          item.next && (item.entry.status === 'ON_HOLD' || (item.pausedDays ?? 0) >= COMEBACK_DAYS),
      )
      .sort(
        (a, b) =>
          (b.watch?.watchedAt.getTime() ?? 0) - (a.watch?.watchedAt.getTime() ?? 0) ||
          a.entry.mediaId.localeCompare(b.entry.mediaId),
      )
      .slice(0, 8);
    if (!picked.length) return { items: [] };
    const [media, names, user] = await Promise.all([
      this.db.media.findMany({
        where: { id: { in: picked.map((item) => item.entry.mediaId) } },
        include: mediaInclude(language),
      }),
      this.catalog.genreLookup(language),
      this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { blindRatings: true } }),
    ]);
    const cards = new Map(media.map((item) => [item.id, mediaCard(item, names)]));
    // Private endpoint, bypasses the global blind-ratings interceptor like "tonight".
    if (user.blindRatings)
      for (const item of picked) {
        const card = cards.get(item.entry.mediaId);
        if (card && item.entry.rating === null) {
          card.communityRating = null;
          card.voteCount = null;
        }
      }
    return {
      items: picked.flatMap((item) => {
        const card = cards.get(item.entry.mediaId);
        if (!card || !item.next) return [];
        return [
          {
            media: card,
            status: item.entry.status as ComebackItem['status'],
            last: item.watch
              ? {
                  season: item.watch.season,
                  number: item.watch.number,
                  watchedAt: item.watch.watchedAt.toISOString(),
                }
              : null,
            next: { id: item.next.id, season: item.next.season, number: item.next.number },
            pausedDays: item.pausedDays,
            hasNotes: withNotes.has(item.entry.mediaId),
          },
        ];
      }),
    };
  }
  @Get('episodes/:mediaId') async episodes(@Req() req: Request, @Param('mediaId') mediaId: string) {
    const { userId } = await this.auth.require(req);
    validId(mediaId);
    const rows = await this.db.episode.findMany({
      where: { mediaId, season: { number: { gt: 0 } } },
      orderBy: [{ season: { number: 'asc' } }, { number: 'asc' }],
      select: {
        id: true,
        number: true,
        season: { select: { number: true } },
        progress: { where: { userId }, select: { userId: true } },
      },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        season: row.season.number,
        number: row.number,
        watched: row.progress.length > 0,
      })),
    };
  }
  @Get('capsules/:mediaId') async capsules(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
  ): Promise<{ items: TheoryCapsule[] }> {
    const { userId } = await this.auth.require(req);
    validId(mediaId);
    const rows = await this.db.theoryCapsule.findMany({
      where: { userId, mediaId },
      orderBy: { createdAt: 'desc' },
      include: {
        source: { include: { season: true } },
        target: { include: { season: true, progress: { where: { userId } } } },
      },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        source: { id: row.source.id, season: row.source.season.number, number: row.source.number },
        target: { id: row.target.id, season: row.target.season.number, number: row.target.number },
        createdAt: row.createdAt.toISOString(),
        openedAt: row.openedAt?.toISOString() ?? null,
        ready: !!row.openedAt || row.target.progress.length > 0,
        ...(row.openedAt ? { body: row.body } : {}),
      })),
    };
  }
  @Post('capsules/:mediaId') async seal(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ) {
    const { userId } = await this.auth.require(req);
    validId(mediaId);
    const input = parse(capsuleInput, body);
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId}::uuid FOR UPDATE`;
      const episodes = await tx.episode.findMany({
        where: {
          id: { in: [input.sourceEpisodeId, input.targetEpisodeId] },
          mediaId,
          season: { number: { gt: 0 } },
        },
        include: { season: true, progress: { where: { userId } } },
      });
      const source = episodes.find((e) => e.id === input.sourceEpisodeId);
      const target = episodes.find((e) => e.id === input.targetEpisodeId);
      if (
        !source ||
        !target ||
        !source.progress.length ||
        target.progress.length ||
        !laterEpisode(
          { season: source.season.number, number: source.number },
          { season: target.season.number, number: target.number },
        )
      )
        throw new BadRequestException(
          'Wähle eine gesehene Folge und eine spätere, noch ungesehene Folge derselben Serie.',
        );
      if ((await tx.theoryCapsule.count({ where: { userId, mediaId } })) >= 100)
        throw new ConflictException('Für diese Serie sind bereits 100 Zeitkapseln gespeichert.');
      await tx.theoryCapsule.create({ data: { userId, mediaId, ...input } });
    });
    return { ok: true };
  }
  @Post('capsules/:id/open') async open(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    validId(id);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId}::uuid FOR UPDATE`;
      const row = await tx.theoryCapsule.findFirst({ where: { id, userId } });
      if (!row) throw new NotFoundException('Zeitkapsel nicht gefunden.');
      if (
        !row.openedAt &&
        !(await tx.episodeProgress.findUnique({
          where: { userId_episodeId: { userId, episodeId: row.targetEpisodeId } },
        }))
      )
        throw new ConflictException('Die gewählte Folge ist noch nicht als gesehen markiert.');
      await tx.theoryCapsule.update({
        where: { id },
        data: { openedAt: row.openedAt ?? new Date() },
      });
      return { ok: true };
    });
  }
  @Delete('capsules/:id') async remove(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    validId(id);
    if (!(await this.db.theoryCapsule.deleteMany({ where: { id, userId } })).count)
      throw new NotFoundException('Zeitkapsel nicht gefunden.');
    return { ok: true };
  }
}
@Module({
  imports: [AuthModule, CatalogModule, StreamingModule],
  controllers: [WatchToolsController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: BlindRatingsInterceptor }],
})
export class WatchToolsModule {}
