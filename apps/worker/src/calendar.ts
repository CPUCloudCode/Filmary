import type { Logger } from 'pino';
import type { Prisma, PrismaClient } from '@taleshelf/database';
import { seasonRange } from '@taleshelf/contracts';
import {
  persistSeason,
  persistTitle,
  watchProviderSnapshot,
  type ProviderFullTitle,
  type TmdbProvider,
} from '@taleshelf/metadata';
import { lookupShow, matchAirTimes, showEpisodes } from './tvmaze.js';

/**
 * Watch calendar data, precomputed in the background so calendar requests never call TMDB or
 * TVmaze. All TMDB calls go through the shared rate gate of the provider.
 */
type Context = {
  db: PrismaClient;
  provider: TmdbProvider;
  log: Logger;
  language: string;
  region: string;
  tvmaze: boolean;
};

const DAY = 86_400_000;
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const json = (value: unknown) => value as Prisma.InputJsonValue;

/**
 * Tracked series (someone watches, rewatches, plans or paused them): refresh details and the
 * episodes of the last and next season, plus exact air times from TVmaze when enabled.
 * `mediaIds` limits the run to specific series (requested by the API for new entries).
 */
export async function refreshTrackedShows(context: Context, mediaIds?: string[], limit = 150) {
  const { db, provider, log } = context;
  const rows = mediaIds?.length
    ? await db.$queryRaw<{ mediaId: string; externalId: string }[]>`
        SELECT m."id" AS "mediaId", r."externalId" FROM "Media" m
        JOIN "ExternalReference" r ON r."mediaId" = m."id" AND r."provider" = 'tmdb' AND r."type" = 'TV'
        WHERE m."id" = ANY(${mediaIds}::uuid[])`
    : await db.$queryRaw<{ mediaId: string; externalId: string }[]>`
        SELECT m."id" AS "mediaId", r."externalId" FROM "LibraryMediaSignal" s
        JOIN "Media" m ON m."id" = s."mediaId"
        JOIN "ExternalReference" r ON r."mediaId" = m."id" AND r."provider" = 'tmdb' AND r."type" = 'TV'
        WHERE s."type" = 'TV' AND s."tracking" > 0
          AND (m."calendarCheckedAt" IS NULL OR (
            m."calendarCheckedAt" < now() - interval '6 hours'
            AND coalesce(m."productionStatus", '') NOT IN ('Ended', 'Canceled')))
        ORDER BY m."calendarCheckedAt" ASC NULLS FIRST
        LIMIT ${limit}`;
  let updated = 0;
  let times = 0;
  for (const row of rows) {
    try {
      const detail = await provider.fullDetail('TV', row.externalId);
      await persistTitle(db, 'TV', detail, context.language, context.region, { full: true });
      const seasons = new Set(
        [
          detail.last_episode_to_air?.season_number,
          detail.next_episode_to_air?.season_number,
        ].filter((value): value is number => typeof value === 'number' && value > 0),
      );
      for (const number of seasons)
        await persistSeason(db, row.mediaId, await provider.season(row.externalId, number));
      if (context.tvmaze && (detail.next_episode_to_air || recentlyAired(detail)))
        times += await refreshAirTimes(context, row.mediaId, detail);
      updated++;
    } catch (error) {
      log.warn(
        { mediaId: row.mediaId, errorType: error instanceof Error ? error.name : 'unknown' },
        'Calendar series refresh failed',
      );
    }
    await db.media.update({
      where: { id: row.mediaId },
      data: { calendarCheckedAt: new Date() },
    });
  }
  return { series: rows.length, updated, times };
}

function recentlyAired(detail: ProviderFullTitle) {
  const last = detail.last_episode_to_air?.air_date;
  return !!last && Date.now() - new Date(last + 'T00:00:00Z').getTime() < 14 * DAY;
}

