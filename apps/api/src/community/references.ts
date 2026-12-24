import { bookTranslations, type ForumReference } from '@taleshelf/contracts';
import { displayCover } from '../books/serialization.js';

export const mediaSelect = (language: string) =>
  ({
    id: true,
    type: true,
    title: true,
    posterPath: true,
    releaseDate: true,
    translations: { where: { language }, select: { title: true, posterPath: true } },
  }) as const;
export const bookSelect = {
  id: true,
  title: true,
  authors: true,
  firstPublishedYear: true,
  coverId: true,
  coverUrl: true,
  translations: true,
} as const;
type MediaRow = {
  id: string;
  type: 'MOVIE' | 'TV';
  title: string;
  posterPath: string | null;
  releaseDate: Date | null;
  translations: { title: string; posterPath: string | null }[];
};
type BookRow = {
  id: string;
  title: string;
  authors: string[];
  firstPublishedYear: number | null;
  coverId: bigint | null;
  coverUrl: string | null;
  translations: unknown;
};
export type ReferenceRow = {
  position: number;
  spoilerSeason: number | null;
  spoilerEpisode: number | null;
  mediaId: string | null;
  personTmdbId: string | null;
  personName: string | null;
  personImage: string | null;
  media: MediaRow | null;
  book: BookRow | null;
};
const translations = bookTranslations.catch({});
/** Book titles follow the viewer's language where the community translated them. */
export function toReference(row: ReferenceRow, language: string): ForumReference | null {
  if (row.media)
    return {
      kind: 'media',
      media: {
        id: row.media.id,
        type: row.media.type,
        title: row.media.translations[0]?.title || row.media.title,
        posterPath: row.media.translations[0]?.posterPath ?? row.media.posterPath,
        releaseDate: row.media.releaseDate?.toISOString().slice(0, 10) ?? null,
      },
      until:
        row.spoilerSeason !== null && row.spoilerEpisode !== null
          ? { season: row.spoilerSeason, episode: row.spoilerEpisode }
          : null,
    };
  if (row.book) {
    const local = translations.parse(row.book.translations) as Record<
      string,
      { title?: string } | undefined
    >;
    return {
      kind: 'book',
      book: {
        id: row.book.id,
        title: local[language]?.title || row.book.title,
        authors: row.book.authors.slice(0, 3),
        coverUrl: displayCover(row.book.coverId, row.book.coverUrl),
        year: row.book.firstPublishedYear,
      },
    };
  }
  if (row.personTmdbId && row.personName)
    return {
      kind: 'person',
      person: { id: row.personTmdbId, name: row.personName, profilePath: row.personImage },
    };
  return null;
}
export const referenceInclude = (language: string) => ({
  orderBy: { position: 'asc' as const },
  include: { media: { select: mediaSelect(language) }, book: { select: bookSelect } },
});
