import { type ForumReference } from '@filmary/contracts';

const mediaSelect = (language: string) =>
  ({
    id: true,
    type: true,
    title: true,
    posterPath: true,
    releaseDate: true,
    translations: { where: { language }, select: { title: true, posterPath: true } },
  }) as const;
type MediaRow = {
  id: string;
  type: 'MOVIE' | 'TV';
  title: string;
  posterPath: string | null;
  releaseDate: Date | null;
  translations: { title: string; posterPath: string | null }[];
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
};
export function toReference(row: ReferenceRow): ForumReference | null {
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
  if (row.personTmdbId && row.personName)
    return {
      kind: 'person',
      person: { id: row.personTmdbId, name: row.personName, profilePath: row.personImage },
    };
  return null;
}
export const referenceInclude = (language: string) => ({
  orderBy: { position: 'asc' as const },
  include: { media: { select: mediaSelect(language) } },
});