/** Stores exact times of episodes around today (two weeks back, eight weeks ahead). */
async function refreshAirTimes(context: Context, mediaId: string, detail: ProviderFullTitle) {
  const { db } = context;
  const media = await db.media.findUniqueOrThrow({
    where: { id: mediaId },
    select: { tvmazeId: true, tvmazeCheckedAt: true },
  });
  let showId = media.tvmazeId;
  const stale = !media.tvmazeCheckedAt || Date.now() - media.tvmazeCheckedAt.getTime() > 30 * DAY;
  if (!showId && stale) {
    showId = await lookupShow({
      imdb: detail.external_ids?.imdb_id,
      tvdb: detail.external_ids?.tvdb_id,
    });
    await db.media.update({
      where: { id: mediaId },
      data: { tvmazeId: showId, tvmazeCheckedAt: new Date() },
    });
  }
  if (!showId) return 0;
  const episodes = await db.episode.findMany({
    where: {
      mediaId,
      season: { number: { gt: 0 } },
      airDate: {
        gte: new Date(Date.now() - 14 * DAY),
        lte: new Date(Date.now() + 56 * DAY),
      },
    },
    select: { id: true, number: true, airDate: true, season: { select: { number: true } } },
  });
  if (!episodes.length) return 0;
  const times = matchAirTimes(
    episodes.map((item) => ({
      id: item.id,
      season: item.season.number,
      number: item.number,
      airDate: item.airDate ? isoDay(item.airDate) : null,
    })),
    await showEpisodes(showId),
  );
  for (const [id, airsAt] of times) await db.episode.update({ where: { id }, data: { airsAt } });
  return times.size;
}

/** Fetches (and persists) a title once per run, shared by season charts and releases. */
function detailCache(context: Context) {
  const cache = new Map<string, Promise<{ mediaId: string; detail: ProviderFullTitle }>>();
  return (type: 'MOVIE' | 'TV', externalId: string) => {
    const key = type + ':' + externalId;
    let hit = cache.get(key);
    if (!hit) {
      hit = (async () => {
        const detail = await context.provider.fullDetail(type, externalId);
        const media = await persistTitle(
          context.db,
          type,
          detail,
          context.language,
          context.region,
          { full: true },
        );
        return { mediaId: media.id, detail };
      })();
      cache.set(key, hit);
    }
    return hit;
  };
}

/** Classification of a series for a season chart (pure, unit tested). */
export function classifySeasonEntry(detail: ProviderFullTitle, from: string, to: string) {
  const inRange = (day: string | null | undefined) => !!day && day >= from && day <= to;
  const next = detail.next_episode_to_air;
  const nextEpisode = next
    ? { season: next.season_number, number: next.episode_number, date: next.air_date ?? null }
    : null;
  if (inRange(detail.first_air_date))
    return {
      kind: 'NEW' as const,
      startDate: detail.first_air_date!,
      seasonNumber: 1,
      nextEpisode,
    };
  const premiere = (detail.seasons ?? [])
    .filter((season) => season.season_number > 1 && inRange(season.air_date))
    .sort((a, b) => a.air_date!.localeCompare(b.air_date!))[0];
  if (premiere)
    return {
      kind: 'RETURNING' as const,
      startDate: premiere.air_date!,
      seasonNumber: premiere.season_number,
      nextEpisode,
    };
  return {
    kind: 'CONTINUING' as const,
    startDate: null,
    seasonNumber: next?.season_number ?? detail.last_episode_to_air?.season_number ?? null,
    nextEpisode,
  };
}

/**
 * AniChart-like season charts. Candidates: series premiering in the season plus the most
 * popular series with any episode in it (so long-running hits do not crowd out new shows),
 * ranked together by TMDB popularity.
 */
