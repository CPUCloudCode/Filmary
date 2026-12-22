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
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  criteriaSetFor,
  personCriteriaSets,
  personRatingInput,
  type PersonInsights,
  type PersonRatingMine,
  type PersonRatingStats,
  type PersonReview,
  type PersonTitleInsight,
  type TrackingStatus,
  type Visibility,
} from '@taleshelf/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { requestLanguage } from '../i18n.js';
import { DB, type PrismaClient } from '../platform.js';
import { SupportService } from '../support/support.service.js';
import { refSelect, restrictVisibility, toRef, visibleTo } from '../users/access.js';
import { activeSanction, assertCanPublish } from '../users/sanctions.js';
import { aggregate, criteriaOf } from './aggregate.js';

/** Aggregates are only shown from this many ratings on (k-anonymity, like title scores). */
const THRESHOLD = 5;
const REVIEWS_SHOWN = 50;

function personIdOf(value: string) {
  if (!/^[0-9]{1,9}$/.test(value) || Number(value) < 1)
    throw new BadRequestException('Ungültige Personen-ID.');
  return Number(value);
}
type Row = {
  id: string;
  userId: string;
  rating: number;
  criteria: unknown;
  body: string;
  visibility: Visibility;
  hiddenAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

@Injectable()
export class PersonRatingsService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  /** Reviews (non-empty, not hidden, author not suspended) the viewer may read. */
  async readable(viewerId: string | null, where: { personId?: number; id?: string }) {
    const rows = await this.db.personRating.findMany({
      where: {
        ...where,
        body: { not: '' },
        hiddenAt: null,
        user: { sanctions: { none: activeSanction('SUSPEND') } },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: REVIEWS_SHOWN * 2,
      include: { user: { select: refSelect } },
    });
    const allowed = new Set(
      (
        await visibleTo(
          this.db,
          viewerId,
          rows.map((row) => ({
            id: row.userId,
            reviewId: row.id,
            visibility: restrictVisibility(row.visibility, row.user.visibility),
          })),
        )
      ).map((row) => row.reviewId),
    );
    return rows.filter((row) => allowed.has(row.id));
  }

  async stats(id: string, viewerId: string | null, language: string): Promise<PersonRatingStats> {
    const personId = personIdOf(id);
    const person = await this.catalog.person(id, language);
    const set = criteriaSetFor(person.department);
    const [rows, favorites, reviews] = await Promise.all([
      this.db.personRating.findMany({
        where: { personId },
        select: {
          id: true,
          userId: true,
          rating: true,
          criteria: true,
          body: true,
          visibility: true,
          hiddenAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      this.db.favoriteEntity.count({ where: { kind: 'PERSON', externalId: String(personId) } }),
      this.readable(viewerId, { personId }),
    ]);
    const own = rows.find((row) => row.userId === viewerId) as Row | undefined;
    return {
      threshold: THRESHOLD,
      set,
      ...aggregate(rows, set, THRESHOLD),
      favorites: favorites >= THRESHOLD ? favorites : null,
      mine: own ? this.mine(own) : null,
      reviews: reviews
        .filter((row) => row.userId !== viewerId)
        .slice(0, REVIEWS_SHOWN)
        .map((row): PersonReview => ({
          id: row.id,
          author: toRef(row.user),
          rating: row.rating,
          criteria: criteriaOf(row.criteria),
          body: row.body,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
          own: false,
        })),
    };
  }
  private mine(row: Row): PersonRatingMine {
    return {
      rating: row.rating,
      criteria: criteriaOf(row.criteria),
      body: row.body,
      visibility: row.visibility,
      updatedAt: row.updatedAt.toISOString(),
      hidden: !!row.hiddenAt,
    };
  }

  async rate(userId: string, id: string, body: unknown, language: string) {
    const personId = personIdOf(id);
    const parsed = personRatingInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Bewertung.');
    const input = parsed.data;
    // Also confirms that the person exists.
    const person = await this.catalog.person(id, language);
    const allowed = new Set<string>(personCriteriaSets[criteriaSetFor(person.department)]);
    const criteria = Object.fromEntries(
      Object.entries(input.criteria).filter(([key]) => allowed.has(key)),
    );
    if (input.body) await assertCanPublish(this.db, userId);
    const data = { rating: input.rating, criteria, body: input.body, visibility: input.visibility };
    await this.db.personRating.upsert({
      where: { userId_personId: { userId, personId } },
      create: { userId, personId, ...data },
      update: data,
    });
    return this.stats(id, userId, language);
  }
  async remove(userId: string, id: string) {
    const personId = personIdOf(id);
    await this.db.personRating.deleteMany({ where: { userId, personId } });
  }

  /**
   * Taleshelf mean and own status/score for every title of the filmography. The credits come from
   * the cached person detail, so this needs no extra TMDB request.
   */
  async insights(id: string, viewerId: string | null, language: string): Promise<PersonInsights> {
    personIdOf(id);
    const person = await this.catalog.person(id, language);
    const keys = new Map<string, { type: 'MOVIE' | 'TV'; tmdbId: number }>();
    for (const credit of [...person.cast, ...person.crew])
      keys.set(credit.type + ':' + credit.tmdbId, { type: credit.type, tmdbId: credit.tmdbId });
    const of = (type: 'MOVIE' | 'TV') =>
      [...keys.values()].filter((key) => key.type === type).map((key) => String(key.tmdbId));
    const references = keys.size
      ? await this.db.externalReference.findMany({
          where: {
            provider: 'tmdb',
            OR: [
              { type: 'MOVIE', externalId: { in: of('MOVIE') } },
              { type: 'TV', externalId: { in: of('TV') } },
            ],
          },
          select: { mediaId: true, type: true, externalId: true },
        })
      : [];
    const mediaIds = references.map((row) => row.mediaId);
    const [scores, own, viewer] = await Promise.all([
      mediaIds.length
        ? this.db.userMediaEntry.groupBy({
            by: ['mediaId'],
            where: { mediaId: { in: mediaIds }, rating: { not: null } },
            _avg: { rating: true },
            _count: { rating: true },
          })
        : Promise.resolve([]),
      viewerId && mediaIds.length
        ? this.db.userMediaEntry.findMany({
            where: { userId: viewerId, mediaId: { in: mediaIds } },
            select: { mediaId: true, status: true, rating: true },
          })
        : Promise.resolve([]),
      viewerId
        ? this.db.user.findUnique({ where: { id: viewerId }, select: { blindRatings: true } })
        : Promise.resolve(null),
    ]);
    const byKey = new Map(references.map((row) => [row.type + ':' + row.externalId, row.mediaId]));
    const scoreOf = new Map(scores.map((row) => [row.mediaId, row]));
    const ownOf = new Map(own.map((row) => [row.mediaId, row]));
    const titles = [...keys.values()].map((key): PersonTitleInsight => {
      const mediaId = byKey.get(key.type + ':' + key.tmdbId) ?? null;
      const score = mediaId ? scoreOf.get(mediaId) : undefined;
      const mine = mediaId ? ownOf.get(mediaId) : undefined;
      const votes = score?._count.rating ?? 0;
      // Blind rating: community scores stay hidden until the own score is given.
      const hidden = !!viewer?.blindRatings && mine?.rating == null;
      return {
        type: key.type,
        tmdbId: key.tmdbId,
        mediaId,
        taleshelf:
          !hidden && votes >= THRESHOLD && score?._avg.rating != null
            ? Math.round(score._avg.rating)
            : null,
        taleshelfVotes: votes >= THRESHOLD && !hidden ? votes : 0,
        status: (mine?.status as TrackingStatus | null | undefined) ?? null,
        rating: mine?.rating ?? null,
      };
    });
    return { threshold: THRESHOLD, titles };
  }
}

@ApiTags('People & companies')
@ApiCookieAuth()
@Controller('people')
class PersonRatingsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(PersonRatingsService) private readonly ratings: PersonRatingsService,
    @Inject(SupportService) private readonly support: SupportService,
  ) {}
  @Get(':id/ratings') async stats(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.session(req);
    return this.ratings.stats(id, session?.userId ?? null, requestLanguage(req));
  }
  @Put(':id/rating') async rate(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    return this.ratings.rate(session.userId, id, body, requestLanguage(req));
  }
  @Delete(':id/rating') @HttpCode(204) async remove(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    await this.ratings.remove(session.userId, id);
  }
  @Get(':id/insights') async insights(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.session(req);
    return this.ratings.insights(id, session?.userId ?? null, requestLanguage(req));
  }
  @Post('reviews/:id/reports') @HttpCode(201) async report(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const session = await this.auth.require(req);
    return this.support.reportPersonReview(session, id, body, async (viewerId, reviewId) => {
      return (await this.ratings.readable(viewerId, { id: reviewId })).length === 1;
    });
  }
}

@Module({
  imports: [AuthModule, CatalogModule],
  controllers: [PersonRatingsController],
  providers: [PersonRatingsService, SupportService],
})
export class PersonRatingsModule {}
