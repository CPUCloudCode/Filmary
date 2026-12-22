import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Param,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  forYouFeedbackInput,
  forYouMuteInput,
  forYouQuery,
  interestsOf,
  subscriptionActive,
  type ForYouItem,
  type ForYouMode,
  type ForYouPage,
  type ForYouSteering,
  type RatingHistory,
} from '@taleshelf/contracts';
import { mediaCard, mediaInclude } from '@taleshelf/metadata';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import { DB, type PrismaClient } from '../platform.js';
import { localDay, userTimezone } from '../tracking/progress.js';
import {
  buildProfile,
  isColdStart,
  rank,
  themesOf,
  type Candidate,
  type LibrarySignal,
} from './scoring.js';

const LIMIT = 24;
const POOL = 250;
const MUTES_MAX = 200;
const uuid = z.uuid();

type People = { directors?: { id?: unknown; name?: unknown }[] } | null;
function directorsOf(people: unknown) {
  const list = (people as People)?.directors ?? [];
  return list.flatMap((person) =>
    typeof person.id === 'number' && typeof person.name === 'string'
      ? [{ id: person.id, name: person.name }]
      : [],
  );
}
/** Subscription/free provider ids of a title in one country from the stored snapshot. */
function subscriptionIds(snapshot: unknown, region: string): number[] {
  const entry = (snapshot as Record<string, { s?: unknown }> | null)?.[region];
  return Array.isArray(entry?.s)
    ? entry.s.filter((id): id is number => typeof id === 'number')
    : [];
}

@Injectable()
export class ForYouService {
  private readonly logger = new Logger('ForYou');
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  private async today(userId: string) {
    return localDay(await userTimezone(this.db, userId));
  }

  /** Own active subscriptions (id → name) and the account's availability country. */
  private async subscriptions(userId: string, today: string) {
    const [rows, region] = await Promise.all([
      this.db.streamingSubscription.findMany({
        where: { userId },
        select: { providerId: true, name: true, endsOn: true },
      }),
      this.catalog.regionFor(userId),
    ]);
    const active = new Map(
      rows
        .filter((row) => subscriptionActive(row.endsOn?.toISOString().slice(0, 10) ?? null, today))
        .map((row) => [row.providerId, row.name]),
    );
    return { active, region };
  }

