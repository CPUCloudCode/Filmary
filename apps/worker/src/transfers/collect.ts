import { createHash } from 'node:crypto';
import type { ImportPayload } from '@taleshelf/contracts';

export const MAX_TITLES = 10000;
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const normalizeTitle = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

export interface TitleRef {
  type: 'MOVIE' | 'TV';
  title: string;
  year: number | null;
  tmdbId?: string;
  imdbId?: string;
}

/** Stable identity of a title inside one upload: TMDB ID, then IMDb ID, then title and year. */
export function titleKey(ref: TitleRef) {
  return (
    ref.type +
    ':' +
    (ref.tmdbId
      ? 'tmdb:' + ref.tmdbId
      : ref.imdbId || normalizeTitle(ref.title) + ':' + (ref.year ?? ''))
  );
}

/** The Unix epoch day: Trakt and other sources store "date unknown" as 1970-01-01. */
export const isEpochPlaceholder = (time: number) => time >= 0 && time < 86_400_000;

/**
 * Validates an instant and returns it as ISO string, or null for missing/future/invalid values
 * and the Unix epoch placeholder for an unknown date (such viewings become undated).
 */
export function instant(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 40) return null;
  const time = Date.parse(value);
  if (
    !Number.isFinite(time) ||
    time < Date.UTC(1900, 0, 1) ||
    time > Date.now() + 86400000 ||
    isEpochPlaceholder(time)
  )
    return null;
  return new Date(time).toISOString();
}

/**
 * Sorts episode viewings and assigns stable occurrence keys (`S1E2:<day|undated>:<n>`). Undated
 * catch-up viewings are dropped for episodes that also have a dated one; one undated viewing per
 * episode is enough.
 */
export function finalizeEpisodes(title: ImportPayload) {
  if (!title.episodes?.length) return;
  const dated = new Set(
    title.episodes.filter((e) => e.date !== null).map((e) => e.season + 'x' + e.number),
  );
  const sorted = title.episodes
    .filter((e) => e.date !== null || !dated.has(e.season + 'x' + e.number))
    .sort(
      (a, b) =>
        a.season - b.season ||
        a.number - b.number ||
        String(a.at ?? a.date).localeCompare(String(b.at ?? b.date)),
    );
  const seen = new Map<string, number>();
  const unique: typeof sorted = [];
  for (const episode of sorted) {
    const base = 'S' + episode.season + 'E' + episode.number + ':' + (episode.date ?? 'undated');
    const count = (seen.get(base) ?? 0) + 1;
    if (episode.date === null && count > 1) continue;
    seen.set(base, count);
    episode.key = base + ':' + count;
    unique.push(episode);
  }
  title.episodes = unique;
}

/**
 * Collects titles from structured sources (Trakt, TaleShelf archive). Watches are appended raw and
 * receive their occurrence keys in `finish`, so repeated uploads produce the same keys.
 */
export class TitleCollector {
  private titles = new Map<string, ImportPayload>();
  warnings: string[] = [];
  rejected = 0;

  get size() {
    return this.titles.size;
  }
  has(ref: TitleRef) {
    return this.titles.has(titleKey(ref));
  }
  /** The already collected title for a reference, without creating one. */
  peek(ref: TitleRef) {
    return this.titles.get(titleKey(ref));
  }
  get(ref: TitleRef, status: ImportPayload['status']): ImportPayload {
    const key = titleKey(ref);
    let title = this.titles.get(key);
    if (!title) {
      if (this.titles.size >= MAX_TITLES) throw new Error('Maximal 10.000 Titel pro Import.');
      title = {
        title: ref.title || ref.tmdbId || ref.imdbId || '?',
        year: ref.year,
        type: ref.type,
        ...(ref.tmdbId ? { tmdbId: ref.tmdbId } : {}),
        ...(ref.imdbId ? { imdbId: ref.imdbId } : {}),
        sourceKey: hash(key),
        status,
        favorite: false,
        notes: '',
        providedFields: [],
        reviews: [],
        watches: [],
        lists: [],
      };
      this.titles.set(key, title);
    }
    return title;
  }
  warn(message: string) {
    if (this.warnings.length < 100) this.warnings.push(message);
  }
  reject(message: string) {
    this.rejected++;
    this.warn(message);
  }
  finish() {
    for (const title of this.titles.values()) {
      if (title.watches.some((w) => w.date !== null))
        title.watches = title.watches.filter((w) => w.date !== null);
      title.watches.sort((a, b) => String(a.at ?? a.date).localeCompare(String(b.at ?? b.date)));
      const occurrences = new Map<string, number>();
      for (const watch of title.watches) {
        const date = watch.date ?? 'undated';
        const count = (occurrences.get(date) ?? 0) + 1;
        occurrences.set(date, count);
        watch.key = date + ':' + count;
      }
      finalizeEpisodes(title);
      if (title.reviews.length > 1)
        title.notes +=
          (title.notes ? '\n' : '') +
          title.reviews
            .slice(1)
            .map((r) => 'Weitere Rezension:\n' + r.body)
            .join('\n\n');
      if (title.notes.length > 10000) {
        title.notes = title.notes.slice(0, 10000);
        this.warn(title.title + ': Notizen wurden auf 10.000 Zeichen gekürzt.');
      }
    }
    return [...this.titles.values()];
  }
}
