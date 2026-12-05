import { afterEach, expect, it, vi } from 'vitest';
import { TmdbProvider } from '../../packages/metadata/src/index.js';
import {
  episodeMarkInput,
  libraryInput,
  libraryPatch,
  movieWatchInput,
} from '../../packages/contracts/src/index.js';

afterEach(() => vi.restoreAllMocks());
function mockPage(results: unknown[]) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () =>
      new Response(JSON.stringify({ results, page: 1, total_pages: 3, total_results: 55 }), {
        status: 200,
      }),
  );
}
it('maps curated lists to fixed TMDB paths', async () => {
  const fetcher = mockPage([{ id: 7, name: 'Serie' }]);
  const page = await new TmdbProvider('test-only-token').list('TV', 'on_the_air', 2);
  const url = new URL(String(fetcher.mock.calls[0]![0]));
  expect(url.pathname).toBe('/3/tv/on_the_air');
  expect(url.searchParams.get('page')).toBe('2');
  expect(page.totalResults).toBe(55);
});
it('adds a vote floor to rating sorts and filters genre and year', async () => {
  const fetcher = mockPage([]);
  await new TmdbProvider('test-only-token').discoverFiltered('MOVIE', 1, {
    genre: 18,
    year: 1999,
    sort: 'rating',
  });
  const url = new URL(String(fetcher.mock.calls[0]![0]));
  expect(url.pathname).toBe('/3/discover/movie');
  expect(url.searchParams.get('sort_by')).toBe('vote_average.desc');
  expect(url.searchParams.get('vote_count.gte')).toBe('250');
  expect(url.searchParams.get('with_genres')).toBe('18');
  expect(url.searchParams.get('primary_release_year')).toBe('1999');
});
it('multi search drops people and skips malformed records', async () => {
  mockPage([
    { id: 1, media_type: 'movie', title: 'Film' },
    { id: 2, media_type: 'person', name: 'Person' },
    { id: 3, media_type: 'tv', name: 'Serie' },
    { id: 'kaputt', media_type: 'tv' },
  ]);
  const page = await new TmdbProvider('test-only-token').searchAll(1, 'x');
  expect(page.results.map((item) => item.id)).toEqual([1, 3]);
});
it('validates provider ids before requesting season data', async () => {
  const fetcher = vi.spyOn(globalThis, 'fetch');
  const provider = new TmdbProvider('test-only-token');
  await expect(provider.season('../1', 1)).rejects.toThrow('Invalid TMDB ID');
  await expect(provider.season('12', -1)).rejects.toThrow('Invalid season');
  expect(fetcher).not.toHaveBeenCalled();
});
it('rejects finish dates before start dates and empty quick patches', () => {
  expect(
    libraryInput.safeParse({
      status: 'COMPLETED',
      startedAt: '2026-05-02',
      completedAt: '2026-05-01',
    }).success,
  ).toBe(false);
  const valid = libraryInput.parse({ status: 'WATCHING', startedAt: '2026-05-01' });
  expect(valid.completedAt).toBeNull();
  expect(valid.visibility).toBeUndefined();
  expect(libraryPatch.safeParse({}).success).toBe(false);
  expect(libraryPatch.safeParse({ favorite: true }).success).toBe(true);
  expect(libraryPatch.safeParse({ notes: 'leak' }).success).toBe(false);
});
it('requires idempotency keys and bounded episode batches', () => {
  expect(movieWatchInput.safeParse({ watchedAt: null }).success).toBe(false);
  expect(movieWatchInput.safeParse({ idempotencyKey: 'abc def ghi' }).success).toBe(false);
  expect(
    episodeMarkInput.safeParse({
      episodeIds: Array.from({ length: 501 }, () => crypto.randomUUID()),
      watched: true,
      idempotencyKey: crypto.randomUUID(),
    }).success,
  ).toBe(false);
});
