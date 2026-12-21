import { expect, it, vi } from 'vitest';
import { catalogQueryInput } from '../../packages/contracts/src/index.js';
import { TmdbProvider, type ProviderFullTitle } from '../../packages/metadata/src/index.js';
import {
  matchesSearchDetail,
  matchesSearchFilters,
  needsSearchDetail,
} from '../../apps/api/src/catalog/filters.js';
import {
  catalogSearchParams,
  normalizeSearchParams,
  searchHref,
} from '../../apps/web/src/lib/search.js';

const title: ProviderFullTitle = {
  id: 7,
  title: 'Search fixture',
  overview: '',
  poster_path: null,
  backdrop_path: null,
  release_date: '2022-04-01',
  vote_average: 8,
  vote_count: 500,
  original_language: 'en',
  genre_ids: [18, 80],
  runtime: 110,
  origin_country: ['US'],
  status: 'Ended',
  'watch/providers': {
    results: {
      DE: {
        flatrate: [
          { provider_id: 8, provider_name: 'Fixture', logo_path: null, display_priority: 1 },
        ],
      },
    },
  },
};
const filters = (value: Record<string, unknown>) => catalogQueryInput.parse(value);

it('bounds filter input and rejects conflicting selections and inverted ranges', () => {
  for (const value of [
    { genres: '18', excludedGenres: '18' },
    { genres: '1,2,3,4,5,6,7' },
    { runtimeMin: 120, runtimeMax: 90 },
    { yearFrom: 2025, yearTo: 2020 },
    { country: 'de' },
    { lang: 'english' },
    { q: 'a'.repeat(121) },
    { runtimeMax: 1001 },
  ])
    expect(catalogQueryInput.safeParse(value).success).toBe(false);
  expect(filters({ genres: '18,18,80', excludedGenres: '35', country: 'DE' })).toMatchObject({
    genres: [18, 80],
    excludedGenres: [35],
    country: 'DE',
  });
});
it('combines inclusion, exclusion, year, rating, vote and language text-search filters', () => {
  expect(
    matchesSearchFilters(
      title,
      filters({
        genres: '18,80',
        excludedGenres: '35',
        yearFrom: 2020,
        yearTo: 2023,
        ratingMin: 80,
        votesMin: 500,
        lang: 'en',
      }),
    ),
  ).toBe(true);
  for (const value of [
    { genres: '18,35' },
    { excludedGenres: '80' },
    { year: 2020 },
    { yearFrom: 2023 },
    { ratingMin: 85 },
    { votesMin: 501 },
    { lang: 'de' },
  ]) {
    expect(matchesSearchFilters(title, filters(value))).toBe(false);
  }
  expect(matchesSearchFilters({ ...title, release_date: null }, filters({ yearTo: 2025 }))).toBe(
    false,
  );
});
it('checks runtime, TV status, country and providers in the selected region', () => {
  const selected = filters({
    runtimeMin: 100,
    runtimeMax: 120,
    tvStatus: 'ended',
    country: 'US',
    providers: '8,9',
  });
  expect(needsSearchDetail(selected)).toBe(true);
  expect(needsSearchDetail(filters({ genres: '18' }))).toBe(false);
  expect(matchesSearchDetail(title, selected, 'DE')).toBe(true);
  expect(matchesSearchDetail(title, selected, 'GB')).toBe(false);
  for (const value of [
    { runtimeMax: 90 },
    { runtimeMin: 120 },
    { tvStatus: 'returning' },
    { country: 'FR' },
    { providers: '9' },
  ]) {
    expect(matchesSearchDetail(title, filters(value), 'DE')).toBe(false);
  }
  const episode = {
    ...title,
    runtime: null,
    episode_run_time: [],
    last_episode_to_air: { name: 'Episode', season_number: 1, episode_number: 8, runtime: 48 },
  };
  expect(matchesSearchDetail(episode, filters({ runtimeMin: 40, runtimeMax: 60 }), 'DE')).toBe(
    true,
  );
  expect(matchesSearchDetail({ ...title, runtime: 0 }, filters({ runtimeMax: 120 }), 'DE')).toBe(
    false,
  );
  expect(
    matchesSearchDetail(
      {
        ...title,
        origin_country: [],
        production_countries: [{ iso_3166_1: 'DE', name: 'Germany' }],
      },
      filters({ country: 'DE' }),
      'DE',
    ),
  ).toBe(true);
});
it('keeps compatible filters across dedicated search pages and clears incompatible categories', () => {
  const source = new URLSearchParams('q=Reacher&genres=18&tvStatus=returning&hide=listed');
  expect(searchHref('movie', source)).toBe('/search/movies?q=Reacher&genres=18&hide=listed');
  expect(searchHref('tv', source)).toBe(
    '/search/shows?q=Reacher&genres=18&tvStatus=returning&hide=listed',
  );
  expect(searchHref('person', source)).toBe('/search?q=Reacher&type=person');
  expect(searchHref('user', source)).toBe('/search?q=Reacher&type=user');
  expect(searchHref('tv', new URLSearchParams('list=upcoming'))).toBe('/search/shows');
  expect(searchHref('movie', new URLSearchParams('list=on_the_air'))).toBe('/search/movies');
});
it('normalizes legacy filters and requests relevance for text search', () => {
  const source = normalizeSearchParams(
    new URLSearchParams('genre=18&runtime=ep60&page=4&sort=popularity'),
  );
  expect(Object.fromEntries(source)).toEqual({ genres: '18', runtimeMin: '31', runtimeMax: '60' });
  expect(
    catalogSearchParams(
      'movie',
      new URLSearchParams('q= Heat &sort=newest&tvStatus=ended&hide=listed&country=US'),
    ),
  ).toEqual({ type: 'MOVIE', q: 'Heat', country: 'US' });
  expect(catalogSearchParams('tv', new URLSearchParams('list=top_rated'))).toEqual({
    type: 'TV',
    list: 'top_rated',
  });
  expect(catalogSearchParams('movie', new URLSearchParams('genres=18'))).toEqual({
    type: 'MOVIE',
    genres: '18',
  });
});
it('passes advanced discovery filters to TMDB and enriches search without credits', async () => {
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(
      async () => new Response(JSON.stringify({ results: [], page: 1, total_pages: 1 })),
    );
  const provider = new TmdbProvider('test-only-token', 'de-DE', 'DE');
  await provider.discoverFiltered('TV', 1, {
    genres: [18, 80],
    excludedGenres: [35],
    country: 'US',
    runtimeMin: 0,
    runtimeMax: 60,
    providers: [8, 9],
    tvStatus: 'ended',
  });
  const url = new URL(String(fetcher.mock.calls[0]![0]));
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    with_genres: '18,80',
    without_genres: '35',
    with_origin_country: 'US',
    'with_runtime.gte': '0',
    'with_runtime.lte': '60',
    with_watch_providers: '8|9',
    watch_region: 'DE',
    with_status: '3',
  });
  fetcher.mockImplementation(async () => new Response(JSON.stringify({ id: 7, name: 'Fixture' })));
  await provider.searchDetail('TV', '7');
  const detailUrl = new URL(String(fetcher.mock.calls[1]![0]));
  expect(detailUrl.pathname).toBe('/3/tv/7');
  expect(detailUrl.searchParams.get('append_to_response')).toBe('watch/providers');
});
it('keeps the discovery source for browsing and requires Taleshelf data for Taleshelf sorts', () => {
  expect(catalogQueryInput.safeParse({ sort: 'watched' }).success).toBe(false);
  expect(catalogQueryInput.safeParse({ sort: 'favorites', source: 'tmdb' }).success).toBe(false);
  expect(filters({ sort: 'watched', source: 'taleshelf' })).toMatchObject({
    sort: 'watched',
    source: 'taleshelf',
  });
  // Links from before the rename keep working.
  expect(filters({ sort: 'watched', source: 'filmary' })).toMatchObject({ source: 'taleshelf' });
  expect(
    Object.fromEntries(normalizeSearchParams(new URLSearchParams('source=filmary&sort=watched'))),
  ).toEqual({ source: 'taleshelf', sort: 'watched' });
  expect(catalogQueryInput.safeParse({ source: 'everything' }).success).toBe(false);
  expect(
    Object.fromEntries(normalizeSearchParams(new URLSearchParams('source=tmdb&sort=watched'))),
  ).toEqual({});
  expect(catalogSearchParams('movie', new URLSearchParams('source=combined&sort=rating'))).toEqual({
    type: 'MOVIE',
    source: 'combined',
    sort: 'rating',
  });
  // A search ranks by relevance; source and sort are dropped.
  expect(
    catalogSearchParams('tv', new URLSearchParams('q=Dark&source=filmary&sort=watched')),
  ).toEqual({ type: 'TV', q: 'Dark' });
  expect(searchHref('all', new URLSearchParams('source=filmary&sort=watched&genres=18'))).toBe(
    '/search?genres=18',
  );
});
