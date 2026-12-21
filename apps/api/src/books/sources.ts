import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  bookSourceRecord,
  type BookProvider,
  type BookProviderInfo,
  type BookProviderState,
  type BookSourceRecord,
  authorKey,
} from '@taleshelf/contracts';
import {
  DnbProvider,
  GoogleBooksProvider,
  HardcoverProvider,
  NytBooksProvider,
  nytOverviewData,
  OpenLibraryProvider,
  openLibraryEditionData,
  openLibraryRecord,
  openLibrarySearchData,
  openLibraryWorkData,
  normalizeBookQuery,
} from '@taleshelf/metadata';
import { ENV, LOG, type Environment, type Logger } from '../platform.js';
import { BOOK_CACHE, BookProviderCache } from './provider-cache.js';

const records = z.object({
  total: z.number().int().nonnegative(),
  records: z.array(bookSourceRecord),
});
const optionalRecord = bookSourceRecord.nullable();
const seriesRecord = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string().nullable(),
  description: z.string(),
  booksCount: z.number().int().nullable(),
  primaryCount: z.number().int().nullable(),
  completed: z.boolean().nullable(),
  author: z.object({ hardcoverId: z.number().int(), name: z.string() }).nullable(),
  books: z.array(z.object({ position: z.string().nullable(), record: bookSourceRecord })),
});
export type SeriesRecord = z.infer<typeof seriesRecord>;
const authorRecord = z
  .object({
    hardcoverId: z.number().int().positive(),
    slug: z.string().nullable(),
    bio: z.string(),
    bornYear: z.number().int().nullable(),
    diedYear: z.number().int().nullable(),
    location: z.string().nullable(),
    photoUrl: z.string().nullable(),
  })
  .nullable();
export type SourceAnswer<T> = { value: T | null; state: BookProviderState; fetchedAt: Date | null };
/** What may be kept permanently. Google's terms only allow caching, never a permanent copy. */
export const BOOK_STORAGE: Record<BookProvider, { expires: number | null }> = {
  openlibrary: { expires: null },
  dnb: { expires: null },
  hardcover: { expires: null },
  googlebooks: { expires: BOOK_CACHE.licensed.stale },
};

/**
 * All external book sources behind one interface. Every call goes through the durable response
 * cache and the per-source gate; a failing or unconfigured source never fails the whole request,
 * it reports its state instead.
 */
/** Cache key versions: bumped when a source's normalized records change shape or content. */
const cacheVersion = (provider: BookProvider) =>
  provider === 'hardcover' ? 'v3:' : provider === 'dnb' ? 'v2:' : '';
