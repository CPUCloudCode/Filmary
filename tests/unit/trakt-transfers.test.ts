import { describe, expect, it } from 'vitest';
import { strToU8, unzipSync, zipSync } from '../../apps/worker/node_modules/fflate/esm/index.mjs';
import { parseUpload } from '../../apps/worker/src/transfers/parse.js';
import { instant } from '../../apps/worker/src/transfers/collect.js';
import { exportArchive } from '../../apps/worker/src/transfers/export.js';
import { exportOptions, transferOptions } from '../../packages/contracts/src/index.js';

const json = (value: unknown) => strToU8(JSON.stringify(value));
const movie = { title: 'Arrival', year: 2016, ids: { trakt: 1, tmdb: 329865, imdb: 'tt2543164' } };
const show = { title: 'Dark', year: 2017, ids: { trakt: 2, tmdb: 70523 } };
const options = (source: 'trakt' | 'taleshelf') => transferOptions.parse({ source });

describe('import dates', () => {
  it('treats the Unix epoch as an unknown date, keeps real ones', () => {
    expect(instant('1970-01-01T00:00:00.000Z')).toBeNull();
    expect(instant('1970-01-01T13:00:00Z')).toBeNull();
    expect(instant('1899-12-31T00:00:00Z')).toBeNull();
    expect(instant('1970-01-02T20:00:00Z')).toBe('1970-01-02T20:00:00.000Z');
    expect(instant('2024-05-17T20:54:26.000Z')).toBe('2024-05-17T20:54:26.000Z');
  });
});

