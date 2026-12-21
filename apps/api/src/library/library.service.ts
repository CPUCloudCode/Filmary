import { Inject, Injectable, BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import {
  companionFilter,
  libraryTag,
  trackingStatus,
  type LibraryFacets,
  type LibraryPage,
  type TrackingStatus,
  type Visibility,
} from '@taleshelf/contracts';
import { DB, type PrismaClient } from '../platform.js';
import { mediaInclude } from '@taleshelf/metadata';
import { CatalogService } from '../catalog/catalog.module.js';
import { Prisma } from '@taleshelf/database';
import { activeSubscriptionIds } from '../streaming/active.js';
import { subscriptionCondition } from '../catalog/local-discovery.js';
import { dayDate, localDay, notSnoozed, userTimezone, withProgress } from '../tracking/progress.js';
import { refSelect, toRef } from '../users/access.js';
import { sorts } from './library-sort.js';
import { extrasOwnerSelect, sharedExtras } from './shared-extras.js';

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
  /** Release year range (inclusive). */
  yearFrom: z.coerce.number().int().min(1870).max(2100).optional(),
  yearTo: z.coerce.number().int().min(1870).max(2100).optional(),
  /** Own rating at least this (1–100), or `unrated` for titles without one. */
  rating: z.union([z.literal('unrated'), z.coerce.number().int().min(1).max(100)]).optional(),
  /** TMDB average at least this (0–100 scale). */
  communityMin: z.coerce.number().int().min(1).max(100).optional(),
  /** Series: no episode watched yet, or at least one. */
  progress: z.enum(['unstarted', 'started']).optional(),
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
      yearFrom,
      yearTo,
      rating,
      communityMin,
      progress,
    } = parsed.data;
    if (yearFrom && yearTo && yearFrom > yearTo)
      throw new BadRequestException('Ungültiger Zeitraum.');
    const released =
      yearFrom || yearTo
        ? {
            releaseDate: {
              ...(yearFrom ? { gte: new Date(Date.UTC(yearFrom, 0, 1)) } : {}),
              ...(yearTo ? { lt: new Date(Date.UTC(yearTo + 1, 0, 1)) } : {}),
            },
          }
        : {};
    // Progress counts the owner's watched episodes, never anyone else's.
    const watchedSome = { episodes: { some: { progress: { some: { userId: ownerId } } } } };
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
      ...(rating === 'unrated' ? { rating: null } : rating ? { rating: { gte: rating } } : {}),
      media: {
        ...released,
        ...(communityMin ? { communityRating: { gte: communityMin } } : {}),
        // Only series have episodes; with movies selected the progress filter does not apply.
        ...(progress === 'started' && type !== 'MOVIE'
          ? { type: 'TV' as const, ...watchedSome }
          : {}),
        ...(progress === 'unstarted' && type !== 'MOVIE'
          ? { type: 'TV' as const, NOT: watchedSome }
          : {}),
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
      completed: [
        { completedAt: { sort: 'desc' as const, nulls: 'last' as const } },
        { updatedAt: 'desc' as const },
        { id: 'asc' as const },
      ],
      popularity: [
        { media: { popularity: { sort: 'desc' as const, nulls: 'last' as const } } },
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
    // Only what the owner shares on purpose: criteria and notes by their own audience.
    const owner = publicOnly
      ? await this.db.user.findUnique({ where: { id: ownerId }, select: extrasOwnerSelect })
      : null;
    return {
      // Plans and companions are personal and never leave the owner's own library.
      items: publicOnly
        ? rows.map((row, index) => ({
            ...row,
            shared:
              owner && items[index]
                ? sharedExtras(row.media.type, owner, items[index], audience)
                : undefined,
            notes: '',
            criteriaVisibility: null,
            notesVisibility: null,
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
}
