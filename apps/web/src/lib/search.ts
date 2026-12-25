export type SearchKind = 'all' | 'movie' | 'tv' | 'person' | 'user' | 'lists';
export const searchKinds: SearchKind[] = ['all', 'movie', 'tv', 'person', 'user', 'lists'];
export const searchFilterKeys = [
  'genres',
  'excludedGenres',
  'year',
  'yearFrom',
  'yearTo',
  'ratingMin',
  'votesMin',
  'runtimeMin',
  'runtimeMax',
  'lang',
  'country',
  'providers',
  'mine',
  'tvStatus',
  'sort',
  'source',
  'hide',
] as const;
const legacyRuntime: Record<string, [number, number]> = {
  short: [1, 89],
  medium: [90, 120],
  long: [121, 150],
  epic: [151, 1000],
  ep30: [1, 30],
  ep60: [31, 60],
  ep90: [61, 1000],
};
export function normalizeSearchParams(source: Pick<URLSearchParams, 'toString'>) {
  const params = new URLSearchParams(source.toString());
  if (params.get('genre') && !params.get('genres')) params.set('genres', params.get('genre')!);
  const runtime = legacyRuntime[params.get('runtime') ?? ''];
  if (runtime) {
    params.set('runtimeMin', String(runtime[0]));
    params.set('runtimeMax', String(runtime[1]));
  }
  ['genre', 'runtime', 'page'].forEach((key) => params.delete(key));
  if (params.get('sort') === 'popularity' || params.get('q')) params.delete('sort');
  if (params.get('source') === 'tmdb') params.delete('source');
  // Links from before the rename to Taleshelf.
  if (params.get('source') === 'filmary') params.set('source', 'taleshelf');
  // Taleshelf-only sorts need a Taleshelf source.
  if (!params.get('source') && ['watched', 'favorites'].includes(params.get('sort') ?? ''))
    params.delete('sort');
  return params;
}
export function searchHref(
  kind: SearchKind,
  source: Pick<URLSearchParams, 'toString'> = new URLSearchParams(),
) {
  const params = normalizeSearchParams(source);
  params.delete('type');
  if (
    kind === 'all' &&
    ['upcoming', 'now_playing', 'on_the_air', 'airing_today'].includes(params.get('list') ?? '')
  )
    params.delete('list');
  if (kind === 'movie') params.delete('tvStatus');
  if (kind === 'movie' && ['on_the_air', 'airing_today'].includes(params.get('list') ?? ''))
    params.delete('list');
  if (kind === 'tv' && ['upcoming', 'now_playing'].includes(params.get('list') ?? ''))
    params.delete('list');
  if (kind === 'all') params.delete('source');
  if (kind === 'all' && ['watched', 'favorites'].includes(params.get('sort') ?? ''))
    params.delete('sort');
  // Section and tags of the published lists; another kind or the tab itself starts without them.
  params.delete('group');
  params.delete('tags');
  if (kind === 'person' || kind === 'user' || kind === 'lists') {
    for (const key of [...searchFilterKeys, 'list']) params.delete(key);
    params.set('type', kind);
  }
  const path = kind === 'movie' ? '/search/movies' : kind === 'tv' ? '/search/shows' : '/search';
  return path + (params.size ? '?' + params.toString() : '');
}
export function catalogSearchParams(kind: 'movie' | 'tv', source: URLSearchParams) {
  const params: Record<string, string> = { type: kind === 'movie' ? 'MOVIE' : 'TV' };
  const q = source.get('q')?.trim();
  if (q) params.q = q;
  for (const key of searchFilterKeys) {
    const value = source.get(key);
    if (
      !value ||
      key === 'hide' ||
      (key === 'tvStatus' && kind !== 'tv') ||
      (q && (key === 'sort' || key === 'source'))
    )
      continue;
    params[key] = value;
  }
  if (!q && !Object.keys(params).some((key) => key !== 'type'))
    params.list = source.get('list') ?? 'trending';
  return params;
}