describe('Trakt import', () => {
  it('reads history, watched aggregates, ratings, watchlist, favourites and lists', async () => {
    const zip = zipSync({
      'watched/history.json': json([
        { id: 11, watched_at: '2024-05-17T20:54:26.000Z', action: 'watch', type: 'movie', movie },
        { id: 11, watched_at: '2024-05-17T20:54:26.000Z', action: 'watch', type: 'movie', movie },
        { id: 12, watched_at: '2025-01-02T19:00:00.000Z', action: 'watch', type: 'movie', movie },
        {
          id: 13,
          watched_at: '2024-06-01T21:00:00.000Z',
          action: 'watch',
          type: 'episode',
          show,
          episode: { season: 1, number: 1, ids: { trakt: 99 } },
        },
      ]),
      'watched/watched-shows.json': json([
        {
          plays: 3,
          last_watched_at: '2024-06-03T21:00:00.000Z',
          show,
          seasons: [
            {
              number: 1,
              episodes: [
                { number: 1, plays: 1, last_watched_at: '2024-06-01T21:00:00.000Z' },
                { number: 2, plays: 1, last_watched_at: '2024-06-03T21:00:00.000Z' },
              ],
            },
          ],
        },
      ]),
      'ratings/ratings-movies.json': json([
        { rated_at: '2024-05-18T10:00:00.000Z', rating: 9, type: 'movie', movie },
      ]),
      'ratings/ratings-episodes.json': json([
        {
          rated_at: '2024-06-02T10:00:00.000Z',
          rating: 8,
          type: 'episode',
          show,
          episode: { season: 1, number: 2 },
        },
      ]),
      'ratings/ratings-seasons.json': json([
        {
          rated_at: '2024-06-02T10:00:00.000Z',
          rating: 7,
          type: 'season',
          show,
          season: { number: 1 },
        },
      ]),
      'watchlist/watchlist.json': json([
        {
          rank: 1,
          listed_at: '2024-01-01T00:00:00.000Z',
          type: 'movie',
          movie: { title: 'Dune: Part Two', year: 2024, ids: { tmdb: 693134 } },
        },
        // Already watched: the watchlist must not turn it back into "planned".
        { rank: 2, listed_at: '2024-01-01T00:00:00.000Z', type: 'movie', movie },
      ]),
      'favorites/favorites.json': json([
        { rank: 1, listed_at: '2024-01-01T00:00:00.000Z', type: 'show', show },
      ]),
      'lists/lists.json': json([
        {
          name: 'Mind Benders',
          description: 'Twisty',
          item_count: 1,
          ids: { trakt: 5, slug: 'mind-benders' },
        },
      ]),
      'lists/mind-benders.json': json([
        {
          rank: 1,
          listed_at: '2024-01-01T00:00:00.000Z',
          type: 'movie',
          movie,
          notes: 'Rewatch soon',
        },
      ]),
      'collection/collection-movies.json': json([
        { collected_at: '2024-01-01T00:00:00.000Z', movie },
      ]),
    });
    const result = await parseUpload(zip, 'trakt-export.zip', options('trakt'));
    const arrival = result.rows.find((row) => row.tmdbId === '329865')!;
    expect(arrival).toMatchObject({ type: 'MOVIE', status: 'COMPLETED', rating: 90 });
    expect(arrival.imdbId).toBe('tt2543164');
    expect(arrival.watches.map((w) => w.key)).toEqual(['2024-05-17:1', '2025-01-02:1']);
    expect(arrival.watches[0]!.at).toBe('2024-05-17T20:54:26.000Z');
    expect(arrival.lists).toEqual(['Mind Benders']);
    expect(arrival.listMetadata?.['Mind Benders']).toEqual({ description: 'Twisty', position: 0 });
    expect(arrival.notes).toContain('Rewatch soon');

    const dark = result.rows.find((row) => row.tmdbId === '70523')!;
    expect(dark).toMatchObject({ type: 'TV', status: 'WATCHING', favorite: true });
    // History wins for S1E1; the aggregate only adds S1E2.
    expect(dark.episodes?.map((e) => [e.season, e.number, e.key])).toEqual([
      [1, 1, 'S1E1:2024-06-01:1'],
      [1, 2, 'S1E2:2024-06-03:1'],
    ]);
    expect(dark.episodeRatings).toEqual([{ season: 1, number: 2, rating: 80 }]);
    expect(dark.seasonRatings).toEqual([{ season: 1, rating: 70 }]);

    const dune = result.rows.find((row) => row.tmdbId === '693134')!;
    expect(dune.status).toBe('PLANNING');
    expect(result.warnings.join(' ')).toContain('collection');
  });

  it('accepts a single JSON file and rejects unrelated data', async () => {
    const single = await parseUpload(
      json([{ rated_at: '2024-05-18T10:00:00.000Z', rating: 4, type: 'movie', movie }]),
      'ratings-movies.json',
      options('trakt'),
    );
    expect(single.rows[0]).toMatchObject({ rating: 40, status: 'COMPLETED' });
    expect(single.rows[0]!.watches).toEqual([{ date: null, key: 'undated:1' }]);
    await expect(parseUpload(json({ hello: 'world' }), 'x.json', options('trakt'))).rejects.toThrow(
      'Keine Trakt-Daten',
    );
  });
});

const snapshot = {
  _timeZone: 'Europe/Berlin',
  Media: [
    {
      id: 'm1',
      type: 'MOVIE',
      title: 'Arrival',
      releaseDate: '2016-11-10',
      references: [{ provider: 'tmdb', externalId: '329865' }],
    },
    {
      id: 'm2',
      type: 'TV',
      title: 'Dark',
      releaseDate: '2017-12-01',
      references: [{ provider: 'tmdb', externalId: '70523' }],
    },
  ],
  UserMediaEntry: [
    {
      mediaId: 'm1',
      status: 'COMPLETED',
      rating: 87,
      favorite: true,
      notes: 'n',
      updatedAt: '2024-01-01T00:00:00Z',
    },
    {
      mediaId: 'm2',
      status: 'DROPPED',
      rating: 70,
      favorite: false,
      notes: '',
      updatedAt: '2024-02-01T00:00:00Z',
    },
  ],
  WatchEvent: [
    { mediaId: 'm1', episodeId: null, watchedAt: '2024-05-17T20:54:26.000Z', backfill: false },
    { mediaId: 'm2', episodeId: 'e1', watchedAt: '2024-06-01T21:00:00.000Z', backfill: false },
    { mediaId: 'm2', episodeId: 'e2', watchedAt: '2024-07-01T12:00:00.000Z', backfill: true },
  ],
  Episode: [
    { id: 'e1', mediaId: 'm2', seasonNumber: 1, number: 1 },
    { id: 'e2', mediaId: 'm2', seasonNumber: 1, number: 2 },
  ],
  EpisodeProgress: [
    { episodeId: 'e1', completedAt: '2024-06-01T21:00:00.000Z', rating: 90 },
    { episodeId: 'e2', completedAt: '2024-07-01T12:00:00.000Z', rating: null },
  ],
  SeasonRating: [{ mediaId: 'm2', season: 1, rating: 75, updatedAt: '2024-07-02T00:00:00Z' }],
  Review: [{ mediaId: 'm1', body: 'Great film', createdAt: '2024-05-18T00:00:00Z' }],
  CustomList: [
    {
      id: 'l1',
      name: 'Sci-Fi',
      description: 'Best',
      visibility: 'PRIVATE',
      createdAt: '2024-01-01T00:00:00Z',
    },
  ],
  CustomListItem: [{ listId: 'l1', mediaId: 'm1', position: 0 }],
};

