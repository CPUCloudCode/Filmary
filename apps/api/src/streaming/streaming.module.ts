import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Put,
  Query,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  ownStreaming,
  streamingInput,
  streamingRegionInput,
  streamingVisibilityInput,
  subscriptionActive,
  providerKind,
  type FriendStreaming,
  type FriendStreamingItem,
  type StreamingProviderOption,
  type StreamingSettings,
  type StreamingValueReport,
  type SubscriptionValue,
  type WatchProvider,
} from '@taleshelf/contracts';
import { DB, type PrismaClient } from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import { localDay, userTimezone } from '../tracking/progress.js';
import { refSelect, toRef, visibleTo } from '../users/access.js';
import { activeSanction } from '../users/sanctions.js';
import { z } from 'zod';

/** TMDB detail lookups per request are cached, but the first load hits TMDB; keep it bounded. */
const LOOKUP_CHUNK = 4;
/** Period of the subscription value check (one month of a monthly price). */
const VALUE_DAYS = 30;
type Sightings = { s: number; t: number };

@Injectable()
export class StreamingService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  private async rows(userId: string) {
    const [rows, timezone] = await Promise.all([
      this.db.streamingSubscription.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'asc' }, { providerId: 'asc' }],
      }),
      userTimezone(this.db, userId),
    ]);
    const today = localDay(timezone);
    return rows.map((row) => {
      const endsOn = row.endsOn?.toISOString().slice(0, 10) ?? null;
      return {
        id: row.providerId,
        name: row.name,
        logoPath: row.logoPath,
        endsOn,
        priceCents: row.priceCents,
        currency: row.currency,
        active: subscriptionActive(endsOn, today),
      };
    });
  }

  async settings(userId: string): Promise<StreamingSettings> {
    const [user, subscriptions] = await Promise.all([
      this.db.user.findUnique({
        where: { id: userId },
        select: { streamingRegion: true, streamingVisibility: true },
      }),
      this.rows(userId),
    ]);
    return {
      configured: this.catalog.configured,
      region: user?.streamingRegion ?? this.catalog.region,
      regionSetting: user?.streamingRegion ?? null,
      defaultRegion: this.catalog.region,
      subscriptions,
      visibility: user?.streamingVisibility === 'FOLLOWERS' ? 'FOLLOWERS' : 'PRIVATE',
    };
  }

  async setVisibility(userId: string, body: unknown) {
    const parsed = streamingVisibilityInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Sichtbarkeit.');
    await this.db.user.update({
      where: { id: userId },
      data: { streamingVisibility: parsed.data.visibility },
    });
    return this.settings(userId);
  }

  /**
   * Accepted, unblocked friends who share their subscriptions and can watch the title with an
   * active one in their own country (stored availability snapshot, no TMDB request). Services
   * the viewer also has are marked as shared.
   */
  async friends(userId: string, mediaId: string): Promise<FriendStreaming> {
    if (!z.uuid().safeParse(mediaId).success) throw new BadRequestException('Ungültige Titel-ID.');
    const media = await this.db.media.findUnique({
      where: { id: mediaId },
      select: { watchProviders: true },
    });
    if (!media) throw new NotFoundException('Titel nicht gefunden.');
    const friendships = await this.db.friendship.findMany({
      where: { acceptedAt: { not: null }, OR: [{ requesterId: userId }, { recipientId: userId }] },
      select: { requesterId: true, recipientId: true },
    });
    const ids = friendships.map((row) =>
      row.requesterId === userId ? row.recipientId : row.requesterId,
    );
    if (!ids.length) return { items: [], sharing: 0 };
    const candidates = await this.db.user.findMany({
      where: {
        id: { in: ids },
        streamingVisibility: 'FOLLOWERS',
        sanctions: { none: activeSanction('SUSPEND') },
      },
      select: { ...refSelect, streamingRegion: true, timezone: true },
    });
    // Blocks and private profiles end the release; FOLLOWERS means accepted friends only.
    const friends = await visibleTo(
      this.db,
      userId,
      candidates.map((user) => ({
        ...user,
        visibility: user.visibility === 'PRIVATE' ? ('PRIVATE' as const) : ('FOLLOWERS' as const),
      })),
    );
    if (!friends.length) return { items: [], sharing: 0 };
    const [subscriptions, mine] = await Promise.all([
      this.db.streamingSubscription.findMany({
        where: { userId: { in: friends.map((friend) => friend.id) } },
        select: { userId: true, providerId: true, name: true, logoPath: true, endsOn: true },
        orderBy: [{ name: 'asc' }, { providerId: 'asc' }],
      }),
      this.activeIds(userId),
    ]);
    const snapshot = (media.watchProviders ?? {}) as Record<string, { s?: unknown } | undefined>;
    const items: FriendStreamingItem[] = [];
    for (const friend of friends) {
      const region = friend.streamingRegion ?? this.catalog.region;
      const offered = new Set(
        Array.isArray(snapshot[region]?.s)
          ? (snapshot[region]!.s as unknown[]).filter((id): id is number => typeof id === 'number')
          : [],
      );
      const today = localDay(friend.timezone);
      const providers = subscriptions
        .filter(
          (row) =>
            row.userId === friend.id &&
            offered.has(row.providerId) &&
            subscriptionActive(row.endsOn?.toISOString().slice(0, 10) ?? null, today),
        )
        .map((row) => ({
          id: row.providerId,
          name: row.name,
          logoPath: row.logoPath,
          shared: mine.has(row.providerId),
        }));
      if (providers.length) items.push({ user: toRef(friend), region, providers });
    }
    items.sort(
      (a, b) =>
        Number(b.providers.some((p) => p.shared)) - Number(a.providers.some((p) => p.shared)) ||
        a.user.displayName.localeCompare(b.user.displayName),
    );
    return { items: items.slice(0, 24), sharing: friends.length };
  }

  /** Active subscriptions and the account's availability country, for matching titles. */
  async context(userId: string): Promise<{ activeIds: Set<number>; region: string }> {
    const [activeIds, region] = await Promise.all([
      this.activeIds(userId),
      this.catalog.regionFor(userId),
    ]);
    return { activeIds, region };
  }

  /** Union of the regional movie and series provider lists, deduplicated. */
  async available(
    language: string,
    region: string,
  ): Promise<{ configured: boolean; region: string; items: StreamingProviderOption[] }> {
    const [movies, shows, sightings] = await Promise.all([
      this.catalog.watchProviders('MOVIE', language, 500, region),
      this.catalog.watchProviders('TV', language, 500, region),
      this.sightings(region),
    ]);
    const byId = new Map<number, WatchProvider & { priority: number }>();
    for (const item of [...movies.items, ...shows.items]) {
      const known = byId.get(item.id);
      if (!known || item.priority < known.priority) byId.set(item.id, item);
    }
    return {
      configured: movies.configured,
      region: movies.region,
      items: [...byId.values()]
        .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name))
        .map(({ id, name, logoPath }) => ({
          id,
          name,
          logoPath,
          kind: providerKind(sightings.get(id)),
        })),
    };
  }

  private readonly sightingCache = new Map<string, { at: number; value: Map<number, Sightings> }>();
  /**
   * How often each service appears as subscription/free (`s`) or rent/buy-only (`t`) offer in
   * the stored availability snapshots of a country. No extra TMDB requests; cached for 10 minutes.
   */
  private async sightings(region: string): Promise<Map<number, Sightings>> {
    const hit = this.sightingCache.get(region);
    if (hit && Date.now() - hit.at < 600_000) return hit.value;
    const rows = await this.db.$queryRaw<{ id: number; s: number; t: number }[]>`
      SELECT offer.id::int AS id,
             count(*) FILTER (WHERE offer.kind = 's')::int AS s,
             count(*) FILTER (WHERE offer.kind = 't')::int AS t
      FROM "Media" m
      CROSS JOIN LATERAL (
        SELECT value AS id, 's' AS kind FROM jsonb_array_elements_text(m."watchProviders" -> ${region} -> 's')
        UNION ALL
        SELECT value, 't' FROM jsonb_array_elements_text(m."watchProviders" -> ${region} -> 't')
      ) AS offer
      WHERE m."watchProviders" ? ${region}
      GROUP BY offer.id`;
    const value = new Map(rows.map((row) => [row.id, { s: row.s, t: row.t }]));
    this.sightingCache.set(region, { at: Date.now(), value });
    return value;
  }

  async replace(userId: string, body: unknown, language: string): Promise<StreamingSettings> {
    const parsed = streamingInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte prüfe deine Angaben.');
    const wanted = parsed.data.subscriptions;
    const region = await this.catalog.regionFor(userId);
    const existing = new Map(
      (await this.db.streamingSubscription.findMany({ where: { userId } })).map((row) => [
        row.providerId,
        row,
      ]),
    );
    // Names and logos come from TMDB, never from the client.
    const unknown = wanted.filter((item) => !existing.has(item.providerId));
    const catalog = unknown.length ? await this.available(language, region) : null;
    const offered = new Map(catalog?.items.map((item) => [item.id, item]));
    if (catalog && !catalog.items.length)
      throw new ServiceUnavailableException(
        'Die Liste der Streamingdienste ist gerade nicht verfügbar.',
      );
    if (unknown.some((item) => !offered.has(item.providerId)))
      throw new BadRequestException('Unbekannter Streamingdienst.');
    await this.db.$transaction([
      this.db.streamingSubscription.deleteMany({
        where: { userId, providerId: { notIn: wanted.map((item) => item.providerId) } },
      }),
      ...wanted.map((item) => {
        const source = offered.get(item.providerId) ?? existing.get(item.providerId)!;
        const endsOn = item.endsOn ? new Date(item.endsOn + 'T00:00:00Z') : null;
        const price = { priceCents: item.priceCents, currency: item.currency };
        return this.db.streamingSubscription.upsert({
          where: { userId_providerId: { userId, providerId: item.providerId } },
          update: { endsOn, name: source.name, logoPath: source.logoPath, ...price },
          create: {
            userId,
            providerId: item.providerId,
            name: source.name,
            logoPath: source.logoPath,
            endsOn,
            ...price,
          },
        });
      }),
    ]);
    return this.settings(userId);
  }

  /**
   * "Is my subscription worth it?" over the last VALUE_DAYS days. Attribution is an estimate:
   * a dated own viewing counts for the own active subscriptions that the current availability
   * data lists for that title (split evenly). Plus where tracked titles are waiting.
   */
  async value(userId: string, language: string): Promise<StreamingValueReport> {
    const [subscriptions, region] = await Promise.all([
      this.rows(userId),
      this.catalog.regionFor(userId),
    ]);
    const active = subscriptions.filter((row) => row.active);
    const activeIds = new Set(active.map((row) => row.id));
    const [events, tracked] = await Promise.all([
      this.db.$queryRaw<{ minutes: number; watchedAt: Date; offers: unknown }[]>`
        SELECT w."runtimeMinutes" AS "minutes", w."watchedAt",
               m."watchProviders" -> ${region} -> 's' AS "offers"
        FROM "WatchEvent" w JOIN "Media" m ON m."id" = w."mediaId"
        WHERE w."userId" = ${userId}::uuid AND w."backfill" = false
          AND w."datePrecision" <> 'YEAR' AND w."watchedAt" >= now() - interval '365 days'`,
      this.db.$queryRaw<{ posterPath: string | null; offers: unknown }[]>`
        SELECT m."posterPath", m."watchProviders" -> ${region} -> 's' AS "offers"
        FROM "UserMediaEntry" e JOIN "Media" m ON m."id" = e."mediaId"
        WHERE e."userId" = ${userId}::uuid AND e."status" IN ('PLANNING', 'WATCHING', 'ON_HOLD')
        ORDER BY e."updatedAt" DESC`,
    ]);
    const ids = (offers: unknown) =>
      Array.isArray(offers) ? offers.map(Number).filter((id) => Number.isInteger(id)) : [];
    const since = Date.now() - VALUE_DAYS * 86_400_000;
    const usage = new Map<number, { minutes: number; views: number; last: number }>();
    let unassignedMinutes = 0;
    for (const event of events) {
      const own = ids(event.offers).filter((id) => activeIds.has(id));
      const at = event.watchedAt.getTime();
      const recent = at >= since;
      if (!own.length) {
        if (recent) unassignedMinutes += event.minutes;
        continue;
      }
      for (const id of own) {
        const value = usage.get(id) ?? { minutes: 0, views: 0, last: 0 };
        if (recent) {
          value.minutes += event.minutes / own.length;
          value.views++;
        }
        value.last = Math.max(value.last, at);
        usage.set(id, value);
      }
    }
    const waiting = new Map<number, { count: number; posters: (string | null)[] }>();
    for (const title of tracked)
      for (const id of new Set(ids(title.offers))) {
        const value = waiting.get(id) ?? { count: 0, posters: [] };
        value.count++;
        if (value.posters.length < 3 && title.posterPath) value.posters.push(title.posterPath);
        waiting.set(id, value);
      }
    const services = active.map((row): SubscriptionValue => {
      const used = usage.get(row.id);
      const minutes = Math.round(used?.minutes ?? 0);
      const hours = minutes / 60;
      return {
        provider: { id: row.id, name: row.name, logoPath: row.logoPath },
        priceCents: row.priceCents,
        currency: row.currency,
        minutes,
        views: used?.views ?? 0,
        lastUsed: used?.last ? new Date(used.last).toISOString() : null,
        waiting: waiting.get(row.id)?.count ?? 0,
        costPerHourCents:
          row.priceCents !== null && minutes > 0 ? Math.round(row.priceCents / hours) : null,
        verdict: minutes === 0 ? 'unused' : hours >= 10 ? 'great' : hours >= 3 ? 'ok' : 'low',
      };
    });
    // Rotation: services without an own subscription where most tracked titles are waiting.
    const candidates = [...waiting.entries()]
      .filter(([id, value]) => !activeIds.has(id) && value.count >= 2)
      .sort((a, b) => b[1].count - a[1].count || a[0] - b[0]);
    const names = candidates.length
      ? new Map((await this.available(language, region)).items.map((item) => [item.id, item]))
      : new Map<number, StreamingProviderOption>();
    const rotation = candidates
      .filter(([id]) => names.get(id)?.kind === 'subscription')
      .slice(0, 3)
      .map(([id, value]) => {
        const provider = names.get(id)!;
        return {
          provider: { id, name: provider.name, logoPath: provider.logoPath },
          waiting: value.count,
          posters: value.posters,
        };
      });
    return {
      region,
      days: VALUE_DAYS,
      services: services.sort(
        (a, b) => b.minutes - a.minutes || a.provider.name.localeCompare(b.provider.name),
      ),
      unassignedMinutes: Math.round(unassignedMinutes),
      rotation,
    };
  }

  /** Stores the confirmed country; only countries with TMDB availability data are accepted. */
  async confirmRegion(userId: string, body: unknown): Promise<StreamingSettings> {
    const parsed = streamingRegionInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte wähle ein Land.');
    const regions = await this.catalog.watchRegions();
    if (!regions.length)
      throw new ServiceUnavailableException('Die Länderliste ist gerade nicht verfügbar.');
    if (!regions.includes(parsed.data.region)) throw new BadRequestException('Unbekanntes Land.');
    await this.db.user.update({
      where: { id: userId },
      data: { streamingRegion: parsed.data.region },
    });
    return this.settings(userId);
  }

  /** IDs of subscriptions usable today in the user's time zone. */
  async activeIds(userId: string): Promise<Set<number>> {
    return new Set((await this.rows(userId)).filter((row) => row.active).map((row) => row.id));
  }

  /**
   * Own subscriptions that include each title, from cached TMDB provider data.
   * null = no regional provider data for that title (unknown, never a positive claim).
   */
  async matches(
    mediaIds: string[],
    { activeIds, region }: { activeIds: ReadonlySet<number>; region: string },
    language: string,
  ): Promise<Map<string, WatchProvider[] | null>> {
    const result = new Map<string, WatchProvider[] | null>();
    if (!activeIds.size) return result;
    for (let index = 0; index < mediaIds.length; index += LOOKUP_CHUNK) {
      const chunk = mediaIds.slice(index, index + LOOKUP_CHUNK);
      const details = await Promise.all(
        chunk.map((id) => this.catalog.detail(id, language, region).catch(() => null)),
      );
      chunk.forEach((id, position) => {
        const own = ownStreaming(details[position]?.providers, activeIds);
        result.set(
          id,
          own.status === 'available' ? own.providers : own.status === 'none' ? [] : null,
        );
      });
    }
    return result;
  }
}

