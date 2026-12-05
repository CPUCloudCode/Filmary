import { createHash } from 'node:crypto';
import { unzipSync, strFromU8 } from 'fflate';
import { parse } from 'csv-parse/sync';
import readXlsxFile from 'read-excel-file/node';
import type { ImportPayload, TransferOptions } from '@filmary/contracts';

const MAX_ROWS = 10000;
export const MAX_UPLOAD = 10 * 1024 * 1024;
const MAX_EXPANDED = 40 * 1024 * 1024;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const normalizeTitle = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
const headerKey = (value: string) => normalizeTitle(value.trim());
const aliases: Record<string, string> = {
  name: 'title',
  title: 'title',
  titel: 'title',
  film: 'title',
  movie: 'title',
  year: 'year',
  jahr: 'year',
  erscheinungsjahr: 'year',
  type: 'type',
  typ: 'type',
  tmdbid: 'tmdbId',
  imdbid: 'imdbId',
  status: 'status',
  rating: 'rating',
  bewertung: 'rating',
  yourrating: 'rating',
  watchedat: 'watchedAt',
  watcheddate: 'watchedAt',
  gesehenam: 'watchedAt',
  sichtungsdatum: 'watchedAt',
  notes: 'notes',
  notizen: 'notes',
  review: 'review',
  rezension: 'review',
  favorite: 'favorite',
  favorit: 'favorite',
  liked: 'favorite',
  list: 'list',
  liste: 'list',
  tags: 'tags',
  letterboxduri: 'uri',
  url: 'uri',
  date: 'activityDate',
  position: 'position',
  description: 'notes',
};
const statuses: Record<string, ImportPayload['status']> = {
  completed: 'COMPLETED',
  watched: 'COMPLETED',
  gesehen: 'COMPLETED',
  abgeschlossen: 'COMPLETED',
  planning: 'PLANNING',
  watchlist: 'PLANNING',
  geplant: 'PLANNING',
  watching: 'WATCHING',
  schaueich: 'WATCHING',
  onhold: 'ON_HOLD',
  pausiert: 'ON_HOLD',
  dropped: 'DROPPED',
  abgebrochen: 'DROPPED',
  rewatching: 'REWATCHING',
};
function text(value: unknown): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '').trim();
}
function day(value: string): string | null {
  if (!value) return null;
  const german = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value);
  const iso = german
    ? `${german[3]}-${german[2]!.padStart(2, '0')}-${german[1]!.padStart(2, '0')}`
    : value;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(iso) ||
    !Number.isFinite(Date.parse(iso)) ||
    new Date(iso).toISOString().slice(0, 10) !== iso ||
    iso > new Date().toISOString().slice(0, 10)
  )
    throw new Error('Ungültiges Sichtungsdatum; bitte JJJJ-MM-TT oder TT.MM.JJJJ verwenden.');
  return iso;
}
function bool(value: string): boolean {
  if (!value) return false;
  if (/^(true|yes|ja|1|x)$/i.test(value)) return true;
  if (/^(false|no|nein|0)$/i.test(value)) return false;
  throw new Error('Favorit muss ja/nein oder true/false sein.');
}
/** ZIPs are never extracted to disk. Validate declared sizes before allocating output. */
export function boundedZip(bytes: Uint8Array): Record<string, Uint8Array> {
  let total = 0;
  let count = 0;
  return unzipSync(bytes, {
    filter: (file) => {
      count++;
      total += file.originalSize;
      if (
        count > 500 ||
        total > MAX_EXPANDED ||
        file.name.includes('\\') ||
        file.name.startsWith('/') ||
        file.name.split('/').includes('..') ||
        !Number.isSafeInteger(file.originalSize) ||
        file.originalSize < 0
      )
        throw new Error('ZIP überschreitet die Sicherheitsgrenzen (500 Dateien / 40 MB entpackt).');
      return !file.name.endsWith('/');
    },
  });
}
type Table = { name: string; rows: unknown[][] };
function csvTable(name: string, bytes: Uint8Array): Table {
  const content = strFromU8(bytes).replace(/^\uFEFF/, '');
  const first = content.split(/\r?\n/).find((line) => /(?:Name|Title|Titel|tmdb.?id)/i.test(line));
  const delimiter =
    first && (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  return {
    name,
    rows: parse(content, {
      bom: true,
      delimiter,
      skip_empty_lines: true,
      relax_column_count: true,
      max_record_size: 100000,
    }) as unknown[][],
  };
}
export async function parseUpload(bytes: Uint8Array, filename: string, options: TransferOptions) {
  if (!bytes.length || bytes.length > MAX_UPLOAD)
    throw new Error('Datei ist leer oder größer als 10 MB.');
  const warnings: string[] = [];
  let tables: Table[];
  if (/\.xlsx$/i.test(filename)) {
    const archive = boundedZip(bytes);
    for (const [name, data] of Object.entries(archive))
      if (/\.xml$/i.test(name)) {
        const xml = strFromU8(data);
        if (/<!DOCTYPE|<!ENTITY/i.test(xml))
          throw new Error('XML-Dokumenttypen sind in Excel-Imports nicht erlaubt.');
        if (
          /^xl\/worksheets\//i.test(name) &&
          [...xml.matchAll(/<row\b[^>]*\br="(\d+)"/g)].some((match) => Number(match[1]) > 50001)
        )
          throw new Error('Excel: maximal 128 Spalten und 50.000 Datenzeilen pro Blatt.');
        if (/^xl\/worksheets\//i.test(name))
          for (const match of xml.matchAll(/\br="([A-Z]+)(\d+)"/g)) {
            const column = [...match[1]!].reduce((n, char) => n * 26 + char.charCodeAt(0) - 64, 0);
            if (column > 128 || Number(match[2]) > 50001)
              throw new Error('Excel: maximal 128 Spalten und 50.000 Datenzeilen pro Blatt.');
          }
      }
    tables = (await readXlsxFile(Buffer.from(bytes))).map((sheet) => ({
      name: String(sheet.sheet),
      rows: sheet.data,
    }));
    warnings.push(
      'Excel: Alle Tabellenblätter mit Titel-/ID-Spalten werden gelesen. Formeln werden nicht ausgeführt.',
    );
  } else if (/\.zip$/i.test(filename)) {
    const files = boundedZip(bytes);
    tables = Object.entries(files)
      .filter(([name]) => /\.csv$/i.test(name) && !/^(deleted|orphaned|__MACOSX)\//i.test(name))
      .map(([name, data]) => csvTable(name, data));
    const unsupported = Object.keys(files).filter(
      (name) =>
        !/\/$/.test(name) &&
        !/^(watched|diary|ratings|reviews|watchlist|library)\.csv$|^likes\/films\.csv$|^lists\/[^/]+\.csv$/i.test(
          name,
        ),
    );
    if (unsupported.length)
      warnings.push(
        'Nicht als Bibliotheksdaten übernommen: ' + unsupported.join(', ').slice(0, 1000),
      );
  } else if (/\.csv$/i.test(filename)) tables = [csvTable(filename, bytes)];
  else throw new Error('Bitte Letterboxd-ZIP, CSV oder XLSX verwenden.');

  const films = new Map<string, ImportPayload>();
  const seen = new Set<string>();
  let inputRows = 0;
  let rejected = 0;
  // Diary takes precedence over the same view repeated in reviews.csv, regardless of ZIP order.
  tables.sort(
    (a, b) => Number(/^reviews\.csv$/i.test(a.name)) - Number(/^reviews\.csv$/i.test(b.name)),
  );
  const diaryDates = new Set<string>();
  for (const table of tables) {
    const letterboxd = options.source === 'letterboxd';
    if (
      letterboxd &&
      !/^(watched|diary|ratings|reviews|watchlist)\.csv$|^likes\/films\.csv$|^lists\/[^/]+\.csv$/i.test(
        table.name,
      )
    )
      continue;
    const listHeader = /^lists\//i.test(table.name)
      ? table.rows.findIndex((r) => headerKey(text(r[0])) === 'position')
      : -1;
    const headerIndex =
      listHeader >= 0
        ? listHeader
        : table.rows.findIndex((row) =>
            row.some((cell) =>
              ['title', 'tmdbId', 'imdbId'].includes(
                options.columns[text(cell)] ?? aliases[headerKey(text(cell))] ?? '',
              ),
            ),
          );
    if (headerIndex < 0) {
      warnings.push(table.name + ': Keine Titel-/ID-Spalte erkannt.');
      continue;
    }
    const columns = table.rows[headerIndex]!.map(
      (cell) => options.columns[text(cell)] ?? aliases[headerKey(text(cell))] ?? 'ignore',
    );
    const meta = table.rows
      .slice(0, headerIndex)
      .find((row) => row.length >= 5 && text(row[0]).match(/^\d{4}-/));
    const listName = /^lists\//i.test(table.name)
      ? text(meta?.[1]) || table.name.replace(/^lists\//i, '').replace(/\.csv$/i, '')
      : '';
    const listDescription = listName ? text(meta?.[4]) : '';
    if (listDescription.length > 500)
      throw new Error(
        listName + ': Listenbeschreibung überschreitet 500 Zeichen. Bitte vor dem Import kürzen.',
      );
    for (const [offset, cells] of table.rows.slice(headerIndex + 1).entries()) {
      if (cells.every((cell) => !text(cell))) continue;
      if (++inputRows > 50000) throw new Error('Maximal 50.000 Quellzeilen pro Import.');
      try {
        const row: Record<string, string> = {};
        columns.forEach((column, index) => {
          if (column !== 'ignore') row[column] = text(cells[index]);
        });
        // Letterboxd Date is an activity date, never a viewing date.
        const title = row.title ?? '';
        if (!title && !row.tmdbId && !row.imdbId) throw new Error('Titel oder externe ID fehlt.');
        if (title.length > 500) throw new Error('Titel ist zu lang.');
        const year = row.year ? Number(row.year) : null;
        if (
          year !== null &&
          (!Number.isInteger(year) || year < 1870 || year > new Date().getUTCFullYear() + 10)
        )
          throw new Error('Ungültiges Erscheinungsjahr.');
        const type = /^(tv|show|series|serie)$/i.test(row.type ?? '') ? 'TV' : 'MOVIE';
        if (row.type && !/^(movie|film|tv|show|series|serie)$/i.test(row.type))
          throw new Error('Typ muss MOVIE oder TV sein.');
        if (row.tmdbId && !/^[1-9]\d{0,10}$/.test(row.tmdbId))
          throw new Error('Ungültige TMDB-ID.');
        if (row.imdbId && !/^tt\d{5,12}$/.test(row.imdbId)) throw new Error('Ungültige IMDb-ID.');
        const key =
          type +
          ':' +
          (row.uri ||
            (row.tmdbId ? 'tmdb:' + row.tmdbId : row.imdbId || normalizeTitle(title) + ':' + year));
        let film = films.get(key);
        if (!film) {
          if (films.size >= MAX_ROWS) throw new Error('Maximal 10.000 Titel pro Import.');
          film = {
            title: title || row.tmdbId || row.imdbId!,
            year,
            type,
            ...(row.tmdbId ? { tmdbId: row.tmdbId } : {}),
            ...(row.imdbId ? { imdbId: row.imdbId } : {}),
            sourceKey: hash(key),
            status: letterboxd ? 'PLANNING' : options.defaultStatus,
            favorite: false,
            notes: '',
            providedFields: [],
            reviews: [],
            watches: [],
            lists: [],
          };
        }
        const rating = row.rating ? Number(row.rating.replace(',', '.')) : undefined;
        const scale = letterboxd ? 5 : Number(options.ratingScale);
        if (rating !== undefined && (!Number.isFinite(rating) || rating < 0 || rating > scale))
          throw new Error('Bewertung passt nicht zur gewählten Skala.');
        const watchedAt = day(row.watchedAt ?? '');
        const reviewedAt = letterboxd && row.review ? day(row.activityDate ?? '') : null;
        const favorite = bool(row.favorite ?? '');
        const status = row.status ? statuses[normalizeTitle(row.status)] : undefined;
        if (row.status && !status) throw new Error('Unbekannter Status.');
        if ((row.notes?.length ?? 0) > 10000 || (row.review?.length ?? 0) > 12000)
          throw new Error('Notiz/Rezension ist zu lang.');
        const list = (listName || row.list || '').trim();
        if (list.length > 100) throw new Error('Listenname ist länger als 100 Zeichen.');
        const position = row.position ? Number(row.position) - 1 : null;
        if (position !== null && (!Number.isInteger(position) || position < 0 || position > 50000))
          throw new Error('Ungültige Listenposition.');
        films.set(key, film);
        if (rating && film.rating === undefined)
          film.rating = Math.max(1, Math.round((rating / scale) * 100));
        film.favorite ||= favorite || /^likes\/films\.csv$/i.test(table.name);
        if (row.favorite || /^likes\/films\.csv$/i.test(table.name))
          if (!film.providedFields!.includes('favorite')) film.providedFields!.push('favorite');
        if (row.notes && !film.notes.split('\n\n').includes(row.notes))
          film.notes += (film.notes ? '\n\n' : '') + row.notes;
        if (row.tags && !film.notes.includes('Tags: ' + row.tags))
          film.notes += (film.notes ? '\n' : '') + 'Tags: ' + row.tags;
        if (row.review && !film.reviews.some((r) => r.body === row.review))
          film.reviews.push({ body: row.review, date: reviewedAt });
        if (list && !film.lists.includes(list)) film.lists.push(list);
        if (list) {
          film.listMetadata ??= {};
          film.listMetadata[list] = { description: listDescription, position };
        }
        const watched = letterboxd
          ? /^(watched|diary|reviews|ratings)\.csv$/i.test(table.name)
          : (status ?? options.defaultStatus) === 'COMPLETED' || !!watchedAt;
        if (watched) film.status = 'COMPLETED';
        else if (status) film.status = status;
        if (!letterboxd || watched || status || /^watchlist\.csv$/i.test(table.name))
          if (!film.providedFields!.includes('status')) film.providedFields!.push('status');
        if (watched) {
          const signature = table.name + ':' + hash(JSON.stringify(cells));
          // Do not duplicate a diary event represented again by reviews.csv.
          const duplicateReview =
            letterboxd &&
            /^reviews\.csv$/i.test(table.name) &&
            diaryDates.has(key + ':' + watchedAt);
          if (
            (!seen.has(signature) || (letterboxd && /^diary\.csv$/i.test(table.name))) &&
            !duplicateReview
          ) {
            seen.add(signature);
            if (letterboxd && /^diary\.csv$/i.test(table.name))
              diaryDates.add(key + ':' + watchedAt);
            if (watchedAt) film.watches.push({ date: watchedAt, key: '' });
            else if (!film.watches.some((w) => w.date === null))
              film.watches.push({ date: null, key: 'undated' });
          }
        }
      } catch (error) {
        if (error instanceof Error && error.message.includes('10.000')) throw error;
        rejected++;
        if (warnings.length < 100)
          warnings.push(
            `${table.name}, Zeile ${headerIndex + offset + 2}: ${error instanceof Error ? error.message : 'Ungültige Zeile.'}`,
          );
      }
    }
  }
  for (const film of films.values()) {
    if (film.type === 'TV' && film.watches.length) {
      film.watches = [];
      warnings.push(
        film.title +
          ': Serienstatus übernommen; ohne Episodenangaben werden keine Episodensichtungen erfunden.',
      );
    }
    if (film.watches.some((w) => w.date !== null))
      film.watches = film.watches.filter((w) => w.date !== null);
    const occurrences = new Map<string, number>();
    for (const watch of film.watches) {
      const date = watch.date ?? 'undated';
      const count = (occurrences.get(date) ?? 0) + 1;
      occurrences.set(date, count);
      watch.key = date + ':' + count;
    }
    if (film.reviews.length > 1)
      film.notes +=
        '\n' +
        film.reviews
          .slice(1)
          .map((r) => 'Weitere Rezension:\n' + r.body)
          .join('\n\n');
    if (film.notes.length > 10000)
      throw new Error(
        film.title + ': Zusammengeführte Notizen überschreiten 10.000 Zeichen. Bitte aufteilen.',
      );
  }
  if (!films.size)
    throw new Error('Keine importierbaren Titel gefunden. ' + warnings.slice(0, 3).join(' '));
  if (rejected)
    warnings.unshift(
      `${rejected} ungültige Quellzeilen wurden ausgelassen. Bitte vor Bestätigung prüfen.`,
    );
  return { rows: [...films.values()], warnings: warnings.slice(0, 100), inputRows, rejected };
}