describe('Trakt export round trip', () => {
  it('exports Trakt API shapes that the Trakt import reads back', async () => {
    const zip = exportArchive(snapshot, exportOptions.parse({ format: 'trakt' }));
    const files = unzipSync(zip);
    expect(Object.keys(files)).toContain('trakt/watched/history.json');
    const traktOnly = zipSync(
      Object.fromEntries(Object.entries(files).filter(([name]) => name.startsWith('trakt/'))),
    );
    const result = await parseUpload(traktOnly, 'taleshelf-trakt.zip', options('trakt'));
    const arrival = result.rows.find((row) => row.tmdbId === '329865')!;
    expect(arrival).toMatchObject({ status: 'COMPLETED', rating: 90, favorite: true });
    expect(arrival.watches.map((w) => w.at)).toEqual(['2024-05-17T20:54:26.000Z']);
    expect(arrival.lists).toEqual(['Sci-Fi']);
    const dark = result.rows.find((row) => row.tmdbId === '70523')!;
    expect(dark.status).toBe('DROPPED');
    expect(dark.rating).toBe(70);
    expect(dark.episodes?.map((e) => e.key)).toEqual(['S1E1:2024-06-01:1', 'S1E2:undated:1']);
    expect(dark.episodeRatings).toEqual([{ season: 1, number: 1, rating: 90 }]);
    expect(dark.seasonRatings).toEqual([{ season: 1, rating: 80 }]);
  });
});

describe('Taleshelf archive restore', () => {
  it('restores entries, exact viewings, episode history, ratings, reviews and lists', async () => {
    const archive = zipSync({
      'taleshelf.json': json({
        format: 'filmary',
        version: 1,
        sections: ['movies'],
        data: snapshot,
      }),
    });
    const result = await parseUpload(archive, 'taleshelf-export.zip', options('taleshelf'));
    const arrival = result.rows.find((row) => row.tmdbId === '329865')!;
    expect(arrival).toMatchObject({ status: 'COMPLETED', rating: 87, favorite: true, notes: 'n' });
    expect(arrival.watches).toEqual([
      { date: '2024-05-17', at: '2024-05-17T20:54:26.000Z', key: '2024-05-17:1' },
    ]);
    expect(arrival.reviews[0]!.body).toBe('Great film');
    expect(arrival.listMetadata?.['Sci-Fi']).toEqual({ description: 'Best', position: 0 });
    const dark = result.rows.find((row) => row.tmdbId === '70523')!;
    expect(dark.status).toBe('DROPPED');
    expect(dark.episodes?.map((e) => e.key)).toEqual(['S1E1:2024-06-01:1', 'S1E2:undated:1']);
    expect(dark.episodeRatings).toEqual([{ season: 1, number: 1, rating: 90 }]);
    expect(dark.seasonRatings).toEqual([{ season: 1, rating: 75 }]);
    await expect(
      parseUpload(json({ format: 'other' }), 'taleshelf.json', options('taleshelf')),
    ).rejects.toThrow('Keine Taleshelf-Archivdatei');
  });
});

