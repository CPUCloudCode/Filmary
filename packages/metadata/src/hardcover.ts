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
 * Hardcover GraphQL API (beta). Needs the operator's personal API token; it must never reach a
 * browser. Free plan: 60 requests/minute, 5,000/day, each top-level field counts. Only catalog
 * data is used, never data owned by Hardcover users (libraries, reviews, ratings).
 */
const ENDPOINT = 'https://api.hardcover.app/v1/graphql';
export const HARDCOVER_BOOK_FIELDS = `id slug title subtitle description release_year pages
  cached_contributors cached_tags image { url }
  featured_book_series { position details series { id name primary_books_count } }
  cached_similar_book_ids
  book_characters(limit: 60, order_by: {position: asc_nulls_last}) {
    spoiler only_mentioned character { name biography } }
  default_physical_edition { isbn_13 }
  german: editions(where: {language: {code3: {_eq: "ger"}}, isbn_13: {_is_null: false}},
    order_by: {users_count: desc_nulls_last}, limit: 1) { isbn_13 }
  rating ratings_count users_count`;
/** Fields for book lists (series, author pages, similar books): enough for a card and an import. */
export const HARDCOVER_LIST_FIELDS = `id slug title subtitle release_year cached_contributors image { url }
  featured_book_series { position details series { id name primary_books_count } }
  default_physical_edition { isbn_13 } rating ratings_count users_count`;
const contributors = z
  .array(
    z.object({
      author: z.object({ name: z.string() }).partial().nullable().optional(),
      contribution: z.string().nullable().optional(),
    }),
  )
  .catch([]);
const tags = z
  .record(z.string(), z.array(z.object({ tag: z.string() }).partial()).catch([]))
  .catch({});
