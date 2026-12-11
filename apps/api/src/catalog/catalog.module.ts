import {
  Module,
  Controller,
  Get,
  Param,
  Query,
  Req,
  Inject,
  Injectable,
  BadRequestException,
  ForbiddenException,
  HttpCode,
  NotFoundException,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { dayKey, popularityVisible } from '@filmary/utils';
import { ApiTags, ApiQuery, ApiParam } from '@nestjs/swagger';
import type { Request } from 'express';
import { Redis } from 'ioredis';
import { z } from 'zod';
import {
  TmdbProvider,
  tmdbGate,
  persistTitle,
  persistSeason,
  persistEpisodeTranslations,
  mediaCard,
  mediaInclude,
  type ProviderFullTitle,
  type ProviderTitle,
  type ProviderPersonCredit,
} from '@filmary/metadata';
import {
  catalogLists,
  catalogQueryInput,
  catalogSorts,
  catalogSources,
  discoverySorts,
  tvStatuses,
  type CatalogQuery,
  type CommunityStats,
  type MediaRelations,
  type PersonSearchPage,
  type CompanyDetail,
  type Credit,
  type Discovery,
  type EntityRef,
  type EpisodeRatings,
  type EpisodeRef,
  type ExternalCredit,
  type Genre,
  type MediaCard,
  type MediaDetail,
  type PersonDetail,
  type PersonPreview,
  type SeasonDetail,
  type Video,
  type WatchProvider,
  type WatchProviders,
  parseRef,
  refRange,
  slugify,
} from '@filmary/contracts';
import {
  ENV,
  CACHE,
  METADATA_CACHE,
  DB,
  type Environment,
  type PrismaClient,
} from '../platform.js';
import { requestLanguage } from '../i18n.js';
import { AuthModule } from '../auth/auth.module.js';
import { SpoilersModule, SpoilerService } from '../spoilers/spoilers.module.js';
import { AuthService } from '../auth/auth.service.js';
import { activeSubscriptionIds } from '../streaming/active.js';
import { matchesSearchFilters, needsSearchDetail, matchesSearchDetail } from './filters.js';
import { LOCAL_PAGE_SIZE, ignoredLocalFilters, localDiscoveryQuery } from './local-discovery.js';
import { SwrCache } from './swr-cache.js';
const tmdbId = z.string().regex(/^[1-9][0-9]{0,11}$/);
const COMMUNITY_THRESHOLD = 5;
const movieOnlyLists = new Set(['upcoming', 'now_playing']);
const tvOnlyLists = new Set(['on_the_air', 'airing_today']);
type Extras = Omit<
  MediaDetail,
  | keyof MediaCard
  | 'tmdbId'
  | 'originalTitle'
  | 'originalLanguage'
  | 'tagline'
  | 'popularity'
  | 'metadataUpdatedAt'
  | 'extrasAvailable'
  | 'seasons'
>;
const emptyExtras: Extras = {
  imdbId: null,
  homepage: null,
  certification: null,
  budget: null,
  revenue: null,
  lastAirDate: null,
  companies: [],
  networks: [],
  countries: [],
  creators: [],
  directors: [],
  writers: [],
  cast: [],
  crew: [],
  trailer: null,
  videos: [],
  providers: null,
  recommendations: [],
  lastEpisode: null,
  nextEpisode: null,
  keywords: [],
  alternativeTitles: [],
  spokenLanguages: [],
  collection: null,
  seriesType: null,
  links: { wikidata: null, facebook: null, instagram: null, twitter: null },
};
const crewPriority = [
  'Director',
  'Screenplay',
  'Writer',
  'Novel',
  'Story',
  'Original Music Composer',
  'Director of Photography',
  'Editor',
  'Producer',
  'Executive Producer',
  'Casting',
];
const videoPriority = ['Trailer', 'Teaser', 'Clip', 'Featurette', 'Behind the Scenes'];
/** Award shows, talk shows and news appearances ("Self") are not part of a filmography's work. */
function isAppearance(item: ProviderPersonCredit) {
  return (
    /^(self|himself|herself|themselves)(\s|\W|$)/i.test(item.character ?? '') ||
    (item.genre_ids ?? []).some((genre) => [10763, 10764, 10767].includes(genre))
  );
}
function uniqueRefs(values: EntityRef[]) {
  const seen = new Set<number>();
  return values.filter((value) => (seen.has(value.id) ? false : (seen.add(value.id), true)));
}
@Injectable()
export class CatalogService {
  private readonly providers = new Map<string, TmdbProvider>();
  private readonly cache: SwrCache;
  constructor(
    @Inject(ENV) private readonly env: Environment,
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(METADATA_CACHE) metadata: Redis = redis,
  ) {
    this.cache = new SwrCache(metadata);
  }
  get configured() {
    return !!this.env.TMDB_ACCESS_TOKEN;
  }
  /** Server-wide region for availability data. */
  get region() {
    return this.env.TMDB_REGION;
  }
  get canonicalLanguage() {
    return this.env.TMDB_LANGUAGE;
  }
  provider(language: string) {
    let provider = this.providers.get(language);
    if (!provider) {
      provider = new TmdbProvider(
        this.env.TMDB_ACCESS_TOKEN,
        language,
        this.env.TMDB_REGION,
        // People are waiting on these: give up after 6 s and fall back to the cache.
        tmdbGate(this.redis, {
          perSecond: this.env.TMDB_REQUESTS_PER_SECOND,
          concurrent: this.env.TMDB_MAX_CONCURRENT,
          maxWait: 6000,
        }),
      );
      this.providers.set(language, provider);
    }
    return provider;
  }
  /** Stale-while-revalidate: see SwrCache. */
  private cached<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T> {
    return this.cache.get(key, seconds, load);
  }
  async searchPeople(query: unknown, language: string): Promise<PersonSearchPage> {
    const parsed = z
      .object({
        q: z.string().trim().min(1).max(120),
        page: z.coerce.number().int().min(1).max(500).default(1),
      })
      .safeParse(query);
    if (!parsed.success) throw new BadRequestException('Bitte gib einen Suchbegriff ein.');
    const { q, page } = parsed.data;
    if (!this.configured)
      return { configured: false, items: [], page, totalPages: 0, totalResults: null };
    try {
      return await this.cached(
        'tmdb:people-search:v1:' + JSON.stringify([language, q, page]),
        900,
        async () => {
          const result = await this.provider(language).searchPeople(page, q);
          return {
            configured: true,
            items: result.results.map((item) => ({
              id: item.id,
              name: item.name,
              profilePath: item.profile_path,
              department: item.known_for_department ?? null,
              knownFor: (item.known_for ?? [])
                .map((title) => title.title ?? title.name ?? '')
                .filter(Boolean)
                .slice(0, 3),
            })),
            page: result.page,
            totalPages: result.totalPages,
            totalResults: result.totalResults,
          };
        },
      );
    } catch {
      throw new ServiceUnavailableException(
        'Die Filmmetadaten sind gerade nicht verfügbar. Bitte später erneut versuchen.',
      );
    }
  }
  /** Regional streaming services in TMDB's display order; `limit` keeps filter menus short. */
  async watchProviders(
    type: 'MOVIE' | 'TV',
    language: string,
    limit = 40,
    region = this.env.TMDB_REGION,
  ) {
    if (!this.configured) return { configured: false, region, items: [] };
    try {
      const items = await this.cached(
        'tmdb:watch-providers:v1:' + JSON.stringify([type, language, region]),
        86400,
        () => this.provider(language).watchProviders(type, region),
      );
      return { configured: true, region, items: items.slice(0, limit) };
    } catch {
      return { configured: true, region, items: [] };
    }
  }
  /** Countries for which TMDB/JustWatch has availability data. */
  async watchRegions(): Promise<string[]> {
    if (!this.configured) return [];
    try {
      return await this.cached('tmdb:watch-regions:v1', 7 * 86400, () =>
        this.provider(this.canonicalLanguage).watchRegions(),
      );
    } catch {
      return [];
    }
  }
  /**
   * Country for availability data: the account's choice, otherwise the server default.
   * There is no automatic location detection (no IP lookup; time zones are not countries).
   */
  async regionFor(userId: string | null | undefined): Promise<string> {
    if (!userId) return this.env.TMDB_REGION;
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { streamingRegion: true },
    });
    return user?.streamingRegion ?? this.env.TMDB_REGION;
  }
  async genres(type: 'MOVIE' | 'TV', language: string): Promise<Genre[]> {
    if (!this.configured) return [];
    try {
      return await this.cached('tmdb:genres:' + type + ':' + language, 86400, () =>
        this.provider(language).genres(type),
      );
    } catch {
      throw new ServiceUnavailableException('Die Genres sind gerade nicht verfügbar.');
    }
  }
  private async genreMap(type: 'MOVIE' | 'TV', language: string) {
    try {
      return new Map((await this.genres(type, language)).map((genre) => [genre.id, genre.name]));
    } catch {
      return new Map<number, string>();
    }
  }
  /** Replaces the stored TMDB recommendations of a title (used by "Für dich"). */
  private async storeLinks(sourceId: string, targets: string[]) {
    const unique = [...new Set(targets)].filter((targetId) => targetId !== sourceId);
    await this.db.$transaction([
      this.db.mediaLink.deleteMany({ where: { sourceId } }),
      this.db.mediaLink.createMany({
        data: unique.map((targetId, rank) => ({ sourceId, targetId, rank })),
        skipDuplicates: true,
      }),
      this.db.media.update({ where: { id: sourceId }, data: { linksAt: new Date() } }),
    ]);
  }
  /**
   * Makes sure titles have stored recommendation links, loading at most `max` missing ones
   * (each a normal detail import through the shared TMDB gate) within `budgetMs`.
   */
  async ensureLinks(ids: string[], language: string, max = 6, budgetMs = 4000) {
    if (!this.configured || !ids.length) return;
    const missing = await this.db.media.findMany({
      where: { id: { in: ids }, linksAt: null, references: { some: { provider: 'tmdb' } } },
      select: { id: true },
    });
    const order = new Map(ids.map((id, index) => [id, index]));
    const queue = missing
      .map((row) => row.id)
      .sort((a, b) => order.get(a)! - order.get(b)!)
      .slice(0, max);
    const deadline = Date.now() + budgetMs;
    for (const id of queue) {
      if (Date.now() > deadline) break;
      await this.detail(id, language).catch(() => null);
    }
  }
  /** Localized genre names keyed by stored genre id (tmdb:TYPE:id). */
  async genreLookup(language: string) {
    const lookup = new Map<string, string>();
    for (const type of ['MOVIE', 'TV'] as const)
      for (const [id, name] of await this.genreMap(type, language))
        lookup.set('tmdb:' + type + ':' + id, name);
    return lookup;
  }
  async persistMany(
    items: ProviderTitle[],
    fallbackType: 'MOVIE' | 'TV',
    language: string,
    limit = 20,
  ) {
    const maps = {
      MOVIE: await this.genreMap('MOVIE', language),
      TV: await this.genreMap('TV', language),
    };
    const names = await this.genreLookup(language);
    const cards: MediaCard[] = [];
    for (const item of items.slice(0, limit)) {
      const type =
        item.media_type === 'tv' ? 'TV' : item.media_type === 'movie' ? 'MOVIE' : fallbackType;
      cards.push(
        mediaCard(
          await persistTitle(this.db, type, item, language, this.env.TMDB_REGION, {
            genreNames: maps[type],
            canonical: language === this.canonicalLanguage,
          }),
          names,
        ),
      );
    }
    return cards;
  }
  /**
   * `viewer`: the signed-in person's availability country and active subscriptions. Provider
   * filters use that country; `mine` narrows to titles included in those subscriptions.
   */
  async browse(
    query: unknown,
    language: string,
    viewer: { region: string; subscriptions: number[] } | null = null,
  ): Promise<Discovery> {
    const parsed = catalogQueryInput.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Ungültiger Suchfilter.');
    const raw = parsed.data;
    const region = viewer?.region ?? this.env.TMDB_REGION;
    const mine = raw.mine === 'true';
    if (mine && !viewer?.subscriptions.length)
      return {
        configured: this.configured,
        items: [],
        page: raw.page,
        totalPages: 0,
        totalResults: 0,
        region,
        noSubscriptions: true,
      };
    // "Mine" combined with chosen services means: chosen services that are also subscribed.
    const providers = mine
      ? raw.providers?.length
        ? raw.providers.filter((id) => viewer!.subscriptions.includes(id))
        : viewer!.subscriptions
      : raw.providers;
    if (mine && !providers?.length)
      return { configured: this.configured, items: [], page: raw.page, totalPages: 0, region };
    const input = { ...raw, providers };
    const { type, page, q, list, genre, year, company, network } = input;
    // A search is always ranked by TMDB relevance; Filmary sources rank browsing only.
    if (!q && input.source && input.source !== 'tmdb' && type !== 'ALL')
      // Stored snapshots evaluate "mine" locally, so the services are not an ignored filter here.
      return this.browseLocal(
        mine ? { ...input, providers: undefined } : input,
        language,
        mine ? { region, ids: providers! } : null,
      );
    const sort =
      input.sort && (catalogSorts as readonly string[]).includes(input.sort)
        ? (input.sort as (typeof catalogSorts)[number])
        : undefined;
    const advanced =
      !!input.genres?.length ||
      !!input.excludedGenres?.length ||
      !!input.country ||
      !!input.yearFrom ||
      !!input.yearTo ||
      !!input.ratingMin ||
      !!input.votesMin ||
      input.runtimeMin !== undefined ||
      input.runtimeMax !== undefined ||
      !!input.lang ||
      !!input.providers?.length ||
      !!input.tvStatus;
    if (type === 'ALL' && !q)
      throw new BadRequestException('Die Gesamtsuche benötigt einen Begriff.');
    if (list && type === 'TV' && movieOnlyLists.has(list))
      throw new BadRequestException('Diese Liste gibt es nur für Filme.');
    if (list && type === 'MOVIE' && tvOnlyLists.has(list))
      throw new BadRequestException('Diese Liste gibt es nur für Serien.');
    if (!this.configured) return { configured: false, items: [], page, totalPages: 0 };
    const key = 'tmdb:browse:v6:' + JSON.stringify([language, region, input]);
    const provider = this.provider(language);
    try {
      return await this.cached(key, 900, async () => {
        const result = q
          ? type === 'ALL'
            ? await provider.searchAll(page, q)
            : await provider.discover(type, page, q)
          : genre || year || sort || company || network || advanced
            ? await provider.discoverFiltered(type as 'MOVIE' | 'TV', page, {
                genre,
                year,
                sort,
                company,
                network,
                genres: input.genres,
                excludedGenres: input.excludedGenres,
                country: input.country,
                yearFrom: input.yearFrom,
                yearTo: input.yearTo,
                ratingMin: input.ratingMin,
                votesMin: input.votesMin,
                runtimeMin: input.runtimeMin,
                runtimeMax: input.runtimeMax,
                language: input.lang,
                providers: input.providers,
                region,
                subscriptionOnly: mine,
                tvStatus: input.tvStatus,
              })
            : await provider.list(type as 'MOVIE' | 'TV', list ?? 'trending', page);
        let results = q
          ? result.results.filter((item) => matchesSearchFilters(item, input))
          : result.results;
        if (q && needsSearchDetail(input)) {
          const checked: ProviderTitle[] = [];
          for (let offset = 0; offset < results.length; offset += 4) {
            const batch = await Promise.all(
              results.slice(offset, offset + 4).map(async (item) => {
                const kind = item.media_type === 'tv' || type === 'TV' ? 'TV' : 'MOVIE';
                // The detail response holds every country; one cache entry serves all of them.
                const details = await this.cached(
                  'tmdb:search-detail:v2:' + JSON.stringify([kind, item.id, language]),
                  21600,
                  () => provider.searchDetail(kind, String(item.id)),
                );
                return matchesSearchDetail(details, input, region, mine) ? item : null;
              }),
            );
            checked.push(...batch.filter((item): item is ProviderTitle => item !== null));
          }
          results = checked;
        }
        return {
          configured: true,
          items: await this.persistMany(results, type === 'TV' ? 'TV' : 'MOVIE', language),
          page: result.page,
          totalPages: result.totalPages,
          totalResults: q && (advanced || genre || year) ? null : result.totalResults,
          region,
        };
      });
    } catch {
      throw new ServiceUnavailableException(
        'Die Filmmetadaten sind gerade nicht verfügbar. Bitte später erneut versuchen.',
      );
    }
  }
  /** Filmary or combined source: ranked from the stored catalog and precomputed Filmary figures. */
  private async browseLocal(
    input: CatalogQuery,
    language: string,
    subscription: { region: string; ids: number[] } | null = null,
  ): Promise<Discovery> {
    const key = 'filmary:browse:v2:' + JSON.stringify([language, input, subscription]);
    return this.cached(key, 300, async () => {
      const rows = await this.db.$queryRaw<{ id: string; total: number }[]>(
        localDiscoveryQuery(input, language, subscription),
      );
      const [media, names] = await Promise.all([
        this.db.media.findMany({
          where: { id: { in: rows.map((row) => row.id) } },
          include: mediaInclude(language),
        }),
        this.genreLookup(language),
      ]);
      const byId = new Map(media.map((item) => [item.id, item]));
      const total = rows[0]?.total ?? null;
      return {
        configured: this.configured,
        items: rows.flatMap((row) => {
          const item = byId.get(row.id);
          return item ? [mediaCard(item, names)] : [];
        }),
        page: input.page,
        totalPages:
          total === null ? input.page - 1 : Math.min(500, Math.ceil(total / LOCAL_PAGE_SIZE)),
        totalResults: total ?? 0,
        ignoredFilters: ignoredLocalFilters(input),
      };
    });
  }
  private buildExtras(
    type: 'MOVIE' | 'TV',
    data: ProviderFullTitle,
    language: string,
    region: string,
  ): Omit<Extras, 'recommendations'> {
    const short = language.slice(0, 2);
    let cast: Credit[] = [];
    let crew: Credit[] = [];
    let directors: EntityRef[] = [];
    let writers: EntityRef[] = [];
    if (type === 'MOVIE' && data.credits) {
      cast = [...data.credits.cast]
        .sort((a, b) => a.order - b.order)
        .slice(0, 18)
        .map((item) => ({
          id: item.id,
          name: item.name,
          role: item.character ?? '',
          profilePath: item.profile_path,
        }));
      const seen = new Set<string>();
      crew = data.credits.crew
        .filter((item) => crewPriority.includes(item.job))
        .sort((a, b) => crewPriority.indexOf(a.job) - crewPriority.indexOf(b.job))
        .filter((item) => {
          const key = item.id + ':' + item.job;
          return seen.has(key) ? false : (seen.add(key), true);
        })
        .slice(0, 12)
        .map((item) => ({
          id: item.id,
          name: item.name,
          role: item.job,
          profilePath: item.profile_path,
        }));
      directors = uniqueRefs(
        data.credits.crew
          .filter((item) => item.job === 'Director')
          .map((item) => ({ id: item.id, name: item.name })),
      );
      writers = uniqueRefs(
        data.credits.crew
          .filter((item) => ['Screenplay', 'Writer', 'Novel', 'Story'].includes(item.job))
          .map((item) => ({ id: item.id, name: item.name })),
      ).slice(0, 4);
    }
    if (type === 'TV' && data.aggregate_credits) {
      cast = [...data.aggregate_credits.cast]
        .sort((a, b) => b.total_episode_count - a.total_episode_count || a.order - b.order)
        .slice(0, 18)
        .map((item) => ({
          id: item.id,
          name: item.name,
          role: item.roles[0]?.character ?? '',
          profilePath: item.profile_path,
          episodes: item.total_episode_count,
        }));
      crew = data.aggregate_credits.crew
        .flatMap((item) =>
          item.jobs
            .filter((job) => crewPriority.includes(job.job))
            .map((job) => ({ item, job: job.job, episodes: job.episode_count })),
        )
        .sort((a, b) => b.episodes - a.episodes)
        .slice(0, 12)
        .map(({ item, job, episodes }) => ({
          id: item.id,
          name: item.name,
          role: job,
          profilePath: item.profile_path,
          episodes,
        }));
    }
    const youtube = (data.videos?.results ?? []).filter(
      (video) =>
        video.site === 'YouTube' &&
        videoPriority.includes(video.type) &&
        /^[A-Za-z0-9_-]{6,20}$/.test(video.key),
    );
    const videos: Video[] = [...youtube]
      .sort((a, b) => {
        const score = (video: (typeof youtube)[number]) =>
          (videoPriority.length - videoPriority.indexOf(video.type)) * 4 +
          (video.official ? 1 : 0) +
          (video.iso_639_1 === short ? 2 : 0);
        return score(b) - score(a);
      })
      .slice(0, 10)
      .map((video) => ({ key: video.key, name: video.name, type: video.type, site: 'YouTube' }));
    const regional = data['watch/providers']?.results[region];
    const mapProviders = (
      items?: {
        provider_id: number;
        provider_name: string;
        logo_path: string | null;
        display_priority: number;
      }[],
    ): WatchProvider[] =>
      [...(items ?? [])]
        .sort((a, b) => a.display_priority - b.display_priority)
        .map((item) => ({
          id: item.provider_id,
          name: item.provider_name,
          logoPath: item.logo_path,
        }));
    const providers: WatchProviders | null = regional
      ? {
          region,
          link: regional.link ?? null,
          flatrate: mapProviders(regional.flatrate),
          free: mapProviders([...(regional.free ?? []), ...(regional.ads ?? [])]),
          rent: mapProviders(regional.rent),
          buy: mapProviders(regional.buy),
        }
      : null;
    const certification =
      type === 'MOVIE'
        ? (data.release_dates?.results
            .find((item) => item.iso_3166_1 === region)
            ?.release_dates.find((item) => item.certification)?.certification ?? null)
        : data.content_ratings?.results.find((item) => item.iso_3166_1 === region)?.rating || null;
    const episodeRef = (value: ProviderFullTitle['next_episode_to_air']): EpisodeRef | null =>
      value
        ? {
            season: value.season_number,
            number: value.episode_number,
            title: value.name,
            airDate: value.air_date ?? null,
          }
        : null;
    const refs = (items?: { id?: number; name: string }[]) =>
      uniqueRefs(
        (items ?? []).flatMap((item) => (item.id ? [{ id: item.id, name: item.name }] : [])),
      );
    return {
      imdbId: data.external_ids?.imdb_id ?? null,
      homepage: data.homepage || null,
      certification,
      budget: data.budget || null,
      revenue: data.revenue || null,
      lastAirDate: data.last_air_date ?? null,
      companies: refs(data.production_companies).slice(0, 6),
      networks: refs(data.networks).slice(0, 6),
      countries: (data.production_countries ?? []).map((item) => item.iso_3166_1).slice(0, 4),
      creators: refs(data.created_by),
      directors,
      writers,
      cast,
      crew,
      trailer: videos.find((video) => video.type === 'Trailer' || video.type === 'Teaser') ?? null,
      videos,
      providers,
      lastEpisode: episodeRef(data.last_episode_to_air),
      nextEpisode: episodeRef(data.next_episode_to_air),
      keywords: refs(data.keywords?.keywords ?? data.keywords?.results).slice(0, 24),
      alternativeTitles: [
        ...new Set(
          (data.alternative_titles?.titles ?? data.alternative_titles?.results ?? [])
            .map((item) => item.title.trim())
            .filter(
              (value) =>
                value &&
                value.toLowerCase() !== (data.title ?? data.name ?? '').toLowerCase() &&
                value.toLowerCase() !==
                  (data.original_title ?? data.original_name ?? '').toLowerCase(),
            ),
        ),
      ].slice(0, 6),
      spokenLanguages: [
        ...new Set((data.spoken_languages ?? []).map((item) => item.iso_639_1)),
      ].slice(0, 6),
      collection: data.belongs_to_collection
        ? { id: data.belongs_to_collection.id, name: data.belongs_to_collection.name }
        : null,
      seriesType: type === 'TV' ? (data.type ?? null) : null,
      links: {
        wikidata: data.external_ids?.wikidata_id || null,
        facebook: data.external_ids?.facebook_id || null,
        instagram: data.external_ids?.instagram_id || null,
        twitter: data.external_ids?.twitter_id || null,
      },
    };
  }
  /** `region` selects availability (and certification) data; one TMDB response serves all. */
  async detail(
    id: string,
    language = this.canonicalLanguage,
    region = this.env.TMDB_REGION,
  ): Promise<MediaDetail> {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige Titel-ID.');
    if (!/^[A-Z]{2}$/.test(region)) region = this.env.TMDB_REGION;
    const include = { ...mediaInclude(language), references: true } as const;
    let media = await this.db.media.findUnique({ where: { id }, include });
    if (!media) throw new NotFoundException('Titel nicht gefunden.');
    const ref = media.references.find((item) => item.provider === 'tmdb');
    let extras: Extras | null = null;
    if (ref && this.configured) {
      // v6: a cache miss also stores the availability snapshot and the recommendation links.
      const key =
        'tmdb:extras:v6:' + JSON.stringify([media.type, ref.externalId, language, region]);
      const type = media.type;
      let refreshed = false;
      extras = await this.cached<Extras>(key, 6 * 3600, async () => {
        const fresh = await this.provider(language).fullDetail(type, ref.externalId);
        await persistTitle(this.db, type, fresh, language, this.env.TMDB_REGION, {
          full: true,
          canonical: language === this.canonicalLanguage,
        });
        const linked = await this.persistMany(
          (fresh.recommendations?.results ?? []).slice(0, 20),
          type,
          language,
        ).catch(() => null);
        if (linked)
          await this.storeLinks(
            id,
            linked.map((card) => card.id),
          );
        const recommendations = (linked ?? []).slice(0, 12);
        refreshed = true;
        return { ...this.buildExtras(type, fresh, language, region), recommendations };
      }).catch(() => null); // Keep the last successfully imported metadata available.
      if (refreshed) media = await this.db.media.findUniqueOrThrow({ where: { id }, include });
    }
    const [seasons, names] = await Promise.all([
      this.db.season.findMany({ where: { mediaId: id }, orderBy: { number: 'asc' } }),
      this.genreLookup(language),
    ]);
    const translation = media.translations[0];
    return {
      ...mediaCard(media, names),
      tmdbId: ref?.externalId ?? null,
      originalTitle: media.originalTitle,
      originalLanguage: media.originalLanguage,
      tagline: translation ? translation.tagline : media.tagline,
      popularity: media.popularity,
      metadataUpdatedAt: media.metadataUpdatedAt.toISOString(),
      extrasAvailable: extras !== null,
      ...(extras ?? { ...emptyExtras, budget: media.budget, revenue: media.revenue }),
      seasons: seasons.map((season) => ({
        id: season.id,
        number: season.number,
        name: season.name,
        overview: season.overview,
        posterPath: season.posterPath,
        airDate: season.airDate?.toISOString().slice(0, 10) ?? null,
        episodeCount: season.episodeCount,
      })),
    };
  }
  /**
   * Makes sure the episodes of a season are imported. Returns false when the season cannot
   * be loaded (missing configuration or provider outage) and nothing was imported before.
   */
  async ensureSeason(mediaId: string, number: number, maxAgeHours = 12): Promise<boolean> {
    const season = await this.db.season.findUnique({
      where: { mediaId_number: { mediaId, number } },
    });
    const fresh =
      season?.episodesImportedAt &&
      Date.now() - season.episodesImportedAt.getTime() < maxAgeHours * 3600000;
    if (fresh) return true;
    const ref = await this.db.externalReference.findFirst({
      where: { mediaId, provider: 'tmdb', type: 'TV' },
    });
    if (!ref || !this.configured) return !!season?.episodesImportedAt;
    try {
      await persistSeason(
        this.db,
        mediaId,
        await this.provider(this.canonicalLanguage).season(ref.externalId, number),
      );
      return true;
    } catch {
      return !!season?.episodesImportedAt;
    }
  }
  async season(id: string, numberParam: string, language: string): Promise<SeasonDetail> {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige Titel-ID.');
    const number = Number(numberParam);
    if (!Number.isInteger(number) || number < 0 || number > 999)
      throw new BadRequestException('Ungültige Staffel.');
    const media = await this.db.media.findUnique({ where: { id }, select: { type: true } });
    if (!media) throw new NotFoundException('Titel nicht gefunden.');
    if (media.type !== 'TV') throw new BadRequestException('Nur Serien haben Staffeln.');
    // Seasons imported before episode ratings existed are refreshed once.
    const unrated = await this.db.episode.count({
      where: { season: { mediaId: id, number }, voteCount: null },
    });
    const available = await this.ensureSeason(id, number, unrated ? 0 : 12);
    const load = () =>
      this.db.season.findUnique({
        where: { mediaId_number: { mediaId: id, number } },
        include: {
          episodes: {
            orderBy: { number: 'asc' },
            include: { translations: { where: { language } } },
          },
        },
      });
    let season = await load();
    if (!season) throw new NotFoundException('Staffel nicht gefunden.');
    if (!available && season.episodes.length === 0)
      throw new ServiceUnavailableException(
        'Die Episoden dieser Staffel sind gerade nicht verfügbar.',
      );
    let overview = season.overview;
    let name = season.name;
    if (language !== this.canonicalLanguage && this.configured && season.episodes.length) {
      const ref = await this.db.externalReference.findFirst({
        where: { mediaId: id, provider: 'tmdb', type: 'TV' },
      });
      const seasonId = season.id;
      if (ref) {
        try {
          const localized = await this.cached(
            'tmdb:season:v1:' + JSON.stringify([ref.externalId, number, language]),
            12 * 3600,
            async () => {
              const data = await this.provider(language).season(ref.externalId, number);
              await persistEpisodeTranslations(this.db, seasonId, language, data);
              return { name: data.name, overview: data.overview };
            },
          );
          overview = localized.overview || overview;
          name = localized.name || name;
          season = (await load()) ?? season;
        } catch {
          /* Canonical texts remain available. */
        }
      }
    }
    return {
      id: season.id,
      number: season.number,
      name,
      overview,
      posterPath: season.posterPath,
      airDate: season.airDate?.toISOString().slice(0, 10) ?? null,
      episodeCount: season.episodeCount,
      episodes: season.episodes.map((episode) => ({
        id: episode.id,
        number: episode.number,
        title: episode.translations[0]?.title || episode.title,
        overview: episode.translations[0]?.overview || episode.overview,
        airDate: episode.airDate?.toISOString().slice(0, 10) ?? null,
        runtimeMinutes: episode.runtimeMinutes,
        communityRating: episode.communityRating,
        voteCount: episode.voteCount,
        stillPath: episode.stillPath,
        shielded: false,
      })),
    };
  }
  /** Season × episode matrix of TMDB episode ratings (IMDb-style overview). */
  async episodeRatings(id: string, language: string): Promise<EpisodeRatings> {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige Titel-ID.');
    const media = await this.db.media.findUnique({ where: { id }, select: { type: true } });
    if (!media) throw new NotFoundException('Titel nicht gefunden.');
    if (media.type !== 'TV') throw new BadRequestException('Nur Serien haben Episoden.');
    let seasons = await this.db.season.findMany({
      where: { mediaId: id, number: { gt: 0 } },
      orderBy: { number: 'asc' },
    });
    if (!seasons.length) {
      await this.detail(id, language).catch(() => null);
      seasons = await this.db.season.findMany({
        where: { mediaId: id, number: { gt: 0 } },
        orderBy: { number: 'asc' },
      });
    }
    let complete = true;
    for (const season of seasons.slice(0, 60)) {
      const unrated = await this.db.episode.count({
        where: { seasonId: season.id, voteCount: null },
      });
      const ok = await this.ensureSeason(id, season.number, unrated ? 0 : 24);
      if (!ok) complete = false;
    }
    const rows = await this.db.season.findMany({
      where: { mediaId: id, number: { gt: 0 } },
      orderBy: { number: 'asc' },
      include: {
        episodes: {
          orderBy: { number: 'asc' },
          include: { translations: { where: { language }, select: { title: true } } },
        },
      },
    });
    return {
      complete: complete && seasons.length <= 60,
      seasons: rows.map((season) => ({
        number: season.number,
        name: season.name,
        episodes: season.episodes.map((episode) => ({
          id: episode.id,
          number: episode.number,
          title: episode.translations[0]?.title || episode.title,
          airDate: episode.airDate?.toISOString().slice(0, 10) ?? null,
          communityRating: episode.communityRating,
          voteCount: episode.voteCount,
          shielded: false,
        })),
      })),
    };
  }
  /**
   * Filmary-wide aggregates for one title (AniList-style mean score and distributions). Only
   * shown from COMMUNITY_THRESHOLD members on, so no individual private entry can be inferred.
   */
  /** Film series parts around this film; empty for series and stand-alone films. */
  async relations(id: string, language: string): Promise<MediaRelations> {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige Titel-ID.');
    const media = await this.db.media.findUnique({
      where: { id },
      select: {
        type: true,
        references: { where: { provider: 'tmdb' }, select: { externalId: true } },
      },
    });
    if (!media) throw new NotFoundException('Titel nicht gefunden.');
    const externalId = media.references[0]?.externalId;
    if (media.type !== 'MOVIE' || !externalId || !this.configured)
      return { collection: null, items: [] };
    try {
      const found = await this.cached(
        'tmdb:collection:v1:' + externalId + ':' + language,
        86400,
        () => this.provider(language).collectionOf(externalId),
      );
      if (!found || found.parts.length < 2) return { collection: null, items: [] };
      const cards = await this.persistMany(found.parts, 'MOVIE', language, 12);
      const index = cards.findIndex((card) => card.id === id);
      return {
        collection: found.name,
        items: cards
          .map((card, position) => ({
            ...card,
            position: position + 1,
            relation:
              index >= 0 && position === index - 1
                ? ('PREQUEL' as const)
                : index >= 0 && position === index + 1
                  ? ('SEQUEL' as const)
                  : ('PART' as const),
          }))
          .filter((card) => card.id !== id),
      };
    } catch {
      return { collection: null, items: [] };
    }
  }
  /**
   * Counts one visit of a title page for Filmary's popularity. Visitors are only ever added to a
   * per-day HyperLogLog under a salted hash that changes daily, so nobody can be recognised or
   * followed across days, and IP addresses are never stored.
   */
  async recordView(id: string, req: Request) {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige Titel-ID.');
    const origin = req.get('origin');
    if (origin && origin !== this.env.APP_ORIGIN) throw new ForbiddenException();
    if (!(await this.db.media.count({ where: { id } })))
      throw new NotFoundException('Titel nicht gefunden.');
    const day = dayKey(Date.now());
    const saltKey = 'pop:salt:' + day;
    await this.redis.set(saltKey, randomBytes(16).toString('hex'), 'EX', 2 * 86400, 'NX');
    const salt = (await this.redis.get(saltKey)) ?? '';
    const cookie: unknown = req.cookies?.['__Host-filmary'] ?? req.cookies?.['filmary_session'];
    const who =
      typeof cookie === 'string' && cookie
        ? 's:' + cookie
        : 'a:' + req.ip + '|' + (req.get('user-agent') ?? '').slice(0, 200);
    const visitor = createHash('sha256')
      .update(salt + '|' + who)
      .digest('base64url')
      .slice(0, 22);
    const ttl = 40 * 86400;
    await this.redis
      .multi()
      .pfadd('pop:views:' + day + ':' + id, visitor)
      .expire('pop:views:' + day + ':' + id, ttl)
      .sadd('pop:viewed:' + day, id)
      .expire('pop:viewed:' + day, ttl)
      .exec();
  }
  async community(id: string): Promise<CommunityStats> {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige Titel-ID.');
    const [statuses, favorites, ratings, members] = await this.db.$transaction([
      this.db.userMediaEntry.groupBy({
        by: ['status'],
        where: { mediaId: id, status: { not: null } },
        _count: { _all: true },
        orderBy: { status: 'asc' },
      }),
      this.db.userMediaEntry.count({ where: { mediaId: id, favorite: true } }),
      this.db.userMediaEntry.findMany({
        where: { mediaId: id, rating: { not: null } },
        select: { rating: true },
      }),
      this.db.userMediaEntry.count({ where: { mediaId: id } }),
    ]);
    const available = members >= COMMUNITY_THRESHOLD;
    const scored = ratings.length;
    const showScores = scored >= COMMUNITY_THRESHOLD;
    const buckets = new Map<number, number>();
    for (const { rating } of ratings) {
      const bucket = Math.min(100, Math.ceil(rating! / 10) * 10);
      buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1);
    }
    const mean = showScores ? ratings.reduce((sum, row) => sum + row.rating!, 0) / scored : null;
    const popularity = await this.db.mediaPopularity.findUnique({ where: { mediaId: id } });
    // Bayesian average towards the mean of all Filmary ratings (prior weight: 10 ratings).
    const prior = showScores
      ? await this.cached('filmary:rating-mean:v1', 3600, async () =>
          Number(
            (
              await this.db.userMediaEntry.aggregate({
                where: { rating: { not: null } },
                _avg: { rating: true },
              })
            )._avg.rating ?? 70,
          ),
        )
      : null;
    return {
      threshold: COMMUNITY_THRESHOLD,
      available,
      members: available ? members : 0,
      scored: showScores ? scored : 0,
      meanScore: mean === null ? null : Math.round(mean),
      weightedScore:
        mean === null || prior === null
          ? null
          : Math.round((scored * mean + 10 * prior) / (scored + 10)),
      popularity:
        popularity && popularityVisible(popularity.members, popularity.views)
          ? { score: popularity.score, rank: popularity.rank }
          : null,
      favorites: available ? favorites : 0,
      statuses: available
        ? statuses.flatMap((row) =>
            row.status ? [{ status: row.status, count: row._count._all }] : [],
          )
        : [],
      scores: showScores
        ? Array.from({ length: 10 }, (_, index) => (index + 1) * 10).map((bucket) => ({
            bucket,
            count: buckets.get(bucket) ?? 0,
          }))
        : [],
    };
  }
  /** Maps a TMDB id to the local title id, importing the title on first use. */
  async resolve(type: string, externalId: string, language: string) {
    const kind = z.enum(['MOVIE', 'TV']).safeParse(type.toUpperCase());
    if (!kind.success || !tmdbId.safeParse(externalId).success)
      throw new BadRequestException('Ungültige Titel-ID.');
    const existing = await this.db.externalReference.findUnique({
      where: { provider_type_externalId: { provider: 'tmdb', type: kind.data, externalId } },
    });
    if (existing) return { id: existing.mediaId };
    if (!this.configured) throw new NotFoundException('Titel nicht gefunden.');
    let data: ProviderTitle;
    try {
      data = await this.provider(language).detail(kind.data, externalId);
    } catch {
      throw new NotFoundException('Titel nicht gefunden.');
    }
    const media = await persistTitle(this.db, kind.data, data, language, this.env.TMDB_REGION, {
      canonical: language === this.canonicalLanguage,
    });
    return { id: media.id };
  }
  private credit(item: ProviderPersonCredit, role: string): ExternalCredit {
    return {
      tmdbId: item.id,
      type: item.media_type === 'tv' ? 'TV' : 'MOVIE',
      title: item.title ?? item.name ?? '',
      role,
      date: item.release_date || item.first_air_date || null,
      posterPath: item.poster_path,
      communityRating: item.vote_average > 0 ? Math.round(item.vote_average * 10) : null,
      votes: item.vote_count ?? 0,
      popularity: item.popularity ?? 0,
      ...(item.episode_count ? { episodes: item.episode_count } : {}),
    };
  }
  async personPreview(externalId: string, language: string): Promise<PersonPreview> {
    if (!tmdbId.safeParse(externalId).success)
      throw new BadRequestException('Ungültige Personen-ID.');
    if (!this.configured)
      throw new ServiceUnavailableException('Der Katalog ist nicht eingerichtet.');
    try {
      return await this.cached(
        'tmdb:person-preview:v3:' + externalId + ':' + language,
        86400,
        async () => {
          const data = await this.provider(language).person(externalId);
          const known = [...data.cast, ...data.crew]
            .filter((item) => (item.vote_count ?? 0) > 20 && !isAppearance(item))
            .sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0));
          const titles = [...new Set(known.map((item) => item.title ?? item.name ?? ''))].filter(
            Boolean,
          );
          return {
            id: data.id,
            name: data.name,
            profilePath: data.profile_path,
            department: data.known_for_department ?? null,
            birthday: data.birthday ?? null,
            deathday: data.deathday ?? null,
            placeOfBirth: data.place_of_birth ?? null,
            biography: data.biography.slice(0, 420),
            knownFor: titles.slice(0, 4),
          };
        },
      );
    } catch {
      throw new ServiceUnavailableException('Die Personendaten sind gerade nicht verfügbar.');
    }
  }
  async person(externalId: string, language: string): Promise<PersonDetail> {
    if (!tmdbId.safeParse(externalId).success)
      throw new BadRequestException('Ungültige Personen-ID.');
    if (!this.configured)
      throw new ServiceUnavailableException('Der Katalog ist nicht eingerichtet.');
    try {
      return await this.cached(
        'tmdb:person:v5:' + externalId + ':' + language,
        12 * 3600,
        async () => {
          const data = await this.provider(language).person(externalId);
          let biography = data.biography;
          if (!biography && language !== 'en-US')
            biography =
              (
                await this.provider('en-US')
                  .person(externalId, false)
                  .catch(() => null)
              )?.biography ?? '';
          const isTitle = (item: ProviderPersonCredit) =>
            item.media_type === 'movie' || item.media_type === 'tv';
          const cast = data.cast
            .filter(isTitle)
            .map((item) => this.credit(item, item.character ?? ''));
          const crew = data.crew.filter(isTitle).map((item) => this.credit(item, item.job ?? ''));
          // A title counts as an appearance if any of the person's credits on it is one.
          const appearances = new Set(
            [...data.cast, ...data.crew]
              .filter(isAppearance)
              .map((item) => item.media_type + ':' + item.id),
          );
          const byTitle = new Map<string, ProviderPersonCredit>();
          for (const item of [...data.cast, ...data.crew]) {
            const key = item.media_type + ':' + item.id;
            if (isTitle(item) && !appearances.has(key)) byTitle.set(key, item);
          }
          const ranked = [...byTitle.values()]
            // Talk shows and award ceremonies dominate raw popularity; votes reflect real works.
            .filter((item) => (item.vote_count ?? 0) > 0)
            .sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0));
          const knownForMedia = await this.persistMany(ranked, 'MOVIE', language, 18).catch(
            () => [],
          );
          const rated = ranked.filter((item) => (item.vote_count ?? 0) >= 50);
          const years = [...byTitle.values()]
            .map((item) => Number((item.release_date || item.first_air_date || '').slice(0, 4)))
            .filter((value) => value > 1800);
          return {
            id: data.id,
            name: data.name,
            profilePath: data.profile_path,
            department: data.known_for_department ?? null,
            birthday: data.birthday ?? null,
            deathday: data.deathday ?? null,
            placeOfBirth: data.place_of_birth ?? null,
            biography,
            knownFor: knownForMedia.slice(0, 4).map((item) => item.title),
            alsoKnownAs: data.also_known_as.slice(0, 6),
            homepage: data.homepage || null,
            imdbId: data.external_ids?.imdb_id ?? null,
            instagram: data.external_ids?.instagram_id ?? null,
            knownForMedia,
            cast,
            crew,
            stats: {
              credits: byTitle.size,
              movies: [...byTitle.values()].filter((item) => item.media_type === 'movie').length,
              shows: [...byTitle.values()].filter((item) => item.media_type === 'tv').length,
              meanRating: rated.length
                ? Math.round(
                    (rated.reduce((sum, item) => sum + item.vote_average, 0) / rated.length) * 10,
                  )
                : null,
              firstYear: years.length ? Math.min(...years) : null,
            },
          };
        },
      );
    } catch {
      throw new ServiceUnavailableException('Die Personendaten sind gerade nicht verfügbar.');
    }
  }
  async company(
    kind: 'COMPANY' | 'NETWORK',
    externalId: string,
    language: string,
  ): Promise<CompanyDetail> {
    if (!tmdbId.safeParse(externalId).success) throw new BadRequestException('Ungültige ID.');
    if (!this.configured)
      throw new ServiceUnavailableException('Der Katalog ist nicht eingerichtet.');
    try {
      return await this.cached(
        'tmdb:' + kind.toLowerCase() + ':v1:' + externalId,
        86400,
        async () => {
          const data = await this.provider(language).company(kind, externalId);
          return {
            kind,
            id: data.id,
            name: data.name,
            logoPath: data.logo_path,
            headquarters: data.headquarters || null,
            originCountry: data.origin_country || null,
            homepage: data.homepage || null,
            description: data.description ?? '',
            parent: data.parent_company
              ? { id: data.parent_company.id, name: data.parent_company.name }
              : null,
          };
        },
      );
    } catch {
      throw new NotFoundException('Nicht gefunden.');
    }
  }
}
@ApiTags('Catalog')
@Controller('catalog')
class CatalogController {
  constructor(
    @Inject(CatalogService) private readonly catalog: CatalogService,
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
    description: 'watched and favorites need source=filmary or source=combined.',
  })
  @ApiQuery({
    name: 'source',
    required: false,
    enum: catalogSources,
    description:
      'tmdb (default), filmary (public Filmary figures) or combined (stored catalog ranked by both). Ignored with q.',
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
  @Post(':id/view')
  @HttpCode(204)
  @ApiParam({ name: 'id', format: 'uuid' })
  view(@Req() req: Request, @Param('id') id: string) {
    return this.catalog.recordView(id, req);
  }
  @Get(':id/relations')
  @ApiParam({ name: 'id', format: 'uuid' })
  relations(@Req() req: Request, @Param('id') id: string) {
    return this.catalog.relations(id, requestLanguage(req));
  }
  @Get(':id/community')
  @ApiParam({ name: 'id', format: 'uuid' })
  community(@Param('id') id: string) {
    return this.catalog.community(id);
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
@ApiTags('People & companies')
@Controller()
class PeopleController {
  constructor(@Inject(CatalogService) private readonly catalog: CatalogService) {}
  @Get('people')
  @ApiQuery({ name: 'q', required: true })
  @ApiQuery({ name: 'page', required: false, type: Number })
  searchPeople(@Req() req: Request, @Query() query: unknown) {
    return this.catalog.searchPeople(query, requestLanguage(req));
  }
  @Get('people/:id') person(@Req() req: Request, @Param('id') id: string) {
    return this.catalog.person(id, requestLanguage(req));
  }
  @Get('people/:id/preview') preview(@Req() req: Request, @Param('id') id: string) {
    return this.catalog.personPreview(id, requestLanguage(req));
  }
  @Get('companies/:id') company(@Req() req: Request, @Param('id') id: string) {
    return this.catalog.company('COMPANY', id, requestLanguage(req));
  }
  @Get('networks/:id') network(@Req() req: Request, @Param('id') id: string) {
    return this.catalog.company('NETWORK', id, requestLanguage(req));
  }
}
/**
 * Readable addresses (`5923f600-death-of-a-unicorn`) to ids for the title and book pages. Only
 * the id comes back; each page applies its own access rules afterwards.
 */
@ApiTags('Catalog')
@Controller('refs')
class RefsController {
  constructor(@Inject(DB) private readonly db: PrismaClient) {}
  @Get('media/:ref')
  @ApiParam({ name: 'ref', description: 'Full id or first eight hex digits plus optional slug' })
  async media(@Param('ref') ref: string) {
    return this.resolve(ref, async (prefix) =>
      (
        await this.db.media.findMany({
          where: { id: refRange(prefix) },
          select: {
            id: true,
            title: true,
            originalTitle: true,
            translations: { select: { title: true } },
          },
          take: 10,
        })
      ).map((row) => ({
        id: row.id,
        // Links use the title in the reader's language.
        titles: [row.title, row.originalTitle ?? '', ...row.translations.map((item) => item.title)],
      })),
    );
  }
  @Get('books/:ref')
  @ApiParam({ name: 'ref', description: 'Full id or first eight hex digits plus optional slug' })
  async book(@Param('ref') ref: string) {
    return this.resolve(ref, async (prefix) =>
      (
        await this.db.bookWork.findMany({
          where: { id: refRange(prefix) },
          select: { id: true, title: true, translations: true },
          take: 10,
        })
      ).map((row) => ({
        id: row.id,
        // Community translations: {de: {title, description}, …}.
        titles: [
          row.title,
          ...Object.values((row.translations ?? {}) as Record<string, { title?: unknown }>).map(
            (item) => (typeof item?.title === 'string' ? item.title : ''),
          ),
        ],
      })),
    );
  }
  private async resolve(
    ref: string,
    find: (prefix: string) => Promise<{ id: string; titles: string[] }[]>,
  ): Promise<{ id: string }> {
    const parsed = parseRef(ref);
    if (!parsed) throw new NotFoundException('Nicht gefunden.');
    if ('id' in parsed) return { id: parsed.id };
    const rows = await find(parsed.prefix);
    // A shared prefix is decided by the slug, which links built here always carry.
    const match =
      rows.length === 1
        ? rows[0]
        : rows.find((row) =>
            row.titles.some((title) => !!parsed.slug && slugify(title) === parsed.slug),
          );
    if (!match) throw new NotFoundException('Nicht gefunden.');
    return { id: match.id };
  }
}
@Module({
  imports: [AuthModule, SpoilersModule],
  providers: [CatalogService],
  controllers: [CatalogController, PeopleController, RefsController],
  exports: [CatalogService],
})
export class CatalogModule {}
