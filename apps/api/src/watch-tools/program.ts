import type { TonightPick, TonightResult } from '@taleshelf/contracts';

type Director = { id: number; name: string };
export type ProgramFilm = { pick: TonightPick; directors: Director[]; genres: string[] };
export const PROGRAM_BREAK_MINUTES = 15;

export function movieDirectors(people: unknown): Director[] {
  if (!people || typeof people !== 'object' || !('directors' in people)) return [];
  if (!Array.isArray(people.directors)) return [];
  return people.directors.flatMap((item) =>
    typeof item?.id === 'number' && typeof item?.name === 'string' && item.name.length > 0
      ? [{ id: item.id, name: item.name }]
      : [],
  );
}

export function doubleFeature(
  films: ProgramFilm[],
  budget: number,
): { items: TonightPick[]; program: NonNullable<TonightResult['program']> } | undefined {
  let contrasting: ReturnType<typeof doubleFeature>;
  for (const [index, first] of films.entries()) {
    for (const second of films.slice(index + 1)) {
      if (first.pick.media.id === second.pick.media.id) continue;
      const minutes = first.pick.minutes + second.pick.minutes + PROGRAM_BREAK_MINUTES;
      if (minutes > budget) continue;
      const director = first.directors.find((a) => second.directors.some((b) => a.id === b.id));
      const items = [first.pick, second.pick];
      const shared = { minutes, breakMinutes: PROGRAM_BREAK_MINUTES };
      if (director)
        return { items, program: { ...shared, connection: 'director', director: director.name } };
      if (
        !contrasting &&
        first.genres.length &&
        second.genres.length &&
        first.genres.every((genre) => !second.genres.includes(genre))
      )
        contrasting = { items, program: { ...shared, connection: 'genres' } };
    }
  }
  return contrasting;
}
