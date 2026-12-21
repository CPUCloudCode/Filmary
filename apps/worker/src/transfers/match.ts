import { createHash } from 'node:crypto';
import type { PrismaClient } from '@taleshelf/database';
import {
  TmdbError,
  TmdbProvider,
  persistSeason,
  persistTitle,
  type ProviderTitle,
} from '@taleshelf/metadata';
import type { Redis } from 'ioredis';
import type { ImportCandidate, ImportPayload } from '@taleshelf/contracts';
import { normalizeTitle } from './parse.js';

export function candidatesOf(titles: ProviderTitle[]): ImportCandidate[] {
  return titles.slice(0, 10).map((title) => ({
    tmdbId: String(title.id),
    title: title.title ?? title.name ?? '',
    year: Number((title.release_date ?? title.first_air_date ?? '').slice(0, 4)) || null,
  }));
}
/** A search result with the names the same title has in the other searched languages. */
export type SearchTitle = ProviderTitle & { aliases?: string[] };
export const namesOf = (title: SearchTitle) =>
  [
    title.title,
    title.name,
    title.original_title,
    title.original_name,
    ...(title.aliases ?? []),
  ].filter((value): value is string => !!value);
/**
 * Joins searches in several languages. The first list (the user's language) keeps its names for
 * display; a title found again keeps the other language's name as an alias, so "Das Universum"
 * still matches although the English search calls it "Our Universe".
 */
export function mergeResults(...lists: ProviderTitle[][]): SearchTitle[] {
  const byId = new Map<number, SearchTitle>();
  for (const list of lists)
    for (const title of list) {
      const known = byId.get(title.id);
      if (!known) {
        byId.set(title.id, { ...title });
        continue;
      }
      const names = new Set(namesOf(known));
      const extra = namesOf(title).filter((name) => !names.has(name));
      if (extra.length) known.aliases = [...(known.aliases ?? []), ...extra];
    }
  return [...byId.values()];
}
export function matchesTitle(row: Pick<ImportPayload, 'title'>, title: SearchTitle): boolean {
  const name = normalizeTitle(row.title);
  return namesOf(title).some((value) => normalizeTitle(value) === name);
}
export const releaseOf = (title: ProviderTitle) => title.release_date ?? title.first_air_date ?? '';
/** The day after `day`: a title released on the viewing day (or one off by time zone) counts. */
export const dayAfter = (day: string) =>
  new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
/**
 * Without a year (Netflix): the same name, released by the first viewing. Several namesakes
 * count as one match only when one of them is clearly the most popular.
 */