export async function refreshSeasonCharts(context: Context, seasons: string[]) {
  const { db, provider, log } = context;
  const fetchDetail = detailCache(context);
  const result: Record<string, number> = {};
  for (const season of seasons) {
    const { from, to } = seasonRange(season);
    const ids = new Set<string>();
    for (const [load, pages] of [
      [(page: number) => provider.premieringTv(page, from, to), 3],
      [(page: number) => provider.airingTv(page, from, to), 4],
    ] as const)
      for (let page = 1; page <= pages; page++) {
        const list = await load(page);
        for (const item of list.results) ids.add(String(item.id));
        if (page >= list.totalPages) break;
      }
    const entries: (Prisma.CalendarSeasonEntryCreateManyInput & { popularity: number })[] = [];
    for (const externalId of ids) {
      try {
        const { mediaId, detail } = await fetchDetail('TV', externalId);
        const entry = classifySeasonEntry(detail, from, to);
        const network = detail.networks?.[0];
        entries.push({
          season,
          mediaId,
          kind: entry.kind,
          rank: 0,
          popularity: detail.popularity ?? 0,
          startDate: entry.startDate ? new Date(entry.startDate + 'T00:00:00Z') : null,
          seasonNumber: entry.seasonNumber,
          nextEpisodeSeason: entry.nextEpisode?.season ?? null,
          nextEpisodeNumber: entry.nextEpisode?.number ?? null,
          nextEpisodeDate: entry.nextEpisode?.date
            ? new Date(entry.nextEpisode.date + 'T00:00:00Z')
            : null,
          network: network?.name.slice(0, 120) ?? null,
          networkLogo: network?.logo_path ?? null,
          updatedAt: new Date(),
        });
      } catch (error) {
        log.warn(
          { season, externalId, errorType: error instanceof Error ? error.name : 'unknown' },
          'Season chart title failed',
        );
      }
    }
    // Keep the last good chart when TMDB returned nothing usable.
    if (!entries.length) continue;
    const rows = entries
      .sort((a, b) => b.popularity - a.popularity)
      .map(({ popularity: _popularity, ...row }, index) => ({ ...row, rank: index + 1 }));
    await db.$transaction([
      db.calendarSeasonEntry.deleteMany({ where: { season } }),
      db.calendarSeasonEntry.createMany({ data: rows, skipDuplicates: true }),
    ]);
    result[season] = rows.length;
  }
  return result;
}

/** Release day of a kind in one country within the window (pure, unit tested). */
export function releaseDay(
  detail: ProviderFullTitle,
  region: string,
  kind: 'CINEMA' | 'DIGITAL',
  from: string,
  to: string,
) {
  const types = kind === 'CINEMA' ? [2, 3] : [4];
  const days = (detail.release_dates?.results ?? [])
    .filter((item) => item.iso_3166_1 === region)
    .flatMap((item) => item.release_dates)
    .filter((item) => item.type !== undefined && types.includes(item.type) && item.release_date)
    .map((item) => item.release_date!.slice(0, 10))
    .filter((day) => day >= from && day <= to)
    .sort();
  return days[0] ?? null;
}

/** Cinema and digital releases per country in use (three weeks back, four months ahead). */
export async function refreshReleases(context: Context) {
  const { db, provider, log } = context;
  const fetchDetail = detailCache(context);
  const regions = await regionsInUse(context);
  const from = isoDay(new Date(Date.now() - 21 * DAY));
  const to = isoDay(new Date(Date.now() + 120 * DAY));
  const result: Record<string, number> = {};
  for (const region of regions) {
    const candidates: string[] = [];
    for (const [types, pages] of [
      [[2, 3], 4],
      [[4], 3],
    ] as const)
      for (let page = 1; page <= pages; page++) {
        const list = await provider.releasedMovies(page, region, from, to, [...types]);
        for (const item of list.results)
          if (!candidates.includes(String(item.id))) candidates.push(String(item.id));
        if (page >= list.totalPages) break;
      }
    const rows: Prisma.CalendarReleaseCreateManyInput[] = [];
    for (const [rank, externalId] of candidates.entries()) {
      try {
        const { mediaId, detail } = await fetchDetail('MOVIE', externalId);
        for (const kind of ['CINEMA', 'DIGITAL'] as const) {
          const day = releaseDay(detail, region, kind, from, to);
          if (day)
            rows.push({
              region,
              mediaId,
              kind,
              date: new Date(day + 'T00:00:00Z'),
              rank: rank + 1,
              updatedAt: new Date(),
            });
        }
      } catch (error) {
        log.warn(
          { region, externalId, errorType: error instanceof Error ? error.name : 'unknown' },
          'Release title failed',
        );
      }
    }
    if (!rows.length) continue;
    await db.$transaction([
      db.calendarRelease.deleteMany({ where: { region } }),
      db.calendarRelease.createMany({ data: rows, skipDuplicates: true }),
    ]);
    result[region] = rows.length;
  }
  return result;
}

/** Countries in use: the server default and every confirmed account country. */
async function regionsInUse(context: Context) {
  return [
    ...new Set([
      context.region,
      ...(
        await context.db.$queryRaw<
          { region: string }[]
        >`SELECT "region" FROM "StreamingRegionSignal"`
      ).map((row) => row.region),
    ]),
  ];
}

