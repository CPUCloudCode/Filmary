import { Prisma } from '@taleshelf/database';
import { tmdbOnlyFilters, type CatalogQuery } from '@taleshelf/contracts';

export const LOCAL_PAGE_SIZE = 20;
/** Bayesian prior for TMDB ratings in the combined score: 50 votes at 6.5/10. */
const TMDB_PRIOR_VOTES = 50;
const TMDB_PRIOR_MEAN = 65;
/** Taleshelf ratings count at most half; with five ratings they reach a quarter. */
const TALESHELF_WEIGHT_MAX = 0.5;
const TALESHELF_WEIGHT_HALF = 5;
/** Share of TMDB in the combined popularity; Taleshelf activity fills the rest. */
const TMDB_POPULARITY_SHARE = 0.6;

const tvStatusNames = {
  returning: 'Returning Series',
  production: 'In Production',
  ended: 'Ended',
  canceled: 'Canceled',
} as const;

export function ignoredLocalFilters(input: CatalogQuery) {
  return tmdbOnlyFilters.filter((key) => {
    const value = input[key];
    return Array.isArray(value) ? value.length > 0 : value !== undefined && value !== '';
  });
}

/**
 * Ordered ids (and the total) of Taleshelf's known catalog for the Taleshelf or combined source.
 * "taleshelf" keeps titles with public Taleshelf activity or a visible Taleshelf popularity; "combined"
 * ranks every stored title by TMDB and Taleshelf figures together. Filters use stored metadata.
 */
/** SQL: the snapshot column lists one of `ids` as subscription/free offer in `region`. */
export function subscriptionCondition(
  column: Prisma.Sql,
  { region, ids }: { region: string; ids: number[] },
) {
  return Prisma.sql`EXISTS (SELECT 1 FROM jsonb_array_elements_text(${column} -> ${region} -> 's') AS offer(id) WHERE offer.id::int = ANY(${ids}::int[]))`;
}

/**
 * `subscription`: keep titles whose stored availability snapshot lists one of these services
 * as subscription/free offer in the country. Titles without a snapshot count as unknown and
 * are not included.
 */
