import { z } from 'zod';
import {
  bookEditionFields,
  bookProviders,
  bookWorkFields,
  type BookCharacter,
  type BookEditionFields,
  type BookFieldSource,
  type BookProvider,
  type BookWorkFields,
} from './books.js';

const externalId = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_.:-]+$/);
/**
 * One normalized answer of one source. Work values describe the abstract work, edition values the
 * concrete printing (ISBN, language, pages). Sources only fill what they actually know.
 */
export const bookSourceRecord = z
  .object({
    provider: z.enum(bookProviders),
    externalId,
    /** Work-level identity at the source (Open Library work, Hardcover book), if any. */
    workExternalId: externalId.nullable(),
    url: z.url().nullable(),
    work: bookWorkFields.partial(),
    edition: bookEditionFields
      .partial()
      .extend({ isbns: z.array(z.string().regex(/^97[89][0-9]{10}$/)).max(20) })
      .nullable(),
    /**
     * Links the source knows (Hardcover): its series (id, number of primary books) and books its
     * readers find similar. Used for series pages and "similar books", never merged into fields.
     */
    related: z
      .object({
        seriesId: externalId.optional(),
        seriesTotal: z.number().int().positive().max(10000).optional(),
        similar: z.array(externalId).max(30).optional(),
        /** Number of Hardcover editions taken over with the book (0.19); absent = not yet. */
        editions: z.number().int().min(0).max(1000).optional(),
        /** ISBN of the most-read German edition, looked up at the DNB on import. */
        germanIsbn: z
          .string()
          .regex(/^97[89][0-9]{10}$/)
          .optional(),
      })
      .strict()
      .optional(),
    /** Aggregates the source publishes about the book (not merged into catalog fields). */
    stats: z
      .object({
        rating: z.number().min(0).max(5).nullable(),
        ratingsCount: z.number().int().nonnegative().nullable(),
        readers: z.number().int().nonnegative().nullable(),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();
export type BookSourceRecord = z.infer<typeof bookSourceRecord>;

type Order<F> = { [K in keyof F]?: BookProvider[] };
/**
 * Field priorities. Hardcover is the main source (titles, authors, covers, descriptions, series,
 * characters); Open Library adds work identity and covers; the German National Library (DNB) is
 * strongest for German editions; Google Books mostly adds edition blurbs.
 */
export const workFieldOrder: Order<BookWorkFields> = {
  title: ['hardcover', 'openlibrary', 'googlebooks', 'dnb'],
  subtitle: ['hardcover', 'openlibrary', 'googlebooks'],
  description: ['hardcover', 'openlibrary', 'googlebooks'],
  authors: ['hardcover', 'openlibrary', 'dnb', 'googlebooks'],
  // Librarian-curated GND subjects (DNB) beat Open Library's often noisy work subjects.
  subjects: ['hardcover', 'dnb', 'openlibrary', 'googlebooks'],
  series: ['hardcover', 'dnb', 'openlibrary'],
  characters: ['hardcover'],
  originalTitle: ['dnb', 'hardcover'],
  originalLanguage: ['dnb'],
  audience: ['dnb'],
  contentWarnings: ['hardcover'],
  coverId: ['openlibrary'],
  coverUrl: ['hardcover', 'googlebooks'],
};
export const editionFieldOrder: Order<BookEditionFields> = {
  title: ['dnb', 'hardcover', 'openlibrary', 'googlebooks'],
  subtitle: ['dnb', 'hardcover', 'openlibrary', 'googlebooks'],
  description: ['googlebooks', 'hardcover', 'openlibrary'],
  language: ['dnb', 'hardcover', 'openlibrary', 'googlebooks'],
  publishers: ['dnb', 'hardcover', 'openlibrary', 'googlebooks'],
  publishDate: ['dnb', 'hardcover', 'openlibrary', 'googlebooks'],
  pageCount: ['dnb', 'hardcover', 'openlibrary', 'googlebooks'],
  format: ['dnb', 'hardcover', 'openlibrary', 'googlebooks'],
  coverId: ['openlibrary'],
  coverUrl: ['hardcover', 'googlebooks'],
};
const present = (value: unknown) =>
  value !== undefined &&
  value !== null &&
  value !== '' &&
  !(Array.isArray(value) && value.length === 0) &&
  !(typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0);

/**
 * Per field: a locked community value (moderator override) wins; otherwise the first source in
 * the priority list that knows the field; otherwise the approved community value fills the gap.
 */
function merge<F extends Record<string, unknown>>(
  order: Order<F>,
  empty: F,
  records: { provider: BookProvider; fields: Partial<F> }[],
  local: Partial<F>,
  locked: readonly string[],
) {
  const fields = { ...empty };
  const sources: Partial<Record<keyof F, BookFieldSource>> = {};
  for (const key of Object.keys(empty) as (keyof F & string)[]) {
    if (key in local && locked.includes(key)) {
      fields[key] = local[key] as F[keyof F & string];
      sources[key] = 'local';
      continue;
    }
    const hit = (order[key] ?? [])
      .map((provider) =>
        records.find((record) => record.provider === provider && present(record.fields[key])),
      )
      .find(Boolean);
    if (hit) {
      fields[key] = hit.fields[key] as F[keyof F & string];
      sources[key] = hit.provider;
    } else if (key in local && present(local[key])) {
      fields[key] = local[key] as F[keyof F & string];
      sources[key] = 'local';
    }
  }
  return { fields, sources };
}
/**
 * Source characters stay; the community adds missing ones and fills empty descriptions. A
 * spoiler mark from either side hides the character.
 */
export function mergeCharacters(source: BookCharacter[], community: BookCharacter[]) {
  const key = (name: string) => name.trim().toLocaleLowerCase();
  const result = source.map((item) => {
    const extra = community.find((other) => key(other.name) === key(item.name));
    return extra
      ? {
          name: item.name,
          description: item.description || extra.description,
          spoiler: item.spoiler || extra.spoiler,
          // Sources rarely know roles; a community role wins.
          ...(extra.role || item.role ? { role: extra.role || item.role } : {}),
          ...(item.image || extra.image ? { image: item.image || extra.image } : {}),
        }
      : item;
  });
  for (const item of community)
    if (!result.some((other) => key(other.name) === key(item.name))) result.push(item);
  return result.slice(0, 80);
}

export const emptyWork: BookWorkFields = {
  title: '',
  subtitle: null,
  description: '',
  authors: [],
  subjects: [],
  firstPublishedYear: null,
  series: null,
  characters: [],
  translations: {},
  originalTitle: null,
  originalLanguage: null,
  audience: null,
  contentWarnings: [],
  awards: [],
  coverId: null,
  coverUrl: null,
};
export const emptyEdition: BookEditionFields = {
  title: '',
  subtitle: null,
  description: '',
  language: null,
  publishers: [],
  publishDate: null,
  pageCount: null,
  format: null,
  coverId: null,
  coverUrl: null,
};
/** Next to an Open Library cover only Hardcover's or a community cover URL is kept. */
function settleCover(
  fields: { coverId: number | null; coverUrl: string | null },
  sources: Partial<Record<string, BookFieldSource>>,
) {
  if (fields.coverId !== null && sources.coverUrl === 'googlebooks') {
    fields.coverUrl = null;
    delete sources.coverUrl;
  }
}
/**
 * Source data has priority; approved community values fill what the sources lack and win only
 * for fields a moderator locked. The earliest known year wins; characters are combined.
 */
export function mergeWork(
  records: BookSourceRecord[],
  local: Partial<BookWorkFields> = {},
  locked: readonly string[] = [],
) {
  const result = merge(
    workFieldOrder,
    emptyWork,
    records.map((record) => ({ provider: record.provider, fields: record.work })),
    local,
    locked,
  );
  if (!(locked.includes('firstPublishedYear') && 'firstPublishedYear' in local)) {
    const years = records.flatMap((record) =>
      record.work.firstPublishedYear ? [{ year: record.work.firstPublishedYear, record }] : [],
    );
    const earliest = years.sort((a, b) => a.year - b.year)[0];
    if (earliest) {
      result.fields.firstPublishedYear = earliest.year;
      result.sources.firstPublishedYear = earliest.record.provider;
    }
  }
  if (
    !locked.includes('characters') &&
    local.characters?.length &&
    result.sources.characters &&
    result.sources.characters !== 'local'
  )
    result.fields.characters = mergeCharacters(result.fields.characters, local.characters);
  if (!result.fields.title) {
    const title = records.map((record) => record.edition?.title).find(present);
    result.fields.title = title ?? '?';
  }
  settleCover(result.fields, result.sources);
  return { fields: bookWorkFields.parse(result.fields), sources: result.sources };
}
export function mergeEdition(
  records: BookSourceRecord[],
  local: Partial<BookEditionFields> = {},
  fallbackTitle = '?',
  locked: readonly string[] = [],
) {
  const result = merge(
    editionFieldOrder,
    emptyEdition,
    records.flatMap((record) =>
      record.edition ? [{ provider: record.provider, fields: record.edition }] : [],
    ),
    local,
    locked,
  );
  if (!result.fields.title) result.fields.title = fallbackTitle;
  settleCover(result.fields, result.sources);
  return { fields: bookEditionFields.parse(result.fields), sources: result.sources };
}
/** All ISBNs a set of records names, canonical ISBN-13, in first-seen order. */
export function recordIsbns(records: BookSourceRecord[]): string[] {
  return [...new Set(records.flatMap((record) => record.edition?.isbns ?? []))];
}
/** Lowercase, accent- and punctuation-free text for duplicate detection across sources. */
export function bookMatchKey(title: string, authors: string[]): string {
  const clean = (value: string) =>
    value
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const surname = authors[0] ? (clean(authors[0]).split(' ').pop() ?? '') : '';
  return clean(title.split(/[:(]/)[0] ?? title) + '|' + surname;
}
