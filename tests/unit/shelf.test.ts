import { describe, expect, it } from 'vitest';
import {
  SHELF_NOTE_MAX,
  SHELF_PLACES,
  shelfBoardInput,
  shelfBoardKind,
  shelfStyleOf,
  shelfStyles,
} from '../../packages/contracts/src';
import { shelfMessages } from '../../apps/web/src/i18n/messages/shelf';
import { shelfTitle } from '../../apps/web/src/components/shelf/shelf-parts';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const places = (count: number) => Array.from({ length: count }, (_, n) => ({ id: id(n) }));

describe('shelf', () => {
  it('holds up to four titles in their order, with an optional note', () => {
    expect(SHELF_PLACES).toBe(4);
    expect(shelfBoardInput.parse({ items: [] })).toEqual({ items: [] });
    const { items } = shelfBoardInput.parse({
      items: [{ id: id(2), note: '  Because.\n\n\n\nReally. ', spoiler: true }, { id: id(1) }],
    });
    expect(items).toEqual([
      { id: id(2), note: 'Because.\n\nReally.', spoiler: true },
      { id: id(1), note: '', spoiler: false },
    ]);
    expect(shelfBoardInput.safeParse({ items: places(4) }).success).toBe(true);
  });

  it.each([
    ['a fifth title', places(5)],
    ['a title twice', [{ id: id(1) }, { id: id(1) }]],
    ['a note that is too long', [{ id: id(1), note: 'x'.repeat(SHELF_NOTE_MAX + 1) }]],
    ['something that is no id', [{ id: 'dune' }]],
    ['unknown fields', [{ id: id(1), hiddenAt: null }]],
  ])('refuses %s', (_, items) => {
    expect(shelfBoardInput.safeParse({ items }).success).toBe(false);
  });

  it('knows exactly three boards', () => {
    expect(shelfBoardKind.options).toEqual(['MOVIE', 'TV', 'BOOK']);
    expect(shelfBoardKind.safeParse('GAME').success).toBe(false);
  });

  it('falls back to the first design and names every one', () => {
    expect(shelfStyleOf('cinema')).toBe('cinema');
    expect(shelfStyleOf('marble')).toBe('glow');
    expect(shelfStyleOf(undefined)).toBe('glow');
    for (const style of shelfStyles)
      expect(shelfMessages.en).toHaveProperty(`shelf.style.${style}`);
  });

  it('names films by year and books by author', () => {
    expect(
      shelfTitle({
        kind: 'media',
        media: {
          id: id(1),
          type: 'MOVIE',
          title: 'Dune',
          posterPath: null,
          releaseDate: '2021-09-15',
        },
      }),
    ).toMatchObject({ name: 'Dune', sub: '2021' });
    expect(
      shelfTitle({
        kind: 'book',
        book: {
          id: id(2),
          title: 'Dune',
          authors: ['Frank Herbert', 'Someone Else'],
          coverUrl: null,
          year: 1965,
        },
      }),
    ).toMatchObject({ name: 'Dune', sub: 'Frank Herbert · 1965' });
  });

  it('keeps placeholders and plural forms in every language', () => {
    const placeholders = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort();
    for (const [key, text] of Object.entries(shelfMessages.de))
      for (const dictionary of Object.values(shelfMessages)) {
        const other = dictionary[key as keyof typeof dictionary];
        expect(placeholders(other), key).toEqual(placeholders(text));
        expect(other.split('|').length, key).toBe(text.split('|').length);
      }
  });
});