describe('Taleshelf archive extras', () => {
  it('collects settings, books, social and planning without privacy fields', async () => {
    const data = {
      ...snapshot,
      UserMediaEntry: snapshot.UserMediaEntry.map((entry, i) =>
        i === 1 ? { ...entry, priority: 3, tags: ['mystery'] } : entry,
      ),
      profile: { accent: 'green', visibility: 'PUBLIC', privacy: { library: 'PUBLIC' }, bio: 'x' },
      BookWork: [{ id: 'w1', title: 'Dune', openLibraryId: 'OL1W' }],
      BookEdition: [{ id: 'ed1', workId: 'w1', isbns: ['9780441013593'] }],
      BookEntry: [{ workId: 'w1', editionId: 'ed1', status: 'COMPLETED', rating: 90 }],
      BookList: [{ id: 'bl1', name: 'Klassiker', ranked: true }],
      BookListItem: [{ listId: 'bl1', workId: 'w1', position: 0 }],
      following: [{ username: 'alex' }],
      blocking: [{ username: 'troll' }],
      SeriesBookmark: [{ mediaId: 'm2', recap: 'Jonas', seasonNumber: 1, episodeNumber: 2 }],
      SavedLibraryView: [{ name: 'Kurz', version: 1, filters: { maxRuntime: 100 } }],
      ForYouMute: [
        { kind: 'GENRE', key: 'tmdb:TV:99' },
        { kind: 'SEED', key: 'm1' },
      ],
    };
    const result = await parseUpload(
      json({ format: 'filmary', version: 1, data }),
      'taleshelf.json',
      options('taleshelf'),
    );
    const kinds = result.extras!.map((extra) => extra.kind);
    expect(kinds).toEqual([
      'SETTINGS',
      'BOOK',
      'BOOK_LIST',
      'FOLLOW',
      'BLOCK',
      'PLAN',
      'BOOKMARK',
      'VIEW',
      'MUTE_GENRE',
      'MUTE_SEED',
    ]);
    const settings = result.extras![0]!.payload;
    expect(settings).toMatchObject({ accent: 'green', bio: 'x' });
    expect(settings).not.toHaveProperty('visibility');
    expect(settings).not.toHaveProperty('privacy');
    expect(result.extras![1]!.payload).toMatchObject({
      workId: 'w1',
      openLibraryId: 'OL1W',
      isbns: ['9780441013593'],
      editionIsbns: ['9780441013593'],
      label: 'Dune',
    });
    const dark = result.rows.find((row) => row.tmdbId === '70523')!;
    expect(result.extras!.find((e) => e.kind === 'PLAN')!.payload).toMatchObject({
      sourceKey: dark.sourceKey,
      priority: 3,
      tags: ['mystery'],
      label: 'Dark',
    });
  });
});

describe('Spreadsheet episodes', () => {
  it('reads season/episode columns, combined codes and season ratings', async () => {
    const csv = [
      'Title,Type,TMDB ID,Season,Episode,Watched Date,Rating,Status',
      'Dark,TV,70523,1,1,2024-06-01,9,',
      'Dark,TV,70523,1,1,2024-06-01,9,',
      'Dark,TV,70523,,S01E02,,,',
      'Dark,TV,70523,1,,,8,',
      'Dark,TV,70523,1,x,,,',
      'Arrival,Movie,329865,1,1,,,',
    ].join('\n');
    const result = await parseUpload(
      strToU8(csv),
      'serien.csv',
      transferOptions.parse({ source: 'spreadsheet', ratingScale: '10' }),
    );
    const dark = result.rows.find((row) => row.tmdbId === '70523')!;
    expect(dark.type).toBe('TV');
    expect(dark.status).toBe('WATCHING');
    expect(dark.episodes?.map((e) => e.key)).toEqual(['S1E1:2024-06-01:1', 'S1E2:undated:1']);
    expect(dark.episodeRatings).toEqual([{ season: 1, number: 1, rating: 90 }]);
    expect(dark.seasonRatings).toEqual([{ season: 1, rating: 80 }]);
    expect(dark.rating).toBeUndefined();
    expect(result.rejected).toBe(2);
    expect(result.warnings.join(' ')).toContain('Ungültige Folgennummer');
    expect(result.warnings.join(' ')).toContain('nur bei Serien');
  });
});

