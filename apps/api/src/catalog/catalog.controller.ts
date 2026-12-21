import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  Inject,
  BadRequestException,
  HttpCode,
  Post,
} from '@nestjs/common';
import { ApiTags, ApiQuery, ApiParam } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { catalogLists, catalogSources, discoverySorts, tvStatuses } from '@taleshelf/contracts';
import { DB, type PrismaClient } from '../platform.js';
import { requestLanguage } from '../i18n.js';
import { SpoilerService } from '../spoilers/spoilers.module.js';
import { AuthService } from '../auth/auth.service.js';
import { SessionlessWrite } from '../auth/session-write.guard.js';
import { activeSubscriptionIds } from '../streaming/active.js';
import { CatalogService } from './catalog.service.js';
import { CatalogCommunityService } from './catalog-community.service.js';

@ApiTags('Catalog')
@Controller('catalog')
export class CatalogController {
  constructor(
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(CatalogCommunityService) private readonly communityStats: CatalogCommunityService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(SpoilerService) private readonly spoilers: SpoilerService,
  ) {}
  /** Episode shield: unseen episodes of own series without title, text and still. */
  private async shield(req: Request, id: string, reveal?: string) {
    if (reveal === '1') return null;
    return this.spoilers.shielded((await this.auth.session(req))?.userId ?? null, id);
  }
  @Get()
  @ApiQuery({ name: 'type', enum: ['MOVIE', 'TV', 'ALL'], required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'list', required: false, enum: catalogLists })
  @ApiQuery({ name: 'genre', required: false, type: Number })
  @ApiQuery({
    name: 'genres',
    required: false,
    description: 'Comma-separated genre IDs (all required, up to 6).',
  })
  @ApiQuery({
    name: 'excludedGenres',
    required: false,
    description: 'Comma-separated genre IDs to exclude (up to 6).',
  })
  @ApiQuery({ name: 'country', required: false, description: 'ISO 3166-1 alpha-2 origin country.' })
  @ApiQuery({ name: 'lang', required: false, description: 'Original language (ISO 639-1).' })
  @ApiQuery({ name: 'yearFrom', required: false, type: Number })
  @ApiQuery({ name: 'yearTo', required: false, type: Number })
  @ApiQuery({
    name: 'ratingMin',
    required: false,
    type: Number,
    description: 'Minimum rating, 0–100.',
  })
  @ApiQuery({ name: 'votesMin', required: false, type: Number })
  @ApiQuery({
    name: 'runtimeMin',
    required: false,
    type: Number,
    description: 'Minutes per film or episode.',
  })
  @ApiQuery({ name: 'runtimeMax', required: false, type: Number })
  @ApiQuery({
    name: 'providers',
    required: false,
    description: 'Comma-separated watch-provider IDs (any, up to 8), configured region.',
  })
  @ApiQuery({ name: 'tvStatus', required: false, enum: tvStatuses })
  @ApiQuery({ name: 'company', required: false, type: Number })
  @ApiQuery({ name: 'network', required: false, type: Number })
  @ApiQuery({ name: 'year', required: false, type: Number })
  @ApiQuery({
    name: 'sort',
    required: false,
    enum: discoverySorts,
    description: 'watched and favorites need source=taleshelf or source=combined.',
  })
  @ApiQuery({
    name: 'source',
    required: false,
    enum: catalogSources,
    description:
      'tmdb (default), taleshelf (public TaleShelf figures; the former filmary still works) or combined (stored catalog ranked by both). Ignored with q.',
  })
  @ApiQuery({
    name: 'mine',
    required: false,
    enum: ['true'],
    description: 'Only titles included in the signed-in viewer’s active subscriptions.',
  })
  async browse(@Req() req: Request, @Query() query: unknown) {
    return this.catalog.browse(query, requestLanguage(req), await this.viewer(req));
  }
  /** Availability context of the signed-in viewer (country and active subscriptions). */
  private async viewer(req: Request) {
    const session = await this.auth.session(req);
    if (!session) return null;
    const [region, subscriptions] = await Promise.all([
      this.catalog.regionFor(session.userId),
      activeSubscriptionIds(this.db, session.userId),
    ]);
    return { region, subscriptions };
  }
  @Get('genres')
  @ApiQuery({ name: 'type', enum: ['MOVIE', 'TV'], required: false })
  async genres(@Req() req: Request, @Query('type') type: unknown) {
    const parsed = z.enum(['MOVIE', 'TV']).default('MOVIE').safeParse(type);
    if (!parsed.success) throw new BadRequestException('Ungültiger Medientyp.');
    return {
      configured: this.catalog.configured,
      genres: await this.catalog.genres(parsed.data, requestLanguage(req)),
    };
  }
  @Get('providers')
  @ApiQuery({ name: 'type', enum: ['MOVIE', 'TV'], required: false })
  async providers(@Req() req: Request, @Query('type') type: unknown) {
    const parsed = z.enum(['MOVIE', 'TV']).default('MOVIE').safeParse(type);
    if (!parsed.success) throw new BadRequestException('Ungültiger Medientyp.');
    const session = await this.auth.session(req);
    return this.catalog.watchProviders(
      parsed.data,
      requestLanguage(req),
      40,
      await this.catalog.regionFor(session?.userId),
    );
  }
  @Get('resolve/:type/:tmdbId')
  resolve(@Req() req: Request, @Param('type') type: string, @Param('tmdbId') id: string) {
    return this.catalog.resolve(type, id, requestLanguage(req));
  }
  @Get(':id')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiQuery({ name: 'reveal', required: false, description: '1 skips the strict spoiler mode' })
  async detail(@Req() req: Request, @Param('id') id: string, @Query('reveal') reveal?: string) {
    const session = await this.auth.session(req);
    const detail = await this.catalog.detail(
      id,
      requestLanguage(req),
      await this.catalog.regionFor(session?.userId),
    );
    if (reveal === '1' || detail.type !== 'TV') return detail;
    const strict = await this.spoilers.strict(session?.userId ?? null, detail.id);
    if (!strict) return detail;
    // Strict spoiler mode: what later seasons look like, who joins the cast and how the latest
    // episode is called stays hidden until the viewer reveals it for this visit.
    const hidden: NonNullable<typeof detail.spoilerHidden> = [];
    const later = (season: number) => season > 1 && !strict.started.has(season);
    const seasons = detail.seasons.map((season) =>
      later(season.number) && (season.overview || season.posterPath)
        ? { ...season, overview: '', posterPath: null }
        : season,
    );
    if (detail.trailer || detail.videos.length) hidden.push('videos');
    if (detail.cast.length) hidden.push('cast');
    if (seasons.some((season, i) => season !== detail.seasons[i])) hidden.push('seasons');
    const unseen = (episode: { season: number; number: number } | null) =>
      !!episode && !strict.seen.has(episode.season + ':' + episode.number);
    if (unseen(detail.lastEpisode) || detail.nextEpisode?.title) hidden.push('lastEpisode');
    if (!hidden.length) return detail;
    return {
      ...detail,
      trailer: null,
      videos: [],
      cast: [],
      seasons,
      lastEpisode:
        detail.lastEpisode && unseen(detail.lastEpisode)
          ? { ...detail.lastEpisode, title: '' }
          : detail.lastEpisode,
      nextEpisode: detail.nextEpisode ? { ...detail.nextEpisode, title: '' } : null,
      spoilerHidden: hidden,
    };
  }
  @Get(':id/episode-ratings')
  @ApiParam({ name: 'id', format: 'uuid' })
  async episodeRatings(@Req() req: Request, @Param('id') id: string) {
    const ratings = await this.catalog.episodeRatings(id, requestLanguage(req));
    const hidden = await this.shield(req, id);
    if (!hidden?.size) return ratings;
    return {
      ...ratings,
      seasons: ratings.seasons.map((season) => ({
        ...season,
        episodes: season.episodes.map((episode) =>
          hidden.has(episode.id) ? { ...episode, title: '', shielded: true } : episode,
        ),
      })),
    };
  }
  @SessionlessWrite()
  @Post(':id/view')
  @HttpCode(204)
  @ApiParam({ name: 'id', format: 'uuid' })
  view(@Req() req: Request, @Param('id') id: string) {
    return this.communityStats.recordView(id, req);
  }
  @Get(':id/relations')
  @ApiParam({ name: 'id', format: 'uuid' })
  relations(@Req() req: Request, @Param('id') id: string) {
    return this.catalog.relations(id, requestLanguage(req));
  }
  @Get(':id/community')
  @ApiParam({ name: 'id', format: 'uuid' })
  community(@Param('id') id: string) {
    return this.communityStats.community(id);
  }
  @Get(':id/seasons/:number')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiParam({ name: 'number', type: Number })
  @ApiQuery({ name: 'reveal', required: false, description: '1 shows shielded episodes' })
  async season(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('number') number: string,
    @Query('reveal') reveal?: string,
  ) {
    const loaded = await this.catalog.season(id, number, requestLanguage(req));
    const strict =
      reveal === '1' || loaded.number <= 1
        ? null
        : await this.spoilers.strict((await this.auth.session(req))?.userId ?? null, id);
    // Strict spoiler mode: a season not started yet keeps its name but not text and poster.
    const season =
      strict && !strict.started.has(loaded.number)
        ? { ...loaded, overview: '', posterPath: null }
        : loaded;
    const hidden = await this.shield(req, id, reveal);
    if (!hidden?.size) return season;
    return {
      ...season,
      episodes: season.episodes.map((episode) =>
        hidden.has(episode.id)
          ? { ...episode, title: '', overview: '', stillPath: null, shielded: true }
          : episode,
      ),
    };
  }
}
