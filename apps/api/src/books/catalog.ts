import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { Prisma } from '@taleshelf/database';
import {
  authorKey,
  bookMatchKey,
  bookSourceRecord,
  bookWorkFields,
  canonicalIsbn,
  mergeEdition,
  mergeWork,
  type BookBestsellers,
  type BookExternalStats,
  type BookTrending,
  type BookDetail,
  type BookProvider,
  type BookProviderState,
  type BookSearchItem,
  type BookSearchResult,
  type BookSeriesDetail,
  type BookSeriesCharacters,
  type BookSeriesRef,
  type BookSourceRecord,
  type bookSearchInput,
  type bookImportInput,
} from '@taleshelf/contracts';
import { normalizeBookQuery, openLibraryCoverUrl } from '@taleshelf/metadata';
import { CACHE, DB, type PrismaClient } from '../platform.js';
import { BOOK_CACHE } from './provider-cache.js';
import { BookIngestService } from './ingest.js';
import { BookSources, type SeriesRecord } from './sources.js';
import { editionCard, editionInclude, sourcesOf, workCard } from './serialization.js';

export const bookId = (id: string) => {
  if (!z.uuid().safeParse(id).success) throw new NotFoundException('Buch nicht gefunden.');
  return id;
};
export function bookConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
    throw new ConflictException(
      'Diese ISBN oder dieser Eintrag ist bereits vorhanden. Bitte den bestehenden Eintrag verwenden.',
    );
  throw error;
}
/**
 * Hardcover's default (physical) edition of a work: the book snapshot names its ISBN, the edition
 * with that ISBN is the reference for the default edition of new entries.
 */
export async function referenceEdition(
  db: Pick<PrismaClient, 'bookIsbn'>,
  workId: string,
  sources: { provider: string; externalId: string; payload: unknown }[],
): Promise<string | null> {
  const book = sources.find(
    (source) => source.provider === 'hardcover' && source.externalId.startsWith('b'),
  );
  const isbn = (book?.payload as { edition?: { isbns?: unknown } } | null)?.edition?.isbns;
  const first = Array.isArray(isbn) && typeof isbn[0] === 'string' ? isbn[0] : null;
  if (!first) return null;
  const row = await db.bookIsbn.findUnique({
    where: { isbn: first },
    select: { editionId: true, edition: { select: { workId: true } } },
  });
  return row && row.edition.workId === workId ? row.editionId : null;
}
/** Readers may ask for a source sync once a day per book; moderators any time. */
export const SYNC_COOLDOWN = 86400000;
/** Seconds between two manual syncs of one reader (any book). */
export const USER_SYNC_PAUSE = 300;
const languages = {
  de: ['ger', 'deu'],
  en: ['eng'],
  fr: ['fre', 'fra'],
  es: ['spa'],
  it: ['ita'],
};
/** Sources of the external search, in the order their states are reported. */
const SEARCH_ORDER: BookProvider[] = ['hardcover', 'openlibrary', 'dnb'];
/**
 * Hardcover leads: hits are taken in this pattern, so at most every fourth hit comes only from
 * the DNB (German accounts) and Open Library fills in between when it is asked at all.
 */
const INTERLEAVE: BookProvider[] = ['hardcover', 'hardcover', 'hardcover', 'dnb', 'openlibrary'];
const words = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1);
/**
 * Supplementary sources are noisy: the DNB lists everything with an ISBN, newest first (colouring
 * sets, puzzles, announcements), Open Library's full-text search matches descriptions. A hit of
 * their own therefore needs an author, an appearance date that is not in the future and every
 * search word in its title, subtitle or authors. Records of an edition Hardcover already found
 * (shared ISBN) always stay: they bring the German edition.
 */
export function supplementWorthShowing(record: BookSourceRecord, query: string, year: number) {
  const authors = record.work.authors ?? [];
  if (!authors.length) return false;
  if ((record.work.firstPublishedYear ?? 0) > year) return false;
  const text = new Set(
    words(
      [record.work.title, record.work.subtitle, record.edition?.title, ...authors]
        .filter(Boolean)
        .join(' '),
    ),
  );
  return words(query).every((word) => text.has(word));
}
/** Stale book pages refresh their sources in the background, like film pages. */
export const AUTO_REFRESH = 30 * 86400000;