describe('Inexact viewing dates', () => {
  it('reads years and months from spreadsheets as inexact viewings', async () => {
    const csv = [
      'Title,Type,TMDB ID,Watched Date',
      'Arrival,Movie,329865,2021',
      'Arrival,Movie,329865,03.2020',
      'Arrival,Movie,329865,2019-07',
      'Dune,Movie,438631,13.2020',
    ].join('\n');
    const result = await parseUpload(
      strToU8(csv),
      'filme.csv',
      transferOptions.parse({ source: 'spreadsheet' }),
    );
    const arrival = result.rows.find((row) => row.tmdbId === '329865')!;
    expect([...arrival.watches].sort((a, b) => a.date!.localeCompare(b.date!))).toEqual([
      { date: '2019-07-01', precision: 'MONTH', key: '2019-07-01:1' },
      { date: '2020-03-01', precision: 'MONTH', key: '2020-03-01:1' },
      { date: '2021-01-01', precision: 'YEAR', key: '2021-01-01:1' },
    ]);
    expect(result.rejected).toBe(1);
  });
});

describe('Trakt account connection', () => {
  it('fetches every page, slims items and feeds the transfer parser', async () => {
    const { TraktUserClient } = await import('../../apps/api/src/trakt/trakt-client.js');
    const { gzipSync } = await import('node:zlib');
    const calls: string[] = [];
    const pages: Record<string, unknown[][]> = {
      '/sync/history': [
        [{ id: 1, watched_at: '2024-05-17T20:54:26.000Z', action: 'watch', type: 'movie', movie }],
        [
          {
            id: 2,
            watched_at: '2024-06-01T21:00:00.000Z',
            action: 'watch',
            type: 'episode',
            show: { ...show, overview: 'long text', images: {} },
            episode: { season: 1, number: 1, title: 'Secrets', ids: { trakt: 9 } },
          },
        ],
      ],
      '/sync/ratings': [
        [{ rated_at: '2024-06-02T10:00:00.000Z', rating: 8, type: 'movie', movie }],
      ],
      '/sync/watchlist': [
        [
          {
            listed_at: '2024-01-01T00:00:00.000Z',
            rank: 1,
            type: 'show',
            show: { ...show, title: 'Dark' },
          },
        ],
      ],
      '/users/me/lists': [
        [
          {
            name: 'Best watchlist ever',
            description: 'Mine',
            item_count: 1,
            ids: { trakt: 77, slug: 'best-watchlist-ever' },
          },
        ],
      ],
      '/users/me/lists/77/items': [
        [{ listed_at: '2024-01-01T00:00:00.000Z', rank: 1, type: 'movie', movie }],
      ],
    };
    const fetcher = (async (input: string | URL) => {
      const url = new URL(String(input));
      calls.push(url.pathname + url.search);
      if (url.pathname === '/users/settings')
        return Response.json({ user: { username: 'Sam', ids: { slug: 'sam', uuid: 'u-1' } } });
      const list = pages[url.pathname] ?? [[]];
      const page = Number(url.searchParams.get('page') ?? 1);
      return Response.json(list[page - 1] ?? [], {
        headers: { 'x-pagination-page-count': String(list.length) },
      });
    }) as typeof fetch;
    const client = new TraktUserClient('client', 'token', fetcher);
    expect(await client.me()).toEqual({ id: 'u-1', username: 'Sam', tier: 'MEMBER' });
    // VIP Executive Producers are VIPs too; the higher tier wins.
    const vip = new TraktUserClient('client', 'token', (async () =>
      Response.json({
        user: { username: 'Vee', vip: true, vip_ep: true, ids: { uuid: 'u-2' } },
      })) as unknown as typeof fetch);
    expect((await vip.me()).tier).toBe('VIP_EP');
    const snapshot = await client.snapshot();
    expect(calls).toContain('/sync/history?page=2&limit=1000');
    const history = snapshot.history as Record<string, unknown>[];
    expect(history).toHaveLength(2);
    expect(history[1]).toEqual({
      id: 2,
      watched_at: '2024-06-01T21:00:00.000Z',
      action: 'watch',
      type: 'episode',
      show: { title: 'Dark', year: 2017, ids: { tmdb: 70523 } },
      episode: { season: 1, number: 1 },
    });
    const parsed = await parseUpload(
      new Uint8Array(gzipSync(Buffer.from(JSON.stringify(snapshot)))),
      'trakt-account.json.gz',
      options('trakt'),
    );
    const arrival = parsed.rows.find((row) => row.title === 'Arrival')!;
    expect(arrival.rating).toBe(80);
    expect(arrival.watches).toHaveLength(1);
    // The list slug contains "watchlist" but stays a custom list.
    expect(arrival.lists).toEqual(['Best watchlist ever']);
    const dark = parsed.rows.find((row) => row.title === 'Dark')!;
    expect(dark.episodes).toHaveLength(1);
    expect(dark.status).toBe('WATCHING');
  });

  it('exchanges codes with PKCE and sends a secret only when one exists', async () => {
    const { TRAKT, traktToken, traktRevoke } =
      await import('../../apps/api/src/trakt/trakt-client.js');
    const requests: { url: string; body: Record<string, string> }[] = [];
    const fetcher = (async (input: string | URL, init?: RequestInit) => {
      requests.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return Response.json({ access_token: 'a', refresh_token: 'r' });
    }) as typeof fetch;
    const before = Date.now();
    const tokens = await traktToken(
      { id: 'cid' },
      { code: 'c', code_verifier: 'v', grant_type: 'authorization_code' },
      fetcher,
    );
    expect(requests[0]!.url).toBe(TRAKT.token);
    expect(requests[0]!.body).toEqual({
      code: 'c',
      code_verifier: 'v',
      grant_type: 'authorization_code',
      client_id: 'cid',
    });
    // Without expires_in the documented lifetime of seven days applies.
    expect(tokens.expiresAt.getTime() - before).toBeGreaterThanOrEqual(7 * 86400_000 - 1000);
    await traktRevoke({ id: 'cid', secret: '' }, 'a', fetcher);
    expect(requests[1]!.body).toEqual({ token: 'a', client_id: 'cid' });
    await traktToken({ id: 'cid', secret: 's' }, { grant_type: 'refresh_token' }, fetcher);
    expect(requests[2]!.body.client_secret).toBe('s');
  });
});