export function localDiscoveryQuery(
  input: CatalogQuery,
  language: string,
  subscription: { region: string; ids: number[] } | null = null,
) {
  const type = input.type === 'TV' ? 'TV' : 'MOVIE';
  const source = input.source === 'combined' ? 'combined' : 'taleshelf';
  const genreId = (id: number) => 'tmdb:' + type + ':' + id;
  const where: Prisma.Sql[] = [Prisma.sql`m."type" = ${type}::"MediaType"`];
  const required = [...new Set([...(input.genres ?? []), ...(input.genre ? [input.genre] : [])])];
  for (const id of required)
    where.push(
      Prisma.sql`EXISTS (SELECT 1 FROM "MediaGenre" g WHERE g."mediaId" = m."id" AND g."genreId" = ${genreId(id)})`,
    );
  if (input.excludedGenres?.length)
    where.push(
      Prisma.sql`NOT EXISTS (SELECT 1 FROM "MediaGenre" g WHERE g."mediaId" = m."id" AND g."genreId" IN (${Prisma.join(input.excludedGenres.map(genreId))}))`,
    );
  const from = input.year ?? input.yearFrom;
  const to = input.year ?? input.yearTo;
  if (from) where.push(Prisma.sql`m."releaseDate" >= make_date(${from}::int, 1, 1)`);
  if (to) where.push(Prisma.sql`m."releaseDate" < make_date(${to + 1}::int, 1, 1)`);
  if (input.ratingMin) where.push(Prisma.sql`m."communityRating" >= ${input.ratingMin}::float8`);
  if (input.votesMin) where.push(Prisma.sql`m."voteCount" >= ${input.votesMin}::int`);
  if (input.runtimeMin !== undefined)
    where.push(Prisma.sql`m."runtimeMinutes" >= ${input.runtimeMin}::int`);
  if (input.runtimeMax !== undefined)
    where.push(Prisma.sql`m."runtimeMinutes" <= ${input.runtimeMax}::int`);
  if (input.lang) where.push(Prisma.sql`m."originalLanguage" = ${input.lang}`);
  if (input.tvStatus && type === 'TV')
    where.push(Prisma.sql`m."productionStatus" = ${tvStatusNames[input.tvStatus]}`);
  if (source === 'taleshelf')
    where.push(Prisma.sql`(s."mediaId" IS NOT NULL OR p."rank" IS NOT NULL)`);
  if (subscription) where.push(subscriptionCondition(Prisma.sql`m."watchProviders"`, subscription));

  const tmdbBayes = Prisma.sql`CASE WHEN tmdb_rating IS NOT NULL THEN
    (tmdb_votes * tmdb_rating + ${TMDB_PRIOR_VOTES}::float8 * ${TMDB_PRIOR_MEAN}::float8)
      / (tmdb_votes + ${TMDB_PRIOR_VOTES}::float8) END`;
  const taleshelfWeight = Prisma.sql`(${TALESHELF_WEIGHT_MAX}::float8 * ratings / (ratings + ${TALESHELF_WEIGHT_HALF}::float8))`;
  const combinedScore = Prisma.sql`CASE
    WHEN tmdb_rating IS NULL THEN taleshelf_score
    WHEN taleshelf_score IS NULL THEN ${tmdbBayes}
    ELSE (1 - ${taleshelfWeight}) * ${tmdbBayes} + ${taleshelfWeight} * taleshelf_score END`;
  const sort = input.sort ?? 'popularity';
  const order: Record<typeof sort, Prisma.Sql> =
    source === 'taleshelf'
      ? {
          popularity: Prisma.sql`trend DESC, members DESC, watchers DESC, tmdb_pop DESC NULLS LAST`,
          rating: Prisma.sql`taleshelf_score DESC NULLS LAST, ratings DESC`,
          votes: Prisma.sql`ratings DESC, taleshelf_score DESC NULLS LAST`,
          watched: Prisma.sql`watchers DESC, views DESC, members DESC`,
          favorites: Prisma.sql`favorites DESC, watchers DESC`,
          newest: Prisma.sql`release_date DESC NULLS LAST`,
          oldest: Prisma.sql`release_date ASC NULLS LAST`,
          title: Prisma.sql`lower(title) ASC`,
        }
      : {
          popularity: Prisma.sql`(${TMDB_POPULARITY_SHARE}::float8 * tmdb_pct + ${1 - TMDB_POPULARITY_SHARE}::float8 * taleshelf_pct) DESC, tmdb_pop DESC NULLS LAST`,
          rating: Prisma.sql`${combinedScore} DESC NULLS LAST, (tmdb_votes + ratings) DESC`,
          votes: Prisma.sql`(tmdb_votes + ratings) DESC`,
          watched: Prisma.sql`watchers DESC, views DESC, tmdb_pct DESC`,
          favorites: Prisma.sql`favorites DESC, watchers DESC, tmdb_pct DESC`,
          newest: Prisma.sql`release_date DESC NULLS LAST`,
          oldest: Prisma.sql`release_date ASC NULLS LAST`,
          title: Prisma.sql`lower(title) ASC`,
        };
  const offset = (input.page - 1) * LOCAL_PAGE_SIZE;
  return Prisma.sql`
    WITH base AS (
      SELECT
        m."id",
        m."releaseDate" AS release_date,
        coalesce(nullif(t."title", ''), m."title") AS title,
        m."popularity" AS tmdb_pop,
        m."communityRating" AS tmdb_rating,
        coalesce(m."voteCount", 0)::float8 AS tmdb_votes,
        coalesce(s."members", 0) AS members,
        coalesce(s."watchers", 0) AS watchers,
        coalesce(s."views", 0) AS views,
        coalesce(s."ratings", 0)::float8 AS ratings,
        s."weightedScore" AS taleshelf_score,
        coalesce(s."favorites", 0) AS favorites,
        CASE WHEN p."rank" IS NOT NULL THEN p."score" ELSE 0 END AS trend
      FROM "Media" m
      LEFT JOIN "MediaStats" s ON s."mediaId" = m."id"
      LEFT JOIN "MediaPopularity" p ON p."mediaId" = m."id"
      LEFT JOIN "MediaTranslation" t ON t."mediaId" = m."id" AND t."language" = ${language}
      WHERE ${Prisma.join(where, ' AND ')}
    ),
    ranked AS (
      SELECT
        *,
        percent_rank() OVER (ORDER BY coalesce(tmdb_pop, 0)) AS tmdb_pct,
        percent_rank() OVER (ORDER BY trend + members + watchers) AS taleshelf_pct
      FROM base
    )
    SELECT "id", (count(*) OVER ())::int AS total
    FROM ranked
    ORDER BY ${order[sort]}, "id"
    LIMIT ${LOCAL_PAGE_SIZE}::int OFFSET ${offset}::int`;
}
