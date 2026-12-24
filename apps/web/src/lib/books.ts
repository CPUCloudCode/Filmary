'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { BOOK_SHELF_BULK_MAX, editionLanguageCodes } from '@taleshelf/contracts';
import type {
  BookBulkInput,
  BookBulkResult,
  BookShelfBulkAction,
  BookShelfBulkResult,
  BookIndexItem,
  BookContributionInput,
  BookContributionItem,
  BookDetail,
  BookLibraryEntry,
  BookReviewItem,
  BookProvider,
  BookSourceRef,
  BookGoalItem,
  BookListDetail,
  HardcoverConnectionInfo,
  HardcoverSettings,
  readingStatus,
} from '@taleshelf/contracts';
import type { z } from 'zod';
import { useSession } from '../components/shell/providers';
import { api } from '@taleshelf/ui/api';

export type ReadingStatus = z.infer<typeof readingStatus>;
export type BookEntryValue = Omit<BookLibraryEntry, 'book' | 'edition' | 'progressPercent'>;

/** Reading order of the status tabs: active first, then planned, finished and paused. */
export const readingOrder: ReadingStatus[] = [
  'READING',
  'REREADING',
  'PLANNING',
  'COMPLETED',
  'ON_HOLD',
  'DROPPED',
];
/** Book statuses reuse the colour-blind-safe status palette of films and series. */
export const readingTone: Record<ReadingStatus, string> = {
  READING: 'watching',
  REREADING: 'rewatching',
  PLANNING: 'planning',
  COMPLETED: 'completed',
  ON_HOLD: 'paused',
  DROPPED: 'dropped',
};
/** Query keys of the book context; every write refreshes them together. */
const bookKeys = [
  'book',
  'book-index',
  'book-series',
  'book-entry',
  'book-library',
  'book-search',
  'book-reviews',
  'book-review',
  'book-own-review',
  'book-contributions',
  'book-moderation',
  'book-contribution',
  'book-series-characters',
  'user-books',
  'book-facets',
  'book-lists',
  'book-list',
  'book-membership',
  'published-list',
  'book-goals',
  'hardcover',
  'media-sources',
  'book-adaptations',
];
/** Display names of the catalog sources; NYT only supplies bestseller lists. */
export const providerNames: Record<BookProvider | 'nyt' | 'local', string> = {
  openlibrary: 'Open Library',
  dnb: 'Deutsche Nationalbibliothek',
  hardcover: 'Hardcover',
  googlebooks: 'Google Books',
  nyt: 'The New York Times',
  local: 'Taleshelf',
};
/** Short badges for result cards. */
export const providerShort: Record<BookProvider, string> = {
  openlibrary: 'OL',
  dnb: 'DNB',
  hardcover: 'HC',
  googlebooks: 'GB',
};
export type ImportSeed =
  | { workId: string; editionId?: string }
  | { isbn: string }
  | { refs: BookSourceRef[]; isbn?: string };
