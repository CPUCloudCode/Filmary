/**
 * "Für dich": explainable suggestions from the viewer's own library. Pure functions, so the
 * ranking stays deterministic and testable; the service only loads rows and builds cards.
 *
 * Signals are kept apart on purpose: personal (TMDB recommendations of liked titles, directors,
 * genre affinity), popularity (TMDB score and votes) and availability (own subscriptions). Only
 * personal signals make a title a match; popularity and availability break ties and are named
 * as such.
 */
import type { ForYouMode, ForYouReason, ForYouTitleRef } from '@taleshelf/contracts';

/** TMDB series genres that correspond to movie genres; the rest share their ids. */
const THEME_ALIASES: Record<string, string[]> = {
  '10759': ['28', '12'],
  '10765': ['878', '14'],
  '10768': ['10752'],
};
/** Themes of a stored genre id (`tmdb:TYPE:id`), shared between movies and series. */
export function themesOf(genreId: string): string[] {
  const id = genreId.split(':')[2] ?? genreId;
  return THEME_ALIASES[id] ?? [id];
}

export interface LibrarySignal {
  mediaId: string;
  title: string;
  status: string | null;
  rating: number | null;
  favorite: boolean;
  priority: number;
  genres: string[];
  directors: { id: number; name: string }[];
}
export interface TasteProfile {
  /** Titles suggestions may be based on, with their weight (higher = stronger). */
  seeds: Map<string, { weight: number; title: string; liked: boolean }>;
  /** −1…1 per theme. */
  themes: Map<string, number>;
  directors: Map<number, { name: string; seed: ForYouTitleRef; weight: number }>;
  liked: number;
  rated: number;
  planned: number;
  /** Genres chosen in the first steps. */
  genres: number;
}

const OPEN = new Set(['WATCHING', 'REWATCHING', 'COMPLETED']);

/**
 * A chosen genre counts like one liked title of that genre: it carries the suggestions of a new
 * account and fades by itself once the library says more.
 */
const CHOSEN_GENRE = 1;

/** Turns own entries and chosen genres into seeds and genre/director preferences. */
export function buildProfile(
  signals: LibrarySignal[],
  chosenGenres: readonly string[] = [],
): TasteProfile {
  const rated = signals.filter((item) => item.rating !== null);
  const mean = rated.length
    ? rated.reduce((sum, item) => sum + item.rating!, 0) / rated.length
    : 70;
  // "Liked" is relative to how generously someone rates, within sensible bounds.
  const threshold = Math.min(85, Math.max(65, mean + 5));
  const dislike = Math.min(50, mean - 20);
  const seeds: TasteProfile['seeds'] = new Map();
  const themeSums = new Map<string, number>(
    chosenGenres.flatMap(themesOf).map((theme) => [theme, CHOSEN_GENRE] as const),
  );
  const directors: TasteProfile['directors'] = new Map();
  let liked = 0;
  let planned = 0;
  for (const item of signals) {
    let weight = 0;
    let isLiked = false;
    if (item.favorite) {
      weight = 1.5;
      isLiked = true;
    } else if (item.rating !== null && item.rating >= threshold) {
      weight = 1 + Math.min(0.5, (item.rating - threshold) / 30);
      isLiked = true;
    } else if (item.rating !== null && item.rating <= dislike) {
      weight = -1;
    } else if (item.rating === null && item.status === 'DROPPED') {
      weight = -0.5;
    } else if (item.rating === null && item.status && OPEN.has(item.status)) {
      weight = 0.4;
    } else if (item.status === 'PLANNING') {
      weight = 0.25 + 0.1 * Math.min(3, item.priority);
      planned++;
    }
    if (isLiked) liked++;
    if (weight > 0) seeds.set(item.mediaId, { weight, title: item.title, liked: isLiked });
    if (weight !== 0)
      for (const theme of new Set(item.genres.flatMap(themesOf)))
        themeSums.set(theme, (themeSums.get(theme) ?? 0) + weight);
    if (isLiked)
      for (const person of item.directors) {
        const known = directors.get(person.id);
        if (!known || known.weight < weight)
          directors.set(person.id, {
            name: person.name,
            seed: { id: item.mediaId, title: item.title },
            weight,
          });
      }
  }
  const scale = Math.max(1, ...[...themeSums.values()].map((value) => Math.abs(value)));
  const themes = new Map([...themeSums].map(([theme, value]) => [theme, value / scale]));
  return {
    seeds,
    themes,
    directors,
    liked,
    rated: rated.length,
    planned,
    genres: chosenGenres.length,
  };
}

export interface Candidate {
  id: string;
  genres: string[];
  directors: { id: number; name: string }[];
  /** TMDB score 0–100. */
  score: number | null;
  votes: number | null;
  /** Names of own active subscriptions that include the title. */
  providers: string[];
}
export interface Link {
  sourceId: string;
  targetId: string;
  rank: number;
}
export interface Ranked {
  id: string;
  total: number;
  reasons: ForYouReason[];
  seeds: ForYouTitleRef[];
}

/** Score 0…1 for a broadly well-received title with enough votes. */
export function acclaim(score: number | null, votes: number | null) {
  if (score === null || !votes) return 0;
  const quality = Math.min(1, Math.max(0, (score - 60) / 25));
  const confidence = Math.min(1, Math.log10(votes + 1) / 3.5);
  return quality * confidence;
}

/** Neither liked titles nor chosen genres: suggestions rest on the watchlist and acclaim. */
export const isColdStart = (profile: Pick<TasteProfile, 'liked' | 'genres'>) =>
  profile.liked === 0 && profile.genres === 0;

const PER_SEED = 2;

