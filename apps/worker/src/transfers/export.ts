import { zipSync, strToU8 } from 'fflate';
import { exportOptions, type ExportOptions } from '@filmary/contracts';

type Row = Record<string, unknown>;
export type ExportSnapshot = Record<string, Row[] | Row | string>;
type Files = Record<string, Uint8Array>;
type MediaRow = Row & { type: 'MOVIE' | 'TV'; references: Row[] };

/** Neutralize spreadsheet formulas in CSV, while preserving the exact values in JSON. */
export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[\s]*[=+@\-\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

function csvFiles(
  files: Files,
  name: string,
  header: string[],
  rows: unknown[][],
  { limit = Infinity, bom = '', cell = csvCell } = {},
) {
  const first = bom + header.join(',') + '\r\n';
  let lines = [first];
  let size = Buffer.byteLength(first);
  let part = 1;
  for (const row of rows) {
    const line = row.map(cell).join(',') + '\r\n';
    const bytes = Buffer.byteLength(line);
    if (size + bytes > limit && lines.length > 1) {
      files[name + '-' + part++ + '.csv'] = strToU8(lines.join(''));
      lines = [first];
      size = Buffer.byteLength(first);
    }
    lines.push(line);
    size += bytes;
  }
  files[name + (part > 1 ? '-' + part : '') + '.csv'] = strToU8(lines.join(''));
}

function index(rows: Row[], field: string) {
  return new Map(rows.map((row) => [row[field], row]));
}

function group(rows: Row[], field: string) {
  const groups = new Map<unknown, Row[]>();
  for (const row of rows) {
    const key = row[field];
    const existing = groups.get(key);
    if (existing) existing.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

function findReference(media: MediaRow, provider: string) {
  return media.references.find((ref) => ref.provider === provider)?.externalId;
}

function releaseYear(media: MediaRow) {
  return String(media.releaseDate ?? '').slice(0, 4);
}

function score(value: unknown, scale: number) {
  return typeof value === 'number' ? Math.max(1, Math.round((value * scale) / 100)) : '';
}

function realDate(watch: Row | undefined) {
  return !watch?.backfill && typeof watch?.watchedAt === 'string' ? watch.watchedAt : undefined;
}

function viewingDay(timeZone: unknown) {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('sv-SE', { timeZone: String(timeZone ?? 'UTC') });
  } catch {
    formatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'UTC' });
  }
  return (watchedAt: string | undefined) =>
    watchedAt ? formatter.format(new Date(watchedAt)) : '';
}

function library(data: ExportSnapshot) {
  const all = (key: string) => (Array.isArray(data[key]) ? data[key] : []) as Row[];
  return {
    all,
    media: all('Media') as MediaRow[],
    entries: index(all('UserMediaEntry'), 'mediaId'),
    reviews: index(all('Review'), 'mediaId'),
    watches: group(
      all('WatchEvent')
        .slice()
        .sort((a, b) => Date.parse(String(a.watchedAt)) - Date.parse(String(b.watchedAt))),
      'mediaId',
    ),
    day: viewingDay(data._timeZone),
  };
}
type Library = ReturnType<typeof library>;

function spreadsheet(files: Files, lib: Library) {
  const listNames = index(lib.all('CustomList'), 'id');
  const memberships = group(lib.all('CustomListItem'), 'mediaId');
  const rows: unknown[][] = [];
  for (const media of lib.media) {
    const entry = lib.entries.get(media.id);
    if (!entry) continue;
    const watches = (lib.watches.get(media.id) ?? []).filter((row) => !row.episodeId);
    const lists = memberships.get(media.id) ?? [];
    for (let i = 0; i < Math.max(1, watches.length, lists.length); i++) {
      rows.push([
        media.title,
        releaseYear(media),
        media.type,
        findReference(media, 'tmdb'),
        entry.status,
        entry.rating,
        lib.day(realDate(watches[i])),
        entry.favorite,
        entry.notes,
        i === 0 ? lib.reviews.get(media.id)?.body : '',
        listNames.get(lists[i]?.listId)?.name,
      ]);
    }
  }
  csvFiles(
    files,
    'library',
    [
      'Title',
      'Year',
      'Type',
      'TMDB ID',
      'Status',
      'Rating',
      'Watched Date',
      'Favorite',
      'Notes',
      'Review',
      'List',
    ],
    rows,
    { bom: '\uFEFF' },
  );
}

