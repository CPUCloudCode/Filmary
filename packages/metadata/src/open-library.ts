import { z } from 'zod';
import {
  bookEditionFields,
  bookWorkFields,
  canonicalIsbn,
  openLibraryEditionId,
  openLibraryWorkId,
} from '@taleshelf/contracts';
import type { BookSourceRecord } from '@taleshelf/contracts';
import type { ProviderGate } from './rate-limit.js';
import { BOOK_USER_AGENT, BookProviderError, fetchBookSource } from './book-http.js';

const optionalString = z.string().optional();
const positive = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const strings = z.array(z.string()).optional();
const cover = (ids: number[] | undefined) =>
  ids?.find((id) => id > 0 && Number.isSafeInteger(id)) ?? null;
const bounded = (values: string[] | undefined, count: number, length: number) =>
  [...new Set((values ?? []).map((value) => value.trim().slice(0, length)).filter(Boolean))].slice(
    0,
    count,
  );
export const openLibrarySearchData = z.object({
  total: z.number().int().nonnegative(),
  items: z.array(
    z.object({
      workId: openLibraryWorkId,
      title: z.string(),
      authors: z.array(z.string()),
      firstPublishedYear: z.number().int().nullable(),
      coverId: positive.nullable(),
      edition: z
        .object({ id: openLibraryEditionId, title: z.string(), coverId: positive.nullable() })
        .nullable(),
    }),
  ),
});
export const openLibraryWorkData = bookWorkFields
  .pick({ title: true, description: true, subjects: true, coverId: true })
  .extend({ subtitle: z.string().nullable().default(null) });
