import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isBookCoverUrl, pageRef, parseRef } from '@taleshelf/contracts';
import { api, ApiError } from '@taleshelf/ui/api';

/**
 * Readable address of a film or series page under its section: `/movies/5923f600-dune`,
 * `/shows/1a2b3c4d-the-bear`. Without a known type `/media/…` still works and moves there.
 */
export function mediaHref(
  media: { id: string; title?: string | null; type?: 'MOVIE' | 'TV' | null },
  suffix = '',
) {
  const section = media.type === 'MOVIE' ? '/movies/' : media.type === 'TV' ? '/shows/' : '/media/';
  return section + pageRef(media.id, media.title) + suffix;
}
/** Readable address of a book page: `/books/1a2b3c4d-the-hobbit`. */
export function bookHref(book: { id: string; title?: string | null }, suffix = '') {
  return '/books/' + pageRef(book.id, book.title) + suffix;
}
/** Open Library covers come in S/M/L; lists use the medium size to spare their CDN. */
export function bookCoverAt(url: string | null, size: 'S' | 'M' | 'L') {
  return url && isBookCoverUrl(url) ? url.replace(/-[SML]\.jpg/, '-' + size + '.jpg') : null;
}
/**
 * Id behind the route segment: a full id is used as it is, a readable reference is looked up
 * once (it never changes, so it is cached for the session).
 */
export function useResolvedId(kind: 'media' | 'books', segment: string) {
  const parsed = parseRef(segment);
  const direct = kind === 'media' && parsed && 'id' in parsed ? parsed.id : null;
  const query = useQuery({
    queryKey: ['ref', kind, segment],
    enabled: !direct && !!parsed,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    queryFn: () => api<{ id: string }>('/refs/' + kind + '/' + encodeURIComponent(segment)),
  });
  return {
    id: direct ?? query.data?.id ?? null,
    pending: !direct && !!parsed && query.isPending,
    error: parsed ? query.error : new ApiError('Nicht gefunden.', 404),
    retry: () => void query.refetch(),
  };
}
/**
 * Shows the readable address in the address bar (old links with full ids, renamed titles)
 * without navigating; query and hash stay.
 */
export function useCanonicalPath(path: string | null) {
  useEffect(() => {
    if (!path || typeof window === 'undefined') return;
    const current = window.location.pathname;
    // Sub-pages such as /books/<ref>/edit keep their tail.
    const base = current.split('/').slice(0, 3).join('/');
    if (decodeURIComponent(base) === path) return;
    const next = path + current.slice(base.length) + window.location.search + window.location.hash;
    window.history.replaceState(window.history.state, '', next);
  }, [path]);
}
