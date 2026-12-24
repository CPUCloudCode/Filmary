import { z } from 'zod';
import { retryAfter, TmdbError, type ProviderGate } from './rate-limit.js';
export {
  GateTimeoutError,
  retryAfter,
  TMDB_LIMITS,
  TmdbError,
  tmdbGate,
  type TmdbGateOptions,
} from './rate-limit.js';
export type { ProviderGate } from './rate-limit.js';
import type { PrismaClient, Prisma } from '@taleshelf/database';
import type { MediaCard } from '@taleshelf/contracts';

const nullableDate = z.string().nullish();
const named = z.object({
  id: z.number().optional(),
  name: z.string(),
  profile_path: z.string().nullable().optional(),
});
const episodeRef = z
  .object({
    name: z.string().default(''),
    season_number: z.number().int(),
    episode_number: z.number().int(),
    air_date: nullableDate,
    runtime: z.number().nullable().optional(),
  })
  .nullable()
  .optional();
const seasonSummary = z.object({
  season_number: z.number().int().min(0),
  name: z.string().default(''),
  overview: z.string().default(''),
  poster_path: z.string().nullable().default(null),
  air_date: nullableDate,
  episode_count: z.number().int().min(0).nullable().optional(),
});
const baseTitle = z.object({
  id: z.number().int().positive(),
  media_type: z.string().optional(),
  title: z.string().optional(),
  name: z.string().optional(),
  original_title: z.string().optional(),
  original_name: z.string().optional(),
  overview: z.string().default(''),
  poster_path: z.string().nullable().default(null),
  backdrop_path: z.string().nullable().default(null),
  release_date: nullableDate,
  first_air_date: nullableDate,
  vote_average: z.number().default(0),
  vote_count: z.number().int().min(0).optional(),
  popularity: z.number().optional(),
  original_language: z.string().optional(),
  origin_country: z.array(z.string()).optional(),
  genre_ids: z.array(z.number()).optional(),
});
const titleSchema = baseTitle.extend({
  runtime: z.number().nullable().optional(),
  episode_run_time: z.array(z.number()).optional(),
  genres: z.array(z.object({ id: z.number(), name: z.string() })).optional(),
  tagline: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  number_of_seasons: z.number().int().min(0).nullable().optional(),
  number_of_episodes: z.number().int().min(0).nullable().optional(),
  seasons: z.array(seasonSummary).optional(),
  last_episode_to_air: episodeRef,
  next_episode_to_air: episodeRef,
});
const person = z.object({
  id: z.number(),
  name: z.string(),
  profile_path: z.string().nullable().default(null),
});
const providerItem = z.object({
  provider_id: z.number(),
  provider_name: z.string(),
  logo_path: z.string().nullable().default(null),
  display_priority: z.number().default(99),
});
const providerRegion = z.object({
  link: z.string().optional(),
  flatrate: z.array(providerItem).optional(),
  free: z.array(providerItem).optional(),
  ads: z.array(providerItem).optional(),
  rent: z.array(providerItem).optional(),
  buy: z.array(providerItem).optional(),
});
const fullDetailSchema = titleSchema.extend({
  budget: z.number().optional(),
  revenue: z.number().optional(),
  homepage: z.string().nullable().optional(),
  last_air_date: nullableDate,
  in_production: z.boolean().optional(),
  production_companies: z.array(named).optional(),
  networks: z.array(named.extend({ logo_path: z.string().nullable().optional() })).optional(),
  created_by: z.array(named).optional(),
  production_countries: z.array(z.object({ iso_3166_1: z.string(), name: z.string() })).optional(),
  credits: z
    .object({
      cast: z
        .array(person.extend({ character: z.string().nullable().default(''), order: z.number() }))
        .default([]),
      crew: z.array(person.extend({ job: z.string(), department: z.string() })).default([]),
    })
    .optional(),
  aggregate_credits: z
    .object({
      cast: z
        .array(
          person.extend({
            roles: z
              .array(z.object({ character: z.string().default(''), episode_count: z.number() }))
              .default([]),
            total_episode_count: z.number().default(0),
            order: z.number().default(0),
          }),
        )
        .default([]),
      crew: z
        .array(
          person.extend({
            department: z.string(),
            jobs: z.array(z.object({ job: z.string(), episode_count: z.number() })).default([]),
          }),
        )
        .default([]),
    })
    .optional(),
  videos: z
    .object({
      results: z
        .array(
          z.object({
            key: z.string(),
            site: z.string(),
            type: z.string(),
            name: z.string(),
            official: z.boolean().default(false),
            iso_639_1: z.string().nullable().default(null),
          }),
        )
        .default([]),
    })
    .optional(),
  recommendations: z.object({ results: z.array(baseTitle).default([]) }).optional(),
  external_ids: z
    .object({
      imdb_id: z.string().nullable().optional(),
      tvdb_id: z.number().int().nullable().optional(),
      wikidata_id: z.string().nullable().optional(),
      facebook_id: z.string().nullable().optional(),
      instagram_id: z.string().nullable().optional(),
      twitter_id: z.string().nullable().optional(),
    })
    .optional(),
  /** Movies answer with `keywords`, series with `results`. */
  keywords: z
    .object({ keywords: z.array(named).optional(), results: z.array(named).optional() })
    .optional(),
  alternative_titles: z
    .object({
      titles: z.array(z.object({ iso_3166_1: z.string(), title: z.string() })).optional(),
      results: z.array(z.object({ iso_3166_1: z.string(), title: z.string() })).optional(),
    })
    .optional(),
  spoken_languages: z.array(z.object({ iso_639_1: z.string() })).optional(),
  belongs_to_collection: z.object({ id: z.number(), name: z.string() }).nullish(),
  /** Series only: Scripted, Miniseries, Documentary, Reality, … */
  type: z.string().optional(),
  release_dates: z
    .object({
      results: z.array(
        z.object({
          iso_3166_1: z.string(),
          release_dates: z.array(
            z.object({
              certification: z.string().default(''),
              /** 1 premiere, 2 limited theatrical, 3 theatrical, 4 digital, 5 physical, 6 TV. */
              type: z.number().int().optional(),
              release_date: z.string().optional(),
            }),
          ),
        }),
      ),
    })
    .optional(),
  content_ratings: z
    .object({
      results: z.array(z.object({ iso_3166_1: z.string(), rating: z.string().default('') })),
    })
    .optional(),
  'watch/providers': z.object({ results: z.record(z.string(), providerRegion) }).optional(),
});
const personCredit = baseTitle.extend({
  character: z.string().nullable().optional(),
  job: z.string().optional(),
  department: z.string().optional(),
  episode_count: z.number().optional(),
});
const personSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  biography: z.string().default(''),
  birthday: nullableDate,
  deathday: nullableDate,
  place_of_birth: z.string().nullable().optional(),
  known_for_department: z.string().nullable().optional(),
  profile_path: z.string().nullable().default(null),
  also_known_as: z.array(z.string()).default([]),
  homepage: z.string().nullable().optional(),
  combined_credits: z
    .object({
      cast: z.array(z.unknown()).default([]),
      crew: z.array(z.unknown()).default([]),
    })
    .optional(),
  external_ids: z
    .object({
      imdb_id: z.string().nullable().optional(),
      instagram_id: z.string().nullable().optional(),
    })
    .optional(),
});
const companySchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  logo_path: z.string().nullable().default(null),
  headquarters: z.string().nullable().optional(),
  origin_country: z.string().nullable().optional(),
  homepage: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  parent_company: z.object({ id: z.number(), name: z.string() }).nullable().optional(),
});
const seasonDetailSchema = z.object({
  season_number: z.number().int().min(0),
  name: z.string().default(''),
  overview: z.string().default(''),
  poster_path: z.string().nullable().default(null),
  air_date: nullableDate,
  episodes: z
    .array(
      z.object({
        episode_number: z.number().int().min(0),
        name: z.string().default(''),
        overview: z.string().default(''),
        air_date: nullableDate,
        runtime: z.number().int().min(0).nullable().optional(),
        still_path: z.string().nullable().default(null),
        vote_average: z.number().min(0).max(10).default(0),
        vote_count: z.number().int().min(0).default(0),
      }),
    )
    .default([]),
});
export type ProviderTitle = z.infer<typeof titleSchema>;
export type ProviderListTitle = z.infer<typeof baseTitle>;
export type ProviderFullTitle = z.infer<typeof fullDetailSchema>;
export type ProviderSeason = z.infer<typeof seasonDetailSchema>;
export type ProviderPerson = z.infer<typeof personSchema>;
export type ProviderPersonCredit = z.infer<typeof personCredit>;
export type ProviderCompany = z.infer<typeof companySchema>;
export type MediaRecord = Prisma.MediaGetPayload<{
  include: { genres: { include: { genre: true } }; translations: true };
}>;
/** Prisma include that loads genres plus the translation for one language. */
export function mediaInclude(language: string) {
  return {
    genres: { include: { genre: true } },
    translations: { where: { language } },
  } as const;
}
export type CatalogList =
  'trending' | 'popular' | 'top_rated' | 'upcoming' | 'now_playing' | 'on_the_air' | 'airing_today';
