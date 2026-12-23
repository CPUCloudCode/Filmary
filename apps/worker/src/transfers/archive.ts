import { strFromU8 } from 'fflate';
import { favoritesLayoutOf, type ImportPayload, type ImportWatch } from '@taleshelf/contracts';
import { TitleCollector, instant, type TitleRef } from './collect.js';

type Row = Record<string, unknown>;
const statuses = new Set<ImportPayload['status']>([
  'PLANNING',
  'WATCHING',
  'COMPLETED',
  'ON_HOLD',
  'DROPPED',
  'REWATCHING',
]);
const rating = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 100
    ? value
    : undefined;

/**
 * Places of the favourites in one group, from 1, as the profile showed them: own order first,
 * then never sorted ones by rating. A group nobody sorted stays unsorted, unless the profile
 * numbers its favourites; then the visible order is what counts.
 */
function favoritePlaces(entries: Row[], ranked: boolean, tie: (a: Row, b: Row) => number) {
  const favorites = entries.filter((entry) => entry.favorite === true);
  const place = (entry: Row) =>
    typeof entry.favoritePosition === 'number' ? entry.favoritePosition : null;
  if (!ranked && !favorites.some((entry) => place(entry) !== null)) return new Map<Row, number>();
  return new Map(
    favorites
      .sort(
        (a, b) =>
          (place(a) ?? Infinity) - (place(b) ?? Infinity) ||
          (rating(b.rating) ?? 0) - (rating(a.rating) ?? 0) ||
          tie(a, b),
      )
      .map((entry, index) => [entry, index + 1]),
  );
}

/**
 * Restores the film/TV library from a Taleshelf archive (`taleshelf.json`, or `filmary.json` from before the rename): entries, exact viewing
 * times, episode history, episode and season ratings, review drafts and lists. It runs through
 * the normal preview, merge rules and undo; everything else in the archive stays archived.
 */
/** Archives written before the rename to Taleshelf say `filmary`. */
const archiveFormats = ['taleshelf', 'filmary'];