export const openLibraryEditionData = z.object({
  fields: bookEditionFields.omit({ description: true, coverUrl: true }).extend({
    subtitle: z.string().nullable().default(null),
  }),
  workId: openLibraryWorkId,
  isbns: z.array(z.string()),
});
export type OpenLibrarySearchData = z.infer<typeof openLibrarySearchData>;
export function openLibraryCoverUrl(
  id: number | bigint | null,
  size: 'S' | 'M' | 'L' = 'L',
): string | null {
  return id !== null && Number.isSafeInteger(Number(id)) && Number(id) > 0
    ? `https://covers.openlibrary.org/b/id/${id}-${size}.jpg?default=false`
    : null;
}
/** Strip Solr operators: the public search accepts human text, not arbitrary query programs. */
export function normalizeBookQuery(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[+!(){}[\]^"~*?:\\/|&]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
export class OpenLibraryError extends BookProviderError {
  constructor(status: number) {
    super('openlibrary', status);
    this.message = 'Open Library request failed (' + status + ')';
  }
}

/** Fixed public host, no credentials or user data; every outbound request passes the shared gate. */
export class OpenLibraryProvider {
  constructor(
    private readonly gate: ProviderGate,
    private readonly contact = '',
  ) {}
  private async get(path: string): Promise<unknown> {
    try {
      return JSON.parse(
        await fetchBookSource('openlibrary', this.gate, 'https://openlibrary.org' + path, {
          headers: {
            Accept: 'application/json',
            'User-Agent': BOOK_USER_AGENT + (this.contact ? ` (${this.contact})` : ''),
          },
          // Open Library answers are often slow (several seconds); give them more room.
          timeout: 15000,
        }),
      );
    } catch (error) {
      if (error instanceof BookProviderError && !(error instanceof OpenLibraryError))
        throw new OpenLibraryError(error.status);
      throw error;
    }
  }
  async search(query: string, page: number, language: string): Promise<OpenLibrarySearchData> {
    return this.searchRequest(normalizeBookQuery(query), page, language);
  }
  async summary(workId: string): Promise<OpenLibrarySearchData> {
    return this.searchRequest('key:/works/' + openLibraryWorkId.parse(workId), 1, 'en');
  }
  private async searchRequest(query: string, page: number, language: string) {
    const params = new URLSearchParams({
      q: query,
      page: String(page),
      limit: '20',
      lang: language,
      fields: 'key,title,author_name,cover_i,first_publish_year,editions',
    });
    const raw = z
      .object({
        numFound: z.number().int().nonnegative(),
        docs: z
          .array(
            z.object({
              key: z.string(),
              title: z.string(),
              author_name: strings,
              cover_i: z.number().optional(),
              first_publish_year: z.number().int().optional(),
              editions: z
                .object({
                  docs: z.array(
                    z.object({
                      key: z.string(),
                      title: z.string(),
                      cover_i: z.number().optional(),
                    }),
                  ),
                })
                .optional(),
            }),
          )
          .max(20),
      })
      .parse(await this.get('/search.json?' + params));
    return openLibrarySearchData.parse({
      total: raw.numFound,
      items: raw.docs.flatMap((doc) => {
        const id = openLibraryWorkId.safeParse(doc.key.replace(/^\/works\//, ''));
        if (!id.success) return [];
        const edition = doc.editions?.docs[0];
        const editionId = openLibraryEditionId.safeParse(edition?.key.replace(/^\/books\//, ''));
        return [
          {
            workId: id.data,
            title: doc.title.slice(0, 500),
            authors: bounded(doc.author_name, 20, 200),
            firstPublishedYear:
              doc.first_publish_year && doc.first_publish_year > 0 && doc.first_publish_year <= 3000
                ? doc.first_publish_year
                : null,
            coverId: cover([doc.cover_i ?? 0]),
            edition:
              edition && editionId.success
                ? {
                    id: editionId.data,
                    title: edition.title.slice(0, 500),
                    coverId: cover([edition.cover_i ?? 0]),
                  }
                : null,
          },
        ];
      }),
    });
  }
  async work(id: string) {
    const raw = z
      .object({
        key: z.string(),
        title: z.string().min(1),
        subtitle: optionalString,
        description: z.union([z.string(), z.object({ value: z.string() })]).optional(),
        subjects: strings,
        covers: z.array(z.number()).optional(),
      })
      .parse(await this.get('/works/' + openLibraryWorkId.parse(id) + '.json'));
    if (raw.key !== '/works/' + id) throw new Error('OPEN_LIBRARY_WRONG_WORK');
    return openLibraryWorkData.parse({
      title: raw.title.slice(0, 500),
      subtitle: raw.subtitle?.trim().slice(0, 500) || null,
      description: (typeof raw.description === 'string'
        ? raw.description
        : (raw.description?.value ?? '')
      ).slice(0, 20000),
      subjects: bounded(raw.subjects, 40, 100),
      coverId: cover(raw.covers),
    });
  }
  async edition(id: string) {
    const raw = z
      .object({
        key: z.string(),
        title: z.string().min(1),
        subtitle: optionalString,
        works: z.array(z.object({ key: z.string() })).min(1),
        languages: z.array(z.object({ key: z.string() })).optional(),
        publishers: strings,
        publish_date: optionalString,
        number_of_pages: z.number().optional(),
        physical_format: optionalString,
        covers: z.array(z.number()).optional(),
        isbn_10: strings,
        isbn_13: strings,
      })
      .parse(await this.get('/books/' + openLibraryEditionId.parse(id) + '.json'));
    if (raw.key !== '/books/' + id) throw new Error('OPEN_LIBRARY_WRONG_EDITION');
    const language = raw.languages?.[0]?.key.replace(/^\/languages\//, '');
    return openLibraryEditionData.parse({
      workId: raw.works[0]!.key.replace(/^\/works\//, ''),
      fields: {
        title: raw.title.slice(0, 500),
        subtitle: raw.subtitle?.trim().slice(0, 500) || null,
        language: language && /^[a-z]{3}$/.test(language) ? language : null,
        publishers: bounded(raw.publishers, 10, 200),
        publishDate: raw.publish_date?.slice(0, 80) ?? null,
        pageCount:
          Number.isInteger(raw.number_of_pages) &&
          raw.number_of_pages! > 0 &&
          raw.number_of_pages! <= 100000
            ? raw.number_of_pages
            : null,
        format: raw.physical_format?.slice(0, 100) ?? null,
        coverId: cover(raw.covers),
      },
      isbns: [
        ...new Set(
          [...(raw.isbn_13 ?? []), ...(raw.isbn_10 ?? [])]
            .map(canonicalIsbn)
            .filter((isbn): isbn is string => !!isbn),
        ),
      ].slice(0, 10),
    });
  }
}

type WorkData = z.infer<typeof openLibraryWorkData>;
type EditionData = z.infer<typeof openLibraryEditionData>;
/**
 * The normalized source record of one Open Library work (and optionally one of its editions).
 * Author names and the first year come from the search summary, as the work JSON only links them.
 */
export function openLibraryRecord(
  workId: string,
  work: WorkData,
  summary: OpenLibrarySearchData | null,
  edition: EditionData | null,
  editionId: string | null,
): BookSourceRecord {
  const info = summary?.items.find((item) => item.workId === workId);
  return {
    provider: 'openlibrary',
    externalId: editionId ?? workId,
    workExternalId: workId,
    url: 'https://openlibrary.org/' + (editionId ? 'books/' + editionId : 'works/' + workId),
    work: {
      title: work.title,
      subtitle: work.subtitle,
      description: work.description,
      subjects: work.subjects,
      coverId: work.coverId,
      ...(info ? { authors: info.authors, firstPublishedYear: info.firstPublishedYear } : {}),
    },
    edition: edition ? { ...edition.fields, isbns: edition.isbns } : null,
  };
}
