import {
  Module,
  Controller,
  Get,
  Put,
  Post,
  Patch,
  Delete,
  Req,
  Res,
  Param,
  Query,
  Body,
  Inject,
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  HttpCode,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { type Observable, tap } from 'rxjs';
import { ApiTags, ApiCookieAuth, ApiBody, ApiQuery } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  favoriteMediaOrder,
  libraryInput,
  libraryBulkInput,
  libraryPatch,
  companionFilter,
  libraryTag,
  planInput,
  titleCriteriaInput,
  criteriaFit,
  criteriaInsights,
  criteriaOf,
  type CriteriaInsights,
  tagRemoveInput,
  tagRenameInput,
  TAGS_PER_ENTRY,
  snoozableStatuses,
  SNOOZE_MAX_DAYS,
  trackingStatus,
  type LibraryBulkResult,
  type LibraryFacets,
  type LibraryPage,
  type LibraryStats,
  type TrackingStatus,
  type TypeSummary,
  type Visibility,
} from '@filmary/contracts';
import { summarizeWatches } from '@filmary/utils';
import { DB, type PrismaClient } from '../platform.js';
import { STATS_SOURCE, StatsCache } from './stats-cache.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { requestLanguage } from '../i18n.js';
import { TrackingModule, TrackingService } from '../tracking/tracking.module.js';
import { mediaCard, mediaInclude } from '@filmary/metadata';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { ListsModule, ListsService } from '../lists/lists.module.js';
import { recordStatus } from '../activity/record.js';
import { Prisma } from '@filmary/database';
import { activeSubscriptionIds } from '../streaming/active.js';
import { subscriptionCondition } from '../catalog/local-discovery.js';
import {
  dayDate,
  entryOut,
  localDay,
  notSnoozed,
  userTimezone,
  withProgress,
} from '../tracking/progress.js';
import { friendshipKey, refSelect, toRef } from '../users/access.js';
const sorts = [
  'updated',
  'added',
  'title',
  'rating',
  'release',
  'community',
  'favorite',
  'priority',
] as const;
const snoozable = new Set<string>(snoozableStatuses);
/** Finished or dropped titles are no longer snoozed. */
const keepSnooze = (status: TrackingStatus | null) =>
  status !== null && snoozable.has(status) ? {} : { snoozedUntil: null };
