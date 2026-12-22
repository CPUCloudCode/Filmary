import { parse } from 'csv-parse/sync';
import { canonicalIsbn, type BookImportPayload } from '@taleshelf/contracts';

const statuses: Record<string, BookImportPayload['status']> = {
  'to-read': 'PLANNING',
  'currently-reading': 'READING',
  read: 'COMPLETED',
  'did-not-finish': 'DROPPED',
  abandoned: 'DROPPED',
  dnf: 'DROPPED',
  'on-hold': 'ON_HOLD',
  paused: 'ON_HOLD',
  rereading: 'REREADING',
  're-reading': 'REREADING',
};

/** Goodreads adds the series to the title in parentheses, e.g. (Harry Potter, #7). */
export const goodreadsTitle = (title: string) =>
  title.replace(/\s*\([^()]+,\s*#[^()]+\)\s*$/, '').trim();
const clean = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
export function sameGoodreadsBook(
  payload: BookImportPayload,
  candidate: {
    title: string;
    subtitle?: string | null;
    authors: string[];
    firstPublishedYear: number | null;
    preferredEdition?: { title: string } | null;
  },
) {
  const authorKey = (name: string) => clean(name.replace(/^([^,]+),\s*(.+)$/, '$2 $1'));
  const titles = [
    candidate.title,
    candidate.subtitle ? `${candidate.title}: ${candidate.subtitle}` : '',
    candidate.preferredEdition?.title ?? '',
  ];
  return (
    titles.some(
      (title) => title && clean(goodreadsTitle(payload.title)) === clean(goodreadsTitle(title)),
    ) &&
    candidate.authors.some((author) => authorKey(author) === authorKey(payload.author)) &&
    (!payload.year ||
      !candidate.firstPublishedYear ||
      payload.year === candidate.firstPublishedYear)
  );
}

export function parseGoodreads(bytes: Uint8Array) {
  const warnings: string[] = [];
  const warn = (message: string) => {
    if (warnings.length < 100) warnings.push(message);
  };
  const records = parse(Buffer.from(bytes), {
    bom: true,
    skip_empty_lines: true,
    trim: true,
    columns: (header: string[]) => {
      if (
        !['Title', 'Author', 'Exclusive Shelf', 'ISBN13', 'My Rating'].every((name) =>
          header.includes(name),
        )
      )
        throw new Error('Bitte den originalen Goodreads-Bibliotheksexport (CSV) hochladen.');
      if (new Set(header).size !== header.length) throw new Error('Doppelte CSV-Spalten.');
      return header;
    },
    max_record_size: 1024 * 1024,
  }) as Record<string, string>[];
  if (records.length > 5000) throw new Error('Maximal 5.000 Bücher pro Goodreads-Import.');
  const rows = new Map<string, BookImportPayload>();
  for (const [index, record] of records.entries()) {
    const line = index + 2;
    const title = record.Title?.trim().slice(0, 500);
    const author = record.Author?.trim().slice(0, 500);
    const shelf = record['Exclusive Shelf']?.toLowerCase();
    const knownStatus = shelf && Object.hasOwn(statuses, shelf) ? statuses[shelf] : undefined;
    if (!title || !author || !shelf) {
      warn(`Zeile ${line}: Titel, Autor oder exklusives Regal fehlt. Übersprungen.`);
      continue;
    }
    const status = knownStatus ?? 'PLANNING';
    if (!knownStatus)
      warn(
        `Zeile ${line}: Eigenes exklusives Regal wird als Liste übernommen, Lesestatus Geplant.`,
      );
    function integer(field: string, min: number, max: number) {
      const raw = record[field];
      if (!raw) return undefined;
      const value = Number(raw);
      if (/^\d+$/.test(raw) && Number.isInteger(value) && value >= min && value <= max)
        return value;
      warn(`Zeile ${line}: Ungültiger Wert für ${field}.`);
      return undefined;
    }
    function date(field: string) {
      if (!record[field]) return null;
      const parts = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(record[field]);
      const value = parts
        ? `${parts[1]}-${parts[2]!.padStart(2, '0')}-${parts[3]!.padStart(2, '0')}`
        : '';
      if (
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        Number.isFinite(Date.parse(value)) &&
        new Date(value).toISOString().slice(0, 10) === value
      )
        return value;
      warn(`Zeile ${line}: Ungültiges Datum in ${field}.`);
      return null;
    }
    const isbns = [
      ...new Set(
        [record.ISBN13, record.ISBN].flatMap((raw) => {
          const value = (raw ?? '')
            .replace(/^="(.*)"$/, '$1')
            .replace(/^'/, '')
            .trim();
          if (!value) return [];
          const isbn = canonicalIsbn(value);
          if (!isbn) warn(`Zeile ${line}: Ungültige ISBN, Buch wird über Titel und Autor gesucht.`);
          return isbn ? [isbn] : [];
        }),
      ),
    ];
    const year = integer('Original Publication Year', 1, 9999) ?? null;
    const stars = integer('My Rating', 0, 5);
    const reads = integer('Read Count', 0, 10001);
    const shelves = [
      ...new Set(
        [
          ...(record.Bookshelves ?? '').split(','),
          ...(!knownStatus ? [record['Exclusive Shelf']!] : []),
        ]
          .map((name) => name.trim().slice(0, 120))
          .filter(
            (name) =>
              name &&
              !['read', 'to-read', 'currently-reading', ...(knownStatus ? [shelf] : [])].includes(
                name.toLowerCase(),
              ),
          ),
      ),
    ];
    if (shelves.length > 100) warn(`Zeile ${line}: Höchstens 100 eigene Regale pro Buch.`);
    const sourceKey =
      record['Book Id'] || isbns[0] || `${clean(title)}:${clean(author)}:${year ?? ''}`;
    if (rows.has(sourceKey)) {
      warn(`Zeile ${line}: Doppeltes Buch im Export. Erste Zeile wird verwendet.`);
      continue;
    }
    if (
      (record['Private Notes']?.length ?? 0) > 10000 ||
      (record['My Review']?.length ?? 0) > 12000
    )
      warn(`Zeile ${line}: Notiz oder Rezension wurde auf die Taleshelf-Textlänge gekürzt.`);
    rows.set(sourceKey, {
      title,
      author,
      year,
      sourceKey,
      isbns,
      status,
      ...(stars ? { rating: stars * 20 } : {}),
      totalPages: integer('Number of Pages', 1, 100000) ?? null,
      ...(reads !== undefined ? { rereadCount: Math.max(0, reads - 1) } : {}),
      completedAt: status === 'COMPLETED' ? date('Date Read') : null,
      addedAt: date('Date Added'),
      notes: (record['Private Notes'] ?? '').trim().slice(0, 10000),
      review: (record['My Review'] ?? '').trim().slice(0, 12000),
      spoiler: /^(true|yes|1)$/i.test(record.Spoiler ?? ''),
      shelves: shelves.slice(0, 100),
    });
  }
  if (!rows.size) throw new Error('Die Datei enthält keine importierbaren Goodreads-Bücher.');
  return { rows: [...rows.values()], warnings };
}
