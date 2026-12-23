import { describe, expect, it } from 'vitest';
import {
  bookBulkInput,
  bookShelfBulkInput,
  bookEntryInput,
  defaultFavoritesLayout,
  favoriteExternalId,
  favoriteKind,
  favoritesLayoutInput,
  favoritesLayoutOf,
  preferredEdition,
} from '../../packages/contracts/src/index.js';

const edition = (
  id: string,
  language: string | null,
  pageCount: number | null,
  format: string | null = 'Paperback',
) => ({ id, language, pageCount, format });

describe('default edition of new entries', () => {
  // Light novel: Japanese original, English ebook/audio/paperback, no German edition.
  const lightNovel = [
    edition('ebook', 'eng', 248, 'eBook'),
    edition('audio', 'eng', null, 'eAudiobook'),
    edition('jp', 'jpn', 344, 'Paperback'),
    edition('paper', 'eng', 248, 'Paperback'),
  ];
  it('takes the English edition of a translated light novel, printed with pages first', () => {
    expect(preferredEdition(lightNovel, { locale: 'de', originalLanguage: 'jpn' })?.id).toBe(
      'paper',
    );
    // Unknown original: Hardcover's default (Japanese) edition counts as the original.
    expect(preferredEdition(lightNovel, { locale: 'de', referenceId: 'jp' })?.id).toBe('paper');
  });
  it("prefers the reader's language, then the original language", () => {
    const novel = [
      edition('en', 'eng', 400),
      edition('de', 'ger', 512),
      edition('fr', 'fre', 450, 'Hardcover'),
    ];
    expect(preferredEdition(novel, { locale: 'de' })?.id).toBe('de');
    expect(preferredEdition(novel, { locale: 'it', originalLanguage: 'fre' })?.id).toBe('fr');
    expect(preferredEdition(novel, { locale: 'it', referenceId: 'en' })?.id).toBe('en');
  });
  it('never prefers an audiobook or an edition without pages when another exists', () => {
    const books = [edition('audio', 'ger', null, 'Hörbuch'), edition('print', 'ger', 300)];
    expect(preferredEdition(books, { locale: 'de' })?.id).toBe('print');
    expect(preferredEdition([], { locale: 'de' })).toBeNull();
  });
});

describe('pure favourites and bulk status', () => {
  it('allows an entry without status only as a favourite', () => {
    expect(bookEntryInput.safeParse({ revision: null, status: null, favorite: true }).success).toBe(
      true,
    );
    expect(bookEntryInput.safeParse({ revision: null, status: null }).success).toBe(false);
    expect(bookEntryInput.parse({ revision: null }).status).toBe('PLANNING');
  });
  it('limits bulk updates to distinct known books with a real date', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(
      bookBulkInput.parse({ bookIds: [id], status: 'COMPLETED', date: '2026-12-12' }).dated,
    ).toBe(false);
    expect(
      bookBulkInput.safeParse({ bookIds: [id, id], status: 'COMPLETED', date: '2026-12-12' })
        .success,
    ).toBe(false);
    expect(
      bookBulkInput.safeParse({ bookIds: [id], status: 'COMPLETED', date: '2026-02-30' }).success,
    ).toBe(false);
    expect(
      bookBulkInput.safeParse({ bookIds: [], status: 'PLANNING', date: '2026-12-12' }).success,
    ).toBe(false);
  });
  it('limits bulk editing to one known action for distinct books', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    const valid = (action: unknown, bookIds = [id]) =>
      bookShelfBulkInput.safeParse({ bookIds, action }).success;
    expect(valid({ kind: 'visibility', visibility: 'PUBLIC' })).toBe(true);
    expect(valid({ kind: 'status', status: 'READING', date: '2026-12-12' })).toBe(true);
    expect(valid({ kind: 'list', listId: id })).toBe(true);
    expect(valid({ kind: 'remove' })).toBe(true);
    expect(valid({ kind: 'visibility', visibility: 'EVERYONE' })).toBe(false);
    expect(valid({ kind: 'status', status: 'READING' })).toBe(false);
    expect(valid({ kind: 'remove', visibility: 'PUBLIC' })).toBe(false);
    expect(valid({ kind: 'remove' }, [id, id])).toBe(false);
    expect(valid({ kind: 'remove' }, [])).toBe(false);
  });
  it('accepts Hardcover series as favourites', () => {
    expect(favoriteKind.parse('BOOK_SERIES')).toBe('BOOK_SERIES');
    expect(favoriteExternalId.safeParse('s55082').success).toBe(true);
    expect(favoriteExternalId.safeParse('s0').success).toBe(false);
  });
});

describe('favourite blocks of the profile overview', () => {
  it('keeps the stored order, drops unknown blocks and appends new ones visibly', () => {
    const layout = favoritesLayoutOf({
      blocks: [
        { id: 'books', visible: true },
        { id: 'movies', visible: false },
        { id: 'unknown', visible: true },
        { id: 'books', visible: false },
      ],
    });
    expect(layout.blocks.slice(0, 2)).toEqual([
      { id: 'books', visible: true },
      { id: 'movies', visible: false },
    ]);
    expect(layout.blocks).toHaveLength(defaultFavoritesLayout.blocks.length);
    expect(layout.blocks.find((block) => block.id === 'bookSeries')?.visible).toBe(true);
    expect(favoritesLayoutOf(null)).toEqual(defaultFavoritesLayout);
  });
  it('keeps the ranking switch and defaults it to off', () => {
    expect(favoritesLayoutOf({ blocks: [], ranked: true }).ranked).toBe(true);
    expect(favoritesLayoutOf({ blocks: [], ranked: 'yes' }).ranked).toBe(false);
    expect(favoritesLayoutInput.parse({ blocks: [] }).ranked).toBe(false);
  });
  it('rejects duplicate blocks when saving', () => {
    expect(
      favoritesLayoutInput.safeParse({
        blocks: [
          { id: 'books', visible: true },
          { id: 'books', visible: false },
        ],
      }).success,
    ).toBe(false);
    expect(favoritesLayoutInput.safeParse(defaultFavoritesLayout).success).toBe(true);
  });
});
