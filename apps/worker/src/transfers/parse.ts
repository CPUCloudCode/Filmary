import { unzipSync, strFromU8 } from 'fflate';
import { gunzipSync } from 'node:zlib';
import { parse } from 'csv-parse/sync';
import readXlsxFile from 'read-excel-file/node';
import type { ImportPayload, TransferOptions } from '@taleshelf/contracts';
import { finalizeEpisodes, hash, normalizeTitle } from './collect.js';
import { parseTrakt } from './trakt.js';
import { parseTaleshelfArchive, type ArchiveExtra } from './archive.js';
import { parseNetflix } from './netflix.js';

export { normalizeTitle };

const MAX_ROWS = 10000;
export const MAX_UPLOAD = 10 * 1024 * 1024;
const MAX_EXPANDED = 40 * 1024 * 1024;
/** JSON exports (Trakt, Taleshelf archives) compress well; they may expand further. */
const MAX_EXPANDED_JSON = 120 * 1024 * 1024;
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
  season: 'season',
  seasonnumber: 'season',
  staffel: 'season',
  staffelnummer: 'season',
  episode: 'episode',
  episodenumber: 'episode',
  folge: 'episode',
  folgennummer: 'episode',
  episodennummer: 'episode',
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
/**
 * Viewing date of a spreadsheet row: a day, or only a month (`2021-03`, `03.2021`) or a year
 * (`2021`) for inexact dates. Inexact dates keep the first day of the period.
 */
function viewingDay(value: string): { date: string; precision?: 'MONTH' | 'YEAR' } | null {
  const year = /^(\d{4})$/.exec(value);
  const month = /^(\d{4})-(\d{1,2})$/.exec(value) ?? /^(\d{1,2})[./](\d{4})$/.exec(value);
  if (year || month) {
    const y = Number(year ? year[1] : /^\d{4}/.test(value) ? month![1] : month![2]);
    const m = year ? 1 : Number(/^\d{4}/.test(value) ? month![2] : month![1]);
    const date = `${y}-${String(m).padStart(2, '0')}-01`;
    if (y < 1900 || m < 1 || m > 12 || date > new Date().toISOString().slice(0, 10))
      throw new Error('Ungültiges Sichtungsdatum.');
    return { date, precision: year ? 'YEAR' : 'MONTH' };
  }
  const date = day(value);
  return date ? { date } : null;
}
function bool(value: string): boolean {
  if (!value) return false;
  if (/^(true|yes|ja|1|x)$/i.test(value)) return true;
  if (/^(false|no|nein|0)$/i.test(value)) return false;
  throw new Error('Favorit muss ja/nein oder true/false sein.');
}
/** ZIPs are never extracted to disk. Validate declared sizes before allocating output. */
/**
 * Episode reference of a spreadsheet row: separate season/episode columns or a combined value in
 * the episode column (`S01E02`, `1x02`). Season 0 holds TMDB specials.
 */
function episodeRef(season: string, episode: string): { season: number; number?: number } | null {
  if (!season && !episode) return null;
  const combined =
    /^s(\d{1,3})\s*e(\d{1,4})$/i.exec(episode) ?? /^(\d{1,3})x(\d{1,4})$/i.exec(episode);
  const seasonNumber = combined ? Number(combined[1]) : Number(season);
  const number = combined ? Number(combined[2]) : episode ? Number(episode) : undefined;
  if (!season && !combined) throw new Error('Staffelnummer fehlt.');
  if (!Number.isInteger(seasonNumber) || seasonNumber < 0 || seasonNumber > 999)
    throw new Error('Ungültige Staffelnummer.');
  if (number !== undefined && (!Number.isInteger(number) || number < 1 || number > 9999))
    throw new Error('Ungültige Folgennummer (Zahl, S01E02 oder 1x02).');
  return number === undefined ? { season: seasonNumber } : { season: seasonNumber, number };
}

