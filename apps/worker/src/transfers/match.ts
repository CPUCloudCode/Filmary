import { createHash } from 'node:crypto';
import type { PrismaClient } from '@filmary/database';
import {
  TmdbError,
  TmdbProvider,
  persistSeason,
  persistTitle,
  type ProviderTitle,
} from '@filmary/metadata';
import type { Redis } from 'ioredis';
import type { ImportCandidate, ImportPayload } from '@filmary/contracts';
import { normalizeTitle } from './parse.js';

export function candidatesOf(titles: ProviderTitle[]): ImportCandidate[] {
  return titles.slice(0, 10).map((title) => ({
    tmdbId: String(title.id),
    title: title.title ?? title.name ?? '',
    year: Number((title.release_date ?? title.first_air_date ?? '').slice(0, 4)) || null,
  }));
}
function matchesTitle(row: ImportPayload, title: ProviderTitle): boolean {
  const name = normalizeTitle(row.title);
  return [title.title, title.name, title.original_title, title.original_name].some(
    (value) => !!value && normalizeTitle(value) === name,
  );
}
export function confidentMatch(row: ImportPayload, titles: ProviderTitle[]): ProviderTitle | null {
  if (!row.year) return null;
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
    private provider: TmdbProvider,
    private language: string,
    private region: string,
  ) {}
  private async cached<T>(key: unknown, load: () => Promise<T>): Promise<T> {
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
    let found = await this.cached(['search', row.type, row.title, row.year], () =>
      this.provider.matchTitle(row.type, row.title, row.year),
    );
    if (!found.results.length && row.year)
      found = await this.cached(['search', row.type, row.title, null], () =>
        this.provider.matchTitle(row.type, row.title),
      );
    let match = confidentMatch(row, found.results);
    if (!match && this.language !== 'en-US') {
      const english = await this.cached(['search', row.type, row.title, row.year, 'en-US'], () =>
        this.provider.matchTitle(row.type, row.title, row.year, 'en-US'),
      );
      const combined = new Map(
        [...found.results, ...english.results].map((title) => [title.id, title]),
      );
      found = { ...found, results: [...combined.values()] };
      match = confidentMatch(row, found.results);
    }
    if (!match && !found.results.some((title) => matchesTitle(row, title))) {
      // Festival and theatrical years can differ between providers. Offer nearby-year
      // titles for review even when the year-filtered search returned unrelated results.
      const language = 'en-US';
      const broader = await this.cached(['search', row.type, row.title, null, language], () =>
        this.provider.matchTitle(row.type, row.title, null, language),
      );
      const combined = new Map(
        [...found.results, ...broader.results].map((title) => [title.id, title]),
      );
      const rank = (title: ProviderTitle) => {
        const year = Number((title.release_date ?? title.first_air_date ?? '').slice(0, 4));
        return (
          (matchesTitle(row, title) ? 0 : 10000) +
          (row.year && year ? Math.abs(row.year - year) : 9999)
        );
      };
      found = { ...found, results: [...combined.values()].sort((a, b) => rank(a) - rank(b)) };
      // Deliberately keep match null: a different source year requires confirmation.
    }
    return {
      mediaId: match ? await this.ensure(row, String(match.id)) : null,
      candidates: candidatesOf(found.results),
    };
  }
}
