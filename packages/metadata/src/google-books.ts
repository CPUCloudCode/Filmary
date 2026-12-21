import { z } from 'zod';
import { canonicalIsbn, type BookSourceRecord } from '@taleshelf/contracts';
import type { ProviderGate } from './rate-limit.js';
import {
  boundedList,
  fetchBookSource,
  httpsCover,
  marcLanguage,
  pageCount,
  plainText,
  yearOf,
} from './book-http.js';

/**
 * Google Books API v1. Needs a (free) API key: keyless requests share a global quota that is
 * usually exhausted. Google's terms do not allow building a permanent copy, so TaleShelf keeps
 * Google values only as expiring source snapshots (see docs/BOOKS.md).
 */
const volume = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{6,20}$/),
  volumeInfo: z.object({
    title: z.string().optional(),
    subtitle: z.string().optional(),
    authors: z.array(z.string()).optional(),
    publisher: z.string().optional(),
    publishedDate: z.string().optional(),
    description: z.string().optional(),
    industryIdentifiers: z.array(z.object({ type: z.string(), identifier: z.string() })).optional(),
    pageCount: z.number().optional(),
    printedPageCount: z.number().optional(),
    categories: z.array(z.string()).optional(),
    language: z.string().optional(),
    printType: z.string().optional(),
    imageLinks: z.record(z.string(), z.string()).optional(),
    canonicalVolumeLink: z.string().optional(),
  }),
});
const list = z.object({
  totalItems: z.number().int().nonnegative().default(0),
  items: z.array(z.unknown()).optional(),
});
export function googleBooksRecord(raw: unknown): BookSourceRecord | null {
  const parsed = volume.safeParse(raw);
  if (!parsed.success || !parsed.data.volumeInfo.title) return null;
  const { id, volumeInfo: info } = parsed.data;
  const title = info.title!.trim().slice(0, 500);
  const description = plainText(info.description);
  const cover = httpsCover(info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail);
  const isbns = [
    ...new Set(
      (info.industryIdentifiers ?? [])
        .filter((item) => item.type === 'ISBN_13' || item.type === 'ISBN_10')
        .map((item) => canonicalIsbn(item.identifier))
        .filter((isbn): isbn is string => !!isbn),
    ),
  ];
  const year = yearOf(info.publishedDate);
  return {
    provider: 'googlebooks',
    externalId: id,
    workExternalId: null,
    url: 'https://books.google.com/books?id=' + id,
    work: {
      title,
      subtitle: info.subtitle?.trim().slice(0, 500) || null,
      authors: boundedList(info.authors, 20, 200),
      subjects: boundedList(info.categories, 10, 100),
      ...(description ? { description } : {}),
      ...(cover ? { coverUrl: cover } : {}),
      ...(year ? { firstPublishedYear: year } : {}),
    },
    edition: {
      title,
      subtitle: info.subtitle?.trim().slice(0, 500) || null,
      description,
      language: marcLanguage(info.language),
      publishers: boundedList([info.publisher], 10, 200),
      publishDate: info.publishedDate?.slice(0, 80) ?? null,
      pageCount: pageCount(info.printedPageCount ?? info.pageCount),
      ...(cover ? { coverUrl: cover } : {}),
      isbns,
    },
  };
}
export class GoogleBooksProvider {
  constructor(
    private readonly gate: ProviderGate,
    private readonly key: string,
  ) {}
  private async get(path: string, params: Record<string, string> = {}) {
    const query = new URLSearchParams({ ...params, key: this.key });
    return JSON.parse(
      await fetchBookSource(
        'googlebooks',
        this.gate,
        'https://www.googleapis.com/books/v1/' + path + '?' + query,
        { headers: { Accept: 'application/json' } },
      ),
    ) as unknown;
  }
  async isbn(isbn: string) {
    const data = list.parse(await this.get('volumes', { q: 'isbn:' + isbn, maxResults: '3' }));
    const records = (data.items ?? []).flatMap((item) => googleBooksRecord(item) ?? []);
    return records.find((record) => record.edition?.isbns.includes(isbn)) ?? null;
  }
  async record(id: string) {
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
    return googleBooksRecord(await this.get('volumes/' + id));
  }
  async search(query: string, page: number, language: string) {
    const data = list.parse(
      await this.get('volumes', {
        q: query,
        langRestrict: language,
        printType: 'books',
        maxResults: '20',
        startIndex: String((page - 1) * 20),
      }),
    );
    return {
      total: data.totalItems,
      records: (data.items ?? []).flatMap((item) => googleBooksRecord(item) ?? []),
    };
  }
}
