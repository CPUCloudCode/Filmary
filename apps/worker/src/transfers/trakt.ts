import { strFromU8 } from 'fflate';
import type { ImportPayload } from '@taleshelf/contracts';
import { TitleCollector, instant, type TitleRef } from './collect.js';

/**
 * Trakt exports (the official data export, API backups and TaleShelf's own Trakt export) all use
 * the object shapes of the Trakt API. Files are recognised by those shapes, the file name only
 * decides between watchlist, favourites, dropped shows and custom lists, which share a shape.
 */
const MAX_ITEMS = 200000;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const ids = (value: unknown): Json => (isObject(value) && isObject(value.ids) ? value.ids : {});
const int = (value: unknown, min = 0, max = 100000) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : null;

function ref(type: 'MOVIE' | 'TV', item: unknown): TitleRef | null {
  if (!isObject(item)) return null;
  const id = ids(item);
  const tmdb = int(id.tmdb, 1, 99999999999);
  const imdb = typeof id.imdb === 'string' && /^tt\d{5,12}$/.test(id.imdb) ? id.imdb : undefined;
  const title = typeof item.title === 'string' ? item.title.trim().slice(0, 500) : '';
  const year = int(item.year, 1870, new Date().getUTCFullYear() + 10);
  if (!tmdb && !imdb && !title) return null;
  return {
    type,
    title,
    year,
    ...(tmdb ? { tmdbId: String(tmdb) } : {}),
    ...(imdb ? { imdbId: imdb } : {}),
  };
}

/** The Trakt item a row refers to: movies stay movies, shows/seasons/episodes map to the show. */
function target(row: Json): TitleRef | null {
  const type = typeof row.type === 'string' ? row.type : row.movie ? 'movie' : 'show';
  if (type === 'movie') return ref('MOVIE', row.movie);
  if (type === 'show' || type === 'season' || type === 'episode') return ref('TV', row.show);
  return null;
}

type Kind = 'watchlist' | 'favorites' | 'dropped' | 'list' | 'ignored';
function kindOf(name: string): Kind {
  const base = name.toLowerCase();
  // Lists fetched over the Trakt account connection; their slug may contain any word.
  if (/(^|\/)trakt-list-[^/]*$/.test(base)) return 'list';
  if (/watchlist/.test(base)) return 'watchlist';
  if (/favou?rite/.test(base)) return 'favorites';
  if (/dropped/.test(base)) return 'dropped';
  if (/collect|playback|progress|hidden|recommend|notes/.test(base)) return 'ignored';
  return 'list';
}

function listNameOf(file: string) {
  const stem = file
    .split('/')
    .pop()!
    .replace(/\.json$/i, '');
  return (
    stem
      .replace(/^(trakt-list-|lists?[-_])/i, '')
      .replace(/[-_]+/g, ' ')
      .trim() || stem
  );
}

export interface JsonFile {
  name: string;
  data: Uint8Array;
}