const filters = z.object({
  status: trackingStatus.optional(),
  type: z.enum(['MOVIE', 'TV']).optional(),
  q: z.string().trim().max(120).optional(),
  genre: z
    .string()
    .regex(/^tmdb:(MOVIE|TV):[0-9]{1,9}(,tmdb:(MOVIE|TV):[0-9]{1,9}){0,3}$/)
    .optional(),
  favorite: z.enum(['true']).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(12).max(200).default(48),
  sort: z.enum(sorts).default('updated'),
  maxRuntime: z.coerce.number().int().min(1).max(600).optional(),
  /** Own library only: titles included in the owner's active subscriptions. */
  subscribed: z.enum(['true']).optional(),
  /** Own library only: snoozed titles instead of the others. */
  snoozed: z.enum(['only']).optional(),
  /** Own library only: titles with this own tag. */
  tag: libraryTag.optional(),
  /** Own library only: to watch with a friend (`@username`) or a named person. */
  with: companionFilter.optional(),
  /**
   * `status`: pages walk the status groups in display order (watching first, favourites without
   * a status last), each sorted by `sort`, so endless scrolling only ever appends to the last group.
   */
  group: z.enum(['status']).optional(),
});
/** Display order of the library's status groups; `null` = favourite only. */
const groupOrder: (TrackingStatus | null)[] = [
  'WATCHING',
  'REWATCHING',
  'PLANNING',
  'COMPLETED',
  'ON_HOLD',
  'DROPPED',
  null,
];
function validId(id: string) {
  if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige Titel-ID.');
}
function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
/** Library queries shared by the own library and visible profiles of other people. */
@Injectable()
export class LibraryService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}
  async list(
    ownerId: string,
    query: unknown,
    language: string,
    publicOnly = false,
    audience: Visibility[] = ['PUBLIC'],
  ): Promise<LibraryPage> {
    const parsed = filters.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Bibliotheksfilter.');
    const {
      status,
      type,
      q,
      genre,
      favorite,
      page,
      pageSize,
      sort,
      maxRuntime,
      subscribed,
      snoozed,
      tag,
      with: companion,
      group,
    } = parsed.data;
    const friend =
      companion?.startsWith('@') && !publicOnly
        ? await this.db.user.findUnique({
            where: { username: companion.slice(1) },
            select: { id: true },
          })
        : null;
    // Snoozing is private planning: other people always see the plain list.
    const snooze = publicOnly
      ? {}
      : snoozed
        ? {
            snoozedUntil: {
              gt: dayDate(localDay(await userTimezone(this.db, ownerId)))!,
            },
          }
        : await notSnoozed(this.db, ownerId);
    // Availability comes from the stored per-country snapshots, never from extra TMDB calls.
    const subscription =
      subscribed && !publicOnly ? await this.subscriptionScope(ownerId, type) : null;
    const where = {
      userId: ownerId,
      ...snooze,
      ...(subscription ? { mediaId: { in: subscription.mediaIds } } : {}),
      ...(publicOnly ? { visibility: { in: audience } } : {}),
      // Tags are private: other people can neither see nor filter by them.
      ...(tag && !publicOnly ? { tags: { has: tag } } : {}),
      ...(companion && !publicOnly
        ? companion.startsWith('@')
          ? { withFriends: { has: friend?.id ?? '00000000-0000-0000-0000-000000000000' } }
          : { withNames: { has: companion } }
        : {}),
      // Favourite-only entries (no status) appear only in the favourites filter.
      ...(status ? { status } : favorite ? {} : { status: { not: null } }),
      ...(favorite ? { favorite: true } : {}),
      media: {
        ...(maxRuntime ? { runtimeMinutes: { gt: 0, lte: maxRuntime } } : {}),
        ...(type ? { type } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: 'insensitive' as const } },
                { originalTitle: { contains: q, mode: 'insensitive' as const } },
                {
                  translations: { some: { title: { contains: q, mode: 'insensitive' as const } } },
                },
              ],
            }
          : {}),
        ...(genre ? { genres: { some: { genreId: { in: genre.split(',') } } } } : {}),
      },
    };
    const orderBy = {
      updated: [{ updatedAt: 'desc' as const }, { id: 'asc' as const }],
      added: [{ createdAt: 'desc' as const }, { id: 'asc' as const }],
      title: [{ media: { title: 'asc' as const } }, { id: 'asc' as const }],
      rating: [
        { rating: { sort: 'desc' as const, nulls: 'last' as const } },
        { id: 'asc' as const },
      ],
      release: [
        { media: { releaseDate: { sort: 'desc' as const, nulls: 'last' as const } } },
        { id: 'asc' as const },
      ],
      community: [
        { media: { communityRating: { sort: 'desc' as const, nulls: 'last' as const } } },
        { id: 'asc' as const },
      ],
      // Own favourites order first; titles never sorted keep the former rating order.
      favorite: [
        { favoritePosition: { sort: 'asc' as const, nulls: 'last' as const } },
        { rating: { sort: 'desc' as const, nulls: 'last' as const } },
        { id: 'asc' as const },
      ],
      // Own plan first, then the oldest plans (first come, first watched).
      priority: [
        { priority: 'desc' as const },
        { createdAt: 'asc' as const },
        { id: 'asc' as const },
      ],
    }[sort];
    const include = { media: { include: mediaInclude(language) } };
    let items;
    let total;
    if (group === 'status' && !status) {
      // One page may span the end of one group and the start of the next.
      const counts = await this.db.userMediaEntry.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
      });
      const size = new Map(counts.map((row) => [row.status, row._count._all]));
      total = counts.reduce((sum, row) => sum + row._count._all, 0);
      items = [];
      let skip = (page - 1) * pageSize;
      for (const value of groupOrder) {
        const count = size.get(value) ?? 0;
        if (skip >= count) {
          skip -= count;
          continue;
        }
        const take = Math.min(pageSize - items.length, count - skip);
        items.push(
          ...(await this.db.userMediaEntry.findMany({
            where: { ...where, status: value },
            take,
            skip,
            orderBy,
            include,
          })),
        );
        skip = 0;
        if (items.length >= pageSize) break;
      }
    } else
      [items, total] = await this.db.$transaction([
        this.db.userMediaEntry.findMany({
          where,
          take: pageSize,
          skip: (page - 1) * pageSize,
          orderBy,
          include,
        }),
        this.db.userMediaEntry.count({ where }),
      ]);
    const rows = await withProgress(
      this.db,
      ownerId,
      items,
      await this.catalog.genreLookup(language),
    );
    return {
      // Notes and plans are personal and never leave the owner's own library.
      items: publicOnly
        ? rows.map((row) => ({
            ...row,
            notes: '',
            priority: 0 as const,
            snoozedUntil: null,
            plannedAt: null,
            bingeWait: false,
            tags: [],
            companions: { friends: [], names: [] },
            criteria: {},
          }))
        : rows,
      total,
      page,
      totalPages: Math.ceil(total / pageSize),
      ...(subscription
        ? {
            subscription: {
              region: subscription.region,
              active: subscription.active,
              unknown: subscription.unknown,
            },
          }
        : {}),
    };
  }
  /**
   * Own entries included (subscription/free offer) in one of the owner's active subscriptions
   * in their availability country, plus how many entries have no availability data yet.
   */
  private async subscriptionScope(ownerId: string, type: 'MOVIE' | 'TV' | undefined) {
    const [region, ids] = await Promise.all([
      this.catalog.regionFor(ownerId),
      activeSubscriptionIds(this.db, ownerId),
    ]);
    const typeFilter = type ? Prisma.sql`AND m."type" = ${type}::"MediaType"` : Prisma.empty;
    const [matches, unknown] = await Promise.all([
      ids.length
        ? this.db.$queryRaw<{ mediaId: string }[]>`
            SELECT e."mediaId" FROM "UserMediaEntry" e JOIN "Media" m ON m."id" = e."mediaId"
            WHERE e."userId" = ${ownerId}::uuid ${typeFilter}
              AND ${subscriptionCondition(Prisma.sql`m."watchProviders"`, { region, ids })}`
        : Promise.resolve([]),
      this.db.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS count FROM "UserMediaEntry" e JOIN "Media" m ON m."id" = e."mediaId"
        WHERE e."userId" = ${ownerId}::uuid AND e."status" IS NOT NULL ${typeFilter}
          AND (m."watchProviders" IS NULL)`,
    ]);
    return {
      region,
      active: ids.length,
      unknown: unknown[0]?.count ?? 0,
      mediaIds: matches.map((row) => row.mediaId),
    };
  }
  async facets(
    ownerId: string,
    type: 'MOVIE' | 'TV' | undefined,
    language: string,
    publicOnly = false,
    audience: Visibility[] = ['PUBLIC'],
  ): Promise<LibraryFacets> {
    const today = dayDate(localDay(await userTimezone(this.db, ownerId)))!;
    const all = {
      userId: ownerId,
      ...(publicOnly
        ? { visibility: { in: audience } }
        : { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: today } }] }),
      ...(type ? { media: { type } } : {}),
    };
    const where = { ...all, status: { not: null } };
    const [statuses, favorites, genres, snoozed] = await this.db.$transaction([
      this.db.userMediaEntry.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
        orderBy: { status: 'asc' },
      }),
      this.db.userMediaEntry.count({ where: { ...all, favorite: true } }),
      this.db.mediaGenre.findMany({
        where: { media: { entries: { some: where } } },
        select: { genre: { select: { id: true, name: true } } },
      }),
      this.db.userMediaEntry.count({
        where: publicOnly
          ? { userId: ownerId, id: { in: [] } }
          : { userId: ownerId, snoozedUntil: { gt: today }, ...(type ? { media: { type } } : {}) },
      }),
    ]);
    const typeJoin = type
      ? Prisma.sql`JOIN "Media" m ON m."id" = e."mediaId" AND m."type" = ${type}::"MediaType"`
      : Prisma.empty;
    const tags = publicOnly
      ? []
      : await this.db.$queryRaw<{ name: string; count: number }[]>`
          SELECT t AS "name", count(*)::int AS "count"
          FROM "UserMediaEntry" e ${typeJoin}, unnest(e."tags") AS t
          WHERE e."userId" = ${ownerId}::uuid AND e."status" IS NOT NULL
          GROUP BY t ORDER BY count(*) DESC, t`;
    const companionRows = publicOnly
      ? []
      : await this.db.$queryRaw<{ kind: 'u' | 'n'; value: string; count: number }[]>`
          SELECT 'u' AS "kind", f::text AS "value", count(*)::int AS "count"
          FROM "UserMediaEntry" e ${typeJoin}, unnest(e."withFriends") AS f
          WHERE e."userId" = ${ownerId}::uuid AND e."status" IS NOT NULL
          GROUP BY f
          UNION ALL
          SELECT 'n', n, count(*)::int
          FROM "UserMediaEntry" e ${typeJoin}, unnest(e."withNames") AS n
          WHERE e."userId" = ${ownerId}::uuid AND e."status" IS NOT NULL
          GROUP BY n`;
    const companionUsers = await this.db.user.findMany({
      where: {
        id: { in: companionRows.filter((row) => row.kind === 'u').map((row) => row.value) },
      },
      select: refSelect,
    });
    const companionRefs = new Map(companionUsers.map((user) => [user.id, toRef(user)]));
    const companions = companionRows
      .flatMap((row) => {
        if (row.kind === 'n')
          return [{ value: row.value, label: row.value, avatarUrl: null, count: row.count }];
        const ref = companionRefs.get(row.value);
        return ref
          ? [
              {
                value: '@' + ref.username,
                label: ref.displayName,
                avatarUrl: ref.avatarUrl,
                count: row.count,
              },
            ]
          : [];
      })
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    const names = await this.catalog.genreLookup(language);
    // Film and series genres share names but not ids; group them by the localized name.
    const genreCounts = new Map<string, { ids: Set<string>; count: number }>();
    for (const row of genres) {
      const name = names.get(row.genre.id) ?? row.genre.name;
      const current = genreCounts.get(name) ?? { ids: new Set<string>(), count: 0 };
      current.count += 1;
      current.ids.add(row.genre.id);
      genreCounts.set(name, current);
    }
    return {
      total: statuses.reduce((sum, row) => sum + row._count._all, 0),
      favorites,
      snoozed,
      tags,
      companions,
      statuses: statuses.flatMap((row) =>
        row.status ? [{ status: row.status, count: row._count._all }] : [],
      ),
      genres: [...genreCounts.entries()]
        .map(([name, value]) => ({ id: [...value.ids].sort().join(','), name, count: value.count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    };
  }
  /** Everything the statistics derive from, loaded once (variants then compute in memory). */
  async statsSource(ownerId: string, language: string) {
    const [timezone, names] = await Promise.all([
      userTimezone(this.db, ownerId),
      this.catalog.genreLookup(language),
    ]);
    const [allEntries, allEventsRaw] = await this.db.$transaction([
      this.db.userMediaEntry.findMany({
        where: { userId: ownerId },
        include: { media: { include: mediaInclude(language) } },
      }),
      this.db.watchEvent.findMany({
        where: { userId: ownerId },
        select: {
          mediaId: true,
          episodeId: true,
          runtimeMinutes: true,
          watchedAt: true,
          backfill: true,
          datePrecision: true,
          media: { select: { type: true } },
        },
      }),
    ]);
    return { timezone, names, allEntries, allEventsRaw };
  }
  /**
   * Computes the statistics live. Requests go through `StatsCache`, which serves precomputed
   * snapshots; this is the fallback and what the snapshots are built from.
   */
  async stats(
    ownerId: string,
    language: string,
    {
      publicOnly = false,
      type,
      audience = ['PUBLIC'],
    }: { publicOnly?: boolean; type?: 'MOVIE' | 'TV'; audience?: Visibility[] } = {},
    source?: Awaited<ReturnType<LibraryService['statsSource']>>,
  ): Promise<LibraryStats> {
    const { timezone, names, allEntries, allEventsRaw } =
      source ?? (await this.statsSource(ownerId, language));
    // Others never see titles the owner marked as private, nor viewings of them.
    const hidden = new Set(
      publicOnly
        ? allEntries
            .filter((entry) => !audience.includes(entry.visibility))
            .map((entry) => entry.mediaId)
        : [],
    );
    const visibleEntries = allEntries.filter((entry) => !hidden.has(entry.mediaId));
    const visibleIds = new Set(visibleEntries.map((entry) => entry.mediaId));
    const allEvents = allEventsRaw.filter(
      (event) => !hidden.has(event.mediaId) && (!publicOnly || visibleIds.has(event.mediaId)),
    );
    const entries = type
      ? visibleEntries.filter((entry) => entry.media.type === type)
      : visibleEntries;
    const events = type ? allEvents.filter((event) => event.media.type === type) : allEvents;
    const count = <K extends string | number>(keys: K[]) => {
      const map = new Map<K, number>();
      for (const key of keys) map.set(key, (map.get(key) ?? 0) + 1);
      return map;
    };
    const mean = (values: number[]) =>
      values.length
        ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
        : null;
    const ratings = entries.flatMap((entry) => (entry.rating ? [entry.rating] : []));
    // Favourite-only entries are not on a list and do not count as library titles.
    const listed = entries.filter((entry) => entry.status !== null);
    const statusCounts = count(listed.map((entry) => entry.status!));
    const typeCounts = count(listed.map((entry) => entry.media.type));
    const scoreCounts = count(ratings.map((rating) => Math.min(100, Math.ceil(rating / 10) * 10)));
    // Film and series genres share names but not ids; they are grouped by the localized name.
    const genreStats = new Map<
      string,
      {
        name: string;
        ids: Set<string>;
        count: number;
        movies: number;
        shows: number;
        favorites: number;
        minutes: number;
        ratings: number[];
        entries: typeof entries;
      }
    >();
    const genresOf = new Map<string, string[]>();
    for (const entry of entries)
      for (const { genre } of entry.media.genres) {
        const name = names.get(genre.id) ?? genre.name;
        const current = genreStats.get(name) ?? {
          name,
          ids: new Set<string>(),
          count: 0,
          movies: 0,
          shows: 0,
          favorites: 0,
          minutes: 0,
          ratings: [],
          entries: [],
        };
        current.ids.add(genre.id);
        current.count += 1;
        current[entry.media.type === 'MOVIE' ? 'movies' : 'shows'] += 1;
        if (entry.favorite) current.favorites += 1;
        if (entry.rating) current.ratings.push(entry.rating);
        current.entries.push(entry);
        genreStats.set(name, current);
        genresOf.set(entry.mediaId, [...(genresOf.get(entry.mediaId) ?? []), name]);
      }
    for (const event of events)
      for (const name of genresOf.get(event.mediaId) ?? [])
        genreStats.get(name)!.minutes += Math.max(0, event.runtimeMinutes);
    const decades = count(
      entries.flatMap((entry) =>
        entry.media.releaseDate
          ? [Math.floor(entry.media.releaseDate.getUTCFullYear() / 10) * 10]
          : [],
      ),
    );
    const now = new Date();
    const months: string[] = [];
    for (let offset = 11; offset >= 0; offset--) {
      const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 15));
      months.push(date.toISOString().slice(0, 7));
    }
    const monthly = new Map(months.map((month) => [month, { views: 0, minutes: 0 }]));
    // 53 weeks: the profile panel shows the last 26, the detail view the whole year.
    const days: string[] = [];
    for (let offset = 370; offset >= 0; offset--)
      days.push(localDay(timezone, new Date(now.getTime() - offset * 86400000)));
    const daily = new Map(days.map((day) => [day, { views: 0, minutes: 0 }]));
    const weekdays = Array.from({ length: 7 }, () => 0);
    const typeMinutes = { MOVIE: 0, TV: 0 };
    const weekdayFormat = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      timeZone: timezone,
    });
    const weekdayIndex: Record<string, number> = {
      Mon: 0,
      Tue: 1,
      Wed: 2,
      Thu: 3,
      Fri: 4,
      Sat: 5,
      Sun: 6,
    };
    // Catch-up logging (a series set to completed) has no real date and stays out of dated charts.
    // Inexact dates count for their month (MONTH) but never for a single day or weekday.
    for (const event of events.filter((item) => !item.backfill)) {
      const day = localDay(timezone, event.watchedAt);
      const month = event.datePrecision === 'YEAR' ? undefined : monthly.get(day.slice(0, 7));
      if (month) {
        month.views += 1;
        month.minutes += event.runtimeMinutes;
      }
      if (event.datePrecision !== 'DAY') continue;
      const date = daily.get(day);
      if (date) {
        date.views += 1;
        date.minutes += Math.max(0, event.runtimeMinutes);
      }
      weekdays[weekdayIndex[weekdayFormat.format(event.watchedAt)] ?? 0]! += 1;
    }
    // Watch time by type counts catch-up logging too, like the totals (it has no date only).
    for (const event of events) typeMinutes[event.media.type] += Math.max(0, event.runtimeMinutes);
    // Box office of watched films: revenue minus production budget (marketing is unknown).
    const watchedMovies = entries.filter(
      (entry) =>
        entry.media.type === 'MOVIE' &&
        (entry.status === 'COMPLETED' || entry.status === 'REWATCHING'),
    );
    const withMoney = watchedMovies.filter((entry) => entry.media.budget && entry.media.revenue);
    const money = withMoney.map((entry) => {
      const profit = entry.media.revenue! - entry.media.budget!;
      return { entry, profit, roi: Math.round((profit / entry.media.budget!) * 100) };
    });
    const best = money.reduce<(typeof money)[number] | null>(
      (top, item) => (!top || item.profit > top.profit ? item : top),
      null,
    );
    const worst = money.reduce<(typeof money)[number] | null>(
      (low, item) => (!low || item.profit < low.profit ? item : low),
      null,
    );
    // People from stored credit snapshots, weighted by the user's own library.
    type Person = { id: number; name: string; profilePath: string | null };
    const tally = (key: 'cast' | 'directors') => {
      const map = new Map<number, Person & { count: number; ratings: number[] }>();
      for (const entry of entries) {
        const people = entry.media.people as { cast?: Person[]; directors?: Person[] } | null;
        for (const person of people?.[key] ?? []) {
          const current = map.get(person.id) ?? { ...person, count: 0, ratings: [] };
          current.count += 1;
          if (entry.rating) current.ratings.push(entry.rating);
          map.set(person.id, current);
        }
      }
      return [...map.values()]
        .sort((a, b) => b.count - a.count || (mean(b.ratings) ?? 0) - (mean(a.ratings) ?? 0))
        .slice(0, key === 'cast' ? 12 : 8)
        .map((person) => ({
          id: person.id,
          name: person.name,
          profilePath: person.profilePath,
          count: person.count,
          meanScore: person.ratings.length ? Math.round(mean(person.ratings)!) : null,
        }));
    };
    const compared = entries.flatMap((entry) =>
      entry.rating && entry.media.communityRating
        ? [{ entry, rating: entry.rating, community: Math.round(entry.media.communityRating) }]
        : [],
    );
    const deltas = compared.map((item) => item.rating - item.entry.media.communityRating!);
    const differences = (direction: 1 | -1) =>
      compared
        .filter((item) => (item.rating - item.community) * direction >= 10)
        .sort(
          (a, b) =>
            (b.rating - b.community) * direction - (a.rating - a.community) * direction ||
            (b.entry.media.voteCount ?? 0) - (a.entry.media.voteCount ?? 0),
        )
        .slice(0, 3)
        .map((item) => ({
          media: mediaCard(item.entry.media, names),
          rating: item.rating,
          community: item.community,
        }));
    // Reach by TMDB votes: under 1,000 is niche, from 10,000 on a blockbuster.
    const reach = { niche: 0, known: 0, blockbuster: 0 };
    for (const entry of listed) {
      const votes = entry.media.voteCount;
      if (!votes) continue;
      reach[votes < 1000 ? 'niche' : votes < 10000 ? 'known' : 'blockbuster'] += 1;
    }
    const summary = (kind: 'MOVIE' | 'TV'): TypeSummary => {
      const own = visibleEntries.filter((entry) => entry.media.type === kind);
      const views = allEvents.filter((event) => event.media.type === kind);
      const scores = own.flatMap((entry) => (entry.rating ? [entry.rating] : []));
      return {
        titles: own.filter((entry) => entry.status !== null).length,
        completed: own.filter((entry) => entry.status === 'COMPLETED').length,
        views: views.length,
        unique: new Set(views.map((event) => event.episodeId ?? event.mediaId)).size,
        minutes: views.reduce((sum, event) => sum + Math.max(0, event.runtimeMinutes), 0),
        meanScore: mean(scores),
        rated: scores.length,
      };
    };
    return {
      byType: { MOVIE: summary('MOVIE'), TV: summary('TV') },
      statuses: trackingStatus.options
        .filter((status) => statusCounts.has(status))
        .map((status) => ({ status, count: statusCounts.get(status)! })),
      ...summarizeWatches(events),
      total: listed.length,
      favorites: entries.filter((entry) => entry.favorite).length,
      rated: ratings.length,
      meanScore: mean(ratings),
      medianScore: median(ratings),
      types: (['MOVIE', 'TV'] as const).map((type) => ({ type, count: typeCounts.get(type) ?? 0 })),
      scores: Array.from({ length: 10 }, (_, index) => (index + 1) * 10).map((bucket) => ({
        bucket,
        count: scoreCounts.get(bucket) ?? 0,
      })),
      genres: [...genreStats.entries()]
        .map(([id, value]) => ({
          id,
          ids: [...value.ids].sort().join(','),
          name: value.name,
          count: value.count,
          movies: value.movies,
          shows: value.shows,
          favorites: value.favorites,
          minutes: value.minutes,
          meanScore: value.ratings.length ? Math.round(mean(value.ratings)!) : null,
          // Best rated first, then favourites, then the most recently changed.
          top: [...value.entries]
            .sort(
              (a, b) =>
                (b.rating ?? 0) - (a.rating ?? 0) ||
                Number(b.favorite) - Number(a.favorite) ||
                b.updatedAt.getTime() - a.updatedAt.getTime(),
            )
            .slice(0, 4)
            .map((entry) => mediaCard(entry.media, names)),
        }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
        .slice(0, 16),
      decades: [...decades.entries()]
        .map(([decade, value]) => ({ decade, count: value }))
        .sort((a, b) => a.decade - b.decade),
      monthly: months.map((month) => ({ month, ...monthly.get(month)! })),
      daily: days.map((day) => ({ day, ...daily.get(day)! })),
      incompleteRuntimeViews: events.filter((event) => event.runtimeMinutes === 0).length,
      timezone,
      weekdays: weekdays.map((views, weekday) => ({ weekday, views })),
      typeMinutes: (['MOVIE', 'TV'] as const).map((type) => ({ type, minutes: typeMinutes[type] })),
      communityDelta: mean(deltas),
      communityDetail: {
        compared: compared.length,
        agreement: compared.length
          ? Math.round(
              (compared.filter((item) => Math.abs(item.rating - item.community) <= 10).length /
                compared.length) *
                100,
            ) / 100
          : null,
        higher: differences(1),
        lower: differences(-1),
      },
      reach,
      boxOffice: {
        movies: watchedMovies.length,
        withData: withMoney.length,
        budget: withMoney.reduce((sum, entry) => sum + entry.media.budget!, 0),
        revenue: withMoney.reduce((sum, entry) => sum + entry.media.revenue!, 0),
        profit: money.reduce((sum, item) => sum + item.profit, 0),
        profitable: money.filter((item) => item.profit > 0).length,
        best: best
          ? { media: mediaCard(best.entry.media, names), profit: best.profit, roi: best.roi }
          : null,
        worst:
          worst && worst !== best
            ? { media: mediaCard(worst.entry.media, names), profit: worst.profit, roi: worst.roi }
            : null,
      },
      people: { cast: tally('cast'), directors: tally('directors') },
      peopleCoverage: {
        withData: entries.filter((entry) => entry.media.people !== null).length,
        total: entries.length,
      },
    };
  }
}
/** Writes that can change a user's statistics; the refresh itself is debounced and skipped
 * when the snapshots are already current. */
const STATS_WRITES = /^\/api\/(library|tracking|me|reviews|transfers)(\/|$)/;
@Injectable()
class StatsRefreshInterceptor implements NestInterceptor {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(StatsCache) private readonly cache: StatsCache,
  ) {}
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !STATS_WRITES.test(req.originalUrl))
      return next.handle();
    return next.handle().pipe(
      tap(() => {
        void this.auth
          .session(req)
          .then((session) => session && this.cache.schedule(session.userId))
          .catch(() => undefined);
      }),
    );
  }
}
@ApiTags('Library')
@ApiCookieAuth()
@Controller('library')
class LibraryController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(TrackingService) private readonly tracking: TrackingService,
    @Inject(LibraryService) private readonly library: LibraryService,
    @Inject(StatsCache) private readonly statsCache: StatsCache,
    @Inject(ListsService) private readonly lists: ListsService,
  ) {}
  /**
   * "Completed" means seen: fill in missing episodes or a first film viewing. Completing a
   * rewatch also counts it.
   */
  private async afterSave(
    userId: string,
    mediaId: string,
    status: TrackingStatus | null,
    previous: TrackingStatus | null,
  ) {
    if (status !== 'COMPLETED') return;
    if (previous === 'REWATCHING')
      await this.db.userMediaEntry.update({
        where: { userId_mediaId: { userId, mediaId } },
        data: { rewatchCount: { increment: 1 } },
      });
    await this.tracking.completeTitle(userId, mediaId).catch(() => undefined);
  }
  private async removeEntry(userId: string, mediaId: string) {
    await this.db.$transaction(async (tx) => {
      const entry = await tx.userMediaEntry.findUnique({
        where: { userId_mediaId: { userId, mediaId } },
        select: { visibility: true },
      });
      // Removing a restricted entry must not reveal it on an existing public custom list.
      if (entry && entry.visibility !== 'PUBLIC') {
        await tx.customListItem.deleteMany({ where: { mediaId, list: { userId } } });
        // Deleting the privacy cap must not accidentally publish an existing review.
        await tx.review.updateMany({
          where: {
            authorId: userId,
            mediaId,
            visibility: {
              in: entry.visibility === 'PRIVATE' ? ['PUBLIC', 'FOLLOWERS'] : ['PUBLIC'],
            },
          },
          data: { visibility: entry.visibility },
        });
      }
      await tx.userMediaEntry.deleteMany({ where: { userId, mediaId } });
    });
  }
  /** Series added from list views lack season data; load it in the background. */
  private async ensureMedia(mediaId: string, language: string) {
    const media = await this.db.media.findUnique({
      where: { id: mediaId },
      select: { id: true, type: true, seasonCount: true, productionStatus: true },
    });
    // Titles added from list views lack details (seasons, budget, credits); fetch in background.
    if (
      media &&
      (media.productionStatus === null || (media.type === 'TV' && media.seasonCount === null))
    )
      void this.catalog.detail(mediaId, language).catch(() => undefined);
    return media;
  }
  @Get()
  @ApiQuery({ name: 'status', required: false, enum: trackingStatus.options })
  @ApiQuery({ name: 'type', required: false, enum: ['MOVIE', 'TV'] })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'genre', required: false })
  @ApiQuery({ name: 'favorite', required: false, enum: ['true'] })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  @ApiQuery({ name: 'sort', required: false, enum: sorts })
  async list(@Req() req: Request, @Query() query: unknown): Promise<LibraryPage> {
    const session = await this.auth.require(req);
    return this.library.list(session.userId, query, requestLanguage(req));
  }
  /** Compact status index so cards anywhere can show the personal list state. */
  @Get('index') async index(@Req() req: Request) {
    const session = await this.auth.require(req);
    const entries = await this.db.userMediaEntry.findMany({
      where: { userId: session.userId },
      select: { mediaId: true, status: true, rating: true, favorite: true },
      orderBy: { updatedAt: 'desc' },
      take: 10000,
    });
    return { items: entries };
  }
  @Get('facets')
  @ApiQuery({ name: 'type', required: false, enum: ['MOVIE', 'TV'] })
  async facets(@Req() req: Request, @Query('type') typeParam: unknown) {
    const session = await this.auth.require(req);
    const type = z.enum(['MOVIE', 'TV']).optional().safeParse(typeParam);
    if (!type.success) throw new BadRequestException('Ungültiger Medientyp.');
    return this.library.facets(session.userId, type.data, requestLanguage(req));
  }
  @Get('stats')
  @ApiQuery({ name: 'type', required: false, enum: ['MOVIE', 'TV'] })
  async stats(@Req() req: Request, @Query('type') typeParam: unknown): Promise<LibraryStats> {
    const session = await this.auth.require(req);
    const type = z.enum(['MOVIE', 'TV']).optional().safeParse(typeParam);
    if (!type.success) throw new BadRequestException('Ungültiger Medientyp.');
    return this.statsCache.get(session.userId, requestLanguage(req), { type: type.data });
  }
  /**
   * What the own criteria ratings say (private): mean per criterion and how closely each one
   * follows the overall rating. Never computed for anyone else.
   */
  @Get('criteria')
  @ApiQuery({ name: 'type', required: false, enum: ['MOVIE', 'TV', 'BOOK'] })
  async criteria(
    @Req() req: Request,
    @Query('type') typeParam: unknown,
  ): Promise<CriteriaInsights> {
    const session = await this.auth.require(req);
    const type = z.enum(['MOVIE', 'TV', 'BOOK']).optional().safeParse(typeParam);
    if (!type.success) throw new BadRequestException('Ungültiger Medientyp.');
    if (type.data === 'BOOK') {
      // Books keep their own criteria set in the separate reading library.
      const books = await this.db.bookEntry.findMany({
        where: { userId: session.userId, NOT: { criteria: { equals: {} } } },
        select: { criteria: true, rating: true },
        take: 10000,
      });
      return criteriaInsights(
        'BOOK',
        books.map((row) => ({ criteria: criteriaOf(row.criteria), rating: row.rating })),
      );
    }
    const rows = await this.db.userMediaEntry.findMany({
      where: {
        userId: session.userId,
        NOT: { criteria: { equals: {} } },
        ...(type.data ? { media: { type: type.data } } : {}),
      },
      select: { criteria: true, rating: true },
      take: 10000,
    });
    return criteriaInsights(
      type.data ?? null,
      rows.map((row) => ({ criteria: criteriaOf(row.criteria), rating: row.rating })),
    );
  }
  @Get(':mediaId') async entry(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Res() res: Response,
  ) {
    const session = await this.auth.require(req);
    validId(mediaId);
    const entry = await this.db.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
    });
    return res.json(entry ? await entryOut(this.db, entry) : null);
  }
  /**
   * One action for many own entries, with the same rules as the single updates: status changes
   * record activity and complete titles, finished titles lose their snooze, snoozes only apply
   * to open titles, removing keeps reviews and lists private. Unknown titles are skipped.
   */
  @Post('bulk')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['mediaIds', 'action'],
      properties: {
        mediaIds: { type: 'array', items: { type: 'string', format: 'uuid' }, maxItems: 200 },
        action: { type: 'object' },
      },
    },
  })
  async bulk(@Req() req: Request, @Body() body: unknown): Promise<LibraryBulkResult> {
    const session = await this.auth.require(req);
    const parsed = libraryBulkInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Sammelaktion.');
    const { mediaIds, action } = parsed.data;
    const userId = session.userId;
    const entries = await this.db.userMediaEntry.findMany({
      where: { userId, mediaId: { in: mediaIds } },
      select: { id: true, mediaId: true, status: true },
    });
    let updated = 0;
    if (action.kind === 'snooze' && action.snoozedUntil) {
      const today = localDay(await userTimezone(this.db, userId));
      const latest = new Date(Date.parse(today + 'T00:00:00Z') + SNOOZE_MAX_DAYS * 86_400_000)
        .toISOString()
        .slice(0, 10);
      if (action.snoozedUntil <= today || action.snoozedUntil > latest)
        throw new BadRequestException('Wähle einen Tag in der Zukunft (höchstens zwei Jahre).');
    }
    switch (action.kind) {
      case 'status':
        for (const entry of entries) {
          if (entry.status === action.status) continue;
          await this.db.userMediaEntry.update({
            where: { id: entry.id },
            data: { status: action.status, ...keepSnooze(action.status) },
          });
          await recordStatus(this.db, userId, entry.mediaId, action.status, entry.status);
          await this.afterSave(userId, entry.mediaId, action.status, entry.status);
          updated++;
        }
        break;
      case 'priority':
        updated = (
          await this.db.userMediaEntry.updateMany({
            where: { userId, mediaId: { in: mediaIds }, status: { not: null } },
            data: { priority: action.priority },
          })
        ).count;
        break;
      case 'snooze':
        updated = (
          await this.db.userMediaEntry.updateMany({
            where: {
              userId,
              mediaId: { in: mediaIds },
              status: { in: [...snoozableStatuses] },
            },
            data: { snoozedUntil: dayDate(action.snoozedUntil) },
          })
        ).count;
        break;
      case 'visibility':
        updated = (
          await this.db.userMediaEntry.updateMany({
            where: { userId, mediaId: { in: mediaIds } },
            data: { visibility: action.visibility },
          })
        ).count;
        break;
      case 'list':
        for (const entry of entries) {
          try {
            await this.lists.addItem(userId, action.listId, entry.mediaId);
            updated++;
          } catch (error) {
            // A full list stops the run; other failures (unknown list) end the request.
            if (error instanceof ConflictException) break;
            throw error;
          }
        }
        break;
      case 'tag': {
        const tag = action.tag;
        if (action.mode === 'add') {
          // Titles already carrying the tag count as done; full titles (10 tags) are skipped.
          const [had] = await this.db.$queryRaw<{ count: number }[]>`
            SELECT count(*)::int AS "count" FROM "UserMediaEntry"
            WHERE "userId" = ${userId}::uuid AND "mediaId" = ANY (${mediaIds}::uuid[])
              AND "status" IS NOT NULL AND ${tag}::varchar = ANY ("tags")`;
          const added = await this.db.$executeRaw`
            UPDATE "UserMediaEntry" SET "tags" = array_append("tags", ${tag}::varchar)
            WHERE "userId" = ${userId}::uuid AND "mediaId" = ANY (${mediaIds}::uuid[])
              AND "status" IS NOT NULL AND NOT (${tag}::varchar = ANY ("tags"))
              AND cardinality("tags") < ${TAGS_PER_ENTRY}`;
          updated = added + (had?.count ?? 0);
        } else
          updated = await this.db.$executeRaw`
            UPDATE "UserMediaEntry" SET "tags" = array_remove("tags", ${tag}::varchar)
            WHERE "userId" = ${userId}::uuid AND "mediaId" = ANY (${mediaIds}::uuid[])
              AND ${tag}::varchar = ANY ("tags")`;
        break;
      }
      case 'remove':
        for (const entry of entries) {
          await this.removeEntry(userId, entry.mediaId);
          updated++;
        }
        break;
    }
    return { updated, skipped: mediaIds.length - updated };
  }
  /**
   * Renames one own tag across the library; an existing target tag merges both. Returns the
   * number of changed titles.
   */
  @Post('tags/rename')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['from', 'to'],
      properties: { from: { type: 'string' }, to: { type: 'string' } },
    },
  })
  async renameTag(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = tagRenameInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültiger Tag.');
    const { from, to } = parsed.data;
    if (from === to) return { updated: 0 };
    const updated = await this.db.$executeRaw`
      UPDATE "UserMediaEntry"
      SET "tags" = CASE WHEN ${to}::varchar = ANY ("tags")
                        THEN array_remove("tags", ${from}::varchar)
                        ELSE array_replace("tags", ${from}::varchar, ${to}::varchar) END
      WHERE "userId" = ${session.userId}::uuid AND ${from}::varchar = ANY ("tags")`;
    return { updated };
  }
  /** Removes one own tag from all own titles. */
  @Post('tags/remove')
  @ApiBody({
    schema: { type: 'object', required: ['tag'], properties: { tag: { type: 'string' } } },
  })
  async removeTag(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = tagRemoveInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültiger Tag.');
    const updated = await this.db.$executeRaw`
      UPDATE "UserMediaEntry" SET "tags" = array_remove("tags", ${parsed.data.tag}::varchar)
      WHERE "userId" = ${session.userId}::uuid AND ${parsed.data.tag}::varchar = ANY ("tags")`;
    return { updated };
  }
  /** Stores the own order of favourite titles; only the owner's favourites are touched. */
  @Put('favorites/order')
  @HttpCode(204)
  @ApiBody({
    schema: {
      type: 'object',
      properties: { mediaIds: { type: 'array', items: { type: 'string', format: 'uuid' } } },
    },
  })
  async orderFavorites(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = favoriteMediaOrder.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Reihenfolge.');
    // Raw update so sorting does not touch updatedAt ("recently changed" stays meaningful).
    await this.db.$executeRaw`
      UPDATE "UserMediaEntry" AS entry
      SET "favoritePosition" = ordered.position
      FROM unnest(${parsed.data.mediaIds}::uuid[]) WITH ORDINALITY AS ordered("mediaId", position)
      WHERE entry."userId" = ${session.userId}::uuid
        AND entry."mediaId" = ordered."mediaId"
        AND entry."favorite" = true`;
  }
  /**
   * Private planning for one own entry: priority and snooze. Separate from the full entry
   * update, so editing a title never resets its plan by accident.
   */
  @Put(':mediaId/plan')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        priority: { type: 'integer', enum: [0, 1, 2, 3] },
        snoozedUntil: { type: 'string', format: 'date', nullable: true },
        bingeWait: { type: 'boolean' },
        plannedAt: { type: 'string', format: 'date-time', nullable: true },
        tags: { type: 'array', items: { type: 'string' }, maxItems: 10 },
        companions: {
          type: 'object',
          properties: {
            friends: { type: 'array', items: { type: 'string' }, maxItems: 20 },
            names: { type: 'array', items: { type: 'string' }, maxItems: 20 },
          },
        },
      },
    },
  })
  async plan(@Req() req: Request, @Param('mediaId') mediaId: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    validId(mediaId);
    const parsed = planInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Planung.');
    const entry = await this.db.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
    });
    if (!entry?.status) throw new NotFoundException('Der Titel steht auf keiner deiner Listen.');
    const { snoozedUntil, priority, bingeWait, tags, companions, plannedAt } = parsed.data;
    const planned =
      plannedAt === undefined ? undefined : plannedAt === null ? null : new Date(plannedAt);
    if (
      planned &&
      (planned.getTime() < Date.now() - 366 * 86_400_000 ||
        planned.getTime() > Date.now() + SNOOZE_MAX_DAYS * 86_400_000)
    )
      throw new BadRequestException('Wähle einen Termin innerhalb der nächsten zwei Jahre.');
    // Only accepted friends can be added; everyone else is a free name.
    let friendIds: string[] | undefined;
    if (companions) {
      const users = companions.friends.length
        ? await this.db.user.findMany({
            where: { username: { in: companions.friends } },
            select: { id: true, username: true },
          })
        : [];
      const accepted = users.length
        ? await this.db.friendship.findMany({
            where: {
              pairKey: { in: users.map((user) => friendshipKey(session.userId, user.id)) },
              acceptedAt: { not: null },
            },
            select: { pairKey: true },
          })
        : [];
      const keys = new Set(accepted.map((row) => row.pairKey));
      const byName = new Map(users.map((user) => [user.username, user.id]));
      friendIds = companions.friends.map((username) => {
        const id = byName.get(username);
        if (!id || !keys.has(friendshipKey(session.userId, id)))
          throw new BadRequestException('Nur Freundinnen und Freunde lassen sich auswählen.');
        return id;
      });
    }
    if (bingeWait) {
      const media = await this.db.media.findUnique({
        where: { id: mediaId },
        select: { type: true },
      });
      if (media?.type !== 'TV')
        throw new BadRequestException('Auf ganze Staffeln warten geht nur bei Serien.');
    }
    if (snoozedUntil) {
      if (!snoozable.has(entry.status))
        throw new BadRequestException('Nur offene Titel lassen sich zurückstellen.');
      const today = localDay(await userTimezone(this.db, session.userId));
      const latest = new Date(Date.parse(today + 'T00:00:00Z') + SNOOZE_MAX_DAYS * 86_400_000)
        .toISOString()
        .slice(0, 10);
      if (snoozedUntil <= today || snoozedUntil > latest)
        throw new BadRequestException('Wähle einen Tag in der Zukunft (höchstens zwei Jahre).');
    }
    const saved = await this.db.userMediaEntry.update({
      where: { id: entry.id },
      data: {
        ...(priority !== undefined ? { priority } : {}),
        ...(bingeWait !== undefined ? { bingeWait } : {}),
        ...(tags !== undefined ? { tags } : {}),
        ...(companions && friendIds ? { withFriends: friendIds, withNames: companions.names } : {}),
        ...(snoozedUntil !== undefined ? { snoozedUntil: dayDate(snoozedUntil) } : {}),
        ...(planned !== undefined ? { plannedAt: planned } : {}),
      },
    });
    return entryOut(this.db, saved);
  }
  /**
   * Own ratings by criteria for one entry, replaced as a whole ({} removes them). Separate from
   * the full entry update, so other ways of saving a title never drop them.
   */
  @Put(':mediaId/criteria')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['criteria'],
      properties: {
        criteria: {
          type: 'object',
          additionalProperties: { type: 'integer', minimum: 1, maximum: 100 },
        },
      },
    },
  })
  async saveCriteria(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    validId(mediaId);
    const parsed = titleCriteriaInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Kriterien.');
    const entry = await this.db.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
      include: { media: { select: { type: true } } },
    });
    if (!entry) throw new NotFoundException('Der Titel ist nicht in deiner Bibliothek.');
    if (!criteriaFit(entry.media.type, parsed.data.criteria))
      throw new BadRequestException('Diese Kriterien passen nicht zu diesem Titel.');
    const saved = await this.db.userMediaEntry.update({
      where: { id: entry.id },
      data: { criteria: parsed.data.criteria },
    });
    return entryOut(this.db, saved);
  }
  @Put(':mediaId')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['status'],
      properties: {
        status: { type: 'string', enum: trackingStatus.options },
        rating: { type: 'integer', minimum: 1, maximum: 100, nullable: true },
        favorite: { type: 'boolean' },
        notes: { type: 'string', maxLength: 5000 },
        visibility: { type: 'string', enum: ['PRIVATE', 'FOLLOWERS', 'PUBLIC'] },
        startedAt: { type: 'string', format: 'date', nullable: true },
        completedAt: { type: 'string', format: 'date', nullable: true },
      },
    },
  })
  async save(@Req() req: Request, @Param('mediaId') mediaId: string, @Body() body: unknown) {
    const session = await this.auth.require(req);
    validId(mediaId);
    const parsed = libraryInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        parsed.error.issues[0]?.message === 'Das Enddatum liegt vor dem Startdatum.'
          ? 'Das Enddatum liegt vor dem Startdatum.'
          : 'Ungültiger Bibliothekseintrag.',
      );
    if (!(await this.ensureMedia(mediaId, requestLanguage(req))))
      throw new NotFoundException('Titel nicht gefunden.');
    const today = localDay(await userTimezone(this.db, session.userId));
    if ((parsed.data.startedAt ?? '') > today || (parsed.data.completedAt ?? '') > today)
      throw new BadRequestException('Datumsangaben dürfen nicht in der Zukunft liegen.');
    const data = {
      ...parsed.data,
      startedAt: dayDate(parsed.data.startedAt),
      completedAt: dayDate(parsed.data.completedAt),
      ...(parsed.data.favorite ? {} : { favoritePosition: null }),
      ...keepSnooze(parsed.data.status),
    };
    const before = await this.db.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
      select: { status: true },
    });
    const saved = await this.db.userMediaEntry.upsert({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
      create: { userId: session.userId, mediaId, ...data },
      update: data,
    });
    await recordStatus(this.db, session.userId, mediaId, saved.status, before?.status ?? null);
    await this.afterSave(session.userId, mediaId, saved.status, before?.status ?? null);
    return entryOut(
      this.db,
      (await this.db.userMediaEntry.findUnique({ where: { id: saved.id } })) ?? saved,
    );
  }
  @Patch(':mediaId')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: trackingStatus.options },
        rating: { type: 'integer', minimum: 1, maximum: 100, nullable: true },
        favorite: { type: 'boolean' },
      },
    },
  })
  async patch(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    const session = await this.auth.require(req);
    validId(mediaId);
    const parsed = libraryPatch.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Änderung.');
    if (!(await this.ensureMedia(mediaId, requestLanguage(req))))
      throw new NotFoundException('Titel nicht gefunden.');
    // A heart alone does not put a title on a list.
    const status =
      parsed.data.status !== undefined
        ? parsed.data.status
        : parsed.data.favorite || parsed.data.rating !== undefined
          ? null
          : ('PLANNING' as TrackingStatus);
    const existing = await this.db.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
    });
    const next = {
      status:
        parsed.data.status !== undefined ? parsed.data.status : existing ? existing.status : status,
      favorite: parsed.data.favorite ?? existing?.favorite ?? false,
      rating: parsed.data.rating !== undefined ? parsed.data.rating : (existing?.rating ?? null),
    };
    if (next.status === null && !next.favorite && next.rating === null) {
      // Neither on a list nor a favourite: nothing left to keep.
      await this.removeEntry(session.userId, mediaId);
      return res.json(null);
    }
    const saved = await this.db.userMediaEntry.upsert({
      where: { userId_mediaId: { userId: session.userId, mediaId } },
      create: { userId: session.userId, mediaId, ...parsed.data, status },
      update: {
        ...parsed.data,
        ...(parsed.data.favorite === false ? { favoritePosition: null } : {}),
        ...(parsed.data.status !== undefined ? keepSnooze(parsed.data.status) : {}),
      },
    });
    await recordStatus(this.db, session.userId, mediaId, saved.status, existing?.status ?? null);
    if (parsed.data.status === 'COMPLETED')
      await this.afterSave(session.userId, mediaId, saved.status, existing?.status ?? null);
    return res.json(
      await entryOut(
        this.db,
        (await this.db.userMediaEntry.findUnique({ where: { id: saved.id } })) ?? saved,
      ),
    );
  }
  @Delete(':mediaId') @HttpCode(204) async remove(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
  ) {
    const session = await this.auth.require(req);
    validId(mediaId);
    await this.removeEntry(session.userId, mediaId);
  }
}
@Module({
  imports: [AuthModule, CatalogModule, TrackingModule, ListsModule],
  controllers: [LibraryController],
  providers: [
    LibraryService,
    { provide: STATS_SOURCE, useExisting: LibraryService },
    StatsCache,
    { provide: APP_INTERCEPTOR, useClass: StatsRefreshInterceptor },
  ],
  exports: [LibraryService, StatsCache],
})
export class LibraryModule {}
