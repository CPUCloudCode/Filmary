import {
  Module,
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Req,
  Param,
  Query,
  Body,
  Inject,
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
  HttpCode,
} from '@nestjs/common';
import { ApiTags, ApiCookieAuth, ApiQuery } from '@nestjs/swagger';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  episodeMarkInput,
  episodeRatingInput,
  seasonRatingInput,
  movieWatchInput,
  nextEpisodeInput,
  progressInput,
  removeWatchesInput,
  watchDetailsInput,
  watchContext,
  watchPlaces,
  type WatchPlace,
  type WatchPrecision,
  rewatchCountInput,
  type AiringItem,
  type ContinueItem,
  type DiaryPage,
  type WatchEntry,
  type TrackingState,
  type TrackingStatus,
} from '@filmary/contracts';
import { mediaCard, mediaInclude, type MediaRecord } from '@filmary/metadata';
import { requestLanguage } from '../i18n.js';
import { DB, type PrismaClient } from '../platform.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { SpoilersModule, SpoilerService } from '../spoilers/spoilers.module.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { StreamingModule, StreamingService } from '../streaming/streaming.module.js';
import {
  dayDate,
  localDay,
  notSnoozed,
  progressChanges,
  seriesStatus,
  progressFor,
  seasonBreakdown,
  userTimezone,
  waitingSeries,
  withProgress,
} from './progress.js';
import { groupEvents } from './group.js';
import { recordStatus } from '../activity/record.js';

const episodeSelect = (language: string) =>
  ({
    id: true,
    number: true,
    title: true,
    season: { select: { number: true } },
    translations: { where: { language }, select: { title: true } },
  }) as const;
/** First day of the period of an inexact date (`2021-03-17` → `2021-03-01` / `2021-01-01`). */
function periodStart(day: string, precision: WatchPrecision) {
  return precision === 'YEAR'
    ? day.slice(0, 4) + '-01-01'
    : precision === 'MONTH'
      ? day.slice(0, 7) + '-01'
      : day;
}
const eventSelect = (language: string) =>
  ({
    id: true,
    mediaId: true,
    watchedAt: true,
    runtimeMinutes: true,
    batchId: true,
    backfill: true,
    datePrecision: true,
    episode: { select: episodeSelect(language) },
  }) as const;
/**
 * Private viewing details of own diary entries. A grouped entry shows a place only when all its
 * viewings share it, and the newest non-empty note. Feeds never call this.
 */
