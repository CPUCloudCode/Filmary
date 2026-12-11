'use client';
import { SearchPage } from './search/search';
export { ResultGrid } from './catalog-results';

export function Browse({ type }: { type: 'MOVIE' | 'TV' }) {
  return <SearchPage scope={type === 'MOVIE' ? 'movie' : 'tv'} />;
}