export interface DiscoverFilters {
  genre?: number;
  /** All of these genres (AND). */
  genres?: number[];
  excludedGenres?: number[];
  country?: string;
  company?: number;
  network?: number;
  year?: number;
  yearFrom?: number;
  yearTo?: number;
  /** 0–100 scale. */
  ratingMin?: number;
  votesMin?: number;
  runtimeMin?: number;
  runtimeMax?: number;
  language?: string;
  /** Any of these watch providers (OR) in `region` (default: configured region). */
  providers?: number[];
  /** Country for `providers`. */
  region?: string;
  /** Only flat-rate, free and ad-supported offers count (no rent/buy). */
  subscriptionOnly?: boolean;
  tvStatus?: 'returning' | 'production' | 'ended' | 'canceled';
  sort?: 'popularity' | 'rating' | 'newest' | 'oldest' | 'votes' | 'title';
}
const personResult = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  profile_path: z.string().nullable().default(null),
  known_for_department: z.string().nullable().optional(),
  popularity: z.number().optional(),
  known_for: z
    .array(z.object({ title: z.string().optional(), name: z.string().optional() }))
    .optional(),
});
const watchProvider = z.object({
  provider_id: z.number(),
  provider_name: z.string(),
  logo_path: z.string().nullable().default(null),
  display_priorities: z.record(z.string(), z.number()).optional(),
  display_priority: z.number().optional(),
});
export interface MetadataProvider {
  discover(
    type: 'MOVIE' | 'TV',
    page: number,
    query?: string,
  ): Promise<{ results: ProviderTitle[]; page: number; totalPages: number }>;
  detail(type: 'MOVIE' | 'TV', externalId: string): Promise<ProviderTitle>;
}
const listPage = z.object({
  results: z.array(z.unknown()),
  page: z.number(),
  total_pages: z.number(),
  total_results: z.number().optional(),
});
function parseResults<T extends z.ZodType>(schema: T, results: unknown[]): z.infer<T>[] {
  // Single malformed records are skipped instead of failing a whole page.
  return results.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}
