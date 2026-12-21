import { parse } from 'csv-parse/sync';
import type { ImportEpisodeTitle, ImportPayload } from '@taleshelf/contracts';
import { MAX_TITLES, hash, normalizeTitle } from './collect.js';

/**
 * Netflix viewing history (netflix.com/settings/viewed → "Download all"): one line per title
 * and day, `Title,Date`. Episodes read "Show: Season 2: Episode title", "Show: Limited Series:
 * Episode 3" or, for shows with one season, just "Show: Episode title". There are no IDs, years
 * or ratings; titles are in the profile language.
 */
const seasonWord =
  /^(?:Staffel|Season|Saison|Temporada|Stagione|Seizoen|Sezon|Säsong|Sæson|Sesong)\s+(\d{1,3})$/i;
const partWord =
  /^(?:Teil|Part|Partie|Parte|Deel|Volume|Vol\.|Buch|Book|Kapitel|Chapter|Collection|Kollektion)\s+(?:\d{1,3}|[IVX]{1,6})$/i;
const limitedWord =
  /^(?:Miniserie|Mini-Serie|Limitierte Serie|Limited Series|Miniseries|Mini-série|Série limitée|Serie limitada|Serie limitata|Miniserie limitata)$/i;
const episodeWord =
  /^(?:Folge|Episode|Épisode|Episodio|Episódio|Capítulo|Aflevering|Odcinek|Avsnitt)\s+(\d{1,4})$/i;
const isMarker = (part: string) =>
  seasonWord.test(part) || partWord.test(part) || limitedWord.test(part) || episodeWord.test(part);

export type NetflixLine =
  | { kind: 'episode'; show: string; season: number | null; number?: number; title: string | null }
  | { kind: 'maybe'; full: string; show: string; rest: string }
  | { kind: 'title'; title: string };

/** Splits a Netflix title into show, season and episode, where the markers allow it. */
export function splitNetflixTitle(raw: string): NetflixLine {
  const title = raw.replace(/\s+/g, ' ').trim();
  const parts = title.split(': ');
  if (parts.length < 2) return { kind: 'title', title };
  const first = parts.findIndex((part, index) => index > 0 && isMarker(part));
  if (first > 0) {
    let season: number | null = null;
    let number: number | undefined;
    let index = first;
    for (; index < parts.length && isMarker(parts[index]!); index++) {
      const part = parts[index]!;
      const seasonMatch = seasonWord.exec(part);
      const episodeMatch = episodeWord.exec(part);
      if (seasonMatch) season = Number(seasonMatch[1]);
      else if (limitedWord.test(part)) season ??= 1;
      else if (episodeMatch) number = Number(episodeMatch[1]);
    }
    const rest = parts.slice(index).join(': ') || null;
    // "Kill Bill: Vol. 1" names a film: markers without an episode after them.
    if (rest || number !== undefined)
      return {
        kind: 'episode',
        show: parts.slice(0, first).join(': '),
        season,
        ...(number !== undefined ? { number } : {}),
        title: rest,
      };
    return { kind: 'title', title };
  }
  return { kind: 'maybe', full: title, show: parts[0]!, rest: parts.slice(1).join(': ') };
}

/** Order of day and month in slashed dates: US exports use M/D/YY, others D/M/YYYY. */
export function slashOrder(values: string[]): 'MDY' | 'DMY' {
  for (const value of values) {
    const match = /^(\d{1,2})\/(\d{1,2})\/\d{2,4}$/.exec(value.trim());
    if (!match) continue;
    if (Number(match[1]) > 12) return 'DMY';
    if (Number(match[2]) > 12) return 'MDY';
  }
  return 'MDY';
}

/** A Netflix date (`12/16/26`, `16.12.26`, `2026-12-16`) as ISO day, or null if invalid. */
export function netflixDate(value: string, order: 'MDY' | 'DMY', today = new Date()) {
  const text = value.trim();
  let year: number;
  let month: number;
  let day: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(text);
  const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(text);
  if (iso) [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (slash)
    [month, day, year] =
      order === 'MDY'
        ? [Number(slash[1]), Number(slash[2]), Number(slash[3])]
        : [Number(slash[2]), Number(slash[1]), Number(slash[3])];
  else if (dotted) [day, month, year] = [Number(dotted[1]), Number(dotted[2]), Number(dotted[3])];
  else return null;
  if (year < 100) {
    year += 2000;
    if (year > today.getUTCFullYear() + 1) year -= 100;
  }
  const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const parsed = new Date(date + 'T00:00:00Z');
  const tomorrow = new Date(today.getTime() + 86400000).toISOString().slice(0, 10);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date ||
    year < 2007 ||
    date > tomorrow
  )
    return null;
  return date;
}