@ApiTags('Streaming subscriptions')
@ApiCookieAuth()
@Controller('me/streaming')
class StreamingController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(StreamingService) private readonly streaming: StreamingService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}
  @Get() async settings(@Req() req: Request) {
    const { userId } = await this.auth.require(req);
    return this.streaming.settings(userId);
  }
  /** Services of a country: the given `region` (to preview a change) or the account's. */
  @Get('providers') async providers(@Req() req: Request, @Query('region') region: unknown) {
    const { userId } = await this.auth.require(req);
    const chosen =
      typeof region === 'string' && /^[A-Z]{2}$/.test(region)
        ? region
        : await this.catalog.regionFor(userId);
    return this.streaming.available(requestLanguage(req), chosen);
  }
  /** Countries with availability data. */
  @Get('regions') async regions(@Req() req: Request) {
    await this.auth.require(req);
    return { items: await this.catalog.watchRegions() };
  }
  @Put('visibility') async visibility(@Req() req: Request, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.streaming.setVisibility(userId, body);
  }
  /** Friends who can watch a title with their own subscriptions. */
  @Get('friends/:mediaId') async friends(
    @Req() req: Request,
    @Param('mediaId') mediaId: string,
  ): Promise<FriendStreaming> {
    const { userId } = await this.auth.require(req);
    return this.streaming.friends(userId, mediaId);
  }
  @Put('region') async region(@Req() req: Request, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.streaming.confirmRegion(userId, body);
  }
  /** "Is my subscription worth it?" for the own active subscriptions. */
  @Get('value') async value(@Req() req: Request): Promise<StreamingValueReport> {
    const { userId } = await this.auth.require(req);
    return this.streaming.value(userId, requestLanguage(req));
  }
  @Put() async replace(@Req() req: Request, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.streaming.replace(userId, body, requestLanguage(req));
  }
}

@Module({
  imports: [AuthModule, CatalogModule],
  controllers: [StreamingController],
  providers: [StreamingService],
  exports: [StreamingService],
})
export class StreamingModule {}