export const hardcoverBookSchema = z.object({
  id: z.number().int().positive(),
  slug: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  subtitle: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  release_year: z.number().int().nullable().optional(),
  pages: z.number().nullable().optional(),
  cached_contributors: z.unknown().optional(),
  cached_tags: z.unknown().optional(),
  image: z.object({ url: z.string().nullable().optional() }).nullable().optional(),
  rating: z.number().nullable().optional().catch(null),
  cached_similar_book_ids: z.array(z.number().int().positive()).nullable().optional().catch(null),
  ratings_count: z.number().int().nullable().optional().catch(null),
  users_count: z.number().int().nullable().optional().catch(null),
  default_physical_edition: z
    .object({ isbn_13: z.string().nullable().optional() })
    .nullable()
    .optional(),
  /** The most-read German edition (alias in the book query): its ISBN finds DNB data. */
  german: z
    .array(z.object({ isbn_13: z.string().nullable().optional() }))
    .nullable()
    .optional()
    .catch(null),
  book_characters: z
    .array(
      z.object({
        spoiler: z.boolean().nullable().optional(),
        only_mentioned: z.boolean().nullable().optional(),
        character: z
          .object({ name: z.string(), biography: z.string().nullable().optional() })
          .nullable()
          .optional(),
      }),
    )
    .nullable()
    .optional()
    .catch([]),
  featured_book_series: z
    .object({
      position: z.number().nullable().optional(),
      details: z.string().nullable().optional(),
      series: z
        .object({
          id: z.number().int().positive().nullable().optional(),
          name: z.string().nullable().optional(),
          primary_books_count: z.number().int().nullable().optional(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
});
const edition = z.object({
  id: z.number().int().positive(),
  title: z.string().nullable().optional(),
  subtitle: z.string().nullable().optional(),
  pages: z.number().nullable().optional(),
  release_date: z.string().nullable().optional(),
  isbn_13: z.string().nullable().optional(),
  isbn_10: z.string().nullable().optional(),
  edition_format: z.string().nullable().optional(),
  physical_format: z.string().nullable().optional(),
  image: z.object({ url: z.string().nullable().optional() }).nullable().optional(),
  language: z.object({ code3: z.string().nullable().optional() }).nullable().optional(),
  publisher: z.object({ name: z.string().nullable().optional() }).nullable().optional(),
  book: hardcoverBookSchema.nullable().optional(),
});
type Book = z.infer<typeof hardcoverBookSchema>;
type Edition = z.infer<typeof edition>;

function position(value: number | null | undefined, details: string | null | undefined) {
  if (details?.trim()) return details.trim().slice(0, 16);
  return value === null || value === undefined ? null : String(value).slice(0, 16);
}
function workPart(raw: Book): BookSourceRecord['work'] {
  const authors = contributors
    .parse(raw.cached_contributors)
    .filter((item) => !item.contribution || /^author$/i.test(item.contribution))
    .map((item) => item.author?.name);
  const allTags = tags.parse(raw.cached_tags);
  const genres = allTags['Genre'] ?? [];
  const warnings = boundedList(
    (allTags['Content Warning'] ?? []).map((item) => item.tag),
    15,
    100,
  );
  const cover = httpsCover(raw.image?.url);
  const series = raw.featured_book_series?.series?.name?.trim();
  const description = plainText(raw.description);
  // Hardcover marks characters whose mere presence is a spoiler; TaleShelf hides those by default.
  const seen = new Set<string>();
  const characters = (raw.book_characters ?? []).flatMap((item) => {
    const name = item.character?.name.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!name || seen.has(name)) return [];
    seen.add(name);
    // Hardcover knows no roles; "only mentioned" is the one it can tell. Others are the community's.
    return [
      {
        name,
        description: plainText(item.character?.biography, 2000),
        spoiler: item.spoiler === true,
        ...(item.only_mentioned ? { role: 'MENTIONED' as const } : {}),
      },
    ];
  });
  return {
    ...(raw.title?.trim() ? { title: raw.title.trim().slice(0, 500) } : {}),
    subtitle: raw.subtitle?.trim().slice(0, 500) || null,
    ...(description ? { description } : {}),
    authors: boundedList(authors, 20, 200),
    subjects: boundedList(
      genres.map((item) => item.tag),
      20,
      100,
    ),
    ...(raw.release_year && raw.release_year > 0 && raw.release_year <= 3000
      ? { firstPublishedYear: raw.release_year }
      : {}),
    ...(series
      ? {
          series: {
            name: series.slice(0, 200),
            position: position(
              raw.featured_book_series?.position,
              raw.featured_book_series?.details,
            ),
          },
        }
      : {}),
    ...(characters.length ? { characters } : {}),
    ...(warnings.length ? { contentWarnings: warnings } : {}),
    ...(cover ? { coverUrl: cover } : {}),
  };
}
/** Hardcover aggregates; allowed for display when credited as Hardcover data. */
function statsOf(raw: Book | null | undefined): BookSourceRecord['stats'] {
  if (!raw) return null;
  const rating =
    typeof raw.rating === 'number' && raw.rating > 0 && raw.rating <= 5
      ? Math.round(raw.rating * 100) / 100
      : null;
  const count = (value: number | null | undefined) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
  const stats = { rating, ratingsCount: count(raw.ratings_count), readers: count(raw.users_count) };
  return stats.rating || stats.ratingsCount || stats.readers ? stats : null;
}
/** Series and similar books as Hardcover links them (only when present). */
function relatedOf(raw: Book): Pick<BookSourceRecord, 'related'> {
  const series = raw.featured_book_series?.series;
  const similar = (raw.cached_similar_book_ids ?? []).slice(0, 24).map((id) => 'b' + id);
  const germanIsbn = canonicalIsbn(raw.german?.[0]?.isbn_13 ?? '');
  const related = {
    ...(germanIsbn ? { germanIsbn } : {}),
    ...(series?.id ? { seriesId: 's' + series.id } : {}),
    ...(series?.primary_books_count && series.primary_books_count > 0
      ? { seriesTotal: Math.min(series.primary_books_count, 10000) }
      : {}),
    ...(similar.length ? { similar } : {}),
  };
  // Always present (possibly empty), so older snapshots without links can be told apart.
  return { related };
}
export function hardcoverBookRecord(raw: Book): BookSourceRecord {
  return {
    provider: 'hardcover',
    externalId: 'b' + raw.id,
    workExternalId: 'b' + raw.id,
    url: raw.slug ? 'https://hardcover.app/books/' + encodeURIComponent(raw.slug) : null,
    work: workPart(raw),
    ...relatedOf(raw),
    stats: statsOf(raw),
    // The default edition's ISBN lets an import ask the other sources for edition details.
    edition: canonicalIsbn(raw.default_physical_edition?.isbn_13 ?? '')
      ? { isbns: [canonicalIsbn(raw.default_physical_edition!.isbn_13!)!] }
      : null,
  };
}
export function hardcoverEditionRecord(raw: Edition): BookSourceRecord | null {
  const title = raw.title?.trim() || raw.book?.title?.trim();
  if (!title) return null;
  const cover = httpsCover(raw.image?.url ?? raw.book?.image?.url);
  const isbns = [canonicalIsbn(raw.isbn_13 ?? ''), canonicalIsbn(raw.isbn_10 ?? '')].filter(
    (isbn): isbn is string => !!isbn,
  );
  return {
    provider: 'hardcover',
    externalId: 'e' + raw.id,
    workExternalId: raw.book ? 'b' + raw.book.id : null,
    url: raw.book?.slug ? 'https://hardcover.app/books/' + encodeURIComponent(raw.book.slug) : null,
    work: raw.book ? workPart(raw.book) : { title: title.slice(0, 500) },
    ...(raw.book ? relatedOf(raw.book) : {}),
    stats: statsOf(raw.book),
    edition: {
      title: title.slice(0, 500),
      subtitle: raw.subtitle?.trim().slice(0, 500) || null,
      language: marcLanguage(raw.language?.code3),
      publishers: boundedList([raw.publisher?.name], 10, 200),
      publishDate: raw.release_date?.slice(0, 80) ?? null,
      pageCount: pageCount(raw.pages),
      format: (raw.physical_format ?? raw.edition_format)?.trim().slice(0, 100) || null,
      ...(cover ? { coverUrl: cover } : {}),
      isbns: [...new Set(isbns)],
    },
  };
}
const hit = z.object({
  document: z.object({
    id: z.union([z.string(), z.number()]),
    title: z.string().optional(),
    subtitle: z.string().nullable().optional(),
    author_names: z.array(z.string()).optional(),
    release_year: z.number().nullable().optional(),
    image: z.object({ url: z.string().nullable().optional() }).nullable().optional(),
    isbns: z.array(z.string()).optional(),
    series_names: z.array(z.string()).optional(),
    featured_series_position: z.number().nullable().optional(),
    slug: z.string().optional(),
    users_count: z.number().nullable().optional().catch(null),
    compilation: z.boolean().nullable().optional().catch(null),
  }),
  text_match: z.number().nullable().optional().catch(null),
});
/**
 * Hardcover's text relevance often ties (or nearly ties) between a book and its split editions,
 * box sets or namesakes. Hits within 2 % of the best match count as equally relevant and are
 * ordered by readers; part volumes (1.2) and compilations count less, so "Hostage" with 42
 * readers comes before "Bodyguard (Split Edition), Book 2: Hostage" with one.
 */
export function rankHardcoverHits<
  T extends {
    text_match?: number | null;
    document: {
      users_count?: number | null;
      featured_series_position?: number | null;
      compilation?: boolean | null;
    };
  },
>(hits: T[]): T[] {
  const best = Math.max(0, ...hits.map((hit) => hit.text_match ?? 0));
  const tier = (hit: T) => {
    if (!best || !hit.text_match) return 1;
    const ratio = hit.text_match / best;
    return ratio >= 0.98 ? 0 : ratio >= 0.9 ? 1 : 2;
  };
  const weight = (hit: T) => {
    const position = hit.document.featured_series_position;
    const part = typeof position === 'number' && !Number.isInteger(position);
    return (
      (hit.document.users_count ?? 0) * (part ? 0.1 : 1) * (hit.document.compilation ? 0.3 : 1)
    );
  };
  return hits
    .map((hit, index) => ({ hit, index, tier: tier(hit), weight: weight(hit) }))
    .sort((a, b) => a.tier - b.tier || b.weight - a.weight || a.index - b.index)
    .map((entry) => entry.hit);
}
export function hardcoverSearchRecords(results: unknown): {
  total: number;
  records: BookSourceRecord[];
} {
  const data = z
    .object({ found: z.number().optional(), hits: z.array(z.unknown()).optional() })
    .catch({})
    .parse(results);
  const parsedHits = (data.hits ?? []).flatMap((item) => {
    const parsed = hit.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
  const records = rankHardcoverHits(parsedHits).flatMap((parsed) => {
    const id = Number(parsed.document.id);
    if (!Number.isSafeInteger(id) || id <= 0 || !parsed.document.title) return [];
    const doc = parsed.document;
    const cover = httpsCover(doc.image?.url);
    const year = yearOf(doc.release_year);
    const isbns = [
      ...new Set((doc.isbns ?? []).map(canonicalIsbn).filter((isbn): isbn is string => !!isbn)),
    ].slice(0, 20);
    const series = doc.series_names?.[0]?.trim();
    const record: BookSourceRecord = {
      provider: 'hardcover',
      externalId: 'b' + id,
      workExternalId: 'b' + id,
      url: doc.slug ? 'https://hardcover.app/books/' + encodeURIComponent(doc.slug) : null,
      work: {
        title: doc.title!.trim().slice(0, 500),
        subtitle: doc.subtitle?.trim().slice(0, 500) || null,
        authors: boundedList(doc.author_names, 20, 200),
        ...(year ? { firstPublishedYear: year } : {}),
        ...(cover ? { coverUrl: cover } : {}),
        ...(series
          ? {
              series: {
                name: series.slice(0, 200),
                position: position(doc.featured_series_position, null),
              },
            }
          : {}),
      },
      // Search hits only know the ISBNs of all editions; they identify, they do not describe.
      edition: isbns.length ? { isbns } : null,
    };
    return [record];
  });
  return { total: data.found ?? records.length, records };
}
export class HardcoverProvider {
  private readonly authorization: string;
  constructor(
    private readonly gate: ProviderGate,
    token: string,
  ) {
    const value = token.trim();
    this.authorization = /^bearer\s/i.test(value) ? value : 'Bearer ' + value;
  }
  private async query<T>(query: string, variables: Record<string, unknown>, schema: z.ZodType<T>) {
    const raw = JSON.parse(
      await fetchBookSource('hardcover', this.gate, ENDPOINT, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          authorization: this.authorization,
        },
        body: JSON.stringify({ query, variables }),
      }),
    ) as { data?: unknown; errors?: unknown };
    if (raw.errors || !raw.data) throw new Error('HARDCOVER_QUERY_FAILED');
    return schema.parse(raw.data);
  }
  async isbn(isbn: string) {
    const data = await this.query(
      `query Edition($isbn: String!) { editions(where: {isbn_13: {_eq: $isbn}}, limit: 1) {
        id title subtitle pages release_date isbn_13 isbn_10 edition_format physical_format
        image { url } language { code3 } publisher { name } book { ${HARDCOVER_BOOK_FIELDS} } } }`,
      { isbn },
      z.object({ editions: z.array(edition) }),
    );
    const found = data.editions[0];
    if (!found) return null;
    return hardcoverEditionRecord(found);
  }
  async record(externalId: string) {
    const id = Number(externalId.replace(/^b/, ''));
    if (!/^b[1-9][0-9]{0,11}$/.test(externalId) || !Number.isSafeInteger(id)) return null;
    const data = await this.query(
      `query Book($id: Int!) { books(where: {id: {_eq: $id}}, limit: 1) { ${HARDCOVER_BOOK_FIELDS} } }`,
      { id },
      z.object({ books: z.array(hardcoverBookSchema) }),
    );
    const found = data.books[0];
    return found ? hardcoverBookRecord(found) : null;
  }
  /** Books most readers finished in a window (Hardcover aggregate data, ids in ranked order). */
  async trending(period: 'week' | 'month' | 'one_year', limit = 20) {
    const ranked = await this.query(
      `{ books_trending(duration: ${period}, limit: ${Math.max(1, Math.min(40, limit))}) { ids } }`,
      {},
      z.object({ books_trending: z.object({ ids: z.array(z.number().int().positive()) }) }),
    );
    const ids = ranked.books_trending.ids;
    if (!ids.length) return { total: 0, records: [] };
    const data = await this.query(
      `query Trending($ids: [Int!]!) { books(where: {id: {_in: $ids}}) { ${HARDCOVER_BOOK_FIELDS} } }`,
      { ids },
      z.object({ books: z.array(hardcoverBookSchema) }),
    );
    const records = ids.flatMap((id) => {
      const found = data.books.find((item) => item.id === id);
      return found && found.title ? [hardcoverBookRecord(found)] : [];
    });
    return { total: records.length, records };
  }
  /** Books by ids in the given order (similar books), as list records. */
  async books(ids: number[]) {
    if (!ids.length) return { total: 0, records: [] };
    const data = await this.query(
      `query Books($ids: [Int!]!) { books(where: {id: {_in: $ids}, canonical_id: {_is_null: true}}) { ${HARDCOVER_LIST_FIELDS} } }`,
      { ids },
      z.object({ books: z.array(hardcoverBookSchema) }),
    );
    const records = ids.flatMap((id) => {
      const found = data.books.find((item) => item.id === id);
      return found && found.title ? [hardcoverBookRecord(found)] : [];
    });
    return { total: records.length, records };
  }
  /**
   * A series with its primary books in reading order. Translations and other editions appear as
   * separate books at the same position; the one most readers know stands for the position.
   */
  /**
   * The editions of a book like Hardcover lists them (translations, formats), most-read first.
   * Duplicates merged by Hardcover (canonical_id) are left out. One request for up to 40.
   */
  async editions(bookId: number) {
    const data = await this.query(
      `query Editions($id: Int!) { editions(where: {book_id: {_eq: $id}, canonical_id: {_is_null: true}},
        order_by: {users_count: desc_nulls_last}, limit: 40) {
        id title subtitle pages release_date isbn_13 isbn_10 edition_format physical_format
        image { url } language { code3 } publisher { name } } }`,
      { id: bookId },
      z.object({ editions: z.array(edition) }),
    );
    const records = data.editions.flatMap((item) => {
      const record = hardcoverEditionRecord(item);
      return record ? [record] : [];
    });
    return { total: records.length, records };
  }
  async series(id: number) {
    const data = await this.query(
      `query Series($id: Int!) { series_by_pk(id: $id) { id name slug description books_count primary_books_count is_completed
        author { id name }
        book_series(order_by: {position: asc_nulls_last}, limit: 200,
          where: {compilation: {_eq: false}, book: {canonical_id: {_is_null: true}}}) {
          position details book { ${HARDCOVER_LIST_FIELDS} } } } }`,
      { id },
      z.object({ series_by_pk: hardcoverSeries.nullable() }),
    );
    const found = data.series_by_pk;
    return found ? hardcoverSeriesRecord(found) : null;
  }
  /** Books an author wrote (primary authorship), most readers first. */
  async authorBooks(id: number) {
    const data = await this.query(
      `query AuthorBooks($id: Int!) { contributions(where: {author_id: {_eq: $id}, contributable_type: {_eq: "Book"},
        book: {canonical_id: {_is_null: true}, compilation: {_eq: false}}},
        order_by: {book: {users_count: desc_nulls_last}}, limit: 80) { contribution book { ${HARDCOVER_LIST_FIELDS} } } }`,
      { id },
      z.object({
        contributions: z.array(
          z.object({
            contribution: z.string().nullable().optional(),
            book: hardcoverBookSchema.nullable().optional(),
          }),
        ),
      }),
    );
    const seen = new Set<number>();
    const records = data.contributions.flatMap((item) => {
      if (!item.book?.title || seen.has(item.book.id)) return [];
      if (item.contribution && !/^author$/i.test(item.contribution)) return [];
      seen.add(item.book.id);
      return [hardcoverBookRecord(item.book)];
    });
    return { total: records.length, records };
  }
  /** Series of an author (most primary books first), each with its first covers. */
  async authorSeries(id: number) {
    const data = await this.query(
      `query AuthorSeries($id: Int!) { series(where: {author_id: {_eq: $id}, canonical_id: {_is_null: true}},
        order_by: {primary_books_count: desc_nulls_last}, limit: 30) { id name slug description books_count primary_books_count is_completed
        author { id name }
        book_series(order_by: {position: asc_nulls_last}, limit: 60,
          where: {compilation: {_eq: false}, book: {canonical_id: {_is_null: true}}}) {
          position details book { ${HARDCOVER_LIST_FIELDS} } } } }`,
      { id },
      z.object({ series: z.array(hardcoverSeries) }),
    );
    return data.series.map(hardcoverSeriesRecord).filter((series) => series.books.length);
  }
  /** The best known author with exactly this name (most readers first), or null. */
  async author(name: string) {
    const data = await this.query(
      `query Author($name: String!) { authors(where: {name: {_eq: $name}}, order_by: {users_count: desc}, limit: 1) {
        id name slug bio born_year death_year location users_count cached_image } }`,
      { name },
      z.object({ authors: z.array(hardcoverAuthor) }),
    );
    const found = data.authors[0];
    return found ? hardcoverAuthorRecord(found) : null;
  }
  async search(query: string, page: number) {
    const data = await this.query(
      `query Search($q: String!, $page: Int!) { search(query: $q, query_type: "Book", per_page: 20, page: $page) { results } }`,
      { q: query, page },
      z.object({ search: z.object({ results: z.unknown() }) }),
    );
    return hardcoverSearchRecords(data.search.results);
  }
}

const hardcoverAuthor = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  slug: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
  born_year: z.number().int().nullable().optional(),
  death_year: z.number().int().nullable().optional(),
  location: z.string().nullable().optional(),
  users_count: z.number().int().nullable().optional(),
  cached_image: z
    .object({ url: z.string().nullable().optional() })
    .partial()
    .nullable()
    .optional()
    .catch(null),
});
/** What TaleShelf keeps from a Hardcover author (no reader data, no lists). */
export interface HardcoverAuthorRecord {
  hardcoverId: number;
  slug: string | null;
  bio: string;
  bornYear: number | null;
  diedYear: number | null;
  location: string | null;
  photoUrl: string | null;
}
export function hardcoverAuthorRecord(
  value: z.infer<typeof hardcoverAuthor>,
): HardcoverAuthorRecord {
  const photo = value.cached_image?.url ?? null;
  return {
    hardcoverId: value.id,
    slug: value.slug ?? null,
    bio: (value.bio ?? '').trim().slice(0, 10000),
    bornYear: value.born_year ?? null,
    diedYear: value.death_year ?? null,
    location: value.location?.trim().slice(0, 200) || null,
    photoUrl: photo && /^https:\/\/assets\.hardcover\.app\//.test(photo) ? photo : null,
  };
}

const hardcoverSeries = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  slug: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  books_count: z.number().int().nullable().optional(),
  primary_books_count: z.number().int().nullable().optional(),
  is_completed: z.boolean().nullable().optional(),
  author: z.object({ id: z.number().int(), name: z.string() }).nullable().optional(),
  book_series: z.array(
    z.object({
      position: z.number().nullable().optional(),
      details: z.string().nullable().optional(),
      book: hardcoverBookSchema.nullable().optional(),
    }),
  ),
});
export interface HardcoverSeriesRecord {
  id: string;
  name: string;
  url: string | null;
  description: string;
  booksCount: number | null;
  primaryCount: number | null;
  completed: boolean | null;
  author: { hardcoverId: number; name: string } | null;
  books: { position: string | null; record: BookSourceRecord }[];
}
export function hardcoverSeriesRecord(raw: z.infer<typeof hardcoverSeries>): HardcoverSeriesRecord {
  // Several books (translations, re-releases) can share a position: keep the best known one.
  const byPosition = new Map<string, { readers: number; book: Book; position: string | null }>();
  const unnumbered: { position: null; book: Book }[] = [];
  for (const item of raw.book_series) {
    if (!item.book?.title) continue;
    const key = item.details?.trim() || (item.position ?? null)?.toString() || null;
    if (!key) {
      unnumbered.push({ position: null, book: item.book });
      continue;
    }
    const readers = item.book.users_count ?? 0;
    const current = byPosition.get(key);
    if (!current || readers > current.readers)
      byPosition.set(key, { readers, book: item.book, position: key.slice(0, 16) });
  }
  const books = [
    ...[...byPosition.values()].map((item) => ({ position: item.position, book: item.book })),
    ...unnumbered,
  ].map((item) => ({ position: item.position, record: hardcoverBookRecord(item.book) }));
  return {
    id: 's' + raw.id,
    name: raw.name.trim().slice(0, 200),
    url: raw.slug ? 'https://hardcover.app/series/' + encodeURIComponent(raw.slug) : null,
    description: plainText(raw.description, 4000),
    booksCount: raw.books_count ?? null,
    primaryCount: raw.primary_books_count ?? null,
    completed: raw.is_completed ?? null,
    author: raw.author ? { hardcoverId: raw.author.id, name: raw.author.name } : null,
    books,
  };
}