/** Netflix writes UTF-8; older or re-saved files can be Windows-1252. */
export function decodeNetflix(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const titleHeader = /^(title|titel|titre|título|titolo|tytuł|titulo)$/i;
const dateHeader = /^(date|datum|fecha|data|dátum)$/i;

function payload(type: 'MOVIE' | 'TV', title: string): ImportPayload {
  return {
    title,
    year: null,
    type,
    sourceKey: hash('netflix:' + type + ':' + normalizeTitle(title)),
    status: type === 'MOVIE' ? 'COMPLETED' : 'WATCHING',
    favorite: false,
    notes: '',
    providedFields: [],
    reviews: [],
    watches: [],
    lists: [],
    skipLogged: true,
  };
}
const earlier = (a: string | undefined, b: string) => (a && a < b ? a : b);

export function parseNetflix(bytes: Uint8Array, today = new Date()) {
  const content = decodeNetflix(bytes).replace(/^\uFEFF/, '');
  const table = parse(content, {
    bom: true,
    skip_empty_lines: true,
    relax_column_count: true,
    max_record_size: 20000,
  }) as string[][];
  const header = table.findIndex(
    (row) => row.some((cell) => titleHeader.test(cell.trim())) && row.length >= 2,
  );
  if (header < 0)
    throw new Error(
      'Keine Netflix-Datei erkannt: Erwartet werden die Spalten „Title“ und „Date“ aus dem Titelverlauf.',
    );
  const titleColumn = table[header]!.findIndex((cell) => titleHeader.test(cell.trim()));
  const dateColumn = table[header]!.findIndex((cell) => dateHeader.test(cell.trim()));
  if (dateColumn < 0) throw new Error('Die Netflix-Datei enthält keine Datumsspalte.');
  const body = table.slice(header + 1);
  if (body.length > 50000) throw new Error('Maximal 50.000 Quellzeilen pro Import.');
  const order = slashOrder(body.map((row) => row[dateColumn] ?? ''));
  const warnings: string[] = [];
  let rejected = 0;
  const lines: { line: string; date: string; split: NetflixLine }[] = [];
  const seen = new Set<string>();
  for (const [offset, row] of body.entries()) {
    const line = (row[titleColumn] ?? '').trim();
    const date = netflixDate(row[dateColumn] ?? '', order, today);
    if (!line && !row[dateColumn]?.trim()) continue;
    if (!line || line.length > 500 || !date) {
      rejected++;
      if (warnings.length < 100)
        warnings.push(
          `Zeile ${header + offset + 2}: ${!line ? 'Titel fehlt.' : !date ? 'Ungültiges Datum.' : 'Titel ist zu lang.'}`,
        );
      continue;
    }
    const key = line + '\n' + date;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push({ line, date, split: splitNetflixTitle(line) });
  }
  // A show is recognised by its season/episode markers, or by several different episode titles
  // after the same name ("UNTAMED: Terces", "UNTAMED: Goldrausch"); one-season shows have none.
  const marked = new Set<string>();
  const rests = new Map<string, Set<string>>();
  const plain = new Set<string>();
  for (const { split } of lines) {
    if (split.kind === 'episode') marked.add(normalizeTitle(split.show));
    if (split.kind === 'title') plain.add(normalizeTitle(split.title));
    if (split.kind === 'maybe') {
      const show = normalizeTitle(split.show);
      (rests.get(show) ?? rests.set(show, new Set()).get(show)!).add(normalizeTitle(split.rest));
    }
  }
  const isShow = (show: string) =>
    marked.has(show) || ((rests.get(show)?.size ?? 0) >= 2 && !plain.has(show));
  const titles = new Map<string, ImportPayload>();
  const get = (type: 'MOVIE' | 'TV', title: string) => {
    const key = type + ':' + normalizeTitle(title);
    let item = titles.get(key);
    if (!item) {
      if (titles.size >= MAX_TITLES) throw new Error('Maximal 10.000 Titel pro Import.');
      item = payload(type, title);
      titles.set(key, item);
    }
    return item;
  };
  for (const { line, date, split } of lines) {
    let episode: ImportEpisodeTitle | null = null;
    let show = '';
    if (split.kind === 'episode') {
      show = split.show;
      episode = {
        season: split.season,
        ...(split.number !== undefined ? { number: split.number } : {}),
        title: split.title,
        date,
        line,
      };
    } else if (split.kind === 'maybe' && isShow(normalizeTitle(split.show))) {
      show = split.show;
      episode = { season: null, title: split.rest, date, line };
    }
    if (episode) {
      const item = get('TV', show);
      (item.episodeTitles ??= []).push(episode);
      item.seenBy = earlier(item.seenBy, date);
      continue;
    }
    const title = split.kind === 'title' ? split.title : split.kind === 'maybe' ? split.full : '';
    const item = get('MOVIE', title);
    item.watches.push({ date, key: '' });
    item.seenBy = earlier(item.seenBy, date);
    // Seen once and without markers: a film with a subtitle, or one episode of a show.
    if (split.kind === 'maybe') {
      item.alternative ??= { title: split.show, episodeTitles: [] };
      item.alternative.episodeTitles.push({ season: null, title: split.rest, date, line });
    }
  }
  for (const item of titles.values()) {
    item.watches.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const counts = new Map<string, number>();
    for (const watch of item.watches) {
      const count = (counts.get(watch.date!) ?? 0) + 1;
      counts.set(watch.date!, count);
      watch.key = watch.date + ':' + count;
    }
    item.episodeTitles?.sort((a, b) => a.date.localeCompare(b.date));
  }
  if (!titles.size)
    throw new Error('Keine importierbaren Titel gefunden. ' + warnings.slice(0, 3).join(' '));
  if (rejected)
    warnings.unshift(
      `${rejected} ungültige Zeilen wurden ausgelassen. Bitte vor Bestätigung prüfen.`,
    );
  warnings.push(
    'Netflix: Der Titelverlauf enthält keine Bewertungen und kein Erscheinungsjahr. Folgen werden über ihre Titel bei TMDB gesucht; schon eingetragene Sichtungen werden nicht doppelt angelegt.',
  );
  return {
    rows: [...titles.values()],
    warnings: warnings.slice(0, 100),
    inputRows: body.length,
    rejected,
  };
}