type Candidate = { key: string; isbns: Set<string>; records: BookSourceRecord[] };
/** Below this many Hardcover hits, Open Library is asked as well. */
const OPEN_LIBRARY_FALLBACK = 8;
const isPrimary = (position: string | null) => !!position && /^[0-9]+$/.test(position);
function seriesSummary(series: SeriesRecord, items: BookSearchItem[]) {
  return {
    id: series.id,
    name: series.name,
    booksCount: series.booksCount,
    primaryCount: series.primaryCount,
    completed: series.completed,
    covers: series.books
      .map((book, index) => ({ book, item: items[index] }))
      .filter(({ book }) => isPrimary(book.position))
      .slice(0, 8)
      .map(({ book, item }) => ({
        title: item?.title ?? book.record.work.title ?? '',
        coverUrl: item?.coverUrl ?? book.record.work.coverUrl ?? null,
        position: book.position,
      })),
  };
}
export { seriesSummary };
/** The Hardcover series a work belongs to, from its Hardcover snapshot. */
function seriesRefOf(
  sources: { provider: string; payload: unknown }[],
  series: { name: string; position: string | null } | null,
): BookSeriesRef | null {
  for (const source of sources) {
    if (source.provider !== 'hardcover') continue;
    const parsed = bookSourceRecord.safeParse(source.payload);
    const related = parsed.success ? parsed.data.related : undefined;
    if (!related?.seriesId) continue;
    const name = series?.name ?? parsed.data!.work.series?.name;
    if (!name) continue;
    return {
      id: related.seriesId,
      name,
      position: series?.position ?? parsed.data!.work.series?.position ?? null,
      total: related.seriesTotal ?? null,
    };
  }
  return null;
}
@Injectable()
export class BookCatalogService {
  constructor(
    @Inject(DB) readonly db: PrismaClient,
    @Inject(BookSources) private readonly sources: BookSources,
    @Inject(BookIngestService) private readonly ingest: BookIngestService,
    @Inject(CACHE) private readonly redis: Redis,
  ) {}
  /**
   * `german`: the account's country is Germany (or, without a chosen country, the interface is
   * German). Only then does the text search ask the Deutsche Nationalbibliothek as well.
   */
  async search(
    input: z.infer<typeof bookSearchInput>,
    german = input.language === 'de',
  ): Promise<BookSearchResult> {
    const query = normalizeBookQuery(input.q);
    if (query.length < 2)
      throw new BadRequestException('Bitte mindestens zwei Suchzeichen eingeben.');
    if (input.source === 'local') return this.localSearch(query, input);
    const isbn = canonicalIsbn(query);
    return isbn ? this.isbnSearch(isbn, input.language) : this.textSearch(query, input, german);
  }
  private async localSearch(
    query: string,
    input: z.infer<typeof bookSearchInput>,
  ): Promise<BookSearchResult> {
    const isbn = canonicalIsbn(query);
    const pattern = '%' + query.replace(/[\\%_]/g, '\\$&') + '%';
    const isbnMatches =
      isbn && input.page === 1
        ? await this.db.bookIsbn.findMany({
            where: { isbn },
            select: { edition: { select: { workId: true } } },
          })
        : [];
    const ids = isbn
      ? isbnMatches.map((row) => row.edition.workId)
      : (
          await this.db.$queryRaw<
            { id: string }[]
          >`SELECT w.id FROM "BookWork" w WHERE w.title ILIKE ${pattern}
          OR w."seriesName" ILIKE ${pattern}
          OR EXISTS (SELECT 1 FROM unnest(w.authors) AS a(name) WHERE a.name ILIKE ${pattern})
          OR EXISTS (SELECT 1 FROM "BookEdition" e WHERE e."workId"=w.id AND e.title ILIKE ${pattern})
          ORDER BY lower(w.title), w.id OFFSET ${(input.page - 1) * 20} LIMIT 21`
        ).map((row) => row.id);
    const rows = await this.db.bookWork.findMany({
      where: { id: { in: ids.slice(0, 20) } },
      include: {
        sources: { select: { provider: true }, distinct: ['provider'] },
        editions: {
          where: isbn
            ? { isbns: { some: { isbn } } }
            : { language: { in: languages[input.language] } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 1,
          include: editionInclude,
        },
      },
    });
    const ordered = ids.slice(0, 20).flatMap((id) => {
      const row = rows.find((row) => row.id === id);
      return row ? [row] : [];
    });
    return {
      source: 'local',
      cache: 'local',
      isbn,
      providers: [],
      nextPage: ids.length > 20 ? input.page + 1 : null,
      items: ordered.map((row) => {
        const card = workCard(row);
        const edition = row.editions[0] ? editionCard(row.editions[0]) : null;
        return {
          bookId: row.id,
          openLibraryId: row.openLibraryId,
          title: card.title,
          subtitle: card.subtitle,
          authors: card.authors,
          firstPublishedYear: card.firstPublishedYear,
          coverUrl: card.coverUrl,
          series: card.series,
          sources: row.sources.map((source) => source.provider as BookProvider),
          seed: null,
          preferredEdition: edition
            ? {
                id: edition.id,
                openLibraryId: edition.openLibraryId,
                title: edition.title,
                coverUrl: edition.coverUrl,
              }
            : null,
        };
      }),
    };
  }
  /** An ISBN is asked at every source directly and folded into one hit. */
  private async isbnSearch(isbn: string, language: string): Promise<BookSearchResult> {
    const known = await this.db.bookIsbn.findUnique({
      where: { isbn },
      select: { edition: { select: { workId: true } } },
    });
    const answers = await Promise.all(
      // An ISBN names one edition: every source may know it, the DNB especially German ones.
      (['hardcover', 'openlibrary', 'dnb'] as const).map(async (provider) => ({
        provider,
        answer: await this.sources.isbn(provider, isbn),
      })),
    );
    const records = answers.flatMap((item) => (item.answer.value ? [item.answer.value] : []));
    const items = records.length
      ? [
          await this.item({ key: isbn, isbns: new Set([isbn]), records }, language, isbn).then(
            (item) => (known ? { ...item, bookId: known.edition.workId } : item),
          ),
        ]
      : [];
    return {
      source: 'external',
      cache: answers.some((item) => item.answer.state === 'stale') ? 'stale' : 'fresh',
      isbn,
      nextPage: null,
      providers: answers.map((item) => ({ id: item.provider, state: item.answer.state })),
      items,
    };
  }
  private async textSearch(
    query: string,
    input: z.infer<typeof bookSearchInput>,
    german: boolean,
  ): Promise<BookSearchResult> {
    const states = new Map<BookProvider, BookProviderState>();
    const lists = new Map<BookProvider, BookSourceRecord[]>();
    let more = false;
    const openLibrarySearch = () =>
      this.sources.openLibrarySearch(query, input.page, input.language).then((answer) => {
        states.set('openlibrary', answer.state);
        const data = answer.value;
        if (data && input.page < 50 && input.page * 20 < data.total) more = true;
        lists.set(
          'openlibrary',
          (data?.items ?? []).map((item) => ({
            provider: 'openlibrary',
            externalId: item.edition?.id ?? item.workId,
            workExternalId: item.workId,
            url: 'https://openlibrary.org/works/' + item.workId,
            work: {
              title: item.title,
              authors: item.authors,
              firstPublishedYear: item.firstPublishedYear,
              coverId: item.coverId,
            },
            edition: item.edition
              ? { title: item.edition.title, coverId: item.edition.coverId, isbns: [] }
              : null,
          })),
        );
      });
    const others = (['dnb', 'hardcover'] as const).map(async (provider) => {
      // The DNB catalogs German publications: only accounts in Germany search it.
      if (provider === 'dnb' && !german) {
        states.set(provider, this.sources.enabled('dnb') ? 'skipped' : 'disabled');
        return;
      }
      const answer = await this.sources.search(provider, query, input.page, input.language);
      states.set(provider, answer.state);
      if (answer.value && input.page < 10 && input.page * 20 < answer.value.total) more = true;
      lists.set(provider, answer.value?.records ?? []);
    });
    await Promise.all(others);
    // Open Library only fills in when Hardcover has little or nothing (or is not available).
    if (
      states.get('hardcover') !== 'ok' ||
      (lists.get('hardcover')?.length ?? 0) < OPEN_LIBRARY_FALLBACK
    )
      await openLibrarySearch();
    else states.set('openlibrary', 'skipped');
    const hardcoverIsbns = new Set(
      (lists.get('hardcover') ?? []).flatMap((record) => record.edition?.isbns ?? []),
    );
    const year = new Date().getUTCFullYear();
    // Without Hardcover, Open Library is the main source and keeps its own relevance.
    const supplements =
      states.get('hardcover') === 'ok' ? (['dnb', 'openlibrary'] as const) : (['dnb'] as const);
    for (const provider of supplements)
      lists.set(
        provider,
        (lists.get(provider) ?? []).filter(
          (record) =>
            (record.edition?.isbns ?? []).some((isbn) => hardcoverIsbns.has(isbn)) ||
            supplementWorthShowing(record, query, year),
        ),
      );
    const candidates: Candidate[] = [];
    const queue = new Map(
      SEARCH_ORDER.map((provider) => [provider, [...(lists.get(provider) ?? [])]]),
    );
    const sequence: BookSourceRecord[] = [];
    while ([...queue.values()].some((list) => list.length))
      for (const provider of INTERLEAVE) {
        const record = queue.get(provider)?.shift();
        if (record) sequence.push(record);
      }
    for (const record of sequence) {
      const provider = record.provider;
      const key = bookMatchKey(
        record.work.title ?? record.edition?.title ?? '',
        record.work.authors ?? [],
      );
      const isbns = record.edition?.isbns ?? [];
      const match = candidates.find(
        (candidate) => candidate.key === key || isbns.some((isbn) => candidate.isbns.has(isbn)),
      );
      if (match) {
        if (!match.records.some((item) => item.provider === provider)) match.records.push(record);
        isbns.forEach((isbn) => match.isbns.add(isbn));
      } else candidates.push({ key, isbns: new Set(isbns), records: [record] });
    }
    // A single malformed upstream hit is dropped instead of failing the whole search.
    const items = (
      await Promise.all(
        candidates
          .slice(0, 40)
          .map((candidate) => this.item(candidate, input.language).catch(() => null)),
      )
    ).filter((item): item is BookSearchItem => !!item);
    const providers = SEARCH_ORDER.map((id) => ({ id, state: states.get(id) ?? 'disabled' }));
    return {
      source: 'external',
      cache: providers.some((item) => item.state === 'stale') ? 'stale' : 'fresh',
      isbn: null,
      nextPage: more ? input.page + 1 : null,
      providers,
      items: await this.markLocal(items),
    };
  }
  /** One external hit from the records of several sources. */
  private async item(
    candidate: Candidate,
    language: string,
    isbn?: string,
  ): Promise<BookSearchItem> {
    const records = candidate.records;
    const work = mergeWork(records).fields;
    const wanted = languages[language as keyof typeof languages] ?? [];
    const localized = records.filter(
      (record) => record.edition?.language && wanted.includes(record.edition.language),
    );
    const editionRecords = localized.length
      ? localized
      : records.filter((record) => record.provider === 'openlibrary');
    const hasEdition = editionRecords.some((record) => record.edition?.title);
    const edition = mergeEdition(editionRecords, {}, work.title).fields;
    const cover = work.coverUrl ?? openLibraryCoverUrl(work.coverId);
    const editionCover = edition.coverUrl ?? openLibraryCoverUrl(edition.coverId);
    const seedIsbn =
      isbn ??
      localized.flatMap((record) => record.edition?.isbns ?? [])[0] ??
      [...candidate.isbns][0];
    const ol = records.find((record) => record.provider === 'openlibrary');
    return {
      bookId: null,
      openLibraryId: ol?.workExternalId ?? null,
      title: work.title,
      subtitle: work.subtitle,
      authors: work.authors,
      firstPublishedYear: work.firstPublishedYear,
      coverUrl: cover ?? editionCover,
      series: work.series,
      sources: [...new Set(records.map((record) => record.provider))],
      seed: {
        refs: records
          .slice(0, 4)
          .map((record) => ({ provider: record.provider, externalId: record.externalId })),
        ...(seedIsbn ? { isbn: seedIsbn } : {}),
      },
      preferredEdition: hasEdition
        ? {
            id: null,
            openLibraryId: ol?.edition && /M$/.test(ol.externalId) ? ol.externalId : null,
            title: edition.title,
            coverUrl: editionCover ?? cover,
          }
        : null,
    };
  }
  /** Hits TaleShelf already knows link to the local book instead of offering an import. */
  private async markLocal(items: BookSearchItem[]) {
    const refs = items.flatMap((item) => item.seed?.refs ?? []);
    const isbns = items.flatMap((item) => (item.seed?.isbn ? [item.seed.isbn] : []));
    const olWorks = items.flatMap((item) => (item.openLibraryId ? [item.openLibraryId] : []));
    const [linked, byIsbn, legacy] = await Promise.all([
      refs.length
        ? this.db.bookSource.findMany({
            where: {
              OR: refs.map((ref) => ({ provider: ref.provider, externalId: ref.externalId })),
            },
            select: { provider: true, externalId: true, workId: true },
          })
        : [],
      isbns.length
        ? this.db.bookIsbn.findMany({
            where: { isbn: { in: isbns } },
            select: { isbn: true, edition: { select: { workId: true } } },
          })
        : [],
      olWorks.length
        ? this.db.bookWork.findMany({
            where: { openLibraryId: { in: olWorks } },
            select: { id: true, openLibraryId: true },
          })
        : [],
    ]);
    return items.map((item) => {
      const id =
        linked.find((row) =>
          item.seed?.refs.some(
            (ref) => ref.provider === row.provider && ref.externalId === row.externalId,
          ),
        )?.workId ??
        legacy.find((row) => row.openLibraryId === item.openLibraryId)?.id ??
        byIsbn.find((row) => row.isbn === item.seed?.isbn)?.edition.workId ??
        null;
      return id ? { ...item, bookId: id } : item;
    });
  }
  async detail(id: string, editionPage = 1): Promise<BookDetail> {
    const redirect = await this.db.bookWorkRedirect.findUnique({
      where: { id: bookId(id) },
      select: { targetId: true },
    });
    id = redirect?.targetId ?? id;
    const work = await this.db.bookWork.findUnique({
      where: { id: bookId(id) },
      include: { sources: { orderBy: { createdAt: 'asc' } } },
    });
    if (!work) throw new NotFoundException('Buch nicht gefunden.');
    const editions = await this.db.bookEdition.findMany({
      where: { workId: id },
      include: editionInclude,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: (editionPage - 1) * 40,
      take: 41,
    });
    const now = Date.now();
    // Hardcover snapshots from before 0.18 lack series and similar-book links, those from before
    // 0.19 the edition list: refresh once (at most daily, see refreshInBackground).
    const legacy = work.sources.some((source) => {
      if (source.provider !== 'hardcover' || !source.payload || typeof source.payload !== 'object')
        return false;
      const related = (source.payload as { related?: { editions?: number } }).related;
      return !related || (source.externalId.startsWith('b') && related.editions === undefined);
    });
    this.refreshInBackground(work, legacy);
    const [authorLinks, lastChange, referenceEditionId] = await Promise.all([
      this.db.bookWorkAuthor.findMany({
        where: { workId: work.id },
        orderBy: { position: 'asc' },
        select: { author: { select: { id: true, name: true } } },
      }),
      this.db.bookContribution.findFirst({
        where: { workId: work.id, status: 'APPROVED' },
        orderBy: { resolvedAt: 'desc' },
        select: { resolvedAt: true },
      }),
      referenceEdition(this.db, work.id, work.sources),
    ]);
    return {
      ...workCard(work),
      seriesRef: seriesRefOf(work.sources, workCard(work).series),
      authorRefs: authorLinks.map((link) => link.author),
      lastChangedAt: lastChange?.resolvedAt?.toISOString() ?? null,
      editions: editions.slice(0, 40).map(editionCard),
      nextEditionPage: editions.length > 40 ? editionPage + 1 : null,
      referenceEditionId,
      metadataUpdatedAt: work.metadataUpdatedAt?.toISOString() ?? null,
      provenance: {
        providerUrl: work.openLibraryId
          ? 'https://openlibrary.org/works/' + work.openLibraryId
          : null,
        locallyEditedFields: Object.keys(bookWorkFields.partial().parse(work.localFields)),
        lockedFields: work.lockedFields,
        fieldSources: sourcesOf(work.fieldSources),
        sources: work.sources
          .filter((source) => !source.expiresAt || source.expiresAt.getTime() > now)
          .map((source) => ({
            provider: source.provider as BookProvider,
            externalId: source.externalId,
            url: (source.payload as { url?: string | null }).url ?? null,
            editionId: source.editionId,
            fetchedAt: source.fetchedAt.toISOString(),
            expiresAt: source.expiresAt?.toISOString() ?? null,
          })),
        externalStats: this.externalStats(work.sources, now),
        refreshAvailableAt: work.sourcesSyncedAt
          ? new Date(work.sourcesSyncedAt.getTime() + SYNC_COOLDOWN).toISOString()
          : null,
      },
    };
  }
  /** Existing catalog characters from other volumes, without contacting metadata providers. */
  async seriesCharacters(id: string): Promise<BookSeriesCharacters[]> {
    const sources = { where: { provider: 'hardcover' }, select: { provider: true, payload: true } };
    const work = await this.db.bookWork.findUnique({
      where: { id: bookId(id) },
      include: { sources },
    });
    if (!work) throw new NotFoundException('Buch nicht gefunden.');
    const seriesId = seriesRefOf(work.sources, workCard(work).series)?.id;
    const sameSeries = seriesId
      ? {
          sources: {
            some: {
              provider: 'hardcover',
              payload: { path: ['related', 'seriesId'], equals: seriesId },
            },
          },
        }
      : null;
    const sameName =
      work.seriesName && work.authors.length
        ? {
            seriesName: { equals: work.seriesName, mode: 'insensitive' as const },
            authors: { hasSome: work.authors },
          }
        : null;
    if (!sameSeries && !sameName) return [];
    const volumes = await this.db.bookWork.findMany({
      where: {
        id: { not: work.id },
        characters: { not: [] },
        OR: [...(sameSeries ? [sameSeries] : []), ...(sameName ? [sameName] : [])],
      },
      include: { sources },
      orderBy: [{ firstPublishedYear: 'asc' }, { title: 'asc' }, { id: 'asc' }],
    });
    return volumes.flatMap((volume) => {
      const { id: bookId, title, characters, translations, series } = workCard(volume);
      const volumeSeries = seriesRefOf(volume.sources, series)?.id;
      if (!characters.length || (seriesId && volumeSeries && seriesId !== volumeSeries)) return [];
      return [{ bookId, title, characters, translations }];
    });
  }
  /** Per source the snapshot with the most readers; only unexpired snapshots count. */
  private externalStats(
    rows: { provider: string; payload: unknown; expiresAt: Date | null }[],
    now: number,
  ): BookExternalStats[] {
    const best = new Map<string, BookExternalStats>();
    for (const row of rows) {
      if (row.expiresAt && row.expiresAt.getTime() <= now) continue;
      const parsed = bookSourceRecord.safeParse(row.payload);
      const stats = parsed.success ? parsed.data.stats : null;
      if (!parsed.success || !stats) continue;
      const current = best.get(row.provider);
      if (!current || (stats.readers ?? 0) > (current.readers ?? 0))
        best.set(row.provider, {
          provider: parsed.data.provider,
          rating: stats.rating,
          ratingsCount: stats.ratingsCount,
          readers: stats.readers,
          url: parsed.data.url,
        });
    }
    return [...best.values()];
  }
  /**
   * Like film pages: a book whose sources are older than 30 days is synced in the background
   * after it was served from the database. At most once a day per book, across instances.
   */
  private refreshInBackground(
    work: {
      id: string;
      metadataUpdatedAt: Date | null;
      sourcesSyncedAt: Date | null;
      sources: unknown[];
      openLibraryId: string | null;
    },
    force = false,
  ) {
    const latest = Math.max(
      work.metadataUpdatedAt?.getTime() ?? 0,
      work.sourcesSyncedAt?.getTime() ?? 0,
    );
    if (!work.sources.length && !work.openLibraryId) return;
    if (!force && latest > Date.now() - AUTO_REFRESH) return;
    void this.redis
      .set('books:autosync:' + work.id, '1', 'EX', 86400, 'NX')
      .then((acquired) => (acquired === 'OK' ? this.ingest.sync(work.id) : undefined))
      .catch(() => undefined);
  }
  /**
   * Opening an external hit (search, trending, bestseller): the stored book if TaleShelf knows it,
   * otherwise it is imported once, like a film page opened from TMDB. New imports are limited per
   * visitor so anonymous traffic cannot drain the source budgets.
   */
  async resolve(seed: z.infer<typeof bookImportInput>, visitor: string): Promise<{ id: string }> {
    const known = await this.known(seed);
    if (known) return { id: known };
    const count = Number(
      await this.redis.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],3600) end; return n",
        1,
        'books:resolve:' + visitor,
      ),
    );
    if (count > 60)
      throw new HttpException('Zu viele neue Bücher in kurzer Zeit. Bitte später erneut.', 429);
    try {
      return { id: await this.ingest.importSeed(seed) };
    } catch (error) {
      return bookConflict(error);
    }
  }
  /** Only explicit selections are imported. Reading detail/library pages never calls a source. */
  async import(input: z.infer<typeof bookImportInput>): Promise<BookDetail> {
    const existing = await this.known(input);
    if (existing) return this.detail(existing);
    try {
      return this.detail(await this.ingest.importSeed(input));
    } catch (error) {
      return bookConflict(error);
    }
  }
  /** Idempotent imports: a book TaleShelf already has (with fresh data) is returned as it is. */
  private async known(input: z.infer<typeof bookImportInput>) {
    const fresh = (date: Date | null | undefined) =>
      !!date && date.getTime() > Date.now() - BOOK_CACHE.metadata.fresh;
    if ('workId' in input) {
      const work = await this.db.bookWork.findUnique({ where: { openLibraryId: input.workId } });
      if (!work || !fresh(work.metadataUpdatedAt)) return null;
      if (!input.editionId) return work.id;
      const edition = await this.db.bookEdition.findUnique({
        where: { openLibraryId: input.editionId },
      });
      if (edition && edition.workId !== work.id)
        throw new ConflictException('Die Ausgabe gehört zu einem anderen Werk.');
      return edition && fresh(edition.metadataUpdatedAt ?? work.metadataUpdatedAt) ? work.id : null;
    }
    if ('isbn' in input && !('refs' in input)) {
      const row = await this.db.bookIsbn.findUnique({
        where: { isbn: input.isbn },
        select: { edition: { select: { workId: true } } },
      });
      return row?.edition.workId ?? null;
    }
    const rows = await this.db.bookSource.findMany({
      where: {
        OR: input.refs.map((ref) => ({ provider: ref.provider, externalId: ref.externalId })),
      },
      select: { workId: true, fetchedAt: true },
    });
    return rows.length === input.refs.length &&
      new Set(rows.map((row) => row.workId)).size === 1 &&
      rows.every((row) => fresh(row.fetchedAt))
      ? rows[0]!.workId
      : null;
  }
  /** "Mit Quellen abgleichen": one sync per book and day for readers, any time for moderators. */
  async sync(id: string, userId: string, moderator: boolean): Promise<BookDetail> {
    const work = await this.db.bookWork.findUnique({
      where: { id: bookId(id) },
      select: { sourcesSyncedAt: true },
    });
    if (!work) throw new NotFoundException('Buch nicht gefunden.');
    if (
      !moderator &&
      work.sourcesSyncedAt &&
      work.sourcesSyncedAt.getTime() + SYNC_COOLDOWN > Date.now()
    )
      throw new HttpException('Dieses Buch wurde heute bereits mit den Quellen abgeglichen.', 429);
    // Books also refresh on their own; manual syncs are a rare extra, at most one per 5 minutes.
    if (
      !moderator &&
      (await this.redis.set('books:sync:user:' + userId, '1', 'EX', USER_SYNC_PAUSE, 'NX')) !== 'OK'
    )
      throw new HttpException('Bitte warte ein paar Minuten bis zum nächsten Abgleich.', 429);
    const count = Number(
      await this.redis.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],86400) end; return n",
        1,
        'books:sync:' + userId,
      ),
    );
    if (count > 30 && !moderator)
      throw new HttpException('Maximal 30 Quellenabgleiche pro Tag.', 429);
    const lock = await this.redis.set('books:sync:lock:' + id, '1', 'PX', 60000, 'NX');
    if (lock !== 'OK') throw new ConflictException('Der Abgleich läuft bereits.');
    try {
      await this.ingest.sync(id);
    } catch (error) {
      return bookConflict(error);
    } finally {
      await this.redis.del('books:sync:lock:' + id).catch(() => undefined);
    }
    return this.detail(id);
  }
  async trending(period: 'week' | 'month' | 'year', language: string): Promise<BookTrending> {
    const answer = await this.sources.trending(period);
    if (!answer.value)
      return { enabled: answer.state !== 'disabled', period, cache: 'none', items: [] };
    return {
      enabled: true,
      period,
      cache: answer.state === 'stale' ? 'stale' : 'fresh',
      items: await this.recordItems(answer.value.records, language),
    };
  }
  /** One hit per source record, in order; books TaleShelf already stores link to their page. */
  async recordItems(records: BookSourceRecord[], language: string) {
    const items = (
      await Promise.all(
        records.map((record) =>
          this.item(
            {
              key: record.externalId,
              isbns: new Set(record.edition?.isbns ?? []),
              records: [record],
            },
            language,
          ).catch(() => null),
        ),
      )
    ).filter((item): item is BookSearchItem => !!item);
    return this.markLocal(items);
  }
  /**
   * A Hardcover series in reading order. Whole-number positions are the main volumes; split
   * editions and extras (1.5, 2.1, …) follow them as Hardcover counts them.
   */
  async series(id: string, language: string): Promise<BookSeriesDetail> {
    if (!/^s[1-9][0-9]{0,9}$/.test(id)) throw new NotFoundException('Reihe nicht gefunden.');
    const answer = await this.sources.hardcoverSeries(id);
    if (!answer.value)
      throw answer.state === 'disabled' || answer.state === 'unavailable'
        ? new HttpException('Hardcover ist gerade nicht erreichbar.', 503)
        : new NotFoundException('Reihe nicht gefunden.');
    const series = answer.value;
    const items = await this.recordItems(
      series.books.map((book) => book.record),
      language,
    );
    const author = series.author
      ? await this.db.bookAuthor.findFirst({
          where: {
            OR: [
              { hardcoverId: series.author.hardcoverId },
              { nameKey: authorKey(series.author.name) },
            ],
          },
          select: { id: true, name: true },
        })
      : null;
    const books = series.books.flatMap((book, index) => {
      const item = items[index];
      return item ? [{ position: book.position, primary: isPrimary(book.position), item }] : [];
    });
    return {
      ...seriesSummary(series, items),
      url: series.url,
      description: series.description,
      author,
      authorName: series.author?.name ?? null,
      books,
      cache: answer.state === 'stale' ? 'stale' : 'fresh',
    };
  }
  /** Books Hardcover readers find similar (first twelve), without the book itself. */
  async similar(id: string, language: string): Promise<{ items: BookSearchItem[] }> {
    const rows = await this.db.bookSource.findMany({
      where: { workId: bookId(id), provider: 'hardcover' },
      select: { payload: true },
    });
    const ids = [
      ...new Set(
        rows.flatMap((row) => {
          const parsed = bookSourceRecord.safeParse(row.payload);
          return parsed.success ? (parsed.data.related?.similar ?? []) : [];
        }),
      ),
    ]
      .slice(0, 12)
      .map((value) => Number(value.replace(/^b/, '')))
      .filter((value) => Number.isSafeInteger(value) && value > 0);
    if (!ids.length) return { items: [] };
    const answer = await this.sources.hardcoverBooks(id, ids);
    const items = answer.value ? await this.recordItems(answer.value.records, language) : [];
    return { items: items.filter((item) => item.bookId !== id) };
  }
  providers() {
    return this.sources.info();
  }
  async bestsellers(): Promise<BookBestsellers> {
    const answer = await this.sources.bestsellers();
    if (!answer.value)
      return {
        enabled: answer.state !== 'disabled',
        cache: 'none',
        publishedDate: null,
        lists: [],
      };
    const isbns = answer.value.lists.flatMap((list) =>
      list.items.flatMap((item) => (item.isbn ? [item.isbn] : [])),
    );
    const known = isbns.length
      ? await this.db.bookIsbn.findMany({
          where: { isbn: { in: isbns } },
          select: { isbn: true, edition: { select: { workId: true } } },
        })
      : [];
    return {
      enabled: true,
      cache: answer.state === 'stale' ? 'stale' : 'fresh',
      publishedDate: answer.value.publishedDate,
      lists: answer.value.lists.map((list) => ({
        ...list,
        items: list.items.map((item) => ({
          ...item,
          bookId: known.find((row) => row.isbn === item.isbn)?.edition.workId ?? null,
        })),
      })),
    };
  }
}