export function datelessMatch(
  row: Pick<ImportPayload, 'title' | 'seenBy'>,
  titles: ProviderTitle[],
): ProviderTitle[] {
  const limit = row.seenBy ? dayAfter(row.seenBy) : '9999-12-31';
  return titles
    .filter((title) => matchesTitle(row, title) && !!releaseOf(title) && releaseOf(title) <= limit)
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
}
export function clearFavourite(titles: ProviderTitle[]): ProviderTitle | null {
  if (titles.length === 1) return titles[0]!;
  const [first, second] = titles;
  return first && second && (first.popularity ?? 0) >= 3 * Math.max(1, second.popularity ?? 0)
    ? first
    : null;
}
export function confidentMatch(row: ImportPayload, titles: ProviderTitle[]): ProviderTitle | null {
  if (!row.year) return row.seenBy ? clearFavourite(datelessMatch(row, titles)) : null;
  const exact = titles.filter(
    (title) =>
      matchesTitle(row, title) &&
      Number((title.release_date ?? title.first_air_date ?? '').slice(0, 4)) === row.year,
  );
  return exact.length === 1 ? exact[0]! : null;
}
export class ImportMatcher {
  constructor(
    private db: PrismaClient,
    private redis: Redis,
    readonly provider: TmdbProvider,
    readonly language: string,
    private region: string,
    /** The importing user's interface language: searched first, names shown in suggestions. */
    readonly searchLanguage: string = language,
  ) {}
  /** The same matcher (and caches) searching in an import's language first. */
  forLanguage(language: string | undefined) {
    return new ImportMatcher(
      this.db,
      this.redis,
      this.provider,
      this.language,
      this.region,
      language ?? this.language,
    );
  }
  /** Search order: the user's language, the instance language, then English. */
  get languages() {
    return [...new Set([this.searchLanguage, this.language, 'en-US'])];
  }
  /** One cached TMDB search; the instance language keeps its earlier cache key. */
  search(type: 'MOVIE' | 'TV', title: string, year: number | null, language: string) {
    const key =
      language === this.language
        ? ['search', type, title, year]
        : ['search', type, title, year, language];
    return this.cached(key, () =>
      language === this.language
        ? this.provider.matchTitle(type, title, year)
        : this.provider.matchTitle(type, title, year, language),
    );
  }
  async cached<T>(key: unknown, load: () => Promise<T>): Promise<T> {
    const cacheKey =
      'tmdb:import:v2:' +
      createHash('sha256')
        .update(JSON.stringify([this.language, this.region, key]))
        .digest('hex');
    const cached = await this.redis.get(cacheKey);
    if (cached) return JSON.parse(cached) as T;
    const result = await load();
    await this.redis.set(cacheKey, JSON.stringify(result), 'EX', 86400);
    return result;
  }
  async ensure(row: ImportPayload, tmdbId: string) {
    const ref = await this.db.externalReference.findUnique({
      where: { provider_type_externalId: { provider: 'tmdb', type: row.type, externalId: tmdbId } },
      include: { media: { select: { people: true } } },
    });
    // Discovery records have no runtime/credits yet. Fill them before freezing watch runtimes.
    if (ref && ref.media.people !== null) return ref.mediaId;
    const title = await this.cached(['detail', row.type, tmdbId], () =>
      this.provider.fullDetail(row.type, tmdbId),
    );
    return (
      await persistTitle(this.db, row.type, title, this.language, this.region, { full: true })
    ).id;
  }
  /**
   * Imports the seasons an episode history refers to (episodes are loaded on demand elsewhere)
   * and returns how many referenced episodes TMDB does not know under that season/number.
   */
  async ensureEpisodes(mediaId: string, tmdbId: string, row: ImportPayload) {
    const wanted = new Map<number, Set<number>>();
    for (const item of [...(row.episodes ?? []), ...(row.episodeRatings ?? [])])
      (wanted.get(item.season) ?? wanted.set(item.season, new Set()).get(item.season)!).add(
        item.number,
      );
    for (const item of row.seasonRatings ?? [])
      if (!wanted.has(item.season)) wanted.set(item.season, new Set());
    if (!wanted.size) return 0;
    const seasons = await this.db.season.findMany({
      where: { mediaId, number: { in: [...wanted.keys()] } },
      select: { number: true, episodesImportedAt: true },
    });
    for (const number of wanted.keys()) {
      if (seasons.find((season) => season.number === number)?.episodesImportedAt) continue;
      try {
        const data = await this.cached(['season', tmdbId, number], () =>
          this.provider.season(tmdbId, number),
        );
        await persistSeason(this.db, mediaId, data);
      } catch (error) {
        if (!(error instanceof TmdbError && error.status === 404)) throw error;
      }
    }
    const known = await this.db.episode.findMany({
      where: { mediaId, season: { number: { in: [...wanted.keys()] } } },
      select: { number: true, season: { select: { number: true } } },
    });
    const have = new Set(known.map((episode) => episode.season.number + 'x' + episode.number));
    let missing = 0;
    for (const [season, numbers] of wanted)
      for (const number of numbers) if (!have.has(season + 'x' + number)) missing++;
    return missing;
  }
  /** Title search without a year in every search language (cached), user's names first. */
  async searchAll(type: 'MOVIE' | 'TV', title: string): Promise<SearchTitle[]> {
    const lists: ProviderTitle[][] = [];
    for (const language of this.languages)
      lists.push((await this.search(type, title, null, language)).results);
    return mergeResults(...lists);
  }
  async match(row: ImportPayload) {
    if (row.tmdbId) return { mediaId: await this.ensure(row, row.tmdbId), candidates: [] };
    if (row.imdbId) {
      const titles = await this.cached(['imdb', row.type, row.imdbId], () =>
        this.provider.findImdb(row.type, row.imdbId!),
      );
      return {
        mediaId: titles.length === 1 ? await this.ensure(row, String(titles[0]!.id)) : null,
        candidates: candidatesOf(titles),
      };
    }
    // A partial local catalogue cannot establish global title/year uniqueness. Reuse
    // provider search results, and reuse local metadata only after choosing a TMDB ID.
    const [first, ...others] = this.languages;
    let found = await this.search(row.type, row.title, row.year, first!);
    if (!found.results.length && row.year)
      found = await this.search(row.type, row.title, null, first!);
    let match = confidentMatch(row, found.results);
    for (const language of others) {
      if (match) break;
      const more = await this.search(row.type, row.title, row.year, language);
      found = { ...found, results: mergeResults(found.results, more.results) };
      match = confidentMatch(row, found.results);
    }
    if (!match && !found.results.some((title) => matchesTitle(row, title))) {
      // Festival and theatrical years can differ between providers. Offer nearby-year
      // titles for review even when the year-filtered search returned unrelated results.
      const broader = await this.search(row.type, row.title, null, 'en-US');
      const combined = mergeResults(found.results, broader.results);
      const rank = (title: ProviderTitle) => {
        const year = Number((title.release_date ?? title.first_air_date ?? '').slice(0, 4));
        return (
          (matchesTitle(row, title) ? 0 : 10000) +
          (row.year && year ? Math.abs(row.year - year) : 9999)
        );
      };
      found = { ...found, results: combined.sort((a, b) => rank(a) - rank(b)) };
      // Deliberately keep match null: a different source year requires confirmation.
    }
    return {
      mediaId: match ? await this.ensure(row, String(match.id)) : null,
      candidates: candidatesOf(found.results),
    };
  }
}