export class TmdbProvider implements MetadataProvider {
  constructor(
    private readonly token: string,
    private readonly language = 'de-DE',
    private readonly region = 'DE',
    private readonly gate?: ProviderGate,
  ) {}
  async request(path: string, params: Record<string, string> = {}): Promise<unknown> {
    if (!this.token) throw new Error('TMDB_NOT_CONFIGURED');
    const url = new URL('https://api.themoviedb.org/3/');
    url.pathname += path;
    if (!url.pathname.startsWith('/3/')) throw new Error('TMDB_INVALID_PATH');
    for (const [key, value] of Object.entries({
      language: this.language,
      region: this.region,
      ...params,
    }))
      if (value !== '') url.searchParams.set(key, value);
    for (let attempt = 0; attempt < 3; attempt++) {
      // The slot counts as in flight until the body is read, so the concurrency cap is real.
      const release = await this.gate?.beforeRequest();
      let response: Response;
      let body: unknown;
      try {
        response = await fetch(url, {
          headers: { Authorization: 'Bearer ' + this.token, accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        });
        if (response.ok) body = await response.json();
        else await response.body?.cancel();
      } catch (error) {
        await release?.();
        if (attempt === 2) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
        continue;
      }
      await release?.();
      if (response.ok) return body;
      const delay = Math.max(retryAfter(response.headers.get('retry-after')), 500 * 2 ** attempt);
      if (response.status === 429) await this.gate?.cooldown(delay);
      if ((response.status === 429 || response.status >= 500) && attempt < 2) {
        // A long Retry-After is retained in the shared gate; let the job retry later.
        if (delay > 60000) throw new TmdbError(response.status);
        await new Promise((resolve) => setTimeout(resolve, delay + Math.random() * 200));
        continue;
      }
      throw new TmdbError(response.status);
    }
    throw new Error('TMDB retry limit exceeded');
  }
  private async page(path: string, params: Record<string, string>) {
    const data = listPage.parse(await this.request(path, { include_adult: 'false', ...params }));
    return {
      results: parseResults(titleSchema, data.results),
      page: data.page,
      totalPages: Math.min(500, data.total_pages),
      totalResults: data.total_results ?? null,
    };
  }
  async discover(type: 'MOVIE' | 'TV', page: number, query?: string) {
    const kind = type === 'MOVIE' ? 'movie' : 'tv';
    const path = query ? 'search/' + kind : 'trending/' + kind + '/week';
    return this.page(path, { page: String(page), ...(query ? { query } : {}) });
  }
  async matchTitle(type: 'MOVIE' | 'TV', title: string, year?: number | null, language?: string) {
    return this.page('search/' + (type === 'MOVIE' ? 'movie' : 'tv'), {
      query: title,
      page: '1',
      region: '',
      ...(language ? { language } : {}),
      ...(year
        ? { [type === 'MOVIE' ? 'primary_release_year' : 'first_air_date_year']: String(year) }
        : {}),
    });
  }
  async findImdb(type: 'MOVIE' | 'TV', imdbId: string) {
    if (!/^tt\d{5,12}$/.test(imdbId)) throw new Error('Invalid IMDb ID');
    const result = z
      .object({
        movie_results: z.array(z.unknown()).default([]),
        tv_results: z.array(z.unknown()).default([]),
      })
      .parse(await this.request('find/' + imdbId, { external_source: 'imdb_id' }));
    return parseResults(titleSchema, type === 'MOVIE' ? result.movie_results : result.tv_results);
  }
  /** Multi search across films and series; people are excluded. */
  async searchAll(page: number, query: string) {
    const result = await this.page('search/multi', { page: String(page), query });
    return {
      ...result,
      results: result.results.filter(
        (item) => item.media_type === 'movie' || item.media_type === 'tv',
      ),
    };
  }
  /**
   * One multi search for the quick search: films, series and people from the same request, in
   * TMDB's relevance order, so people cost no request of their own.
   */
  async searchMulti(query: string) {
    const data = listPage.parse(
      await this.request('search/multi', { page: '1', query, include_adult: 'false' }),
    );
    const kindOf = (item: unknown) =>
      item && typeof item === 'object' ? (item as { media_type?: unknown }).media_type : null;
    return {
      titles: parseResults(
        titleSchema,
        data.results.filter((item) => kindOf(item) === 'movie' || kindOf(item) === 'tv'),
      ),
      people: parseResults(
        personResult,
        data.results.filter((item) => kindOf(item) === 'person'),
      ),
      /** What TMDB ranks first overall, so the quick search can lead with people for a name. */
      lead: kindOf(data.results[0]) === 'person' ? ('people' as const) : ('titles' as const),
      totalResults: data.total_results ?? null,
    };
  }
  async list(type: 'MOVIE' | 'TV', list: CatalogList, page: number) {
    const kind = type === 'MOVIE' ? 'movie' : 'tv';
    const path = list === 'trending' ? 'trending/' + kind + '/week' : kind + '/' + list;
    return this.page(path, { page: String(page) });
  }
  async discoverFiltered(type: 'MOVIE' | 'TV', page: number, filters: DiscoverFilters) {
    const movie = type === 'MOVIE';
    const sort = {
      popularity: 'popularity.desc',
      rating: 'vote_average.desc',
      votes: 'vote_count.desc',
      newest: movie ? 'primary_release_date.desc' : 'first_air_date.desc',
      oldest: movie ? 'primary_release_date.asc' : 'first_air_date.asc',
      title: movie ? 'title.asc' : 'name.asc',
    }[filters.sort ?? 'popularity'];
    const params: Record<string, string> = { page: String(page), sort_by: sort };
    const genres = [...(filters.genre ? [filters.genre] : []), ...(filters.genres ?? [])];
    if (genres.length) params.with_genres = [...new Set(genres)].join(',');
    if (filters.excludedGenres?.length) params.without_genres = filters.excludedGenres.join(',');
    if (filters.country) params.with_origin_country = filters.country;
    if (filters.company) params.with_companies = String(filters.company);
    if (filters.network && !movie) params.with_networks = String(filters.network);
    if (filters.year)
      params[movie ? 'primary_release_year' : 'first_air_date_year'] = String(filters.year);
    // Rating and date sorts need a vote floor, otherwise obscure or unreleased entries dominate.
    if (filters.sort === 'rating') params['vote_count.gte'] = '250';
    if (filters.sort === 'newest' || filters.sort === 'oldest') {
      params['vote_count.gte'] = '10';
      if (filters.sort === 'newest')
        params[movie ? 'primary_release_date.lte' : 'first_air_date.lte'] = new Date()
          .toISOString()
          .slice(0, 10);
    }
    if (filters.sort === 'title') params['vote_count.gte'] = '20';
    const dateKey = movie ? 'primary_release_date' : 'first_air_date';
    if (filters.yearFrom) params[dateKey + '.gte'] = filters.yearFrom + '-01-01';
    if (filters.yearTo) {
      const end = filters.yearTo + '-12-31';
      const current = params[dateKey + '.lte'];
      params[dateKey + '.lte'] = current && current < end ? current : end;
    }
    if (filters.ratingMin) {
      params['vote_average.gte'] = String(filters.ratingMin / 10);
      // Without a vote floor a single 10/10 vote would qualify.
      params['vote_count.gte'] ??= '50';
    }
    if (filters.votesMin) params['vote_count.gte'] = String(filters.votesMin);
    if (filters.runtimeMin !== undefined) params['with_runtime.gte'] = String(filters.runtimeMin);
    if (filters.runtimeMax !== undefined) params['with_runtime.lte'] = String(filters.runtimeMax);
    if (filters.language) params.with_original_language = filters.language;
    if (filters.providers?.length) {
      params.with_watch_providers = filters.providers.join('|');
      params.watch_region = filters.region ?? this.region;
      if (filters.subscriptionOnly) params.with_watch_monetization_types = 'flatrate|free|ads';
    }
    if (filters.tvStatus && !movie)
      params.with_status = String(
        { returning: 0, production: 2, ended: 3, canceled: 4 }[filters.tvStatus],
      );
    return this.page('discover/' + (movie ? 'movie' : 'tv'), params);
  }
  async searchPeople(page: number, query: string) {
    const data = listPage.parse(
      await this.request('search/person', { page: String(page), query, include_adult: 'false' }),
    );
    return {
      results: parseResults(personResult, data.results),
      page: data.page,
      totalPages: Math.min(500, data.total_pages),
      totalResults: data.total_results ?? null,
    };
  }
  /** Minimal enrichment for text-search filters; no credits or recommendations fetched. */
  async searchDetail(type: 'MOVIE' | 'TV', externalId: string) {
    if (!/^[1-9][0-9]*$/.test(externalId)) throw new Error('Invalid TMDB ID');
    return fullDetailSchema.parse(
      await this.request((type === 'MOVIE' ? 'movie/' : 'tv/') + externalId, {
        append_to_response: 'watch/providers',
      }),
    );
  }
  /** Streaming services available in a region (default: configured), in TMDB's display order. */
  async watchProviders(type: 'MOVIE' | 'TV', region = this.region) {
    const data = z.object({ results: z.array(z.unknown()) }).parse(
      await this.request('watch/providers/' + (type === 'MOVIE' ? 'movie' : 'tv'), {
        watch_region: region,
      }),
    );
    return parseResults(watchProvider, data.results)
      .map((item) => ({
        id: item.provider_id,
        name: item.provider_name,
        logoPath: item.logo_path,
        priority: item.display_priorities?.[region] ?? item.display_priority ?? 999,
      }))
      .sort((a, b) => a.priority - b.priority);
  }
  /** Countries with watch provider data (ISO 3166-1 alpha-2). */
  async watchRegions(): Promise<string[]> {
    const data = z
      .object({ results: z.array(z.object({ iso_3166_1: z.string().regex(/^[A-Z]{2}$/) })) })
      .parse(await this.request('watch/providers/regions'));
    return [...new Set(data.results.map((item) => item.iso_3166_1))].sort();
  }
  async genres(type: 'MOVIE' | 'TV') {
    const data = z
      .object({ genres: z.array(z.object({ id: z.number(), name: z.string() })) })
      .parse(await this.request('genre/' + (type === 'MOVIE' ? 'movie' : 'tv') + '/list'));
    return data.genres;
  }
  async detail(type: 'MOVIE' | 'TV', externalId: string) {
    if (!/^[1-9][0-9]*$/.test(externalId)) throw new Error('Invalid TMDB ID');
    return titleSchema.parse(
      await this.request((type === 'MOVIE' ? 'movie/' : 'tv/') + externalId),
    );
  }
  /**
   * Films of the same series (TMDB "collection"), oldest first, including the given film.
   * Series have no comparable relation data on TMDB.
   */
  async collectionOf(externalId: string) {
    if (!/^[1-9][0-9]*$/.test(externalId)) throw new Error('Invalid TMDB ID');
    const movie = z
      .object({
        belongs_to_collection: z.object({ id: z.number(), name: z.string() }).nullish(),
      })
      .parse(await this.request('movie/' + externalId));
    const collection = movie.belongs_to_collection;
    if (!collection) return null;
    const data = z
      .object({ name: z.string(), parts: z.array(z.unknown()).default([]) })
      .parse(await this.request('collection/' + collection.id));
    const parts = parseResults(titleSchema, data.parts)
      .map((item) => ({ ...item, media_type: 'movie' as const }))
      .sort((a, b) => (a.release_date || '9999').localeCompare(b.release_date || '9999'));
    return { name: data.name, parts };
  }
  async fullDetail(type: 'MOVIE' | 'TV', externalId: string) {
    if (!/^[1-9][0-9]*$/.test(externalId)) throw new Error('Invalid TMDB ID');
    const movie = type === 'MOVIE';
    const append = [
      movie ? 'credits' : 'aggregate_credits',
      'videos',
      'recommendations',
      'external_ids',
      'keywords',
      'alternative_titles',
      movie ? 'release_dates' : 'content_ratings',
      'watch/providers',
    ].join(',');
    return fullDetailSchema.parse(
      await this.request((movie ? 'movie/' : 'tv/') + externalId, {
        append_to_response: append,
        include_video_language: this.language.slice(0, 2) + ',en,null',
      }),
    );
  }
  async person(externalId: string, withCredits = true) {
    if (!/^[1-9][0-9]*$/.test(externalId)) throw new Error('Invalid TMDB ID');
    const data = personSchema.parse(
      await this.request(
        'person/' + externalId,
        withCredits ? { append_to_response: 'combined_credits,external_ids' } : {},
      ),
    );
    return {
      ...data,
      cast: parseResults(personCredit, data.combined_credits?.cast ?? []),
      crew: parseResults(personCredit, data.combined_credits?.crew ?? []),
    };
  }
  async company(kind: 'COMPANY' | 'NETWORK', externalId: string) {
    if (!/^[1-9][0-9]*$/.test(externalId)) throw new Error('Invalid TMDB ID');
    return companySchema.parse(
      await this.request((kind === 'COMPANY' ? 'company/' : 'network/') + externalId),
    );
  }
  /**
   * Series with an episode airing in [from, to] (calendar season charts), most popular first.
   * News, talk and soap formats are left out: they would fill every season.
   */
  async airingTv(page: number, from: string, to: string) {
    return this.page('discover/tv', {
      page: String(page),
      'air_date.gte': from,
      'air_date.lte': to,
      without_genres: '10763|10767|10766',
      sort_by: 'popularity.desc',
    });
  }
  /** Series premiering (first episode) in [from, to], most popular first. */
  async premieringTv(page: number, from: string, to: string) {
    return this.page('discover/tv', {
      page: String(page),
      'first_air_date.gte': from,
      'first_air_date.lte': to,
      without_genres: '10763|10767|10766',
      sort_by: 'popularity.desc',
    });
  }
  /** Movies released in a country within [from, to]; `types` are TMDB release types. */
  async releasedMovies(page: number, region: string, from: string, to: string, types: number[]) {
    return this.page('discover/movie', {
      page: String(page),
      region,
      'release_date.gte': from,
      'release_date.lte': to,
      with_release_type: types.join('|'),
      sort_by: 'popularity.desc',
    });
  }
  /** Availability of one title for all countries (small endpoint for snapshot backfills). */
  async watchProviderResults(type: 'MOVIE' | 'TV', externalId: string) {
    if (!/^[1-9][0-9]*$/.test(externalId)) throw new Error('Invalid TMDB ID');
    return z
      .object({ results: z.record(z.string(), providerRegion).default({}) })
      .parse(
        await this.request((type === 'MOVIE' ? 'movie/' : 'tv/') + externalId + '/watch/providers'),
      ).results;
  }
  /** One season with its episodes; `language` overrides the instance language (episode names). */
  async season(externalId: string, number: number, language?: string) {
    if (!/^[1-9][0-9]*$/.test(externalId)) throw new Error('Invalid TMDB ID');
    if (!Number.isInteger(number) || number < 0 || number > 999) throw new Error('Invalid season');
    return seasonDetailSchema.parse(
      await this.request('tv/' + externalId + '/season/' + number, language ? { language } : {}),
    );
  }
}
function parseDate(raw: string | null | undefined) {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const date = new Date(raw + 'T00:00:00.000Z');
  return Number.isNaN(date.getTime()) ? null : date;
}
function positiveInt(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : undefined;
}
export interface PeopleSnapshot {
  cast: { id: number; name: string; profilePath: string | null }[];
  directors: { id: number; name: string; profilePath: string | null }[];
}
/** Compact, language-neutral credits kept with the title for personal statistics. */
function peopleSnapshot(type: 'MOVIE' | 'TV', data: ProviderTitle): PeopleSnapshot | undefined {
  const full = data as ProviderFullTitle;
  if (type === 'MOVIE' && full.credits)
    return {
      cast: [...full.credits.cast]
        .sort((a, b) => a.order - b.order)
        .slice(0, 8)
        .map((item) => ({ id: item.id, name: item.name, profilePath: item.profile_path })),
      directors: full.credits.crew
        .filter((item) => item.job === 'Director')
        .slice(0, 3)
        .map((item) => ({ id: item.id, name: item.name, profilePath: item.profile_path })),
    };
  if (type === 'TV' && full.aggregate_credits)
    return {
      cast: [...full.aggregate_credits.cast]
        .sort((a, b) => b.total_episode_count - a.total_episode_count)
        .slice(0, 8)
        .map((item) => ({ id: item.id, name: item.name, profilePath: item.profile_path })),
      directors: (full.created_by ?? [])
        .filter((item) => item.id)
        .slice(0, 3)
        .map((item) => ({ id: item.id!, name: item.name, profilePath: item.profile_path ?? null })),
    };
  return undefined;
}
/**
 * Upserts a provider title. List payloads only carry a subset of fields; values missing from
 * the payload never overwrite previously imported detail data. Texts and artwork in a language
 * other than the canonical one are stored as a translation instead of replacing the base row.
 */
/** Provider ids per country: `s` = subscription, free or with ads; `t` = rent or buy only. */
export type WatchProviderSnapshot = Record<string, { s: number[]; t: number[] }>;

/** Compacts TMDB's per-country watch providers (JustWatch) into ids, for every country. */
export function watchProviderSnapshot(
  results: Record<string, z.infer<typeof providerRegion>>,
): WatchProviderSnapshot {
  const snapshot: WatchProviderSnapshot = {};
  for (const [country, offers] of Object.entries(results)) {
    if (!/^[A-Z]{2}$/.test(country)) continue;
    const ids = (lists: (z.infer<typeof providerItem>[] | undefined)[]) => [
      ...new Set(lists.flatMap((list) => (list ?? []).map((item) => item.provider_id))),
    ];
    const s = ids([offers.flatrate, offers.free, offers.ads]);
    const t = ids([offers.rent, offers.buy]).filter((id) => !s.includes(id));
    if (s.length || t.length) snapshot[country] = { s, t };
  }
  return snapshot;
}

export async function persistTitle(
  db: PrismaClient,
  type: 'MOVIE' | 'TV',
  data: ProviderTitle,
  language: string,
  region: string,
  options: { genreNames?: Map<number, string>; full?: boolean; canonical?: boolean } = {},
): Promise<MediaRecord> {
  const canonical = options.canonical ?? true;
  const runtime =
    type === 'MOVIE'
      ? data.runtime
      : (data.episode_run_time?.find((value) => value > 0) ?? data.last_episode_to_air?.runtime);
  const full = data as ProviderFullTitle;
  const people = options.full ? peopleSnapshot(type, data) : undefined;
  const localized = {
    title: data.title ?? data.name ?? 'Unbenannter Titel',
    overview: data.overview,
    posterPath: data.poster_path,
    backdropPath: data.backdrop_path,
    ...(data.tagline !== undefined ? { tagline: data.tagline ?? '' } : {}),
  };
  const neutral = {
    type,
    originalTitle: data.original_title ?? data.original_name ?? data.title ?? data.name ?? '',
    releaseDate: parseDate(data.release_date || data.first_air_date),
    communityRating: data.vote_average > 0 ? Math.min(100, data.vote_average * 10) : null,
    region,
    ...(data.vote_count !== undefined ? { voteCount: positiveInt(data.vote_count) } : {}),
    ...(data.popularity !== undefined ? { popularity: data.popularity } : {}),
    ...(data.original_language ? { originalLanguage: data.original_language } : {}),
    ...(positiveInt(runtime) !== undefined ? { runtimeMinutes: positiveInt(runtime) } : {}),
    ...(data.status !== undefined ? { productionStatus: data.status } : {}),
    ...(data.number_of_seasons !== undefined
      ? { seasonCount: positiveInt(data.number_of_seasons) ?? null }
      : {}),
    ...(data.number_of_episodes !== undefined
      ? { episodeCount: positiveInt(data.number_of_episodes) ?? null }
      : {}),
    ...(type === 'MOVIE' && full.budget !== undefined ? { budget: full.budget || null } : {}),
    ...(type === 'MOVIE' && full.revenue !== undefined ? { revenue: full.revenue || null } : {}),
    ...(people ? { people: people as unknown as Prisma.InputJsonValue } : {}),
    ...(options.full ? { metadataUpdatedAt: new Date() } : {}),
    ...(full['watch/providers']
      ? {
          watchProviders: watchProviderSnapshot(
            full['watch/providers'].results,
          ) as unknown as Prisma.InputJsonValue,
          watchProvidersAt: new Date(),
        }
      : {}),
  };
  const genres =
    data.genres ??
    (data.genre_ids && options.genreNames
      ? data.genre_ids.flatMap((id) => {
          const name = options.genreNames!.get(id);
          return name ? [{ id, name }] : [];
        })
      : undefined);
  return db.$transaction(async (tx) => {
    const reference = await tx.externalReference.upsert({
      where: { provider_type_externalId: { provider: 'tmdb', type, externalId: String(data.id) } },
      create: {
        provider: 'tmdb',
        type,
        externalId: String(data.id),
        media: { create: { ...neutral, ...localized, language } },
      },
      update: {},
    });
    const mediaId = reference.mediaId;
    if (type === 'TV' && data.seasons && canonical)
      for (const season of data.seasons) {
        const seasonFields = {
          name: season.name || 'Staffel ' + season.season_number,
          overview: season.overview,
          posterPath: season.poster_path,
          airDate: parseDate(season.air_date),
          episodeCount: positiveInt(season.episode_count) ?? null,
        };
        await tx.season.upsert({
          where: { mediaId_number: { mediaId, number: season.season_number } },
          create: { mediaId, number: season.season_number, ...seasonFields },
          update: seasonFields,
        });
      }
    if (type === 'TV' && data.seasons && !canonical)
      // Structure only: a title first seen in another language still needs its seasons.
      for (const season of data.seasons)
        await tx.season.upsert({
          where: { mediaId_number: { mediaId, number: season.season_number } },
          create: {
            mediaId,
            number: season.season_number,
            name: season.name || 'Season ' + season.season_number,
            airDate: parseDate(season.air_date),
            episodeCount: positiveInt(season.episode_count) ?? null,
          },
          update: { episodeCount: positiveInt(season.episode_count) ?? null },
        });
    if (!canonical) {
      const translation = {
        title: localized.title,
        overview: localized.overview,
        posterPath: localized.posterPath,
        backdropPath: localized.backdropPath,
        ...(localized.tagline !== undefined ? { tagline: localized.tagline } : {}),
      };
      await tx.mediaTranslation.upsert({
        where: { mediaId_language: { mediaId, language } },
        create: { mediaId, language, ...translation },
        update: translation,
      });
    }
    return tx.media.update({
      where: { id: mediaId },
      data: {
        ...neutral,
        ...(canonical ? { ...localized, language } : {}),
        ...(genres && genres.length
          ? {
              genres: {
                deleteMany: {},
                create: genres.map((genre) => ({
                  genre: {
                    connectOrCreate: {
                      where: { id: 'tmdb:' + type + ':' + genre.id },
                      create: { id: 'tmdb:' + type + ':' + genre.id, name: genre.name },
                    },
                  },
                })),
              },
            }
          : {}),
      },
      include: mediaInclude(language),
    });
  });
}
/** Imports or refreshes the episodes of one season. Episodes are never deleted. */
export async function persistSeason(
  db: PrismaClient,
  mediaId: string,
  data: ProviderSeason,
): Promise<void> {
  await db.$transaction(async (tx) => {
    const seasonFields = {
      name: data.name || 'Staffel ' + data.season_number,
      overview: data.overview,
      posterPath: data.poster_path,
      airDate: parseDate(data.air_date),
      episodeCount: data.episodes.length,
      episodesImportedAt: new Date(),
    };
    const season = await tx.season.upsert({
      where: { mediaId_number: { mediaId, number: data.season_number } },
      create: { mediaId, number: data.season_number, ...seasonFields },
      update: seasonFields,
    });
    for (const episode of data.episodes) {
      const fields = {
        title: episode.name || 'Episode ' + episode.episode_number,
        overview: episode.overview,
        stillPath: episode.still_path,
        airDate: parseDate(episode.air_date),
        runtimeMinutes: positiveInt(episode.runtime) ?? null,
        communityRating:
          episode.vote_count > 0 ? Math.round(episode.vote_average * 100) / 10 : null,
        voteCount: episode.vote_count,
      };
      await tx.episode.upsert({
        where: { seasonId_number: { seasonId: season.id, number: episode.episode_number } },
        create: { seasonId: season.id, mediaId, number: episode.episode_number, ...fields },
        update: fields,
      });
    }
  });
}
/** Stores localized episode titles for an already imported season. */
export async function persistEpisodeTranslations(
  db: PrismaClient,
  seasonId: string,
  language: string,
  data: ProviderSeason,
): Promise<void> {
  const episodes = await db.episode.findMany({
    where: { seasonId },
    select: { id: true, number: true },
  });
  const byNumber = new Map(episodes.map((episode) => [episode.number, episode.id]));
  await db.$transaction(async (tx) => {
    for (const episode of data.episodes) {
      const episodeId = byNumber.get(episode.episode_number);
      if (!episodeId || !episode.name) continue;
      const fields = { title: episode.name, overview: episode.overview };
      await tx.episodeTranslation.upsert({
        where: { episodeId_language: { episodeId, language } },
        create: { episodeId, language, ...fields },
        update: fields,
      });
    }
  });
}
/** Only what a card shows, for long lists of titles. */
export const cardSelect = (language: string) =>
  ({
    id: true,
    type: true,
    title: true,
    overview: true,
    posterPath: true,
    backdropPath: true,
    releaseDate: true,
    communityRating: true,
    voteCount: true,
    runtimeMinutes: true,
    episodeCount: true,
    seasonCount: true,
    productionStatus: true,
    genres: { select: { genre: { select: { id: true, name: true } } } },
    translations: {
      where: { language },
      select: { title: true, overview: true, posterPath: true, backdropPath: true },
    },
  }) as const satisfies Prisma.MediaSelect;
type CardSource = Omit<
  Prisma.MediaGetPayload<{ select: ReturnType<typeof cardSelect> }>,
  'translations'
> & {
  translations?: {
    title: string;
    overview: string;
    posterPath: string | null;
    backdropPath: string | null;
  }[];
};
export function mediaCard(media: CardSource, genreNames?: Map<string, string>): MediaCard {
  const translation = media.translations?.[0];
  return {
    id: media.id,
    type: media.type,
    title: translation?.title || media.title,
    overview: translation?.overview || media.overview,
    posterPath: translation?.posterPath ?? media.posterPath,
    backdropPath: translation?.backdropPath ?? media.backdropPath,
    releaseDate: media.releaseDate?.toISOString().slice(0, 10) ?? null,
    communityRating: media.communityRating,
    voteCount: media.voteCount,
    runtimeMinutes: media.runtimeMinutes,
    episodeCount: media.episodeCount,
    seasonCount: media.seasonCount,
    productionStatus: media.productionStatus,
    genres: media.genres.map((entry) => genreNames?.get(entry.genre.id) ?? entry.genre.name),
  };
}
export * from './open-library.js';
export * from './book-http.js';
export * from './dnb.js';
export * from './google-books.js';
export * from './hardcover.js';
export * from './nyt-books.js';
export * from './tmdb-account.js';