  async page(
    userId: string,
    language: string,
    type: 'MOVIE' | 'TV' | undefined,
    mode: ForYouMode,
  ): Promise<ForYouPage> {
    const today = await this.today(userId);
    const [entries, feedback, mutes, names, subs, account] = await Promise.all([
      this.db.userMediaEntry.findMany({
        where: { userId },
        select: {
          mediaId: true,
          status: true,
          rating: true,
          favorite: true,
          priority: true,
          media: {
            select: {
              title: true,
              people: true,
              genres: { select: { genreId: true } },
              translations: { where: { language }, select: { title: true } },
            },
          },
        },
      }),
      this.db.forYouFeedback.findMany({
        where: { userId },
        select: { mediaId: true, kind: true, untilDay: true },
      }),
      this.db.forYouMute.findMany({ where: { userId }, select: { kind: true, key: true } }),
      this.catalog.genreLookup(language),
      this.subscriptions(userId, today),
      this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { interests: true } }),
    ]);
    const signals: LibrarySignal[] = entries.map((entry) => ({
      mediaId: entry.mediaId,
      title: entry.media.translations[0]?.title || entry.media.title,
      status: entry.status,
      rating: entry.rating,
      favorite: entry.favorite,
      priority: entry.priority,
      genres: entry.media.genres.map((genre) => genre.genreId),
      directors: directorsOf(entry.media.people),
    }));
    const profile = buildProfile(signals, interestsOf(account.interests).genres);
    const mutedSeeds = new Set(mutes.filter((row) => row.kind === 'SEED').map((row) => row.key));
    const mutedThemes = new Set(
      mutes.filter((row) => row.kind === 'GENRE').flatMap((row) => themesOf(row.key)),
    );
    const excluded = new Set(entries.map((entry) => entry.mediaId));
    for (const row of feedback)
      if (row.kind === 'HIDE' || (row.untilDay && row.untilDay.toISOString().slice(0, 10) > today))
        excluded.add(row.mediaId);

    // Strongest seeds first; their TMDB recommendations are loaded on demand.
    const seedIds = [...profile.seeds]
      .filter(([id]) => !mutedSeeds.has(id))
      .sort((a, b) => b[1].weight - a[1].weight)
      .map(([id]) => id)
      .slice(0, 60);
    await this.catalog.ensureLinks(seedIds.slice(0, 12), language, 4, 2500);
    // Further seeds fill in the background for the next visit.
    void this.catalog
      .ensureLinks(seedIds.slice(0, 24), language, 8, 15000)
      .catch((error: unknown) => this.logger.warn('Links not loaded: ' + String(error)));

    const links = await this.db.mediaLink.findMany({
      where: { sourceId: { in: seedIds } },
      select: { sourceId: true, targetId: true, rank: true },
    });
    const directorIds = [...profile.directors]
      .filter(([, value]) => !mutedSeeds.has(value.seed.id))
      .sort((a, b) => b[1].weight - a[1].weight)
      .map(([id]) => id)
      .slice(0, 12);
    const themes = [...profile.themes].sort((a, b) => b[1] - a[1]);
    const genreIds = (wanted: (value: number) => boolean) => {
      const keep = new Set(themes.filter(([, value]) => wanted(value)).map(([theme]) => theme));
      return [...names.keys()].filter((id) => themesOf(id).some((theme) => keep.has(theme)));
    };
    const strongThemes = new Set(
      themes
        .filter(([, value]) => value >= 0.25)
        .slice(0, 4)
        .map(([theme]) => theme),
    );
    const usualGenres = [...names.keys()].filter((id) =>
      themesOf(id).some((theme) => strongThemes.has(theme)),
    );
    const rareGenres = genreIds((value) => value <= 0.15 && value > -0.3);
    const unseenGenres = [...names.keys()].filter((id) =>
      themesOf(id).every((theme) => !profile.themes.has(theme)),
    );
    const released = { releaseDate: { lte: new Date(today + 'T00:00:00Z') } };
    const typeFilter = type ? { type } : {};
    const pool = new Set(links.map((link) => link.targetId));
    const [byDirector, byGenre] = await Promise.all([
      directorIds.length
        ? this.db.$queryRaw<{ id: string }[]>`
            SELECT m.id FROM "Media" m
            WHERE EXISTS (
              SELECT 1 FROM jsonb_array_elements(coalesce(m.people -> 'directors', '[]'::jsonb)) d
              WHERE jsonb_typeof(d -> 'id') = 'number' AND (d ->> 'id')::int = ANY(${directorIds})
            )
            LIMIT ${POOL}`
        : [],
      this.db.media.findMany({
        where: {
          ...typeFilter,
          ...released,
          ...(mode === 'explore'
            ? {
                communityRating: { gte: 75 },
                voteCount: { gte: 1000 },
                genres: { some: { genreId: { in: [...rareGenres, ...unseenGenres] } } },
              }
            : usualGenres.length
              ? {
                  communityRating: { gte: 70 },
                  voteCount: { gte: 300 },
                  genres: { some: { genreId: { in: usualGenres } } },
                }
              : { communityRating: { gte: 75 }, voteCount: { gte: 2000 } }),
        },
        orderBy: [{ popularity: { sort: 'desc', nulls: 'last' } }],
        take: POOL,
        select: { id: true },
      }),
    ]);
    for (const row of [...byDirector, ...byGenre]) pool.add(row.id);
    for (const id of excluded) pool.delete(id);
    const rows = await this.db.media.findMany({
      where: { id: { in: [...pool] }, ...typeFilter, ...released },
      include: mediaInclude(language),
    });
    const usable = rows.filter(
      (row) => !row.genres.some((genre) => themesOf(genre.genreId).some((t) => mutedThemes.has(t))),
    );
    const candidates: Candidate[] = usable.map((row) => ({
      id: row.id,
      genres: row.genres.map((genre) => genre.genreId),
      directors: directorsOf(row.people),
      score: row.communityRating,
      votes: row.voteCount,
      providers: [
        ...new Set(
          subscriptionIds(row.watchProviders, subs.region).flatMap((id) => {
            const name = subs.active.get(id);
            return name ? [name] : [];
          }),
        ),
      ],
    }));
    const ranked = rank(profile, candidates, links, {
      mode,
      mutedSeeds,
      limit: LIMIT,
      genreName: (id) => names.get(id) ?? id,
    });
    const byId = new Map(usable.map((row) => [row.id, row]));
    const items: ForYouItem[] = ranked.map((item) => {
      const row = byId.get(item.id)!;
      return {
        media: mediaCard(row, names),
        reasons: item.reasons,
        seeds: item.seeds,
        genres: row.genres.map((genre) => ({
          id: genre.genreId,
          name: names.get(genre.genreId) ?? genre.genre.name,
        })),
      };
    });
    return {
      items,
      mode,
      basis: {
        liked: profile.liked,
        rated: profile.rated,
        planned: profile.planned,
        genres: profile.genres,
      },
      coldStart: isColdStart(profile),
    };
  }

  async feedback(userId: string, mediaId: string, kind: 'HIDE' | 'SNOOZE') {
    if (!(await this.db.media.count({ where: { id: mediaId } })))
      throw new NotFoundException('Titel nicht gefunden.');
    // "Not today" lasts until the next day in the account's time zone.
    const today = await this.today(userId);
    const tomorrow = new Date(Date.parse(today + 'T00:00:00Z') + 86_400_000);
    const untilDay = kind === 'SNOOZE' ? tomorrow : null;
    await this.db.forYouFeedback.upsert({
      where: { userId_mediaId: { userId, mediaId } },
      create: { userId, mediaId, kind, untilDay },
      update: { kind, untilDay, createdAt: new Date() },
    });
  }
  async unfeedback(userId: string, mediaId: string) {
    await this.db.forYouFeedback.deleteMany({ where: { userId, mediaId } });
  }
  async mute(userId: string, kind: 'SEED' | 'GENRE', key: string) {
    const exists =
      kind === 'SEED'
        ? await this.db.media.count({ where: { id: key } })
        : await this.db.genre.count({ where: { id: key } });
    if (!exists) throw new NotFoundException('Nicht gefunden.');
    if ((await this.db.forYouMute.count({ where: { userId } })) >= MUTES_MAX)
      throw new BadRequestException('Du hast schon sehr viel ausgeblendet.');
    await this.db.forYouMute.upsert({
      where: { userId_kind_key: { userId, kind, key } },
      create: { userId, kind, key },
      update: {},
    });
  }
  async unmute(userId: string, kind: 'SEED' | 'GENRE', key: string) {
    await this.db.forYouMute.deleteMany({ where: { userId, kind, key } });
  }
  async steering(userId: string, language: string): Promise<ForYouSteering> {
    const today = await this.today(userId);
    const [feedback, mutes, names] = await Promise.all([
      this.db.forYouFeedback.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: { media: { include: mediaInclude(language) } },
      }),
      this.db.forYouMute.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
      this.catalog.genreLookup(language),
    ]);
    const seedIds = mutes.filter((row) => row.kind === 'SEED').map((row) => row.key);
    const seeds = await this.db.media.findMany({
      where: { id: { in: seedIds } },
      select: {
        id: true,
        title: true,
        translations: { where: { language }, select: { title: true } },
      },
    });
    const seedTitles = new Map(
      seeds.map((row) => [row.id, row.translations[0]?.title || row.title]),
    );
    return {
      hidden: feedback
        .filter(
          (row) =>
            row.kind === 'HIDE' ||
            (row.untilDay && row.untilDay.toISOString().slice(0, 10) > today),
        )
        .map((row) => ({
          media: mediaCard(row.media, names),
          kind: row.kind === 'SNOOZE' ? ('SNOOZE' as const) : ('HIDE' as const),
          untilDay: row.untilDay?.toISOString().slice(0, 10) ?? null,
        })),
      mutes: mutes.map((row) => ({
        kind: row.kind === 'GENRE' ? ('GENRE' as const) : ('SEED' as const),
        key: row.key,
        label: (row.kind === 'GENRE' ? names.get(row.key) : seedTitles.get(row.key)) ?? row.key,
      })),
    };
  }

  /** Own rating history of one title, newest first. */
  async history(userId: string, mediaId: string): Promise<RatingHistory> {
    const rows = await this.db.ratingChange.findMany({
      where: { userId, mediaId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
      select: { rating: true, previous: true, kind: true, createdAt: true },
    });
    return {
      items: rows.map((row) => ({
        rating: row.rating,
        previous: row.previous,
        kind: row.kind as RatingHistory['items'][number]['kind'],
        at: row.createdAt.toISOString(),
      })),
    };
  }
}