/**
 * Ranks candidates and explains each one. `genreName` resolves a theme for the reasons.
 * Explore mode looks for well-received titles in themes the viewer rarely watches.
 */
export function rank(
  profile: TasteProfile,
  candidates: Candidate[],
  links: Link[],
  options: {
    mode: ForYouMode;
    mutedSeeds: ReadonlySet<string>;
    limit: number;
    genreName: (genreId: string) => string;
  },
): Ranked[] {
  const { mode, mutedSeeds } = options;
  const linksTo = new Map<string, Link[]>();
  for (const link of links) {
    if (mutedSeeds.has(link.sourceId) || !profile.seeds.has(link.sourceId)) continue;
    linksTo.set(link.targetId, [...(linksTo.get(link.targetId) ?? []), link]);
  }
  const coldStart = isColdStart(profile);
  const scored: (Ranked & { primary: string | null })[] = [];
  for (const candidate of candidates) {
    const reasons: { reason: ForYouReason; weight: number }[] = [];
    const seeds: ForYouTitleRef[] = [];
    // TMDB recommendations of liked (or, without likes, planned/watched) titles.
    const similar = (linksTo.get(candidate.id) ?? [])
      .map((link) => {
        const seed = profile.seeds.get(link.sourceId)!;
        return {
          ref: { id: link.sourceId, title: seed.title },
          value: seed.weight * (1 - Math.min(link.rank, 20) / 25),
        };
      })
      .sort((a, b) => b.value - a.value);
    const similarValue = similar.reduce((sum, item) => sum + item.value, 0);
    if (similarValue >= 0.2) {
      const refs = similar.slice(0, 3).map((item) => item.ref);
      reasons.push({ reason: { kind: 'similar', seeds: refs }, weight: similarValue });
      seeds.push(...refs);
    }
    // Same director as a liked title.
    const director = candidate.directors
      .map((person) => ({ person, known: profile.directors.get(person.id) }))
      .filter(
        (
          item,
        ): item is {
          person: Candidate['directors'][number];
          known: NonNullable<typeof item.known>;
        } =>
          !!item.known &&
          !mutedSeeds.has(item.known.seed.id) &&
          item.known.seed.id !== candidate.id,
      )
      .sort((a, b) => b.known.weight - a.known.weight)[0];
    const directorValue = director ? 0.6 * director.known.weight : 0;
    if (director) {
      reasons.push({
        reason: {
          kind: 'director',
          person: { id: director.person.id, name: director.known.name },
          seed: director.known.seed,
        },
        weight: directorValue,
      });
      if (!seeds.some((seed) => seed.id === director.known.seed.id))
        seeds.push(director.known.seed);
    }
    // Genre fit (match) or deliberate distance from usual genres (explore).
    const themes = [...new Set(candidate.genres.flatMap(themesOf))];
    const affinities = themes.map((theme) => profile.themes.get(theme) ?? 0);
    const fit = affinities.length
      ? affinities.reduce((sum, value) => sum + value, 0) / affinities.length
      : 0;
    // Explore mode rewards the distance itself; match mode the fit with liked genres.
    const genreValue = mode === 'match' ? 0.5 * fit : 0.6;
    if (mode === 'match') {
      const fitting = candidate.genres.filter((genre) =>
        themesOf(genre).some((theme) => (profile.themes.get(theme) ?? 0) >= 0.25),
      );
      if (fit >= 0.15 && fitting.length)
        reasons.push({
          reason: {
            kind: 'genres',
            genres: [...new Set(fitting.map(options.genreName))].slice(0, 3),
          },
          weight: genreValue,
        });
    } else {
      const rarely = affinities.every((value) => value <= 0.15 && value > -0.3);
      if (!rarely || !themes.length) continue;
      reasons.push({
        reason: {
          kind: 'outside',
          genres: [...new Set(candidate.genres.map(options.genreName))].slice(0, 3),
        },
        weight: genreValue,
      });
    }
    const personal = similarValue + directorValue + Math.max(0, genreValue);
    // Without own likes, the watchlist and its genres carry the suggestions.
    if (mode === 'match' && !coldStart && similarValue < 0.2 && directorValue === 0 && fit < 0.15)
      continue;
    if (mode === 'match' && personal <= 0 && !coldStart) continue;
    const quality = acclaim(candidate.score, candidate.votes);
    const total =
      similarValue +
      directorValue +
      genreValue +
      0.35 * quality +
      (candidate.providers.length ? 0.2 : 0);
    const others: { reason: ForYouReason; weight: number }[] = [];
    if (candidate.score !== null && candidate.score >= 75 && (candidate.votes ?? 0) >= 300)
      others.push({
        reason: { kind: 'acclaim', score: candidate.score, votes: candidate.votes ?? 0 },
        weight: 0,
      });
    if (candidate.providers.length)
      others.push({ reason: { kind: 'subscription', providers: candidate.providers }, weight: 0 });
    if (!reasons.length && !others.length) continue;
    scored.push({
      id: candidate.id,
      total,
      reasons: [...reasons.sort((a, b) => b.weight - a.weight), ...others].map(
        (item) => item.reason,
      ),
      seeds,
      primary: seeds[0]?.id ?? null,
    });
  }
  scored.sort((a, b) => b.total - a.total || a.id.localeCompare(b.id));
  // Variety: one liked title leads at most two suggestions.
  const perSeed = new Map<string, number>();
  const result: Ranked[] = [];
  for (const item of scored) {
    if (result.length >= options.limit) break;
    if (item.primary) {
      const used = perSeed.get(item.primary) ?? 0;
      if (used >= PER_SEED) continue;
      perSeed.set(item.primary, used + 1);
    }
    result.push({ id: item.id, total: item.total, reasons: item.reasons, seeds: item.seeds });
  }
  return result;
}
