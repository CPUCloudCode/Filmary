import {
  Inject,
  Injectable,
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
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
  type ProviderTitle,
  type ProviderPersonCredit,
} from '@taleshelf/metadata';
import {
  catalogQueryInput,
  catalogSorts,
  type CatalogQuery,
  type MediaRelations,
  type PersonResult,
  type PersonSearchPage,
  type CompanyDetail,
  type Discovery,
  type EpisodeRatings,
  type ExternalCredit,
  type Genre,
  type MediaCard,
  type MediaDetail,
  type PersonDetail,
  type PersonPreview,
  type SeasonDetail,
} from '@taleshelf/contracts';
import {
  ENV,
  CACHE,
  METADATA_CACHE,
  DB,
  type Environment,
  type PrismaClient,
} from '../platform.js';
import { matchesSearchFilters, needsSearchDetail, matchesSearchDetail } from './filters.js';
import { LOCAL_PAGE_SIZE, ignoredLocalFilters, localDiscoveryQuery } from './local-discovery.js';
import { SwrCache } from './swr-cache.js';

const tmdbId = z.string().regex(/^[1-9][0-9]{0,11}$/);

const movieOnlyLists = new Set(['upcoming', 'now_playing']);

const tvOnlyLists = new Set(['on_the_air', 'airing_today']);

/** Award shows, talk shows and news appearances ("Self") are not part of a filmography's work. */
function isAppearance(item: ProviderPersonCredit) {
  return (
    /^(self|himself|herself|themselves)(\s|\W|$)/i.test(item.character ?? '') ||
    (item.genre_ids ?? []).some((genre) => [10763, 10764, 10767].includes(genre))
  );
}

import { buildExtras, emptyExtras, type Extras } from './catalog-extras.js';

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
  /**
   * Films, series and people for the quick search from one TMDB multi search, cached like the
   * other searches (15 minutes, stale-while-revalidate). Titles are stored like search results.
   */
  async quickSearch(
    q: string,
    language: string,
  ): Promise<{
    configured: boolean;
    lead: 'titles' | 'people';
    titles: MediaCard[];
    /** `notable`: has a photo or some popularity; obscure namesakes stay out of the preview. */
    people: (PersonResult & { notable: boolean })[];
  }> {
    if (!this.configured) return { configured: false, lead: 'titles', titles: [], people: [] };
    return this.cached('tmdb:quick:v2:' + JSON.stringify([language, q]), 900, async () => {
      const result = await this.provider(language).searchMulti(q);
      return {
        configured: true,
        lead: result.lead,
        titles: await this.persistMany(result.titles, 'MOVIE', language, 12),
        people: result.people.slice(0, 12).map((item) => ({
          notable: !!item.profile_path || (item.popularity ?? 0) >= 2,
          id: item.id,
          name: item.name,
          profilePath: item.profile_path,
          department: item.known_for_department ?? null,
          knownFor: (item.known_for ?? [])
            .map((title) => title.title ?? title.name ?? '')
            .filter(Boolean)
            .slice(0, 3),
        })),
      };
    });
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
    // A search is always ranked by TMDB relevance; Taleshelf sources rank browsing only.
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
  /** Taleshelf or combined source: ranked from the stored catalog and precomputed Taleshelf figures. */
  private async browseLocal(
    input: CatalogQuery,
    language: string,
    subscription: { region: string; ids: number[] } | null = null,
  ): Promise<Discovery> {
    const key = 'taleshelf:browse:v2:' + JSON.stringify([language, input, subscription]);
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
        return { ...buildExtras(type, fresh, language, region), recommendations };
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
   * Taleshelf-wide aggregates for one title (AniList-style mean score and distributions). Only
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