function withDetails<T extends WatchEntry>(
  groups: T[],
  rows: { id: string; place: string | null; note: string; viewingContext: string | null }[],
): T[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return groups.map((group) => {
    const own = group.ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
    const places = new Set(own.map((row) => row.place));
    const place = places.size === 1 ? ([...places][0] as WatchPlace | null) : null;
    return {
      ...group,
      place,
      note: own.find((row) => row.note)?.note ?? '',
      viewingContext: byId.get(group.id)?.viewingContext ?? null,
    };
  });
}
function validId(id: string) {
  if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige ID.');
}
function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new BadRequestException('Ungültige Angaben.');
  return parsed.data;
}
const endedStatuses = new Set(['Ended', 'Canceled', 'Released']);
/** Idempotency prefix of catch-up viewings created by entering a rewatch count. */
const ENTERED_REWATCH = 'rewatches:';
/** Upper bound for catch-up viewings created by one rewatch change. */
const MAX_REWATCH_ROWS = 100000;
@Injectable()
export class TrackingService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(StreamingService) private readonly streaming: StreamingService,
    @Inject(SpoilerService) private readonly spoilers: SpoilerService,
  ) {}
  private async media(mediaId: string) {
    validId(mediaId);
    const media = await this.db.media.findUnique({
      where: { id: mediaId },
      select: { id: true, type: true, runtimeMinutes: true, productionStatus: true },
    });
    if (!media) throw new NotFoundException('Titel nicht gefunden.');
    return media;
  }
  private async regularSeasons(mediaId: string) {
    let seasons = await this.db.season.findMany({
      where: { mediaId, number: { gt: 0 } },
      orderBy: { number: 'asc' },
    });
    if (seasons.length === 0) {
      // Titles imported from lists have no season summaries yet.
      await this.catalog.detail(mediaId).catch(() => null);
      seasons = await this.db.season.findMany({
        where: { mediaId, number: { gt: 0 } },
        orderBy: { number: 'asc' },
      });
    }
    return seasons;
  }
  /** First aired regular episode without progress. Imports missing seasons on demand. */
  private async findNext(
    userId: string,
    mediaId: string,
    importMissing: boolean,
    language = this.catalog.canonicalLanguage,
  ) {
    const seasons = importMissing
      ? await this.regularSeasons(mediaId)
      : await this.db.season.findMany({
          where: { mediaId, number: { gt: 0 } },
          orderBy: { number: 'asc' },
        });
    for (const season of seasons) {
      if (!season.episodesImportedAt) {
        if (!importMissing) return null;
        if (!(await this.catalog.ensureSeason(mediaId, season.number))) return null;
      }
      const episode = await this.db.episode.findFirst({
        where: {
          seasonId: season.id,
          airDate: { lte: new Date() },
          progress: { none: { userId } },
        },
        orderBy: { number: 'asc' },
        select: episodeSelect(language),
      });
      if (episode) {
        // Episode shield: the next episode is unseen, so its title stays out.
        const shielded = (await this.spoilers.shieldedSeries(userId, [mediaId])).has(mediaId);
        return {
          id: episode.id,
          season: episode.season.number,
          number: episode.number,
          title: shielded ? '' : episode.translations[0]?.title || episode.title,
        };
      }
    }
    return null;
  }
  /** Keeps the library entry consistent with recorded progress (AniList-like automation). */
  private async syncSeries(userId: string, mediaId: string, increased: boolean, backfill = false) {
    const [entry, progress, media, timezone] = await Promise.all([
      this.db.userMediaEntry.findUnique({ where: { userId_mediaId: { userId, mediaId } } }),
      progressFor(this.db, userId, mediaId),
      this.db.media.findUniqueOrThrow({
        where: { id: mediaId },
        select: { productionStatus: true },
      }),
      userTimezone(this.db, userId),
    ]);
    const today = dayDate(localDay(timezone))!;
    const finished =
      !!progress.total &&
      progress.watched >= progress.total &&
      endedStatuses.has(media.productionStatus ?? '');
    if (!entry) {
      if (!increased || progress.watched === 0) return;
      await this.db.userMediaEntry.create({
        data: {
          userId,
          mediaId,
          status: finished ? 'COMPLETED' : 'WATCHING',
          startedAt: today,
          completedAt: finished ? today : null,
        },
      });
      if (finished) await recordStatus(this.db, userId, mediaId, 'COMPLETED', null);
      return;
    }
    const data: {
      status?: TrackingStatus;
      startedAt?: Date;
      completedAt?: Date;
      rewatchCount?: number;
    } = {};
    const { status, completes, rewatch } = seriesStatus(entry.status, {
      increased,
      backfill,
      finished,
      watched: progress.watched,
      total: progress.total,
    });
    // Catch-up logging (series marked as completed) leaves the user's dates alone.
    if (
      increased &&
      !backfill &&
      !entry.startedAt &&
      (!entry.completedAt || entry.completedAt >= today)
    )
      data.startedAt = today;
    if (completes) {
      // Finishing a rewatch counts it (AniList "repeat").
      if (rewatch) data.rewatchCount = entry.rewatchCount + 1;
      const start = data.startedAt ?? entry.startedAt;
      if (!backfill && !entry.completedAt && (!start || start <= today)) data.completedAt = today;
    }
    if (status !== entry.status && status !== null) data.status = status;
    if (Object.keys(data).length)
      await this.db.userMediaEntry.update({ where: { id: entry.id }, data });
    if (data.status && !backfill)
      await recordStatus(this.db, userId, mediaId, data.status, entry.status);
  }
  async markEpisodes(userId: string, mediaId: string, body: unknown) {
    const input = parse(episodeMarkInput, body);
    const media = await this.media(mediaId);
    if (media.type !== 'TV') throw new BadRequestException('Nur Serien haben Episoden.');
    const ids = [...new Set(input.episodeIds)];
    await this.applyEpisodes(userId, media, ids, input.watched, input.idempotencyKey);
    return this.state(userId, mediaId);
  }
  private async applyEpisodes(
    userId: string,
    media: { id: string; runtimeMinutes: number | null },
    ids: string[],
    watched: boolean,
    key: string,
    options: { backfill?: boolean; sync?: boolean; place?: WatchPlace | null } = {},
  ) {
    if (ids.length === 0) return;
    const episodes = await this.db.episode.findMany({
      where: { id: { in: ids }, mediaId: media.id },
      select: { id: true, runtimeMinutes: true },
    });
    if (episodes.length !== ids.length) throw new BadRequestException('Unbekannte Episode.');
    await this.db.$transaction(async (tx) => {
      const existing = new Set(
        (
          await tx.episodeProgress.findMany({
            where: { userId, episodeId: { in: ids } },
            select: { episodeId: true },
          })
        ).map((row) => row.episodeId),
      );
      if (watched) {
        const now = new Date();
        const fresh = episodes.filter((episode) => !existing.has(episode.id));
        if (fresh.length === 0) return;
        // Episodes logged in one action form one diary entry.
        const batchId = fresh.length > 1 ? randomUUID() : null;
        await tx.episodeProgress.createMany({
          data: fresh.map((episode) => ({ userId, episodeId: episode.id, completedAt: now })),
          skipDuplicates: true,
        });
        await tx.watchEvent.createMany({
          data: fresh.map((episode) => ({
            userId,
            mediaId: media.id,
            episodeId: episode.id,
            watchedAt: now,
            runtimeMinutes: episode.runtimeMinutes ?? media.runtimeMinutes ?? 0,
            idempotencyKey: (key + ':' + episode.id).slice(0, 160),
            batchId,
            backfill: options.backfill ?? false,
            place: options.place ?? null,
          })),
          skipDuplicates: true,
        });
      } else {
        const removed = [...existing];
        if (removed.length === 0) return;
        await tx.episodeProgress.deleteMany({ where: { userId, episodeId: { in: removed } } });
        // Unchecking corrects the most recent viewing of each episode; older rewatches stay.
        await tx.$executeRaw`
          DELETE FROM "WatchEvent" WHERE "id" IN (
            SELECT DISTINCT ON ("episodeId") "id" FROM "WatchEvent"
            WHERE "userId" = ${userId}::uuid AND "episodeId" = ANY(${removed}::uuid[])
            ORDER BY "episodeId", "watchedAt" DESC, "id" DESC
          )`;
      }
    });
    if (options.sync !== false) await this.syncSeries(userId, media.id, watched, options.backfill);
  }
  async next(userId: string, mediaId: string, body: unknown) {
    const input = parse(nextEpisodeInput, body);
    const media = await this.media(mediaId);
    if (media.type !== 'TV') throw new BadRequestException('Nur Serien haben Episoden.');
    const episode = await this.findNext(userId, mediaId, true);
    if (!episode)
      throw new ConflictException('Es gibt keine weitere ausgestrahlte Episode zum Markieren.');
    await this.applyEpisodes(userId, media, [episode.id], true, input.idempotencyKey);
    return this.state(userId, mediaId);
  }
  /**
   * Ordered aired regular episodes, importing seasons until `limit` episodes are known.
   * Missing seasons are fetched a few at a time in parallel: long series (20+ seasons)
   * would otherwise wait for one metadata round trip per season.
   */
  private async airedRegularEpisodes(mediaId: string, limit = Number.POSITIVE_INFINITY) {
    const seasons = (await this.regularSeasons(mediaId)).slice(0, 60);
    const ordered: string[] = [];
    for (let index = 0; index < seasons.length && ordered.length < limit; index += 6) {
      const batch = seasons.slice(index, index + 6);
      const imported = await Promise.all(
        batch.map((season) => this.catalog.ensureSeason(mediaId, season.number)),
      );
      if (imported.includes(false))
        throw new ConflictException('Die Episodenliste ist gerade nicht verfügbar.');
      const episodes = await this.db.episode.findMany({
        where: { seasonId: { in: batch.map((season) => season.id) }, airDate: { lte: new Date() } },
        orderBy: [{ season: { number: 'asc' } }, { number: 'asc' }],
        select: { id: true },
      });
      ordered.push(...episodes.map((episode) => episode.id));
    }
    return ordered;
  }
  async setProgress(userId: string, mediaId: string, body: unknown) {
    const input = parse(progressInput, body);
    const media = await this.media(mediaId);
    if (media.type !== 'TV') throw new BadRequestException('Nur Serien haben Episoden.');
    const ordered = await this.airedRegularEpisodes(mediaId, input.count);
    if (input.count > ordered.length)
      throw new BadRequestException(
        'Es sind nur ' + ordered.length + ' ausgestrahlte Episoden verfügbar.',
      );
    const progress = await this.db.episodeProgress.findMany({
      where: { userId, episode: { mediaId, season: { number: { gt: 0 } } } },
      select: { episodeId: true },
    });
    const { remove, watchedNow } = progressChanges(
      ordered.slice(0, input.count),
      progress.map((row) => row.episodeId),
    );
    await this.applyEpisodes(userId, media, remove, false, input.idempotencyKey);
    await this.applyEpisodes(userId, media, watchedNow, true, input.idempotencyKey, {
      place: input.place,
    });
    return this.state(userId, mediaId);
  }
  /**
   * Called when a title is set to "completed": a series gets every aired regular episode,
   * a film one viewing if none was logged. Logged as catch-up so dated statistics skip it.
   */
  async completeTitle(userId: string, mediaId: string) {
    const media = await this.media(mediaId);
    if (media.type === 'MOVIE') {
      const views = await this.db.watchEvent.count({ where: { userId, mediaId } });
      if (views === 0)
        await this.db.watchEvent.create({
          data: {
            userId,
            mediaId,
            watchedAt: new Date(),
            runtimeMinutes: media.runtimeMinutes ?? 0,
            idempotencyKey: 'complete:' + randomUUID(),
            backfill: true,
          },
        });
      return;
    }
    const ordered = await this.airedRegularEpisodes(mediaId).catch(() => [] as string[]);
    if (!ordered.length) return;
    const progress = await this.db.episodeProgress.findMany({
      where: { userId, episodeId: { in: ordered } },
      select: { episodeId: true },
    });
    const have = new Set(progress.map((row) => row.episodeId));
    const missing = ordered.filter((id) => !have.has(id));
    for (let index = 0; index < missing.length; index += 500)
      await this.applyEpisodes(
        userId,
        media,
        missing.slice(index, index + 500),
        true,
        'complete:' + randomUUID(),
        { backfill: true, sync: false },
      );
  }
  async rateEpisode(userId: string, mediaId: string, episodeId: string, body: unknown) {
    const input = parse(episodeRatingInput, body);
    validId(episodeId);
    await this.media(mediaId);
    const updated = await this.db.episodeProgress.updateMany({
      where: { userId, episodeId, episode: { mediaId } },
      data: { rating: input.rating },
    });
    if (updated.count === 0)
      throw new ConflictException('Markiere die Episode zuerst als gesehen.');
    return this.state(userId, mediaId);
  }
  /**
   * Own rating of a whole regular season. Needs at least one watched episode of that season when
   * it is set; afterwards it stays on its own (a series rewatch or unchecking keeps it).
   */
  async rateSeason(userId: string, mediaId: string, number: string, body: unknown) {
    const input = parse(seasonRatingInput, body);
    const season = Number(number);
    if (!/^[0-9]{1,3}$/.test(number) || season < 1)
      throw new BadRequestException('Nur reguläre Staffeln lassen sich bewerten.');
    const media = await this.media(mediaId);
    if (media.type !== 'TV') throw new BadRequestException('Staffeln gibt es nur bei Serien.');
    if (input.rating === null) {
      await this.db.seasonRating.deleteMany({ where: { userId, mediaId, season } });
      return this.state(userId, mediaId);
    }
    const seen = await this.db.episodeProgress.count({
      where: { userId, episode: { mediaId, season: { number: season } } },
    });
    if (seen === 0)
      throw new ConflictException(
        'Markiere zuerst mindestens eine Folge dieser Staffel als gesehen.',
      );
    await this.db.seasonRating.upsert({
      where: { userId_mediaId_season: { userId, mediaId, season } },
      create: { userId, mediaId, season, rating: input.rating },
      update: { rating: input.rating },
    });
    return this.state(userId, mediaId);
  }
  /**
   * Sets the number of completed rewatches of a series. Each added rewatch becomes one batch of
   * catch-up viewings of every aired regular episode, so the watch time includes it while dated
   * statistics and feeds skip it. Lowering the number removes entered rewatches, newest first;
   * rewatches tracked episode by episode stay in the diary.
   */
  async setRewatches(userId: string, mediaId: string, body: unknown) {
    const input = parse(rewatchCountInput, body);
    const media = await this.media(mediaId);
    if (media.type !== 'TV')
      throw new BadRequestException('Für Filme wird eine weitere Sichtung protokolliert.');
    const entry = await this.db.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId, mediaId } },
      select: { id: true, rewatchCount: true },
    });
    if (!entry) throw new ConflictException('Füge den Titel zuerst deiner Bibliothek hinzu.');
    const delta = input.count - entry.rewatchCount;
    if (delta > 0) {
      const ordered = await this.airedRegularEpisodes(mediaId);
      if (!ordered.length)
        throw new ConflictException('Die Episodenliste ist gerade nicht verfügbar.');
      if (ordered.length * delta > MAX_REWATCH_ROWS)
        throw new BadRequestException('So viele Rewatches lassen sich nicht auf einmal eintragen.');
      const episodes = await this.db.episode.findMany({
        where: { id: { in: ordered } },
        select: { id: true, runtimeMinutes: true },
      });
      const runtime = new Map(
        episodes.map((episode) => [
          episode.id,
          episode.runtimeMinutes ?? media.runtimeMinutes ?? 0,
        ]),
      );
      const watchedAt = new Date();
      const rows = Array.from({ length: delta }, () => randomUUID()).flatMap((batchId) =>
        ordered.map((episodeId) => ({
          userId,
          mediaId,
          episodeId,
          watchedAt,
          runtimeMinutes: runtime.get(episodeId) ?? 0,
          idempotencyKey: ENTERED_REWATCH + batchId + ':' + episodeId,
          batchId,
          backfill: true,
        })),
      );
      await this.db.$transaction(async (tx) => {
        for (let index = 0; index < rows.length; index += 5000)
          await tx.watchEvent.createMany({ data: rows.slice(index, index + 5000) });
        await tx.userMediaEntry.update({
          where: { id: entry.id },
          data: { rewatchCount: input.count },
        });
      });
    } else if (delta < 0) {
      const batches = await this.db.watchEvent.groupBy({
        by: ['batchId'],
        where: {
          userId,
          mediaId,
          batchId: { not: null },
          idempotencyKey: { startsWith: ENTERED_REWATCH },
        },
        _max: { watchedAt: true },
        orderBy: { _max: { watchedAt: 'desc' } },
        take: -delta,
      });
      const ids = batches.flatMap((batch) => (batch.batchId ? [batch.batchId] : []));
      await this.db.$transaction([
        this.db.watchEvent.deleteMany({
          where: {
            userId,
            mediaId,
            batchId: { in: ids },
            idempotencyKey: { startsWith: ENTERED_REWATCH },
          },
        }),
        this.db.userMediaEntry.update({
          where: { id: entry.id },
          data: { rewatchCount: input.count },
        }),
      ]);
    }
    return this.state(userId, mediaId);
  }
  /**
   * Re-derives the stored runtime of every own viewing from the current metadata. Runtimes are
   * kept per viewing when it is logged; episodes TMDB had no runtime for yet count 0 minutes
   * until this runs. One set-based statement, so it is cheap even for large diaries.
   */
  async recalculate(userId: string) {
    const updated = await this.db.$executeRaw`
      UPDATE "WatchEvent" AS w SET "runtimeMinutes" = r.minutes
      FROM (
        SELECT v."id", COALESCE(e."runtimeMinutes", m."runtimeMinutes", 0) AS minutes
        FROM "WatchEvent" v
        JOIN "Media" m ON m."id" = v."mediaId"
        LEFT JOIN "Episode" e ON e."id" = v."episodeId"
        WHERE v."userId" = ${userId}::uuid
      ) AS r
      WHERE w."id" = r."id" AND r.minutes > 0 AND w."runtimeMinutes" <> r.minutes`;
    const missing = await this.db.watchEvent.count({ where: { userId, runtimeMinutes: 0 } });
    // Also invalidates snapshots built from older metadata (genres, budgets, credits); the
    // request then queues a fresh precomputation (see StatsCache).
    await this.db.userStatsVersion.upsert({
      where: { userId },
      create: { userId, version: 1 },
      update: { version: { increment: 1 }, changedAt: new Date() },
    });
    return { updated, missing };
  }
  async rewatch(userId: string, mediaId: string) {
    const media = await this.media(mediaId);
    if (media.type !== 'TV')
      throw new BadRequestException('Für Filme wird eine weitere Sichtung protokolliert.');
    await this.db.$transaction([
      // Progress restarts; earlier viewings remain in the diary and statistics.
      this.db.episodeProgress.deleteMany({ where: { userId, episode: { mediaId } } }),
      this.db.userMediaEntry.upsert({
        where: { userId_mediaId: { userId, mediaId } },
        create: { userId, mediaId, status: 'REWATCHING' },
        update: { status: 'REWATCHING' },
      }),
    ]);
    await recordStatus(this.db, userId, mediaId, 'REWATCHING', null);
    return this.state(userId, mediaId);
  }
  async logMovie(userId: string, mediaId: string, body: unknown) {
    const input = parse(movieWatchInput, body);
    const media = await this.media(mediaId);
    if (media.type !== 'MOVIE')
      throw new BadRequestException('Serien werden über Episoden protokolliert.');
    const timezone = await userTimezone(this.db, userId);
    const today = localDay(timezone);
    const precision = input.watchedAt ? input.precision : 'DAY';
    const day = periodStart(input.watchedAt ?? today, precision);
    if (day > today) throw new BadRequestException('Das Datum liegt in der Zukunft.');
    const watchedAt =
      day === today && precision === 'DAY' ? new Date() : new Date(day + 'T12:00:00.000Z');
    // An inexact viewing does not invent an exact completion day.
    const date = precision === 'DAY' ? dayDate(day)! : null;
    await this.db.$transaction(async (tx) => {
      await tx.watchEvent.upsert({
        where: { userId_idempotencyKey: { userId, idempotencyKey: input.idempotencyKey } },
        create: {
          userId,
          mediaId,
          watchedAt,
          runtimeMinutes: media.runtimeMinutes ?? 0,
          idempotencyKey: input.idempotencyKey,
          place: input.place,
          datePrecision: precision,
        },
        update: {},
      });
      const entry = await tx.userMediaEntry.findUnique({
        where: { userId_mediaId: { userId, mediaId } },
      });
      if (!entry) {
        await tx.userMediaEntry.create({
          data: { userId, mediaId, status: 'COMPLETED', completedAt: date },
        });
        return;
      }
      const data: { status?: TrackingStatus; completedAt?: Date } = {};
      if (entry.status !== 'COMPLETED') data.status = 'COMPLETED';
      if (date && !entry.completedAt && (!entry.startedAt || entry.startedAt <= date))
        data.completedAt = date;
      if (Object.keys(data).length)
        await tx.userMediaEntry.update({ where: { id: entry.id }, data });
    });
    return this.state(userId, mediaId);
  }
  /**
   * A film set back to "planned" is not seen yet: removes all its viewings (diary, watch time)
   * and the rewatch count. Series reset their progress through `setProgress` instead.
   */
  async clearMovieWatches(userId: string, mediaId: string) {
    const media = await this.media(mediaId);
    if (media.type !== 'MOVIE')
      throw new BadRequestException('Serien werden über den Fortschritt zurückgesetzt.');
    await this.db.$transaction(async (tx) => {
      await tx.watchEvent.deleteMany({ where: { userId, mediaId } });
      await tx.userMediaEntry.updateMany({
        where: { userId, mediaId },
        data: { rewatchCount: 0 },
      });
    });
    return this.state(userId, mediaId);
  }
  /** Place and note of own viewings; other people's ids are ignored like missing ones. */
  async setWatchDetails(userId: string, body: unknown) {
    const input = parse(watchDetailsInput, body);
    let dated: { watchedAt: Date; backfill: boolean; datePrecision: WatchPrecision } | undefined;
    if (input.date === null) {
      // Unknown date: a catch-up entry, like marking a title as completed.
      const first = await this.db.watchEvent.findFirst({
        where: { userId, id: { in: input.ids } },
        select: { watchedAt: true },
      });
      if (first) dated = { watchedAt: first.watchedAt, backfill: true, datePrecision: 'DAY' };
    } else if (input.date) {
      const today = localDay(await userTimezone(this.db, userId));
      const day = periodStart(input.date.day, input.date.precision);
      if (day > today) throw new BadRequestException('Das Datum liegt in der Zukunft.');
      dated = {
        watchedAt: new Date(day + 'T12:00:00.000Z'),
        backfill: false,
        datePrecision: input.date.precision,
      };
    }
    const { count } = await this.db.watchEvent.updateMany({
      where: { userId, id: { in: input.ids } },
      data: {
        place: input.place,
        note: input.note,
        ...(input.viewingContext !== undefined ? { viewingContext: input.viewingContext } : {}),
        ...dated,
      },
    });
    if (count === 0) throw new NotFoundException('Sichtung nicht gefunden.');
  }
  async removeWatches(userId: string, body: unknown) {
    const { ids } = parse(removeWatchesInput, body);
    const events = await this.db.watchEvent.findMany({
      where: { id: { in: ids }, userId },
      select: { id: true, episodeId: true, mediaId: true },
    });
    if (events.length === 0) throw new NotFoundException('Sichtung nicht gefunden.');
    await this.db.$transaction(async (tx) => {
      await tx.watchEvent.deleteMany({ where: { id: { in: events.map((event) => event.id) } } });
      const episodeIds = [
        ...new Set(events.flatMap((event) => (event.episodeId ? [event.episodeId] : []))),
      ];
      if (episodeIds.length) {
        const remaining = new Set(
          (
            await tx.watchEvent.findMany({
              where: { userId, episodeId: { in: episodeIds } },
              select: { episodeId: true },
            })
          ).map((row) => row.episodeId),
        );
        // Without any remaining viewing an episode is no longer watched.
        const orphaned = episodeIds.filter((id) => !remaining.has(id));
        if (orphaned.length)
          await tx.episodeProgress.deleteMany({ where: { userId, episodeId: { in: orphaned } } });
      }
    });
    for (const mediaId of new Set(events.filter((e) => e.episodeId).map((e) => e.mediaId)))
      await this.syncSeries(userId, mediaId, false);
  }
  async state(
    userId: string,
    mediaId: string,
    language = this.catalog.canonicalLanguage,
  ): Promise<TrackingState> {
    const media = await this.media(mediaId);
    const [progressRows, events, watchCount, timezone, seasonRows] = await Promise.all([
      media.type === 'TV'
        ? this.db.episodeProgress.findMany({
            where: { userId, episode: { mediaId } },
            select: { episodeId: true, rating: true },
          })
        : Promise.resolve([]),
      this.db.watchEvent.findMany({
        where: { userId, mediaId },
        orderBy: [{ watchedAt: 'desc' }, { id: 'asc' }],
        take: 400,
        select: { ...eventSelect(language), place: true, note: true, viewingContext: true },
      }),
      this.db.watchEvent.count({ where: { userId, mediaId } }),
      userTimezone(this.db, userId),
      media.type === 'TV'
        ? this.db.seasonRating.findMany({
            where: { userId, mediaId },
            select: { season: true, rating: true },
          })
        : Promise.resolve([]),
    ]);
    const ratings = progressRows.flatMap((row) =>
      row.rating !== null ? [[row.episodeId, row.rating] as const] : [],
    );
    return {
      mediaId,
      watchedEpisodeIds: progressRows.map((row) => row.episodeId),
      progress:
        media.type === 'TV'
          ? await progressFor(this.db, userId, mediaId)
          : { watched: watchCount > 0 ? 1 : 0, total: 1 },
      seasons: media.type === 'TV' ? await seasonBreakdown(this.db, mediaId) : [],
      watchCount,
      events: withDetails(groupEvents(events, timezone).slice(0, 30), events),
      nextEpisode:
        media.type === 'TV' ? await this.findNext(userId, mediaId, false, language) : null,
      episodeRatings: Object.fromEntries(ratings),
      episodeMean: ratings.length
        ? Math.round(ratings.reduce((sum, [, value]) => sum + value, 0) / ratings.length)
        : null,
      seasonRatings: Object.fromEntries(seasonRows.map((row) => [String(row.season), row.rating])),
    };
  }
  async diary(userId: string, query: unknown, language: string): Promise<DiaryPage> {
    const input = z
      .object({
        page: z.coerce.number().int().min(1).max(10000).default(1),
        mediaId: z.uuid().optional(),
        place: z.enum(watchPlaces).optional(),
        context: watchContext.optional(),
      })
      .safeParse(query);
    if (!input.success) throw new BadRequestException('Ungültige Filter.');
    // Pages are cut on viewings; groups are formed within a page.
    const size = 300;
    const where = {
      userId,
      ...(input.data.mediaId ? { mediaId: input.data.mediaId } : {}),
      ...(input.data.place ? { place: input.data.place } : {}),
      ...(input.data.context ? { viewingContext: input.data.context } : {}),
    };
    const [events, total, timezone] = await Promise.all([
      this.db.watchEvent.findMany({
        where,
        orderBy: [{ watchedAt: 'desc' }, { id: 'asc' }],
        take: size,
        skip: (input.data.page - 1) * size,
        select: {
          ...eventSelect(language),
          place: true,
          note: true,
          viewingContext: true,
          media: { include: mediaInclude(language) },
        },
      }),
      this.db.watchEvent.count({ where }),
      userTimezone(this.db, userId),
    ]);
    const names = await this.catalog.genreLookup(language);
    const mediaById = new Map<string, MediaRecord>(
      events.map((event) => [event.mediaId, event.media]),
    );
    const groups = withDetails(groupEvents(events, timezone), events);
    return {
      items: groups.map((group) => {
        const mediaId = events.find((event) => event.id === group.id)!.mediaId;
        return { ...group, media: mediaCard(mediaById.get(mediaId)!, names) };
      }),
      page: input.data.page,
      total,
      totalPages: Math.ceil(total / size),
    };
  }
  /**
   * Running series on the watching/planning lists with their next episode date from TMDB
   * (detail responses are cached, so this stays cheap after the first load).
   */
  async airing(userId: string, language: string): Promise<AiringItem[]> {
    const entries = await this.db.userMediaEntry.findMany({
      where: {
        userId,
        status: { in: ['WATCHING', 'REWATCHING', 'PLANNING', 'ON_HOLD'] },
        media: {
          type: 'TV',
          OR: [
            { productionStatus: null },
            { productionStatus: { in: ['Returning Series', 'In Production', 'Planned', 'Pilot'] } },
          ],
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 24,
      include: { media: { include: mediaInclude(language) } },
    });
    const [rows, timezone] = await Promise.all([
      withProgress(this.db, userId, entries, await this.catalog.genreLookup(language)),
      userTimezone(this.db, userId),
    ]);
    const today = localDay(timezone);
    const items: AiringItem[] = [];
    for (let index = 0; index < rows.length; index += 4) {
      const chunk = rows.slice(index, index + 4);
      const details = await Promise.all(
        chunk.map((row) => this.catalog.detail(row.mediaId, language).catch(() => null)),
      );
      chunk.forEach((row, position) => {
        const next = details[position]?.nextEpisode;
        if (next?.airDate && next.airDate >= today)
          items.push({
            media: row.media,
            episode: next,
            progress: row.progress ?? { watched: 0, total: null },
          });
      });
    }
    return items.sort((a, b) => a.episode.airDate!.localeCompare(b.episode.airDate!));
  }
  /** Titles in progress of one type, with the own subscriptions that include them. */
  async continueWatching(
    userId: string,
    type: 'MOVIE' | 'TV',
    language: string,
  ): Promise<ContinueItem[]> {
    const entries = await this.db.userMediaEntry.findMany({
      where: {
        userId,
        status: { in: ['WATCHING', 'REWATCHING'] },
        media: { type },
        ...(await notSnoozed(this.db, userId)),
      },
      orderBy: { updatedAt: 'desc' },
      take: 12,
      include: { media: { include: mediaInclude(language) } },
    });
    // Waiting strategy: series held back until their season has fully aired.
    const waiting =
      type === 'TV'
        ? await waitingSeries(
            this.db,
            userId,
            entries.map((entry) => entry.mediaId),
          )
        : new Map<string, string | null>();
    const [rows, context] = await Promise.all([
      withProgress(
        this.db,
        userId,
        entries.filter((entry) => !waiting.has(entry.mediaId)),
        await this.catalog.genreLookup(language),
      ),
      this.streaming.context(userId),
    ]);
    const streaming = await this.streaming.matches(
      rows.map((row) => row.mediaId),
      context,
      language,
    );
    return Promise.all(
      rows.map(async (entry) => ({
        entry,
        progress: entry.progress ?? { watched: 0, total: type === 'MOVIE' ? 1 : null },
        nextEpisode:
          type === 'TV' ? await this.findNext(userId, entry.mediaId, false, language) : null,
        streaming: streaming.get(entry.mediaId) ?? null,
      })),
    );
  }
}

@ApiTags('Tracking')
@ApiCookieAuth()
@Controller('tracking')
class TrackingController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(TrackingService) private readonly tracking: TrackingService,
  ) {}
  @Get('diary')
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'mediaId', required: false })
  async diary(@Req() req: Request, @Query() query: unknown) {
    const session = await this.auth.require(req);
    return this.tracking.diary(session.userId, query, requestLanguage(req));
  }
  @Get('airing') async airing(@Req() req: Request) {
    const session = await this.auth.require(req);
    return this.tracking.airing(session.userId, requestLanguage(req));
  }
  @Get('continue')
  @ApiQuery({ name: 'type', required: false, enum: ['MOVIE', 'TV'] })
  async continueWatching(@Req() req: Request, @Query('type') type: unknown) {
    const session = await this.auth.require(req);
    const parsed = z.enum(['MOVIE', 'TV']).default('TV').safeParse(type);
    if (!parsed.success) throw new BadRequestException('Ungültiger Typ.');
    return this.tracking.continueWatching(session.userId, parsed.data, requestLanguage(req));
  }
  @Delete('watches/:id') @HttpCode(204) async removeWatch(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    const session = await this.auth.require(req);
    validId(id);
    await this.tracking.removeWatches(session.userId, { ids: [id] });
  }
  @Post('watches/details') @HttpCode(204) async watchDetails(
    @Req() req: Request,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    await this.tracking.setWatchDetails(session.userId, body);
  }
  @Post('watches/remove') @HttpCode(204) async removeWatches(
    @Req() req: Request,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    await this.tracking.removeWatches(session.userId, body);
  }
  /** Settings: recompute stored watch time from current runtimes. */
  @Post('recalculate') @HttpCode(200) async recalculate(@Req() req: Request) {
    const session = await this.auth.require(req);
    return this.tracking.recalculate(session.userId);
  }
  @Get(':mediaId') async state(@Req() req: Request, @Param('mediaId') mediaId: string) {
    const session = await this.auth.require(req);
    return this.tracking.state(session.userId, mediaId, requestLanguage(req));
  }
  @Post(':mediaId/episodes') @HttpCode(200) async episodes(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    return this.tracking.markEpisodes(session.userId, mediaId, body);
  }
  @Put(':mediaId/episodes/:episodeId/rating') async rateEpisode(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Param('episodeId') episodeId: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    return this.tracking.rateEpisode(session.userId, mediaId, episodeId, body);
  }
  @Put(':mediaId/seasons/:number/rating') async rateSeason(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Param('number') number: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    return this.tracking.rateSeason(session.userId, mediaId, number, body);
  }
  @Post(':mediaId/next') @HttpCode(200) async next(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    return this.tracking.next(session.userId, mediaId, body);
  }
  @Post(':mediaId/progress') @HttpCode(200) async progress(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    return this.tracking.setProgress(session.userId, mediaId, body);
  }
  @Post(':mediaId/rewatch') @HttpCode(200) async rewatch(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
  ) {
    const session = await this.auth.require(req);
    return this.tracking.rewatch(session.userId, mediaId);
  }
  @Post(':mediaId/rewatches') @HttpCode(200) async rewatches(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    return this.tracking.setRewatches(session.userId, mediaId, body);
  }
  @Post(':mediaId/watches/clear') @HttpCode(200) async clearWatches(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
  ) {
    const session = await this.auth.require(req);
    validId(mediaId);
    return this.tracking.clearMovieWatches(session.userId, mediaId);
  }
  @Post(':mediaId/watches') @HttpCode(200) async watch(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    return this.tracking.logMovie(session.userId, mediaId, body);
  }
}
@Module({
  imports: [AuthModule, CatalogModule, StreamingModule, SpoilersModule],
  controllers: [TrackingController],
  providers: [TrackingService],
  exports: [TrackingService],
})
export class TrackingModule {}
