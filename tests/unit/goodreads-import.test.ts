import { describe, expect, it } from 'vitest';
import {
  goodreadsTitle,
  parseGoodreads,
  sameGoodreadsBook,
} from '../../apps/api/src/transfers/goodreads-parse.js';

const header =
  'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies';
const csv = (...rows: string[][]) =>
  new TextEncoder().encode(
    '\uFEFF' +
      header +
      '\r\n' +
      rows
        .map((row) => row.map((field) => '"' + field.replaceAll('"', '""') + '"').join(','))
        .join('\r\n'),
  );
const row = (
  id: string,
  title: string,
  isbn: string,
  isbn13: string,
  rating: string,
  shelf: string,
  dateRead = '',
  shelves = shelf,
  notes = '',
  review = '',
  count = '1',
) => [
  id,
  title,
  'J.K. Rowling',
  'Rowling, J.K.',
  'Mary GrandPré',
  isbn,
  isbn13,
  rating,
  'Scholastic',
  'Hardcover',
  '784',
  '2007',
  '2007',
  dateRead,
  '2026/12/21',
  shelves,
  '',
  shelf,
  review,
  'true',
  notes,
  count,
  '0',
];

describe('Goodreads CSV import', () => {
  it('reads the real Goodreads column format, spreadsheet-protected ISBNs, empty ISBNs and shelf statuses', () => {
    const result = parseGoodreads(
      csv(
        row(
          '1',
          'Harry Potter and the Deathly Hallows (Harry Potter, #7)',
          '="0545010225"',
          '="9780545010221"',
          '0',
          'to-read',
        ),
        row(
          '2',
          'Harry Potter and the Goblet of Fire (Harry Potter, #4)',
          '=""',
          '=""',
          '0',
          'currently-reading',
        ),
        row(
          '3',
          'A book, with punctuation',
          '',
          '',
          '5',
          'read',
          '2020/02/29',
          'read, favourites, book-club',
          'Private, note\nsecond line',
          'A "quoted" review\nsecond line',
          '3',
        ),
      ),
    );
    expect(result.warnings).toEqual([]);
    expect(result.rows[0]).toMatchObject({
      isbns: ['9780545010221'],
      status: 'PLANNING',
      completedAt: null,
      addedAt: '2026-12-21',
      shelves: [],
    });
    expect(result.rows[0]!.rating).toBeUndefined();
    expect(result.rows[1]).toMatchObject({ isbns: [], status: 'READING', completedAt: null });
    expect(result.rows[2]).toMatchObject({
      status: 'COMPLETED',
      rating: 100,
      rereadCount: 2,
      completedAt: '2020-02-29',
      notes: 'Private, note\nsecond line',
      review: 'A "quoted" review\nsecond line',
      spoiler: true,
      shelves: ['favourites', 'book-club'],
    });
  });
  it('reports incorrect values and repeated source book IDs without inventing reading dates', () => {
    const result = parseGoodreads(
      csv(
        row('1', 'A Book', 'bad', '', '6', 'read', '2021/02/29'),
        row('1', 'A Book', '', '', '5', 'read'),
      ),
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ isbns: [], completedAt: null });
    expect(result.rows[0]!.rating).toBeUndefined();
    expect(result.warnings).toHaveLength(4);
    expect(() =>
      parseGoodreads(new TextEncoder().encode('Title,Date\nExample,2020-01-01')),
    ).toThrow(/Goodreads/);
  });
  it('matches a series title using the full author and original year', () => {
    const payload = parseGoodreads(
      csv(
        row('1', 'Harry Potter and the Deathly Hallows (Harry Potter, #7)', '', '', '0', 'to-read'),
      ),
    ).rows[0]!;
    const match = {
      title: goodreadsTitle(payload.title),
      authors: ['J. K. Rowling'],
      firstPublishedYear: 2007,
    };
    expect(sameGoodreadsBook(payload, match)).toBe(true);
    expect(sameGoodreadsBook(payload, { ...match, authors: ['Other Rowling'] })).toBe(false);
    expect(sameGoodreadsBook(payload, { ...match, firstPublishedYear: 2010 })).toBe(false);
  });
});
