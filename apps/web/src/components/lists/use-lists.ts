'use client';
import { useState } from 'react';
import { keepPreviousData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@taleshelf/ui/api';
import {
  LIBRARY_BULK_ADD_MAX,
  type BookBulkResult,
  type LibraryBulkResult,
  type PublishedListItem,
  type PublishedListKind,
  type PublishedListPage,
  type PublishedListSort,
  type PublishedListTag,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { todayIso } from '../../lib/format';
import { useActions } from '../../lib/hooks';
import { useSession } from '../shell/providers';

/** The search field allows more than a list title can hold. */
export const listTerm = (term: string) => term.slice(0, 80).trim();

/** Published lists of one kind, page by page. */
export function usePublishedLists(
  kind: PublishedListKind,
  term: string,
  sort: PublishedListSort,
  tags: PublishedListTag[] = [],
) {
  const q = listTerm(term);
  const { locale } = useI18n();
  const { session, loading } = useSession();
  return useInfiniteQuery({
    queryKey: [
      'published-list',
      'list',
      kind,
      sort,
      q,
      tags.join(),
      session.user?.id ?? null,
      locale,
    ],
    enabled: !loading,
    initialPageParam: 1,
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) =>
      api<PublishedListPage>(
        '/public-lists?' +
          new URLSearchParams({
            kind,
            sort,
            page: String(pageParam),
            ...(q ? { q } : {}),
            ...(tags.length ? { tags: tags.join() } : {}),
          }),
      ),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
}
/** The own saved lists, page by page. */
export function useSavedLists() {
  const { locale } = useI18n();
  const { session } = useSession();
  return useInfiniteQuery({
    queryKey: ['published-list', 'saved', session.user?.id ?? null, locale],
    enabled: !!session.user,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => api<PublishedListPage>('/public-lists/saved?page=' + pageParam),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
}

/** Writes to published lists and proposals; every view of them is fresh afterwards. */
export function useListWrite() {
  const { session } = useSession();
  const client = useQueryClient();
  return async <T>(path: string, method: string, body?: unknown) => {
    const result = await api<T>(
      '/public-lists' + path,
      { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
      session.csrfToken,
    );
    await Promise.all(
      ['published-list', 'forum'].map((key) => client.invalidateQueries({ queryKey: [key] })),
    );
    return result;
  };
}

/** Marking a series as seen loads its episodes, so finished titles go in small parts. */
const SEEN_CHUNK = 5;
const BOOK_CHUNK = 50;
const chunks = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );

/**
 * Plans all titles of a list that have no status yet, or marks the rest as seen. Runs in parts,
 * so a long list shows how far it is; a failure keeps what is done already.
 */
export function useBulkTrack() {
  const { session } = useSession();
  const { locale } = useI18n();
  const client = useQueryClient();
  const { refresh } = useActions();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const run = async (items: PublishedListItem[], status: 'PLANNING' | 'COMPLETED') => {
    const media = items.flatMap((item) => (item.kind === 'media' ? [item.media.id] : []));
    const books = items.flatMap((item) => (item.kind === 'book' ? [item.book.id] : []));
    const post = <T>(path: string, body: unknown) =>
      api<T>(path, { method: 'POST', body: JSON.stringify(body) }, session.csrfToken);
    let done = 0;
    let changed = 0;
    setProgress({ done, total: items.length });
    try {
      for (const mediaIds of chunks(
        media,
        status === 'COMPLETED' ? SEEN_CHUNK : LIBRARY_BULK_ADD_MAX,
      )) {
        changed += (await post<LibraryBulkResult>('/library/bulk-add', { mediaIds, status }))
          .updated;
        done += mediaIds.length;
        setProgress({ done, total: items.length });
      }
      for (const bookIds of chunks(books, BOOK_CHUNK)) {
        const result = await post<BookBulkResult>('/books/library/bulk', {
          bookIds,
          status,
          date: todayIso(),
          language: locale,
        });
        changed += result.created + result.updated;
        done += bookIds.length;
        setProgress({ done, total: items.length });
      }
    } finally {
      await Promise.all([
        refresh(),
        ...['book-index', 'book-library', 'book-facets', 'book-goals', 'user-books'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ]);
      setProgress(null);
    }
    return changed;
  };
  return { run, progress };
}