describe('TMDB lists and episode ratings', () => {
  it('turn into a reviewable import with half points and custom lists', async () => {
    const { extrasSnapshot } = await import('../../apps/api/src/tmdb/extras.js');
    const { gzipSync } = await import('node:zlib');
    const client = {
      lists: async () => ({
        page: 1,
        total_pages: 1,
        total_results: 1,
        results: [{ id: 8, name: 'Sonntagsfilme', description: 'Ruhig', item_count: 1 }],
      }),
      list: async () => ({
        page: 1,
        total_pages: 1,
        items: [{ id: 329865, media_type: 'movie', title: 'Arrival', release_date: '2016-11-10' }],
      }),
      ratedEpisodes: async () => ({
        page: 1,
        total_pages: 1,
        total_results: 2,
        results: [
          { show_id: 70523, season_number: 1, episode_number: 2, rating: 7.5 },
          { show_id: 70523, season_number: 0, episode_number: 1, rating: 9 },
        ],
      }),
    } as unknown as Parameters<typeof extrasSnapshot>[0];
    const snapshot = await extrasSnapshot(client, 1, 'session', {
      lists: true,
      episodeRatings: true,
    });
    const parsed = await parseUpload(
      new Uint8Array(gzipSync(Buffer.from(JSON.stringify(snapshot)))),
      'tmdb-account.json.gz',
      options('trakt'),
    );
    const arrival = parsed.rows.find((row) => row.tmdbId === '329865')!;
    expect(arrival.lists).toEqual(['Sonntagsfilme']);
    expect(arrival.listMetadata?.Sonntagsfilme).toEqual({ description: 'Ruhig', position: 0 });
    const dark = parsed.rows.find((row) => row.tmdbId === '70523')!;
    // Specials stay out; half points survive.
    expect(dark.episodeRatings).toEqual([{ season: 1, number: 2, rating: 75 }]);
  });
});
