import type { CatalogQuery } from '@taleshelf/contracts';
import type { ProviderTitle, ProviderFullTitle } from '@taleshelf/metadata';

export function matchesSearchFilters(item: ProviderTitle, input: CatalogQuery) {
  const date = item.release_date || item.first_air_date || '';
  const year = date ? Number(date.slice(0, 4)) : null;
  const genres = item.genre_ids ?? item.genres?.map((genre) => genre.id) ?? [];
  if (
    [...(input.genre ? [input.genre] : []), ...(input.genres ?? [])].some(
      (id) => !genres.includes(id),
    )
  )
    return false;
  if (input.excludedGenres?.some((id) => genres.includes(id))) return false;
  if (input.year && year !== input.year) return false;
  if (input.yearFrom && (!year || year < input.yearFrom)) return false;
  if (input.yearTo && (!year || year > input.yearTo)) return false;
  if (input.ratingMin && item.vote_average * 10 < input.ratingMin) return false;
  if (input.votesMin && (item.vote_count ?? 0) < input.votesMin) return false;
  if (input.lang && item.original_language !== input.lang) return false;
  return true;
}
export function needsSearchDetail(input: CatalogQuery) {
  return (
    input.runtimeMin !== undefined ||
    input.runtimeMax !== undefined ||
    !!input.providers?.length ||
    !!input.tvStatus ||
    !!input.country
  );
}
/** `subscriptionOnly`: rent/buy offers do not count (the "in my subscriptions" filter). */
export function matchesSearchDetail(
  item: ProviderFullTitle,
  input: CatalogQuery,
  region: string,
  subscriptionOnly = false,
) {
  const runtime =
    [item.runtime, ...(item.episode_run_time ?? []), item.last_episode_to_air?.runtime].find(
      (value) => value != null && value > 0,
    ) ?? null;
  if (input.runtimeMin !== undefined && (runtime === null || runtime < input.runtimeMin))
    return false;
  if (input.runtimeMax !== undefined && (runtime === null || runtime > input.runtimeMax))
    return false;
  const status = {
    returning: 'Returning Series',
    production: 'In Production',
    ended: 'Ended',
    canceled: 'Canceled',
  };
  if (input.tvStatus && item.status !== status[input.tvStatus]) return false;
  if (
    input.country &&
    ![
      ...(item.origin_country ?? []),
      ...(item.production_countries?.map((country) => country.iso_3166_1) ?? []),
    ].includes(input.country)
  )
    return false;
  if (input.providers?.length) {
    const available = item['watch/providers']?.results[region];
    const ids = new Set(
      [
        ...(available?.flatrate ?? []),
        ...(available?.free ?? []),
        ...(available?.ads ?? []),
        ...(subscriptionOnly ? [] : (available?.rent ?? [])),
        ...(subscriptionOnly ? [] : (available?.buy ?? [])),
      ].map((provider) => provider.provider_id),
    );
    if (!input.providers.some((id) => ids.has(id))) return false;
  }
  return true;
}