function letterboxd(files: Files, lib: Library, options: ExportOptions) {
  const titleHeader = ['Title', 'Year', 'tmdbID'];
  const titleRow = (media: MediaRow) => [
    media.title,
    releaseYear(media),
    findReference(media, 'tmdb'),
  ];
  // Letterboxd's importer documents backslash-escaped quotes in quoted fields.
  const cell = (value: unknown) =>
    '"' + csvCell(value).slice(1, -1).replace(/\\/g, '\\\\').replace(/""/g, '\\"') + '"';
  const csvOptions = { limit: 1_000_000, cell };
  const movies = lib.media.filter((media) => media.type === 'MOVIE');
  if (options.sections.includes('movies')) {
    const activity: unknown[][] = [];
    const watchlist: unknown[][] = [];
    for (const movie of movies) {
      const entry = lib.entries.get(movie.id);
      if (entry?.status === 'PLANNING') watchlist.push(titleRow(movie));
      const watches = (lib.watches.get(movie.id) ?? []).filter((row) => !row.episodeId);
      if (!watches.length && entry?.status !== 'COMPLETED' && entry?.status !== 'REWATCHING')
        continue;
      const halfStars = score(entry?.rating, 10);
      const rating = halfStars === '' ? '' : halfStars / 2;
      const review = lib.reviews.get(movie.id);
      const reviewText =
        review?.published && review.visibility === 'PUBLIC' && !review.hiddenAt && !review.spoiler
          ? String(review.body ?? '')
              .replaceAll('&', '&amp;')
              .replaceAll('<', '&lt;')
              .replaceAll('>', '&gt;')
              .replace(/\r?\n/g, '<br>')
          : '';
      const dates = [...new Set(watches.map((watch) => lib.day(realDate(watch))).filter(Boolean))];
      for (const [i, date] of dates.entries()) {
        activity.push([...titleRow(movie), rating, date, i > 0, '']);
      }
      if (!dates.length || reviewText)
        activity.push([...titleRow(movie), rating, '', '', reviewText]);
    }
    csvFiles(
      files,
      'letterboxd/activity',
      [...titleHeader, 'Rating', 'WatchedDate', 'Rewatch', 'Review'],
      activity,
      csvOptions,
    );
    csvFiles(files, 'letterboxd/watchlist', titleHeader, watchlist, csvOptions);
  }
  if (options.sections.includes('lists')) {
    const members = group(lib.all('CustomListItem'), 'listId');
    const byId = index(movies, 'id');
    const names: string[] = [];
    for (const list of lib.all('CustomList')) {
      const rows = (members.get(list.id) ?? []).flatMap((item) => {
        const movie = byId.get(item.mediaId) as MediaRow | undefined;
        return movie ? [titleRow(movie)] : [];
      });
      if (!rows.length) continue;
      const name = 'list-' + (names.length + 1);
      names.push([name + ': ' + String(list.name), list.description].filter(Boolean).join('\n'));
      csvFiles(files, 'letterboxd/lists/' + name, titleHeader, rows, csvOptions);
    }
    if (names.length) files['letterboxd/lists/README.txt'] = strToU8(names.join('\n\n'));
  }
}

const simklStatus = new Map([
  ['PLANNING', 'plan to watch'],
  ['WATCHING', 'watching'],
  ['REWATCHING', 'watching'],
  ['COMPLETED', 'completed'],
  ['ON_HOLD', 'on hold'],
  ['DROPPED', 'dropped'],
]);

function simkl(files: Files, lib: Library) {
  const episodes = index(lib.all('Episode'), 'id');
  const last = new Map<unknown, { season: number; number: number }>();
  for (const progress of lib.all('EpisodeProgress')) {
    const episode = episodes.get(progress.episodeId);
    if (!episode) continue;
    const season = Number(episode.seasonNumber);
    const number = Number(episode.number);
    if (season < 1 || number < 1) continue;
    const previous = last.get(episode.mediaId);
    if (
      !previous ||
      season > previous.season ||
      (season === previous.season && number > previous.number)
    )
      last.set(episode.mediaId, { season, number });
  }
  const pad = (value: number) => String(value).padStart(2, '0');
  const rows = lib.media.flatMap((media) => {
    const entry = lib.entries.get(media.id);
    const watches = lib.watches.get(media.id) ?? [];
    const date = watches.map(realDate).filter(Boolean).at(-1);
    const status =
      simklStatus.get(String(entry?.status)) ??
      (watches.length && media.type === 'MOVIE' ? 'completed' : '');
    const progress = last.get(media.id);
    const rating = score(entry?.rating, 10);
    if (!status && !date && !progress && rating === '') return [];
    return [
      [
        media.type.toLowerCase(),
        findReference(media, 'tmdb'),
        media.title,
        releaseYear(media),
        progress ? 'S' + pad(progress.season) + 'E' + pad(progress.number) : '',
        status,
        date ? new Date(date).toISOString().slice(0, 10).split('-').reverse().join('-') : '',
        rating,
      ],
    ];
  });
  csvFiles(
    files,
    'simkl',
    ['Type', 'TMDB_ID', 'Title', 'Year', 'LastEpWatched', 'Watchlist', 'WatchedDate', 'Rating'],
    rows,
    { limit: 5_000_000 },
  );
}

const bookShelf = new Map([
  ['PLANNING', 'to-read'],
  ['READING', 'currently-reading'],
  ['REREADING', 'currently-reading'],
  ['ON_HOLD', 'currently-reading'],
  ['COMPLETED', 'read'],
  ['DROPPED', 'did-not-finish'],
]);