export function boundedZip(bytes: Uint8Array, limit = MAX_EXPANDED): Record<string, Uint8Array> {
  let total = 0;
  let count = 0;
  return unzipSync(bytes, {
    filter: (file) => {
      count++;
      total += file.originalSize;
      if (
        count > 500 ||
        total > limit ||
        file.name.includes('\\') ||
        file.name.startsWith('/') ||
        file.name.split('/').includes('..') ||
        !Number.isSafeInteger(file.originalSize) ||
        file.originalSize < 0
      )
        throw new Error(
          `ZIP überschreitet die Sicherheitsgrenzen (500 Dateien / ${Math.round(limit / 1048576)} MB entpackt).`,
        );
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
export interface ParsedUpload {
  rows: ImportPayload[];
  warnings: string[];
  inputRows: number;
  rejected: number;
  /** Taleshelf archives: restorable data beyond titles. */
  extras?: ArchiveExtra[];
}

export async function parseUpload(
  bytes: Uint8Array,
  filename: string,
  options: TransferOptions,
): Promise<ParsedUpload> {
  if (!bytes.length || bytes.length > MAX_UPLOAD)
    throw new Error('Datei ist leer oder größer als 10 MB.');
  if (options.source === 'goodreads')
    throw new Error('Goodreads-Importe werden im Buchkontext der API verarbeitet.');
  if (options.source === 'trakt') {
    if (/\.json$/i.test(filename)) return parseTrakt([{ name: filename, data: bytes }]);
    // Built by the API from the Trakt account connection (compressed JSON).
    if (/\.json\.gz$/i.test(filename))
      return parseTrakt([
        {
          name: filename.replace(/\.gz$/i, ''),
          data: new Uint8Array(gunzipSync(bytes, { maxOutputLength: MAX_EXPANDED_JSON })),
        },
      ]);
    if (!/\.zip$/i.test(filename))
      throw new Error('Bitte den Trakt-Export als ZIP oder JSON hochladen.');
    const files = boundedZip(bytes, MAX_EXPANDED_JSON);
    return parseTrakt(
      Object.entries(files)
        .filter(([name]) => /\.json$/i.test(name) && !/^__MACOSX\//.test(name))
        .map(([name, data]) => ({ name, data })),
    );
  }
  if (options.source === 'netflix') {
    if (!/\.csv$/i.test(filename))
      throw new Error(
        'Bitte den Netflix-Titelverlauf als CSV hochladen (NetflixViewingHistory.csv).',
      );
    return parseNetflix(bytes);
  }
  if (options.source === 'taleshelf') {
    if (/\.json$/i.test(filename)) return parseTaleshelfArchive(bytes);
    if (!/\.zip$/i.test(filename))
      throw new Error('Bitte das Taleshelf-Archiv als ZIP oder taleshelf.json hochladen.');
    const files = boundedZip(bytes, MAX_EXPANDED_JSON);
    const archive = Object.entries(files).find(([name]) =>
      /(^|\/)(taleshelf|filmary)\.json$/i.test(name),
    );
    if (!archive) throw new Error('Das ZIP enthält keine taleshelf.json.');
    return parseTaleshelfArchive(archive[1]);
  }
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
        const ref = episodeRef(row.season ?? '', row.episode ?? '');
        const type = ref || /^(tv|show|series|serie)$/i.test(row.type ?? '') ? 'TV' : 'MOVIE';
        if (row.type && !/^(movie|film|tv|show|series|serie)$/i.test(row.type))
          throw new Error('Typ muss MOVIE oder TV sein.');
        if (ref && /^(movie|film)$/i.test(row.type ?? ''))
          throw new Error('Staffel/Folge gibt es nur bei Serien.');
        if (ref && ref.number === undefined && !row.rating)
          throw new Error('Folgennummer fehlt (nur Staffelwertungen brauchen keine).');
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
        const viewing = viewingDay(row.watchedAt ?? '');
        const watchedAt = viewing?.date ?? null;
        const inexact = viewing?.precision ? { precision: viewing.precision } : {};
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
        if (ref) {
          // An episode row is one viewing of that episode; its rating belongs to the episode or
          // season, while status, favourite, notes and lists still describe the series.
          const value = rating ? Math.max(1, Math.round((rating / scale) * 100)) : undefined;
          if (ref.number === undefined) {
            if (value && !film.seasonRatings?.some((r) => r.season === ref.season))
              (film.seasonRatings ??= []).push({ season: ref.season, rating: value });
          } else {
            const signature = table.name + ':' + hash(JSON.stringify(cells));
            if (!seen.has(signature))
              (film.episodes ??= []).push({
                season: ref.season,
                number: ref.number,
                date: watchedAt,
                ...inexact,
                key: '',
              });
            seen.add(signature);
            if (
              value &&
              !film.episodeRatings?.some((r) => r.season === ref.season && r.number === ref.number)
            )
              (film.episodeRatings ??= []).push({
                season: ref.season,
                number: ref.number,
                rating: value,
              });
          }
          if (status) {
            film.status = status;
            if (!film.providedFields!.includes('status')) film.providedFields!.push('status');
          } else if (!film.providedFields!.includes('status')) film.status = 'WATCHING';
          film.favorite ||= favorite;
          if (row.favorite && !film.providedFields!.includes('favorite'))
            film.providedFields!.push('favorite');
          if (row.notes && !film.notes.split('\n\n').includes(row.notes))
            film.notes += (film.notes ? '\n\n' : '') + row.notes;
          if (list && !film.lists.includes(list)) film.lists.push(list);
          continue;
        }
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
            if (watchedAt) film.watches.push({ date: watchedAt, ...inexact, key: '' });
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
    finalizeEpisodes(film);
    if (film.type === 'TV' && film.watches.length) {
      film.watches = [];
      if (!film.episodes?.length)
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