@ApiTags('For you')
@ApiCookieAuth()
@Controller('me/for-you')
class ForYouController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ForYouService) private readonly forYou: ForYouService,
  ) {}

  /** Explainable suggestions from the own library; `mode=explore` looks beyond usual genres. */
  @Get()
  @ApiQuery({ name: 'type', required: false, enum: ['MOVIE', 'TV'] })
  @ApiQuery({ name: 'mode', required: false, enum: ['match', 'explore'] })
  async page(@Req() req: Request, @Query() query: unknown): Promise<ForYouPage> {
    const { userId } = await this.auth.require(req);
    const parsed = forYouQuery.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültige Abfrage.');
    return this.forYou.page(userId, requestLanguage(req), parsed.data.type, parsed.data.mode);
  }

  /** Hidden titles and muted reasons, to undo them. */
  @Get('steering')
  async steering(@Req() req: Request): Promise<ForYouSteering> {
    const { userId } = await this.auth.require(req);
    return this.forYou.steering(userId, requestLanguage(req));
  }

  /** HIDE: never again; SNOOZE: not today. */
  @Put('feedback/:mediaId')
  @HttpCode(204)
  @ApiBody({ schema: { type: 'object', properties: { kind: { enum: ['HIDE', 'SNOOZE'] } } } })
  async feedback(@Req() req: Request, @Param('mediaId') mediaId: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    const parsed = forYouFeedbackInput.safeParse(body);
    if (!parsed.success || !uuid.safeParse(mediaId).success)
      throw new BadRequestException('Ungültige Rückmeldung.');
    await this.forYou.feedback(userId, mediaId, parsed.data.kind);
  }
  @Delete('feedback/:mediaId')
  @HttpCode(204)
  async unfeedback(@Req() req: Request, @Param('mediaId') mediaId: string) {
    const { userId } = await this.auth.require(req);
    if (!uuid.safeParse(mediaId).success) throw new BadRequestException('Ungültiger Titel.');
    await this.forYou.unfeedback(userId, mediaId);
  }

  /** No more suggestions because of a title (SEED) or in a genre (GENRE). */
  @Put('mutes')
  @HttpCode(204)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['kind', 'key'],
      properties: { kind: { enum: ['SEED', 'GENRE'] }, key: { type: 'string' } },
    },
  })
  async mute(@Req() req: Request, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    const parsed = forYouMuteInput.safeParse(body);
    if (
      !parsed.success ||
      (parsed.data.kind === 'SEED') !== uuid.safeParse(parsed.data.key).success
    )
      throw new BadRequestException('Ungültige Angabe.');
    await this.forYou.mute(userId, parsed.data.kind, parsed.data.key);
  }
  @Delete('mutes')
  @HttpCode(204)
  async unmute(@Req() req: Request, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    const parsed = forYouMuteInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Angabe.');
    await this.forYou.unmute(userId, parsed.data.kind, parsed.data.key);
  }
}

@ApiTags('Library')
@ApiCookieAuth()
@Controller('library')
class RatingHistoryController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ForYouService) private readonly forYou: ForYouService,
  ) {}
  /** Own rating history of a title (private). */
  @Get(':mediaId/ratings')
  async history(@Req() req: Request, @Param('mediaId') mediaId: string): Promise<RatingHistory> {
    const { userId } = await this.auth.require(req);
    if (!uuid.safeParse(mediaId).success) throw new BadRequestException('Ungültiger Titel.');
    return this.forYou.history(userId, mediaId);
  }
}

@Module({
  imports: [AuthModule, CatalogModule],
  controllers: [ForYouController, RatingHistoryController],
  providers: [ForYouService],
})
export class ForYouModule {}
