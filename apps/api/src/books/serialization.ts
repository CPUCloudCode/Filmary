import {
  bookAudience,
  bookCharacter,
  bookTranslations,
  criteriaOf,
  type BookCard,
  type BookEdition,
  type BookEditionFields,
  type BookFieldSource,
  type BookLibraryEntry,
  type BookWorkFields,
} from '@taleshelf/contracts';
import { type Prisma } from '@taleshelf/database';
import { openLibraryCoverUrl } from '@taleshelf/metadata';
import { z } from 'zod';

export type WorkRow = Prisma.BookWorkGetPayload<object>;
export type EditionRow = Prisma.BookEditionGetPayload<{ include: { isbns: true } }>;
export const editionInclude = { isbns: { orderBy: { isbn: 'asc' as const } } };
const characters = z.array(bookCharacter).catch([]);
const fieldSources = z.record(z.string(), z.string()).catch({});
const translations = bookTranslations.catch({});
export function sourcesOf<F>(value: unknown) {
  return fieldSources.parse(value) as Partial<Record<keyof F, BookFieldSource>>;
}
/** The stored work as validated fields (columns are the materialized merge). */
export function workFieldsOf(row: WorkRow): BookWorkFields {
  return {
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    authors: row.authors,
    subjects: row.subjects,
    firstPublishedYear: row.firstPublishedYear,
    series: row.seriesName ? { name: row.seriesName, position: row.seriesPosition } : null,
    characters: characters.parse(row.characters),
    translations: translations.parse(row.translations),
    originalTitle: row.originalTitle,
    originalLanguage: row.originalLanguage,
    audience: bookAudience.safeParse(row.audience).success
      ? (row.audience as BookWorkFields['audience'])
      : null,
    contentWarnings: row.contentWarnings,
    awards: row.awards,
    coverId: row.coverId === null ? null : Number(row.coverId),
    coverUrl: row.coverUrl,
  };
}
export function editionFieldsOf(row: Prisma.BookEditionGetPayload<object>): BookEditionFields {
  return {
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    language: row.language,
    publishers: row.publishers,
    publishDate: row.publishDate,
    pageCount: row.pageCount,
    format: row.format,
    coverId: row.coverId === null ? null : Number(row.coverId),
    coverUrl: row.coverUrl,
  };
}
/** The merged cover URL (Hardcover or community) first, else Open Library's cover ID. */
export function displayCover(coverId: bigint | null, coverUrl: string | null) {
  return coverUrl ?? openLibraryCoverUrl(coverId);
}
export function workCard(row: WorkRow): BookCard {
  const sources = sourcesOf<BookWorkFields>(row.fieldSources);
  const external = Object.values(sources).some((source) => source && source !== 'local');
  return {
    ...workFieldsOf(row),
    id: row.id,
    openLibraryId: row.openLibraryId,
    source: row.openLibraryId ? 'OPEN_LIBRARY' : external ? 'EXTERNAL' : 'LOCAL',
    revision: row.revision,
    coverUrl: displayCover(row.coverId, row.coverUrl),
  };
}
export function editionCard(row: EditionRow): BookEdition {
  const sources = sourcesOf<BookEditionFields>(row.fieldSources);
  return {
    ...editionFieldsOf(row),
    id: row.id,
    bookId: row.workId,
    openLibraryId: row.openLibraryId,
    revision: row.revision,
    isbns: row.isbns.map((item) => item.isbn),
    coverUrl: displayCover(row.coverId, row.coverUrl),
    fieldSources: sources,
  };
}
export const entryInclude = { work: true, edition: { include: editionInclude } } as const;
export type EntryRow = Prisma.BookEntryGetPayload<{ include: typeof entryInclude }>;
export function entryCard(row: EntryRow, own: boolean): BookLibraryEntry {
  return {
    book: workCard(row.work),
    edition: row.edition ? editionCard(row.edition) : null,
    revision: row.revision,
    status: row.status as BookLibraryEntry['status'],
    rating: row.rating,
    pagesRead: row.pagesRead,
    totalPages: row.totalPages,
    progressPercent: row.totalPages
      ? Math.min(100, Math.round((row.pagesRead / row.totalPages) * 100))
      : null,
    rereadCount: row.rereadCount,
    favorite: row.favorite,
    visibility: row.visibility,
    startedAt: row.startedAt?.toISOString().slice(0, 10) ?? null,
    completedAt: row.completedAt?.toISOString().slice(0, 10) ?? null,
    updatedAt: row.updatedAt.toISOString(),
    ...(own
      ? {
          notes: row.notes,
          criteria: criteriaOf(row.criteria),
          criteriaVisibility: row.criteriaVisibility,
          notesVisibility: row.notesVisibility,
        }
      : {}),
  };
}
export function workColumns(fields: BookWorkFields) {
  const { series, coverId, characters: list, ...rest } = fields;
  return {
    ...rest,
    seriesName: series?.name ?? null,
    seriesPosition: series?.position ?? null,
    characters: list,
    coverId: coverId === null ? null : BigInt(coverId),
  };
}
export function editionColumns(fields: BookEditionFields) {
  return { ...fields, coverId: fields.coverId === null ? null : BigInt(fields.coverId) };
}