export function parseTaleshelfArchive(data: Uint8Array) {
  let archive: unknown;
  try {
    archive = JSON.parse(strFromU8(data).replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('taleshelf.json ist keine gültige JSON-Datei.');
  }
  const root = archive as { format?: unknown; version?: unknown; data?: unknown };
  if (
    !archiveFormats.includes(root?.format as string) ||
    root.version !== 1 ||
    typeof root.data !== 'object'
  )
    throw new Error('Keine Taleshelf-Archivdatei (taleshelf.json, Version 1).');
  const snapshot = root.data as Record<string, unknown>;
  const all = (key: string) =>
    (Array.isArray(snapshot[key]) ? snapshot[key] : []).filter(
      (row): row is Row => !!row && typeof row === 'object',
    );
  const collector = new TitleCollector();
  const media = new Map(all('Media').map((row) => [row.id, row]));
  const episodes = new Map(all('Episode').map((row) => [row.id, row]));
  const lists = new Map(all('CustomList').map((row) => [row.id, row]));
  const refOf = (mediaId: unknown): TitleRef | null => {
    const row = media.get(mediaId);
    if (!row || (row.type !== 'MOVIE' && row.type !== 'TV')) return null;
    const references = Array.isArray(row.references) ? (row.references as Row[]) : [];
    const tmdb = references.find((r) => r.provider === 'tmdb')?.externalId;
    const imdb = references.find((r) => r.provider === 'imdb')?.externalId;
    const tmdbId = typeof tmdb === 'string' && /^[1-9]\d{0,10}$/.test(tmdb) ? tmdb : undefined;
    const imdbId = typeof imdb === 'string' && /^tt\d{5,12}$/.test(imdb) ? imdb : undefined;
    const year = Number(String(row.releaseDate ?? '').slice(0, 4)) || null;
    return {
      type: row.type,
      title: String(row.title ?? '').slice(0, 500),
      year,
      ...(tmdbId ? { tmdbId } : {}),
      ...(imdbId ? { imdbId } : {}),
    };
  };
  const titleOf = (mediaId: unknown, fallback: ImportPayload['status']) => {
    const ref = refOf(mediaId);
    return ref ? collector.get(ref, fallback) : null;
  };
  const ranked = favoritesLayoutOf(
    (snapshot.profile as Row | null | undefined)?.favoritesLayout,
  ).ranked;
  const places = new Map(
    ['MOVIE', 'TV'].flatMap((type) => [
      ...favoritePlaces(
        all('UserMediaEntry').filter((entry) => media.get(entry.mediaId)?.type === type),
        ranked,
        (a, b) => String(a.id ?? '').localeCompare(String(b.id ?? '')),
      ),
    ]),
  );
  let inputRows = 0;
  for (const entry of all('UserMediaEntry')) {
    inputRows++;
    const status = statuses.has(entry.status as ImportPayload['status'])
      ? (entry.status as ImportPayload['status'])
      : null;
    // Pure favourites (no status) are restored as favourites on a planned entry.
    const title = titleOf(entry.mediaId, status ?? 'PLANNING');
    if (!title) {
      collector.reject('Eintrag ohne Titeldaten im Archiv.');
      continue;
    }
    if (status) {
      title.status = status;
      title.providedFields!.push('status');
    }
    title.rating = rating(entry.rating);
    title.favorite = entry.favorite === true;
    const place = places.get(entry);
    if (place) title.favoritePosition = place;
    title.providedFields!.push('favorite');
    title.notes = typeof entry.notes === 'string' ? entry.notes.slice(0, 10000) : '';
  }
  for (const watch of all('WatchEvent')) {
    inputRows++;
    const title = titleOf(watch.mediaId, 'COMPLETED');
    if (!title) continue;
    const at = watch.backfill === true ? null : instant(watch.watchedAt);
    const precision: 'MONTH' | 'YEAR' | undefined =
      watch.datePrecision === 'MONTH' || watch.datePrecision === 'YEAR'
        ? watch.datePrecision
        : undefined;
    const base: ImportWatch = !at
      ? { date: null, key: '' }
      : precision
        ? { date: at.slice(0, 10), precision, key: '' }
        : { date: at.slice(0, 10), at, key: '' };
    // Inexact dates keep their period ("2021"), never an invented time of day.
    if (!watch.episodeId) {
      title.watches.push(base);
      continue;
    }
    const episode = episodes.get(watch.episodeId);
    const season = Number(episode?.seasonNumber);
    const number = Number(episode?.number);
    if (!Number.isInteger(season) || !Number.isInteger(number)) continue;
    (title.episodes ??= []).push({ season, number, ...base });
  }
  for (const progress of all('EpisodeProgress')) {
    inputRows++;
    const episode = episodes.get(progress.episodeId);
    const season = Number(episode?.seasonNumber);
    const number = Number(episode?.number);
    if (!episode || !Number.isInteger(season) || !Number.isInteger(number)) continue;
    const title = titleOf(episode.mediaId, 'WATCHING');
    if (!title) continue;
    // Progress without a logged viewing (e.g. reset rewatch) still restores the episode.
    if (!title.episodes?.some((e) => e.season === season && e.number === number))
      (title.episodes ??= []).push({ season, number, date: null, key: '' });
    const value = rating(progress.rating);
    if (value) (title.episodeRatings ??= []).push({ season, number, rating: value });
  }
  for (const row of all('SeasonRating')) {
    const title = titleOf(row.mediaId, 'WATCHING');
    const value = rating(row.rating);
    const season = Number(row.season);
    if (title && value && Number.isInteger(season) && season > 0)
      (title.seasonRatings ??= []).push({ season, rating: value });
  }
  for (const review of all('Review')) {
    const title = titleOf(review.mediaId, 'COMPLETED');
    if (!title || typeof review.body !== 'string' || !review.body.trim()) continue;
    title.reviews.push({
      body: review.body.slice(0, 12000),
      date: instant(review.createdAt)?.slice(0, 10) ?? null,
    });
  }
  for (const item of all('CustomListItem')) {
    const list = lists.get(item.listId);
    const name = typeof list?.name === 'string' ? list.name.slice(0, 100) : '';
    const title = name ? titleOf(item.mediaId, 'PLANNING') : null;
    if (!title) continue;
    if (!title.lists.includes(name)) title.lists.push(name);
    title.listMetadata ??= {};
    title.listMetadata[name] = {
      description: typeof list!.description === 'string' ? list!.description.slice(0, 500) : '',
      position: typeof item.position === 'number' ? item.position : null,
    };
  }
  const rows = collector.finish();
  const extras = archiveExtras(
    snapshot,
    all,
    (mediaId) => {
      const ref = refOf(mediaId);
      return ref ? collector.peek(ref)?.sourceKey : undefined;
    },
    (mediaId) => String(media.get(mediaId)?.title ?? '').slice(0, 200),
  );
  if (!rows.length && !extras.length)
    throw new Error('Das Archiv enthält keine wiederherstellbaren Daten.');
  const warnings = collector.warnings;
  warnings.unshift(
    'Taleshelf-Archiv: Filme, Serien, Sichtungen, Episodenverlauf, Wertungen, Rezensionsentwürfe und Listen werden wiederhergestellt; Einstellungen, Bücher, Social-Verbindungen und Planung sind vor dem Import einzeln wählbar. Freundschaften, Community-Inhalte, Theorie-Zeitkapseln und Watch-Abende bleiben im Archiv.',
  );
  return {
    rows,
    extras,
    warnings: warnings.slice(0, 100),
    inputRows,
    rejected: collector.rejected,
  };
}

export type ArchiveArea = 'settings' | 'books' | 'social' | 'planning';
export interface ArchiveExtra {
  area: ArchiveArea;
  kind: string;
  /** Includes a short `label` for the preview (book title, profile, view name …). */
  payload: Record<string, unknown>;
}
const MAX_EXTRAS = 20000;
const settingsFields = [
  'quickAdd',
  'blindRatings',
  'criteriaAutoScore',
  'criteriaSettings',
  'episodeShield',
  'strictSpoilers',
  'statsLayout',
  'notificationSettings',
  'timezone',
  'digestHour',
  'locale',
  'accent',
  'scoreFormat',
  'streamingRegion',
  'streamingVisibility',
  'bio',
];
const pick = (row: Row, fields: string[]) =>
  Object.fromEntries(fields.filter((field) => row[field] !== undefined).map((f) => [f, row[f]]));

/**
 * Everything beyond the film/TV library that can be restored without anybody else's consent:
 * settings (never visibility or privacy), books matched against this catalog, follows, blocks,
 * favourite people/characters, person ratings, plans, tags, series notes, subscriptions,
 * saved views and suggestion mutes.
 */
function archiveExtras(
  snapshot: Record<string, unknown>,
  all: (key: string) => Row[],
  sourceKeyOf: (mediaId: unknown) => string | undefined,
  labelOf: (mediaId: unknown) => string,
): ArchiveExtra[] {
  const extras: ArchiveExtra[] = [];
  const add = (area: ArchiveArea, kind: string, payload: Record<string, unknown>) => {
    if (extras.length >= MAX_EXTRAS) throw new Error('Maximal 20.000 zusätzliche Archiveinträge.');
    extras.push({ area, kind, payload });
  };
  const profile = snapshot.profile;
  if (profile && typeof profile === 'object')
    add('settings', 'SETTINGS', {
      label: 'settings',
      ...pick(profile as Row, settingsFields),
      ...((profile as Row).favoritesLayout
        ? { favoritesLayout: favoritesLayoutOf((profile as Row).favoritesLayout) }
        : {}),
    });
  const bookPlaces = favoritePlaces(
    all('BookEntry'),
    favoritesLayoutOf((profile as Row | null | undefined)?.favoritesLayout).ranked,
    (a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')),
  );

  const works = new Map(all('BookWork').map((row) => [row.id, row]));
  const editions = all('BookEdition');
  const isbnsOf = (rows: Row[]) =>
    rows.flatMap((row) =>
      Array.isArray(row.isbns)
        ? row.isbns.filter((v): v is string => typeof v === 'string' && /^[0-9X]{10,13}$/.test(v))
        : [],
    );
  const bookRef = (workId: unknown) => {
    const work = works.get(workId);
    return {
      workId,
      openLibraryId: typeof work?.openLibraryId === 'string' ? work.openLibraryId : null,
      isbns: isbnsOf(editions.filter((e) => e.workId === workId)).slice(0, 50),
      label: String(work?.title ?? '').slice(0, 200),
    };
  };
  for (const entry of all('BookEntry'))
    add('books', 'BOOK', {
      ...bookRef(entry.workId),
      editionId: entry.editionId ?? null,
      editionIsbns: isbnsOf(editions.filter((e) => e.id === entry.editionId)),
      ...pick(entry, [
        'status',
        'rating',
        'pagesRead',
        'totalPages',
        'rereadCount',
        'favorite',
        'notes',
        'criteria',
        'startedAt',
        'completedAt',
      ]),
      ...(bookPlaces.has(entry) ? { favoritePosition: bookPlaces.get(entry) } : {}),
    });
  const listItems = all('BookListItem');
  for (const list of all('BookList'))
    if (typeof list.name === 'string' && list.name.trim())
      add('books', 'BOOK_LIST', {
        label: list.name.slice(0, 120),
        name: list.name,
        description: list.description ?? '',
        ranked: list.ranked === true,
        items: listItems
          .filter((item) => item.listId === list.id)
          .slice(0, 5000)
          .map((item) => ({ ...bookRef(item.workId), position: item.position, note: item.note })),
      });
  for (const goal of all('BookGoal'))
    add('books', 'BOOK_GOAL', {
      label: String(goal.title ?? goal.metric ?? '').slice(0, 120),
      ...pick(goal, ['metric', 'target', 'title', 'startDate', 'endDate']),
    });

  const handles = (key: string) =>
    all(key).filter((row) => typeof row.username === 'string' && row.username);
  for (const row of handles('following'))
    add('social', 'FOLLOW', { label: '@' + row.username, username: row.username });
  for (const row of handles('blocking'))
    add('social', 'BLOCK', { label: '@' + row.username, username: row.username });
  // Never sorted ones are listed newest first: restore them from the oldest on.
  for (const row of all('FavoriteEntity').sort((a, b) =>
    String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')),
  ))
    if (typeof row.externalId === 'string' && typeof row.name === 'string')
      add('social', 'FAVORITE', {
        label: row.name.slice(0, 200),
        ...pick(row, ['kind', 'externalId', 'name', 'imagePath', 'subtitle', 'position']),
      });
  for (const row of all('PersonRating'))
    add('social', 'PERSON_RATING', {
      label: 'TMDB ' + String(row.personId),
      ...pick(row, ['personId', 'rating', 'criteria', 'body']),
    });

  const planFields = [
    'priority',
    'snoozedUntil',
    'plannedAt',
    'bingeWait',
    'tags',
    'withNames',
    'criteria',
  ];
  for (const entry of all('UserMediaEntry')) {
    const sourceKey = sourceKeyOf(entry.mediaId);
    const plan = pick(entry, planFields);
    const meaningful =
      Number(plan.priority) > 0 ||
      !!plan.snoozedUntil ||
      !!plan.plannedAt ||
      plan.bingeWait === true ||
      (Array.isArray(plan.tags) && plan.tags.length > 0) ||
      (Array.isArray(plan.withNames) && plan.withNames.length > 0) ||
      (!!plan.criteria &&
        typeof plan.criteria === 'object' &&
        Object.keys(plan.criteria).length > 0);
    if (sourceKey && meaningful)
      add('planning', 'PLAN', { label: labelOf(entry.mediaId), sourceKey, ...plan });
  }
  for (const row of all('SeriesBookmark')) {
    const sourceKey = sourceKeyOf(row.mediaId);
    if (sourceKey)
      add('planning', 'BOOKMARK', {
        label: labelOf(row.mediaId),
        sourceKey,
        ...pick(row, ['seasonNumber', 'episodeNumber', 'recap', 'curious', 'reason']),
      });
  }
  for (const row of all('StreamingSubscription'))
    add('planning', 'SUBSCRIPTION', {
      label: String(row.name ?? ''),
      ...pick(row, ['providerId', 'name', 'logoPath', 'endsOn', 'priceCents', 'currency']),
    });
  for (const row of all('SavedLibraryView'))
    if (typeof row.name === 'string' && row.filters && typeof row.filters === 'object')
      add('planning', 'VIEW', { label: row.name, ...pick(row, ['name', 'version', 'filters']) });
  for (const row of all('ForYouMute')) {
    if (row.kind === 'GENRE' && typeof row.key === 'string')
      add('planning', 'MUTE_GENRE', { label: row.key, key: row.key });
    const sourceKey = row.kind === 'SEED' ? sourceKeyOf(row.key) : undefined;
    if (sourceKey) add('planning', 'MUTE_SEED', { label: labelOf(row.key), sourceKey });
  }
  return extras;
}
