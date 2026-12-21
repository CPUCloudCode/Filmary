import { zipSync, strToU8 } from 'fflate';
import { exportOptions, type ExportOptions } from '@taleshelf/contracts';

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

/** Exact viewing time; catch-up entries and inexact dates ("2021") have none. */
function realDate(watch: Row | undefined) {
  return !watch?.backfill &&
    (watch?.datePrecision ?? 'DAY') === 'DAY' &&
    typeof watch?.watchedAt === 'string'
    ? watch.watchedAt
    : undefined;
}

/** Spreadsheet date: the day, or `2021-03` / `2021` for inexact dates (read back by the import). */
function sheetDate(lib: Library, watch: Row | undefined) {
  if (!watch || watch.backfill || typeof watch.watchedAt !== 'string') return '';
  if (watch.datePrecision === 'YEAR') return watch.watchedAt.slice(0, 4);
  if (watch.datePrecision === 'MONTH') return watch.watchedAt.slice(0, 7);
  return lib.day(watch.watchedAt);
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
    episodes: index(all('Episode'), 'id'),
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
        sheetDate(lib, watches[i]),
        entry.favorite,
        entry.notes,
        i === 0 ? lib.reviews.get(media.id)?.body : '',
        listNames.get(lists[i]?.listId)?.name,
        '',
        '',
      ]);
    }
    if (media.type === 'TV') rows.push(...episodeRows(lib, media));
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
      'Season',
      'Episode',
    ],
    rows,
    { bom: '\uFEFF' },
  );
}

/**
 * One row per episode viewing (rating = own episode rating), one undated row for watched episodes
 * without a logged viewing, and one row per season rating; the spreadsheet import reads them back.
 */