export function useBookActions() {
  const { session } = useSession();
  const client = useQueryClient();
  const csrf = session.csrfToken;
  return useMemo(() => {
    const send = async <T>(path: string, method: string, body?: unknown) => {
      const result = await api<T>(
        '/books' + path,
        { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
        csrf,
      );
      await Promise.all(bookKeys.map((key) => client.invalidateQueries({ queryKey: [key] })));
      return result;
    };
    return {
      import: (seed: ImportSeed) => send<BookDetail>('/import', 'POST', seed),
      sync: (bookId: string) => send<BookDetail>('/' + bookId + '/sync', 'POST', {}),
      saveEntry: (bookId: string, value: Record<string, unknown>) =>
        send<BookLibraryEntry>('/' + bookId + '/library', 'PUT', value),
      /** The heart alone: a book outside the library becomes a pure favourite (no status). */
      setFavorite: (bookId: string, favorite: boolean) =>
        send<BookIndexItem | null>('/' + bookId + '/favorite', 'PUT', { favorite }),
      /** One status for several known books; new entries start with the default edition. */
      bulk: (input: Omit<BookBulkInput, 'dated'> & { dated?: boolean }) =>
        send<BookBulkResult>('/library/bulk', 'POST', input),
      /** One action for own entries, in parts the API accepts; also reports a partial run. */
      bulkEdit: async (bookIds: string[], action: BookShelfBulkAction) => {
        const total: BookShelfBulkResult = { updated: 0, skipped: 0 };
        for (let start = 0; start < bookIds.length; start += BOOK_SHELF_BULK_MAX) {
          const part = await send<BookShelfBulkResult>('/library/bulk-edit', 'POST', {
            bookIds: bookIds.slice(start, start + BOOK_SHELF_BULK_MAX),
            action,
          });
          total.updated += part.updated;
          total.skipped += part.skipped;
        }
        return total;
      },
      orderFavorites: (workIds: string[]) =>
        send<void>('/library/favorites/order', 'PUT', { workIds }),
      removeEntry: (bookId: string, revision: number) =>
        send<void>('/' + bookId + '/library?revision=' + revision, 'DELETE'),
      saveReview: (bookId: string, value: Record<string, unknown>) =>
        send<BookReviewItem>('/' + bookId + '/review', 'PUT', value),
      removeReview: (bookId: string, revision: number) =>
        send<void>('/' + bookId + '/review?revision=' + revision, 'DELETE'),
      report: (reviewId: string, reason: string) =>
        send<void>('/reviews/' + reviewId + '/reports', 'POST', { reason }),
      propose: (value: BookContributionInput) =>
        send<BookContributionItem>('/contributions', 'POST', value),
      withdraw: (id: string) => send<void>('/contributions/' + id, 'DELETE'),
      saveDraft: (id: string | null, revision: number | null, payload: BookContributionInput) =>
        id
          ? send<BookContributionItem>('/contributions/' + id, 'PUT', { revision, payload })
          : send<BookContributionItem>('/contributions/drafts', 'POST', {
              revision: null,
              payload,
            }),
      submitDraft: (id: string, revision: number) =>
        send<BookContributionItem>('/contributions/' + id + '/submit', 'POST', { revision }),
      saveList: (id: string | null, value: Record<string, unknown>) =>
        id
          ? send<BookListDetail>('/lists/' + id, 'PUT', value)
          : send<BookListDetail>('/lists', 'POST', value),
      deleteList: (id: string) => send<void>('/lists/' + id, 'DELETE'),
      addToList: (listId: string, bookId: string, note = '') =>
        send<BookListDetail>('/lists/' + listId + '/books/' + bookId, 'PUT', { note }),
      removeFromList: (listId: string, bookId: string) =>
        send<void>('/lists/' + listId + '/books/' + bookId, 'DELETE'),
      saveGoal: (id: string | null, value: Record<string, unknown>) =>
        id
          ? send<BookGoalItem>('/goals/' + id, 'PUT', value)
          : send<BookGoalItem>('/goals', 'POST', value),
      deleteGoal: (id: string) => send<void>('/goals/' + id, 'DELETE'),
      /** Cropped cover image (raw bytes); returns the URL to put into a proposal. */
      uploadCover: (file: Blob, kind: 'cover' | 'character' | 'author' = 'cover') =>
        api<{ id: string; url: string }>(
          '/books/covers' + (kind === 'cover' ? '' : '?kind=' + kind),
          { method: 'POST', body: file, headers: { 'content-type': file.type } },
          csrf,
        ),
      hardcoverSettings: (value: HardcoverSettings) =>
        send<HardcoverConnectionInfo>('/hardcover', 'PUT', value),
      hardcoverSync: () => send<HardcoverConnectionInfo>('/hardcover/sync', 'POST', {}),
      hardcoverDisconnect: () => send<void>('/hardcover', 'DELETE'),
    };
  }, [csrf, client]);
}
/**
 * Taleshelf id of a book behind a search hit or series volume; books Taleshelf does not know yet are
 * stored once from their source (the same path as opening them).
 */
export async function resolveBook(bookId: string | null, seed: ImportSeed | null) {
  if (bookId) return bookId;
  if (!seed) throw new Error('BOOK_UNKNOWN');
  const path =
    'isbn' in seed && !('refs' in seed)
      ? '/books/resolve/isbn/' + encodeURIComponent(seed.isbn)
      : 'refs' in seed && seed.refs[0]
        ? '/books/resolve/' +
          encodeURIComponent(seed.refs[0].provider) +
          '/' +
          encodeURIComponent(seed.refs[0].externalId) +
          (seed.isbn ? '?' + new URLSearchParams({ isbn: seed.isbn }) : '')
        : null;
  if (!path) throw new Error('BOOK_UNKNOWN');
  return (await api<{ id: string }>(path)).id;
}
/** The own entries in brief (status and heart per book), for marks and quick actions on covers. */
export function useBookIndex() {
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['book-index', session.user?.id],
    enabled: !!session.user,
    staleTime: 30000,
    queryFn: () => api<{ items: BookIndexItem[] }>('/books/library/index'),
  });
  const map = useMemo(
    () => new Map((query.data?.items ?? []).map((item) => [item.bookId, item])),
    [query.data],
  );
  return { map, ready: !!session.user && query.isSuccess };
}
/** Moderation lives below /moderation/books, outside the /books prefix. */
export function useBookModeration() {
  const { session } = useSession();
  const client = useQueryClient();
  return async (path: string, body: unknown) => {
    await api<unknown>(
      '/moderation/books' + path,
      { method: 'POST', body: JSON.stringify(body) },
      session.csrfToken,
    );
    await Promise.all(bookKeys.map((key) => client.invalidateQueries({ queryKey: [key] })));
  };
}
/** Full PUT body of an existing entry, ready for a single changed field. */
export function entryInput(entry: BookLibraryEntry) {
  return {
    revision: entry.revision,
    editionId: entry.edition?.id ?? null,
    status: entry.status,
    rating: entry.rating,
    pagesRead: entry.pagesRead,
    totalPages: entry.totalPages,
    rereadCount: entry.rereadCount,
    favorite: entry.favorite,
    notes: entry.notes ?? '',
    visibility: entry.visibility,
    startedAt: entry.startedAt,
    completedAt: entry.completedAt,
  };
}
/** Edition languages that match each UI language (same mapping as the API). */
export const editionLanguages = editionLanguageCodes;
/** ISO 639-2 codes (Open Library) to the two-letter codes Intl understands. */
const languageCodes: Record<string, string> = {
  ger: 'de',
  deu: 'de',
  eng: 'en',
  fre: 'fr',
  fra: 'fr',
  spa: 'es',
  ita: 'it',
  dut: 'nl',
  nld: 'nl',
  por: 'pt',
  rus: 'ru',
  jpn: 'ja',
  chi: 'zh',
  zho: 'zh',
  pol: 'pl',
  swe: 'sv',
  dan: 'da',
  nor: 'no',
  fin: 'fi',
  tur: 'tr',
  ara: 'ar',
  heb: 'he',
  kor: 'ko',
  lat: 'la',
  gre: 'el',
  ell: 'el',
  cze: 'cs',
  ces: 'cs',
  hun: 'hu',
};
export function bookLanguage(code: string | null, intlLocale: string) {
  if (!code) return null;
  const short = languageCodes[code];
  if (!short) return code;
  try {
    return new Intl.DisplayNames([intlLocale], { type: 'language' }).of(short) ?? code;
  } catch {
    return code;
  }
}
/** Comma- or line-separated input to a clean list for author, subject and publisher fields. */
export function splitList(value: string) {
  return value
    .split(/[\n,;]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export { localizeBook, type LocalizedCharacter } from './book-changes';