/**
 * Movies on someone's list (planned, watching, paused) that are upcoming or recent: refresh
 * details and store their cinema and digital release day per country in use, so the calendar
 * can count down to the local start. `mediaIds` limits the run (requested by the API).
 */
export async function refreshTrackedMovies(context: Context, mediaIds?: string[], limit = 150) {
  const { db, provider, log } = context;
  const rows = mediaIds?.length
    ? await db.$queryRaw<{ mediaId: string; externalId: string }[]>`
        SELECT m."id" AS "mediaId", r."externalId" FROM "Media" m
        JOIN "ExternalReference" r ON r."mediaId" = m."id" AND r."provider" = 'tmdb' AND r."type" = 'MOVIE'
        WHERE m."id" = ANY(${mediaIds}::uuid[])`
    : await db.$queryRaw<{ mediaId: string; externalId: string }[]>`
        SELECT m."id" AS "mediaId", r."externalId" FROM "LibraryMediaSignal" s
        JOIN "Media" m ON m."id" = s."mediaId"
        JOIN "ExternalReference" r ON r."mediaId" = m."id" AND r."provider" = 'tmdb' AND r."type" = 'MOVIE'
        WHERE s."type" = 'MOVIE' AND s."tracking" > 0
          AND (m."releaseDate" IS NULL OR m."releaseDate" > now() - interval '240 days')
          AND (m."calendarCheckedAt" IS NULL OR m."calendarCheckedAt" < now() - interval '20 hours')
        ORDER BY m."calendarCheckedAt" ASC NULLS FIRST
        LIMIT ${limit}`;
  const regions = await regionsInUse(context);
  let updated = 0;
  for (const row of rows) {
    try {
      const detail = await provider.fullDetail('MOVIE', row.externalId);
      await persistTitle(db, 'MOVIE', detail, context.language, context.region, { full: true });
      const dates = regions.flatMap((region) =>
        (['CINEMA', 'DIGITAL'] as const).flatMap((kind) => {
          const day = releaseDay(detail, region, kind, '0000-01-01', '9999-12-31');
          return day
            ? [
                {
                  mediaId: row.mediaId,
                  region,
                  kind,
                  date: new Date(day + 'T00:00:00Z'),
                  updatedAt: new Date(),
                },
              ]
            : [];
        }),
      );
      await db.$transaction([
        db.mediaReleaseDate.deleteMany({ where: { mediaId: row.mediaId } }),
        db.mediaReleaseDate.createMany({ data: dates, skipDuplicates: true }),
      ]);
      updated++;
    } catch (error) {
      log.warn(
        { mediaId: row.mediaId, errorType: error instanceof Error ? error.name : 'unknown' },
        'Calendar movie refresh failed',
      );
    }
    await db.media.update({ where: { id: row.mediaId }, data: { calendarCheckedAt: new Date() } });
  }
  return { movies: rows.length, updated };
}

/**
 * Availability snapshots for titles that have none or an old one; library titles first. Uses
 * TMDB's small per-title watch-provider endpoint.
 */
export async function backfillAvailability(context: Context, limit = 120) {
  const { db, provider, log } = context;
  const rows = await db.$queryRaw<{ id: string; type: 'MOVIE' | 'TV'; externalId: string }[]>`
    SELECT m."id", m."type"::text AS "type", r."externalId" FROM "Media" m
    JOIN "ExternalReference" r ON r."mediaId" = m."id" AND r."provider" = 'tmdb'
    LEFT JOIN "LibraryMediaSignal" s ON s."mediaId" = m."id"
    WHERE m."watchProvidersAt" IS NULL OR m."watchProvidersAt" < now() - interval '7 days'
    ORDER BY (s."mediaId" IS NULL), m."watchProvidersAt" ASC NULLS FIRST, m."popularity" DESC NULLS LAST
    LIMIT ${limit}`;
  let updated = 0;
  for (const row of rows) {
    try {
      const results = await provider.watchProviderResults(row.type, row.externalId);
      await db.media.update({
        where: { id: row.id },
        data: {
          watchProviders: json(watchProviderSnapshot(results)),
          watchProvidersAt: new Date(),
        },
      });
      updated++;
    } catch (error) {
      log.warn(
        { mediaId: row.id, errorType: error instanceof Error ? error.name : 'unknown' },
        'Availability backfill failed',
      );
    }
  }
  return { candidates: rows.length, updated };
}