@Injectable()
export class BookSources {
  readonly openLibrary: OpenLibraryProvider;
  private readonly dnb: DnbProvider | null;
  private readonly google: GoogleBooksProvider | null;
  private readonly hardcover: HardcoverProvider | null;
  private readonly nyt: NytBooksProvider | null;
  constructor(
    @Inject(BookProviderCache) private readonly cache: BookProviderCache,
    @Inject(ENV) private readonly env: Environment,
    @Inject(LOG) private readonly log: Logger,
  ) {
    this.openLibrary = new OpenLibraryProvider(cache.gate('openlibrary'), env.OPEN_LIBRARY_CONTACT);
    this.dnb = env.DNB_ENABLED ? new DnbProvider(cache.gate('dnb')) : null;
    this.google = env.GOOGLE_BOOKS_API_KEY
      ? new GoogleBooksProvider(cache.gate('googlebooks'), env.GOOGLE_BOOKS_API_KEY)
      : null;
    this.hardcover = env.HARDCOVER_API_TOKEN
      ? new HardcoverProvider(cache.gate('hardcover'), env.HARDCOVER_API_TOKEN)
      : null;
    this.nyt = env.NYT_BOOKS_API_KEY
      ? new NytBooksProvider(cache.gate('nyt'), env.NYT_BOOKS_API_KEY)
      : null;
  }
  enabled(provider: BookProvider): boolean {
    if (provider === 'openlibrary') return this.env.OPEN_LIBRARY_ENABLED;
    if (provider === 'dnb') return !!this.dnb;
    if (provider === 'googlebooks') return !!this.google;
    return !!this.hardcover;
  }
  /**
   * Sources asked for cross-lookups. Google Books stays configurable in the backend but is not
   * used: TaleShelf concentrates on Hardcover (plus Open Library and, for German editions, the DNB).
   */
  active(): BookProvider[] {
    return (['openlibrary', 'dnb', 'hardcover'] as const).filter((id) => this.enabled(id));
  }
  info(): BookProviderInfo[] {
    const missing = (enabled: boolean, variable: string) => (enabled ? null : variable);
    return [
      {
        id: 'openlibrary',
        name: 'Open Library',
        enabled: this.env.OPEN_LIBRARY_ENABLED,
        missing: missing(this.env.OPEN_LIBRARY_ENABLED, 'OPEN_LIBRARY_ENABLED=true'),
        url: 'https://openlibrary.org',
        licence: 'CC0 (Daten), Cover direkt von Open Library',
        storage: 'persist',
        uses: ['search', 'works', 'editions', 'covers'],
      },
      {
        id: 'dnb',
        name: 'Deutsche Nationalbibliothek',
        enabled: !!this.dnb,
        missing: missing(!!this.dnb, 'DNB_ENABLED=true'),
        url: 'https://www.dnb.de',
        licence: 'CC0 1.0',
        storage: 'persist',
        uses: ['search', 'isbn', 'editions', 'series'],
      },
      {
        id: 'hardcover',
        name: 'Hardcover',
        enabled: !!this.hardcover,
        missing: missing(!!this.hardcover, 'HARDCOVER_API_TOKEN'),
        url: 'https://hardcover.app',
        licence: 'Katalogdaten ohne Rechtevorbehalt; keine Nutzerdaten',
        storage: 'persist',
        uses: ['search', 'isbn', 'descriptions', 'series', 'characters', 'covers'],
      },
      {
        id: 'googlebooks',
        name: 'Google Books',
        enabled: !!this.google,
        missing: missing(!!this.google, 'GOOGLE_BOOKS_API_KEY'),
        url: 'https://books.google.com',
        licence: 'Google APIs Terms – nur zeitlich begrenzt zwischengespeichert',
        storage: 'expiring',
        uses: ['search', 'isbn', 'descriptions', 'covers'],
      },
      {
        id: 'nyt',
        name: 'The New York Times',
        enabled: !!this.nyt,
        missing: missing(!!this.nyt, 'NYT_BOOKS_API_KEY'),
        url: 'https://www.nytimes.com/books/best-sellers/',
        licence: 'NYT API Terms – Bestsellerlisten nur zwischengespeichert',
        storage: 'transient',
        uses: ['bestsellers'],
      },
    ];
  }
  private async ask<T>(
    provider: BookProvider,
    resource: string,
    schema: z.ZodType<T>,
    policy: { fresh: number; stale: number },
    loader: () => Promise<T>,
  ): Promise<SourceAnswer<T>> {
    if (!this.enabled(provider)) return { value: null, state: 'disabled', fetchedAt: null };
    try {
      const result = await this.cache.read(resource, schema, policy, loader, provider);
      return {
        value: result.value,
        state: result.cache === 'stale' ? 'stale' : 'ok',
        fetchedAt: result.fetchedAt,
      };
    } catch (error) {
      this.log.warn({ provider, error: String(error) }, 'Book source unavailable');
      return { value: null, state: 'unavailable', fetchedAt: null };
    }
  }
  private policy(provider: BookProvider) {
    return provider === 'googlebooks' ? BOOK_CACHE.licensed : BOOK_CACHE.metadata;
  }
  /** One ISBN at one source: a normalized record or null when the source does not know it. */
  isbn(provider: BookProvider, isbn: string): Promise<SourceAnswer<BookSourceRecord>> {
    const policy = this.policy(provider);
    const load: Record<BookProvider, () => Promise<BookSourceRecord | null>> = {
      openlibrary: () => this.openLibraryIsbn(isbn),
      dnb: () => this.dnb!.isbn(isbn),
      googlebooks: () => this.google!.isbn(isbn),
      hardcover: () => this.hardcover!.isbn(isbn),
    };
    // v3: Hardcover answers carry series/similar links (0.18) and the German edition (0.19);
    // v2: DNB text is composed (NFC) since 0.19.
    const version = cacheVersion(provider);
    return this.ask(
      provider,
      'isbn:' + version + isbn,
      optionalRecord,
      policy,
      load[provider],
    ).then((answer) => ({ ...answer, value: answer.value ?? null }));
  }
  /** Open Library: the search index maps an ISBN to work and edition; then the full record. */
  private async openLibraryIsbn(isbn: string): Promise<BookSourceRecord | null> {
    // An outage must surface as an error: returning null here would be cached as "unknown".
    const hit = await this.openLibrarySearch(isbn, 1, 'en');
    if (hit.state === 'unavailable') throw new Error('OPEN_LIBRARY_UNAVAILABLE');
    const item = hit.value?.items[0];
    if (!item) return null;
    const work = await this.openLibraryWork(item.workId, item.edition?.id ?? null);
    if (!work.value && work.state === 'unavailable') throw new Error('OPEN_LIBRARY_UNAVAILABLE');
    return work.value;
  }
  /** Open Library work (+ edition) as one record, reusing the long-standing cache entries. */
  async openLibraryWork(
    workId: string,
    editionId: string | null,
  ): Promise<SourceAnswer<BookSourceRecord>> {
    const work = await this.ask(
      'openlibrary',
      'work:' + workId,
      openLibraryWorkData,
      BOOK_CACHE.metadata,
      () => this.openLibrary.work(workId),
    );
    if (!work.value) return { value: null, state: work.state, fetchedAt: null };
    const summary = await this.ask(
      'openlibrary',
      'summary:' + workId,
      openLibrarySearchData,
      BOOK_CACHE.metadata,
      () => this.openLibrary.summary(workId),
    );
    const edition = editionId
      ? await this.ask(
          'openlibrary',
          'edition:' + editionId,
          openLibraryEditionData,
          BOOK_CACHE.metadata,
          () => this.openLibrary.edition(editionId),
        )
      : null;
    const usable = edition?.value && edition.value.workId === workId ? edition.value : null;
    return {
      value: openLibraryRecord(
        workId,
        work.value,
        summary.value,
        usable,
        usable ? editionId : null,
      ),
      state: [work.state, summary.state, edition?.state].includes('stale') ? 'stale' : 'ok',
      fetchedAt: work.fetchedAt,
    };
  }
  /** A record by the source's own identifier (search hits carry these as import seeds). */
  async record(
    provider: BookProvider,
    externalId: string,
  ): Promise<SourceAnswer<BookSourceRecord>> {
    if (provider === 'openlibrary') {
      if (/^OL[1-9][0-9]{0,11}W$/.test(externalId)) return this.openLibraryWork(externalId, null);
      if (/^OL[1-9][0-9]{0,11}M$/.test(externalId)) {
        const edition = await this.ask(
          'openlibrary',
          'edition:' + externalId,
          openLibraryEditionData,
          BOOK_CACHE.metadata,
          () => this.openLibrary.edition(externalId),
        );
        if (!edition.value) return { value: null, state: edition.state, fetchedAt: null };
        return this.openLibraryWork(edition.value.workId, externalId);
      }
      return { value: null, state: 'skipped', fetchedAt: null };
    }
    const load: Record<
      Exclude<BookProvider, 'openlibrary'>,
      () => Promise<BookSourceRecord | null>
    > = {
      dnb: () => this.dnb!.record(externalId),
      googlebooks: () => this.google!.record(externalId),
      hardcover: () => this.hardcover!.record(externalId),
    };
    return this.ask(
      provider,
      'record:' + cacheVersion(provider) + externalId,
      optionalRecord,
      this.policy(provider),
      load[provider],
    ).then((answer) => ({ ...answer, value: answer.value ?? null }));
  }
  openLibrarySearch(query: string, page: number, language: string) {
    return this.ask(
      'openlibrary',
      `search:${language}:${page}:${query}`,
      openLibrarySearchData,
      BOOK_CACHE.search,
      () => this.openLibrary.search(query, page, language),
    );
  }
  /** Text search at one non-Open-Library source, normalized to records. */
  search(
    provider: Exclude<BookProvider, 'openlibrary'>,
    query: string,
    page: number,
    language: string,
  ) {
    const q = normalizeBookQuery(query);
    const load = {
      dnb: () => this.dnb!.search(q, page),
      googlebooks: () => this.google!.search(q, page, language),
      hardcover: () => this.hardcover!.search(q, page),
    };
    return this.ask(
      provider,
      // v2 (0.19): Hardcover hits ranked by relevance tier and readers, DNB text composed (NFC).
      `search:v2:${language}:${page}:${q}`,
      records,
      BOOK_CACHE.search,
      load[provider],
    );
  }
  /** Hardcover's author with exactly this name (cached like metadata), or null. */
  hardcoverAuthor(name: string) {
    return this.ask(
      'hardcover',
      'author:' + authorKey(name),
      authorRecord,
      BOOK_CACHE.metadata,
      () => this.hardcover!.author(name),
    );
  }
  /** A Hardcover series with its books in reading order ("s123"). */
  hardcoverSeries(id: string) {
    const numeric = Number(id.replace(/^s/, ''));
    return this.ask(
      'hardcover',
      'series:' + numeric,
      seriesRecord.nullable(),
      BOOK_CACHE.search,
      () => this.hardcover!.series(numeric),
    );
  }
  /** The editions of a Hardcover book ("b123"), cached like other catalog data. */
  hardcoverEditions(bookId: string) {
    const numeric = Number(bookId.replace(/^b/, ''));
    return this.ask('hardcover', 'editions:' + numeric, records, BOOK_CACHE.metadata, () =>
      this.hardcover!.editions(numeric),
    );
  }
  /** Books (primary authorship) and series of a Hardcover author. */
  hardcoverAuthorBooks(id: number) {
    return this.ask('hardcover', 'author-books:' + id, records, BOOK_CACHE.search, () =>
      this.hardcover!.authorBooks(id),
    );
  }
  hardcoverAuthorSeries(id: number) {
    return this.ask(
      'hardcover',
      'author-series:' + id,
      z.array(seriesRecord),
      BOOK_CACHE.search,
      () => this.hardcover!.authorSeries(id),
    );
  }
  /** Hardcover books by id (similar books), cached per requesting book. */
  hardcoverBooks(key: string, ids: number[]) {
    return this.ask('hardcover', 'books:' + key, records, BOOK_CACHE.search, () =>
      this.hardcover!.books(ids),
    );
  }
  /** Hardcover's ranking of books most readers finished; cached like the bestseller lists. */
  trending(period: 'week' | 'month' | 'year') {
    const duration = period === 'year' ? 'one_year' : period;
    return this.ask('hardcover', 'trending:' + period, records, BOOK_CACHE.bestsellers, () =>
      this.hardcover!.trending(duration),
    );
  }
  async bestsellers() {
    if (!this.nyt) return { value: null, state: 'disabled' as const, fetchedAt: null };
    try {
      const result = await this.cache.read(
        'overview',
        nytOverviewData,
        BOOK_CACHE.bestsellers,
        () => this.nyt!.overview(),
        'nyt',
      );
      return { value: result.value, state: result.cache, fetchedAt: result.fetchedAt };
    } catch (error) {
      this.log.warn({ provider: 'nyt', error: String(error) }, 'Bestseller lists unavailable');
      return { value: null, state: 'unavailable' as const, fetchedAt: null };
    }
  }
}
