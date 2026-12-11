'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type {
  Locale,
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
} from '@filmary/contracts';
import type { z } from 'zod';
import { useSession } from '../components/shell/providers';
import { api } from '@filmary/ui/api';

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
  local: 'Filmary',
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
/** Open Library edition languages that match each UI language (same mapping as the API search). */
export const editionLanguages: Record<Locale, string[]> = {
  de: ['ger', 'deu'],
  en: ['eng'],
  fr: ['fre', 'fra'],
  es: ['spa'],
  it: ['ita'],
};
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