function episodeRows(lib: Library, media: MediaRow) {
  const episodes = lib.episodes;
  const title = [media.title, releaseYear(media), media.type, findReference(media, 'tmdb')];
  const progress = new Map(
    lib
      .all('EpisodeProgress')
      .filter((row) => episodes.get(row.episodeId)?.mediaId === media.id)
      .map((row) => [row.episodeId, row]),
  );
  const rows: unknown[][] = [];
  const logged = new Set<unknown>();
  const row = (episode: Row, rating: unknown, date: string) => [
    ...title,
    '',
    rating ?? '',
    date,
    '',
    '',
    '',
    '',
    episode.seasonNumber,
    episode.number,
  ];
  for (const watch of lib.watches.get(media.id) ?? []) {
    const episode = episodes.get(watch.episodeId);
    if (!episode) continue;
    const first = !logged.has(watch.episodeId);
    logged.add(watch.episodeId);
    rows.push(
      row(episode, first ? progress.get(watch.episodeId)?.rating : '', sheetDate(lib, watch)),
    );
  }
  for (const [episodeId, entry] of progress)
    if (!logged.has(episodeId)) rows.push(row(episodes.get(episodeId)!, entry.rating, ''));
  rows.sort(
    (a, b) =>
      Number(a[11]) - Number(b[11]) ||
      Number(a[12]) - Number(b[12]) ||
      String(a[6]).localeCompare(String(b[6])),
  );
  for (const season of lib.all('SeasonRating'))
    if (season.mediaId === media.id)
      rows.push([...title, '', season.rating, '', '', '', '', '', season.season, '']);
  return rows;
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

function traktSlug(name: string, taken: Set<string>) {
  const base =
    name
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'list';
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = base + '-' + i;
  taken.add(slug);
  return slug;
}

/**
 * Trakt export in the object shapes of the Trakt API (history, watched, ratings, watchlist,
 * favourites, dropped shows, lists). Taleshelf's Trakt import reads it back unchanged.
 */
function trakt(files: Files, lib: Library, options: ExportOptions) {
  const json = (name: string, value: unknown) => {
    files['trakt/' + name] = strToU8(JSON.stringify(value, null, 2));
  };
  const types = new Set<string>([
    ...(options.sections.includes('movies') ? ['MOVIE'] : []),
    ...(options.sections.includes('series') ? ['TV'] : []),
  ]);
  const item = (media: MediaRow) => {
    const tmdb = Number(findReference(media, 'tmdb'));
    const imdb = findReference(media, 'imdb');
    return {
      title: media.title,
      year: Number(releaseYear(media)) || null,
      ids: { ...(tmdb ? { tmdb } : {}), ...(imdb ? { imdb } : {}) },
    };
  };
  const typed = (media: MediaRow) =>
    media.type === 'MOVIE'
      ? { type: 'movie', movie: item(media) }
      : { type: 'show', show: item(media) };
  const ten = (value: unknown) =>
    typeof value === 'number' ? Math.min(10, Math.max(1, Math.round(value / 10))) : null;
  const stamp = (value: unknown) =>
    typeof value === 'string' && Number.isFinite(Date.parse(value))
      ? new Date(value).toISOString()
      : new Date().toISOString();
  const media = lib.media.filter((row) => types.has(row.type));
  const byId = index(lib.media, 'id') as Map<unknown, MediaRow>;
  const episodes = index(lib.all('Episode'), 'id');
  const history: unknown[] = [];
  const watchedMovies: unknown[] = [];
  const watchedShows: unknown[] = [];
  const ratings = {
    movies: [] as unknown[],
    shows: [] as unknown[],
    seasons: [] as unknown[],
    episodes: [] as unknown[],
  };
  const watchlist: unknown[] = [];
  const dropped: unknown[] = [];
  for (const row of media) {
    const entry = lib.entries.get(row.id);
    const watches = lib.watches.get(row.id) ?? [];
    if (row.type === 'MOVIE') {
      const own = watches.filter((watch) => !watch.episodeId);
      for (const watch of own) {
        const at = realDate(watch);
        if (at) history.push({ watched_at: at, action: 'watch', type: 'movie', movie: item(row) });
      }
      if (own.length || entry?.status === 'COMPLETED' || entry?.status === 'REWATCHING')
        watchedMovies.push({
          plays: Math.max(1, own.length),
          last_watched_at: own.map(realDate).filter(Boolean).at(-1) ?? null,
          movie: item(row),
        });
    } else {
      const seasons = new Map<number, Map<number, { plays: number; last: string | null }>>();
      const touch = (episodeId: unknown, at: string | undefined, play: boolean) => {
        const episode = episodes.get(episodeId);
        if (!episode) return null;
        const season = Number(episode.seasonNumber);
        const number = Number(episode.number);
        const list = seasons.get(season) ?? seasons.set(season, new Map()).get(season)!;
        const current = list.get(number) ?? { plays: 0, last: null };
        if (play) current.plays++;
        if (at && (!current.last || at > current.last)) current.last = at;
        list.set(number, current);
        return { season, number };
      };
      for (const watch of watches) {
        if (!watch.episodeId) continue;
        const at = realDate(watch);
        const position = touch(watch.episodeId, at, true);
        if (position && at)
          history.push({
            watched_at: at,
            action: 'watch',
            type: 'episode',
            show: item(row),
            episode: { season: position.season, number: position.number },
          });
      }
      for (const progress of lib.all('EpisodeProgress')) {
        const episode = episodes.get(progress.episodeId);
        if (episode?.mediaId !== row.id) continue;
        const position = touch(progress.episodeId, undefined, false);
        const rating = ten(progress.rating);
        if (position && rating)
          ratings.episodes.push({
            rated_at: stamp(progress.completedAt),
            rating,
            type: 'episode',
            show: item(row),
            episode: position,
          });
      }
      if (seasons.size) {
        const list = [...seasons.entries()]
          .sort(([a], [b]) => a - b)
          .map(([number, items]) => ({
            number,
            episodes: [...items.entries()]
              .sort(([a], [b]) => a - b)
              .map(([episode, value]) => ({
                number: episode,
                plays: Math.max(1, value.plays),
                last_watched_at: value.last,
              })),
          }));
        watchedShows.push({
          plays: list.reduce(
            (sum, season) => sum + season.episodes.reduce((n, e) => n + e.plays, 0),
            0,
          ),
          last_watched_at:
            list
              .flatMap((season) => season.episodes.map((e) => e.last_watched_at))
              .filter(Boolean)
              .sort()
              .at(-1) ?? null,
          show: item(row),
          seasons: list,
        });
      }
      for (const season of lib.all('SeasonRating')) {
        const rating = ten(season.rating);
        if (season.mediaId === row.id && rating)
          ratings.seasons.push({
            rated_at: stamp(season.updatedAt),
            rating,
            type: 'season',
            show: item(row),
            season: { number: Number(season.season) },
          });
      }
      if (entry?.status === 'DROPPED')
        dropped.push({ hidden_at: stamp(entry.updatedAt), type: 'show', show: item(row) });
    }
    const rating = ten(entry?.rating);
    if (rating)
      (row.type === 'MOVIE' ? ratings.movies : ratings.shows).push({
        rated_at: stamp(entry?.updatedAt),
        rating,
        ...typed(row),
      });
    if (entry?.status === 'PLANNING')
      watchlist.push({
        rank: watchlist.length + 1,
        listed_at: stamp(entry.createdAt),
        notes: null,
        ...typed(row),
      });
  }
  history.sort((a, b) =>
    String((b as Row).watched_at).localeCompare(String((a as Row).watched_at)),
  );
  json('watched/history.json', history);
  json('watched/watched-movies.json', watchedMovies);
  json('watched/watched-shows.json', watchedShows);
  json('ratings/ratings-movies.json', ratings.movies);
  json('ratings/ratings-shows.json', ratings.shows);
  json('ratings/ratings-seasons.json', ratings.seasons);
  json('ratings/ratings-episodes.json', ratings.episodes);
  json('watchlist/watchlist.json', watchlist);
  if (dropped.length) json('dropped/dropped-shows.json', dropped);
  if (options.sections.includes('lists')) {
    const favorites = lib.media
      .filter((row) => lib.entries.get(row.id)?.favorite)
      .map((row, i) => ({
        rank: i + 1,
        listed_at: stamp(lib.entries.get(row.id)?.updatedAt),
        notes: null,
        ...typed(row),
      }));
    json('favorites/favorites.json', favorites);
    const members = group(lib.all('CustomListItem'), 'listId');
    const taken = new Set<string>();
    const meta: unknown[] = [];
    for (const list of lib.all('CustomList')) {
      const items = (members.get(list.id) ?? [])
        .slice()
        .sort((a, b) => Number(a.position) - Number(b.position))
        .flatMap((member, i) => {
          const row = byId.get(member.mediaId);
          return row
            ? [{ rank: i + 1, listed_at: stamp(list.createdAt), notes: null, ...typed(row) }]
            : [];
        });
      const slug = traktSlug(String(list.name ?? 'list'), taken);
      meta.push({
        name: list.name,
        description: list.description ?? '',
        privacy:
          list.visibility === 'PUBLIC'
            ? 'public'
            : list.visibility === 'FOLLOWERS'
              ? 'friends'
              : 'private',
        item_count: items.length,
        ids: { slug },
      });
      json('lists/' + slug + '.json', items);
    }
    json('lists/lists.json', meta);
  }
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
        // Goodreads needs an exclusive shelf: a pure favourite (no status) is "to-read".
        bookShelf.get(String(entry.status ?? 'PLANNING')),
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
    'taleshelf.json contains the selected sections and their catalog references. It preserves exact values, but there is currently no full account restore from JSON.\n' +
    'If present, library.csv can be imported into Taleshelf using Spreadsheet, rating scale 100. It covers basic film/TV tracking and list membership for library entries.',
  spreadsheet:
    'library.csv covers film/TV status, ratings, favourites, notes, reviews and dated title-level viewings. Import into Taleshelf using Spreadsheet, rating scale 100. Use the JSON archive for episode-level history and other account data.',
  letterboxd:
    'Import activity CSVs to your profile, watchlist CSVs to your watchlist and each list CSV to its own list. Use the same target list for numbered parts. See https://letterboxd.com/about/importing-data/\n' +
    'Profile imports mark films as watched. Ratings are rounded to half stars. Only public, published reviews without spoilers are included, as undated reviews. Same-day viewings are combined. Series, private notes and standalone ratings for unwatched films stay in Taleshelf.',
  simkl:
    'Upload each CSV at https://simkl.com/apps/import/csv/ and choose “Use .csv data”. Ratings are rounded to 1–10. This format carries the highest regular episode watched and the latest known viewing date per title. Individual episode gaps and repeat viewings are available in the JSON archive.',
  trakt:
    'The trakt folder holds JSON files in the object shapes of the Trakt API (history, watched, ratings, watchlist, favourites, dropped shows, lists), with TMDB and IMDb IDs. Taleshelf reads it back with the Trakt import. Trakt itself documents no file import for these files; tools that use the Trakt sync API (sync/history, sync/ratings, sync/watchlist) accept the same item shapes.\n' +
    'Ratings are rounded to 1–10. Catch-up viewings without a real date appear in watched files only, not in history. Reviews, notes and tags stay in Taleshelf.',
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
      files['taleshelf.json'] = strToU8(
        JSON.stringify(
          {
            format: 'taleshelf',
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
    case 'trakt':
      trakt(files, lib, options);
      break;
    case 'goodreads':
      goodreads(files, lib);
      break;
  }
  files['README.txt'] = strToU8(
    'Taleshelf export\n' +
      'Selected sections: ' +
      options.sections.join(', ') +
      '\n\n' +
      instructions[options.format] +
      '\n\nCSV formula prefixes are escaped. Keep this archive private.\n',
  );
  return zipSync(files);
}
