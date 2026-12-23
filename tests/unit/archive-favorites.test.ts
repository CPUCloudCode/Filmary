import { expect, it } from 'vitest';
import { strToU8 } from '../../apps/worker/node_modules/fflate';
import { parseTaleshelfArchive } from '../../apps/worker/src/transfers/archive.js';

const parse = (data: Record<string, unknown>) =>
  parseTaleshelfArchive(strToU8(JSON.stringify({ format: 'taleshelf', version: 1, data })));
const media = (id: string, type = 'MOVIE') => ({ id, type, title: id, releaseDate: '2001-01-01' });
const entry = (mediaId: string, extra: Record<string, unknown> = {}) => ({
  id: 'entry-' + mediaId,
  mediaId,
  status: 'COMPLETED',
  favorite: true,
  ...extra,
});
const places = (data: Record<string, unknown>) =>
  Object.fromEntries(parse(data).rows.map((row) => [row.title, row.favoritePosition]));

it('keeps the own order of favourite films and series, each on its own', () => {
  expect(
    places({
      Media: [media('a'), media('b'), media('c'), media('d'), media('s', 'TV')],
      UserMediaEntry: [
        entry('a', { favoritePosition: 7 }),
        entry('b', { favoritePosition: 2 }),
        // Never sorted: after the sorted ones, better rating first, as the profile shows it.
        entry('c', { rating: 90 }),
        entry('d', { favorite: false, favoritePosition: 1 }),
        entry('s', { favoritePosition: 4 }),
      ],
    }),
  ).toEqual({ b: 1, a: 2, c: 3, d: undefined, s: 1 });
});

it('leaves favourites nobody sorted unsorted unless the profile numbers them', () => {
  const data = {
    Media: [media('a'), media('b')],
    UserMediaEntry: [entry('a', { rating: 60 }), entry('b', { rating: 80 })],
  };
  expect(places(data)).toEqual({ a: undefined, b: undefined });
  expect(places({ ...data, profile: { favoritesLayout: { blocks: [], ranked: true } } })).toEqual({
    b: 1,
    a: 2,
  });
});

it('restores the order of favourite books, people and the favourites overview', () => {
  const { extras } = parse({
    profile: { favoritesLayout: { blocks: [{ id: 'books', visible: false }], ranked: true } },
    BookWork: [
      { id: 'w1', title: 'One' },
      { id: 'w2', title: 'Two' },
    ],
    BookEntry: [
      { workId: 'w1', favorite: true, favoritePosition: 2 },
      { workId: 'w2', favorite: true, favoritePosition: 1 },
    ],
    FavoriteEntity: [
      { kind: 'PERSON', externalId: '2', name: 'New', position: null, createdAt: '2026-02-01' },
      { kind: 'PERSON', externalId: '1', name: 'Old', position: null, createdAt: '2026-01-01' },
    ],
  });
  const of = (kind: string) => extras.filter((extra) => extra.kind === kind);
  expect(of('BOOK').map((extra) => extra.payload.favoritePosition)).toEqual([2, 1]);
  expect(of('FAVORITE').map((extra) => extra.payload.name)).toEqual(['Old', 'New']);
  expect(of('SETTINGS')[0]!.payload.favoritesLayout).toMatchObject({
    ranked: true,
    blocks: expect.arrayContaining([{ id: 'books', visible: false }]),
  });
});