function goodreads(files: Files, lib: Library) {
  const works = index(lib.all('BookWork'), 'id');
  const editions = index(lib.all('BookEdition'), 'id');
  const byWork = group(lib.all('BookEdition'), 'workId');
  const shelves = index(lib.all('BookList'), 'id');
  const memberships = group(lib.all('BookListItem'), 'workId');
  const date = (value: unknown) =>
    String(value ?? '')
      .slice(0, 10)
      .replaceAll('-', '/');
  const rows = lib.all('BookEntry').flatMap((entry) => {
    const work = works.get(entry.workId);
    if (!work) return [];
    const choices = byWork.get(entry.workId);
    const edition =
      editions.get(entry.editionId) ?? (choices?.length === 1 ? choices[0] : undefined);
    const isbns = Array.isArray(edition?.isbns) ? (edition.isbns as string[]) : [];
    const authors = Array.isArray(work.authors) ? work.authors : [];
    const tags = (memberships.get(entry.workId) ?? [])
      .map((item) =>
        String(shelves.get(item.listId)?.name ?? '')
          .replaceAll(',', ' ')
          .trim(),
      )
      .filter(Boolean);
    if (entry.status === 'ON_HOLD') tags.push('on-hold');
    if (entry.favorite) tags.push('favorites');
    return [
      [
        edition?.title || work.title,
        authors[0],
        authors.slice(1).join(', '),
        isbns.find((isbn) => /^[0-9]{9}[0-9X]$/.test(isbn)),
        isbns.find((isbn) => /^[0-9]{13}$/.test(isbn)),
        score(entry.rating, 5),
        date(entry.completedAt),
        date(entry.createdAt),
        [...new Set(tags)].join(', '),
        bookShelf.get(String(entry.status)),
      ],
    ];
  });
  csvFiles(
    files,
    'goodreads',
    [
      'Title',
      'Author',
      'Additional Authors',
      'ISBN',
      'ISBN13',
      'My Rating',
      'Date Read',
      'Date Added',
      'Bookshelves',
      'Exclusive Shelf',
    ],
    rows,
  );
}

const instructions: Record<ExportOptions['format'], string> = {
  archive:
    'filmary.json contains the selected sections and their catalog references. It preserves exact values, but there is currently no full account restore from JSON.\n' +
    'If present, library.csv can be imported into Filmary using Spreadsheet, rating scale 100. It covers basic film/TV tracking and list membership for library entries.',
  spreadsheet:
    'library.csv covers film/TV status, ratings, favourites, notes, reviews and dated title-level viewings. Import into Filmary using Spreadsheet, rating scale 100. Use the JSON archive for episode-level history and other account data.',
  letterboxd:
    'Import activity CSVs to your profile, watchlist CSVs to your watchlist and each list CSV to its own list. Use the same target list for numbered parts. See https://letterboxd.com/about/importing-data/\n' +
    'Profile imports mark films as watched. Ratings are rounded to half stars. Only public, published reviews without spoilers are included, as undated reviews. Same-day viewings are combined. Series, private notes and standalone ratings for unwatched films stay in Filmary.',
  simkl:
    'Upload each CSV at https://simkl.com/apps/import/csv/ and choose “Use .csv data”. Ratings are rounded to 1–10. This format carries the highest regular episode watched and the latest known viewing date per title. Individual episode gaps and repeat viewings are available in the JSON archive.',
  goodreads:
    'Upload goodreads.csv in the Goodreads import (https://www.goodreads.com/review/import) or choose the Goodreads importer on The StoryGraph or Hardcover. Check title/edition matches and how the target handles custom shelves and did-not-finish.\n' +
    'The CSV includes tracked books, ratings rounded to whole stars, dates and shelf tags. Notes, reviews, goals, page progress and books that only appear on a custom list are available in the JSON archive.',
};

export function exportArchive(data: ExportSnapshot, options = exportOptions.parse({})) {
  const files: Files = {};
  const lib = library(data);
  switch (options.format) {
    case 'archive': {
      const snapshot = { ...data };
      delete snapshot._timeZone;
      files['filmary.json'] = strToU8(
        JSON.stringify(
          {
            format: 'filmary',
            version: 1,
            exportedAt: new Date().toISOString(),
            sections: options.sections,
            data: snapshot,
          },
          null,
          2,
        ),
      );
      if (options.sections.includes('movies') || options.sections.includes('series'))
        spreadsheet(files, lib);
      break;
    }
    case 'spreadsheet':
      spreadsheet(files, lib);
      break;
    case 'letterboxd':
      letterboxd(files, lib, options);
      break;
    case 'simkl':
      simkl(files, lib);
      break;
    case 'goodreads':
      goodreads(files, lib);
      break;
  }
  files['README.txt'] = strToU8(
    'Filmary export\n' +
      'Selected sections: ' +
      options.sections.join(', ') +
      '\n\n' +
      instructions[options.format] +
      '\n\nCSV formula prefixes are escaped. Keep this archive private.\n',
  );
  return zipSync(files);
}