export function parseTrakt(files: JsonFile[]) {
  const collector = new TitleCollector();
  const ignored: string[] = [];
  let items = 0;
  // Pass 1: decode, flatten objects with array values (backup tools), sort into categories.
  const history: Json[] = [];
  const watched: Json[] = [];
  const ratings: Json[] = [];
  const comments: Json[] = [];
  const listed: { file: string; kind: Kind; rows: Json[] }[] = [];
  const listMeta = new Map<string, { name: string; description: string }>();
  const sources: { file: string; rows: unknown[] }[] = [];
  for (const file of files) {
    let value: unknown;
    try {
      value = JSON.parse(strFromU8(file.data).replace(/^\uFEFF/, ''));
    } catch {
      collector.warn(file.name + ': Keine gültige JSON-Datei.');
      continue;
    }
    if (Array.isArray(value)) sources.push({ file: file.name, rows: value });
    else if (isObject(value))
      for (const [key, nested] of Object.entries(value))
        if (Array.isArray(nested)) sources.push({ file: file.name + '/' + key, rows: nested });
  }
  for (const { file, rows } of sources) {
    const objects = rows.filter(isObject);
    if (!objects.length) continue;
    items += objects.length;
    if (items > MAX_ITEMS) throw new Error('Maximal 200.000 Trakt-Einträge pro Import.');
    const sample = objects[0]!;
    if ('watched_at' in sample) history.push(...objects);
    else if ('plays' in sample && ('movie' in sample || 'show' in sample)) watched.push(...objects);
    else if ('rated_at' in sample || ('rating' in sample && 'type' in sample))
      ratings.push(...objects);
    else if (isObject(sample.comment)) comments.push(...objects);
    else if ('name' in sample && isObject(sample.ids) && 'item_count' in sample)
      for (const list of objects) {
        const name = typeof list.name === 'string' ? list.name.trim().slice(0, 100) : '';
        const slug = typeof ids(list).slug === 'string' ? String(ids(list).slug) : '';
        const description =
          typeof list.description === 'string' ? list.description.slice(0, 500) : '';
        if (name && slug) listMeta.set(slug.toLowerCase(), { name, description });
      }
    else if ('collected_at' in sample || 'last_collected_at' in sample || 'paused_at' in sample)
      ignored.push(file);
    else if ('listed_at' in sample || 'hidden_at' in sample || 'rank' in sample) {
      const kind = kindOf(file);
      if (kind === 'ignored') ignored.push(file);
      else listed.push({ file, kind, rows: objects });
    } else ignored.push(file);
  }

  const historyTitles = new Set<string>();
  const historyEpisodes = new Set<string>();
  const seenHistory = new Set<unknown>();
  const safely = (file: string, run: () => void) => {
    try {
      run();
    } catch (error) {
      if (error instanceof Error && error.message.includes('10.000')) throw error;
      collector.reject(
        file + ': ' + (error instanceof Error ? error.message : 'Ungültiger Eintrag.'),
      );
    }
  };
  const markWatchedMovie = (title: ImportPayload) => {
    title.status = 'COMPLETED';
    if (!title.providedFields!.includes('status')) title.providedFields!.push('status');
  };
  const watchedShow = (title: ImportPayload) => {
    // Status of shows follows the episode progress when applying (finished shows complete).
    if (title.status === 'PLANNING' && !title.providedFields!.includes('status'))
      title.status = 'WATCHING';
  };

  for (const row of history) {
    safely('history', () => {
      if (row.id !== undefined && row.id !== null) {
        if (seenHistory.has(row.id)) return;
        seenHistory.add(row.id);
      }
      const at = instant(row.watched_at);
      if (!at) throw new Error('Sichtung ohne gültiges Datum.');
      const ref = target(row);
      if (!ref) throw new Error('Unbekannter Titel.');
      const title = collector.get(ref, ref.type === 'MOVIE' ? 'COMPLETED' : 'WATCHING');
      historyTitles.add(title.sourceKey);
      if (ref.type === 'MOVIE') {
        markWatchedMovie(title);
        title.watches.push({ date: at.slice(0, 10), at, key: '' });
        return;
      }
      const episode = isObject(row.episode) ? row.episode : null;
      const season = int(episode?.season, 0, 999);
      const number = int(episode?.number, 0, 99999);
      if (season === null || number === null) throw new Error('Episode ohne Staffel/Nummer.');
      watchedShow(title);
      (title.episodes ??= []).push({ season, number, date: at.slice(0, 10), at, key: '' });
      historyEpisodes.add(title.sourceKey + ':' + season + 'x' + number);
    });
  }
  // Aggregated watched lists only fill gaps: history carries every viewing with its time.
  for (const row of watched) {
    safely('watched', () => {
      const at = instant(row.last_watched_at);
      if (isObject(row.movie)) {
        const ref = target({ ...row, type: 'movie' });
        if (!ref) throw new Error('Unbekannter Film.');
        const title = collector.get(ref, 'COMPLETED');
        markWatchedMovie(title);
        if (historyTitles.has(title.sourceKey)) return;
        title.watches.push(at ? { date: at.slice(0, 10), at, key: '' } : { date: null, key: '' });
        return;
      }
      const ref = target({ ...row, type: 'show' });
      if (!ref) throw new Error('Unbekannte Serie.');
      const title = collector.get(ref, 'WATCHING');
      watchedShow(title);
      for (const season of Array.isArray(row.seasons) ? row.seasons.filter(isObject) : []) {
        const s = int(season.number, 0, 999);
        if (s === null) continue;
        for (const episode of Array.isArray(season.episodes)
          ? season.episodes.filter(isObject)
          : []) {
          const e = int(episode.number, 0, 99999);
          if (e === null || historyEpisodes.has(title.sourceKey + ':' + s + 'x' + e)) continue;
          const last = instant(episode.last_watched_at);
          (title.episodes ??= []).push(
            last
              ? { season: s, number: e, date: last.slice(0, 10), at: last, key: '' }
              : { season: s, number: e, date: null, key: '' },
          );
        }
      }
    });
  }
  for (const row of ratings) {
    safely('ratings', () => {
      // Trakt rates in whole points; TMDB account imports bring half points.
      const value =
        typeof row.rating === 'number' && row.rating >= 1 && row.rating <= 10
          ? Math.round(row.rating * 2) / 2
          : null;
      if (value === null) throw new Error('Bewertung muss zwischen 1 und 10 liegen.');
      const rating = Math.round(value * 10);
      const ref = target(row);
      if (!ref) throw new Error('Unbekannter Titel.');
      const type =
        typeof row.type === 'string' ? row.type : ref.type === 'MOVIE' ? 'movie' : 'show';
      if (type === 'movie') {
        const title = collector.get(ref, 'COMPLETED');
        title.rating ??= rating;
        // A rating implies a viewing (as with Letterboxd): undated if no history knows the date.
        markWatchedMovie(title);
        if (!title.watches.length) title.watches.push({ date: null, key: '' });
        return;
      }
      const title = collector.get(ref, type === 'show' ? 'COMPLETED' : 'WATCHING');
      if (type === 'show') title.rating ??= rating;
      else if (type === 'season') {
        const season = int(isObject(row.season) ? row.season.number : null, 1, 999);
        if (season === null) throw new Error('Staffel ohne Nummer.');
        if (!(title.seasonRatings ??= []).some((r) => r.season === season))
          title.seasonRatings.push({ season, rating });
      } else if (type === 'episode') {
        const episode = isObject(row.episode) ? row.episode : null;
        const season = int(episode?.season, 0, 999);
        const number = int(episode?.number, 0, 99999);
        if (season === null || number === null) throw new Error('Episode ohne Staffel/Nummer.');
        if (!(title.episodeRatings ??= []).some((r) => r.season === season && r.number === number))
          title.episodeRatings.push({ season, number, rating });
      }
    });
  }
  for (const { file, kind, rows } of listed) {
    const slug = listNameOf(file).toLowerCase().replace(/\s+/g, '-');
    const meta = listMeta.get(slug);
    const listName = kind === 'list' ? (meta?.name ?? listNameOf(file)).slice(0, 100) : '';
    for (const row of rows) {
      safely(file, () => {
        const ref = target(row);
        if (!ref) {
          if (row.type === 'person') return;
          throw new Error('Unbekannter Titel.');
        }
        if (kind === 'watchlist') {
          const known = collector.has(ref);
          const title = collector.get(ref, 'PLANNING');
          if (!known || (!title.watches.length && !title.episodes?.length)) {
            title.status = 'PLANNING';
            if (!title.providedFields!.includes('status')) title.providedFields!.push('status');
          }
        } else if (kind === 'favorites') {
          const title = collector.get(ref, ref.type === 'MOVIE' ? 'COMPLETED' : 'WATCHING');
          title.favorite = true;
          if (!title.providedFields!.includes('favorite')) title.providedFields!.push('favorite');
        } else if (kind === 'dropped') {
          if (ref.type !== 'TV') return;
          const title = collector.get(ref, 'DROPPED');
          title.status = 'DROPPED';
          if (!title.providedFields!.includes('status')) title.providedFields!.push('status');
        } else {
          const title = collector.get(ref, 'PLANNING');
          if (!title.lists.includes(listName)) title.lists.push(listName);
          const rank = int(row.rank, 1, 50001);
          title.listMetadata ??= {};
          title.listMetadata[listName] = {
            description: meta?.description ?? '',
            position: rank === null ? null : rank - 1,
          };
          const note = typeof row.notes === 'string' ? row.notes.trim().slice(0, 1000) : '';
          if (note && !title.notes.includes(note))
            title.notes += (title.notes ? '\n\n' : '') + listName + ': ' + note;
        }
      });
    }
  }
  for (const row of comments) {
    safely('comments', () => {
      const comment = row.comment as Json;
      // Only reviews become (private) review drafts; short shouts stay on Trakt.
      if (comment.review !== true || typeof comment.comment !== 'string') return;
      const ref = target(row);
      if (!ref || (row.type !== 'movie' && row.type !== 'show')) return;
      if (!collector.has(ref)) return;
      const title = collector.get(ref, 'COMPLETED');
      const body = comment.comment.slice(0, 12000);
      if (!title.reviews.some((r) => r.body === body))
        title.reviews.push({ body, date: instant(comment.created_at)?.slice(0, 10) ?? null });
    });
  }
  if (ignored.length)
    collector.warn(
      'Nicht als Bibliotheksdaten übernommen (Sammlung, Wiedergabestand u. Ä.): ' +
        [...new Set(ignored)].join(', ').slice(0, 800),
    );
  const rows = collector.finish();
  if (!rows.length)
    throw new Error(
      'Keine Trakt-Daten erkannt. Bitte den Trakt-Datenexport (ZIP) oder JSON-Dateien daraus hochladen.',
    );
  if (collector.rejected)
    collector.warnings.unshift(
      `${collector.rejected} ungültige Trakt-Einträge wurden ausgelassen. Bitte vor Bestätigung prüfen.`,
    );
  return {
    rows,
    warnings: collector.warnings.slice(0, 100),
    inputRows: items,
    rejected: collector.rejected,
  };
}
