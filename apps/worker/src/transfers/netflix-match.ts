import type { PrismaClient } from '@taleshelf/database';
import { TmdbError } from '@taleshelf/metadata';
import type {
  ImportCandidate,
  ImportEpisodeTitle,
  ImportEpisodeWatch,
  ImportPayload,
} from '@taleshelf/contracts';
import { finalizeEpisodes, normalizeTitle } from './collect.js';
import {
  candidatesOf,
  clearFavourite,
  datelessMatch,
  dayAfter,
  namesOf,
  releaseOf,
  type ImportMatcher,
  type SearchTitle,
} from './match.js';

export interface SeasonEpisodes {
  number: number;
  episodes: { number: number; names: string[] }[];
}

function bigrams(value: string) {
  const grams = new Map<string, number>();
  for (let index = 0; index < value.length - 1; index++) {
    const gram = value.slice(index, index + 2);
    grams.set(gram, (grams.get(gram) ?? 0) + 1);
  }
  return grams;
}
/** Dice coefficient of character pairs: 1 for equal texts, 0 for nothing in common. */
export function similarity(a: string, b: string) {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const left = bigrams(a);
  const right = bigrams(b);
  let shared = 0;
  for (const [gram, count] of left) shared += Math.min(count, right.get(gram) ?? 0);
  return (2 * shared) / (a.length - 1 + (b.length - 1));
}
/** 3: same title, 2: one contains the other, 1: nearly the same spelling, 0: different. */
function score(title: string, names: string[]) {
  let best = 0;
  for (const raw of names) {
    const name = normalizeTitle(raw);
    if (!name) continue;
    if (name === title) return 3;
    const [short, long] = name.length < title.length ? [name, title] : [title, name];
    if (short.length >= 5 && long.includes(short)) best = Math.max(best, 2);
    else if (similarity(name, title) >= 0.82) best = Math.max(best, 1);
  }
  return best;
}
/**
 * Finds the TMDB episodes behind Netflix lines: by number ("Episode 8"), otherwise by title in
 * the named season and then in the whole show. Only a single best match counts.
 */
export function matchEpisodeTitles(items: ImportEpisodeTitle[], seasons: SeasonEpisodes[]) {
  const regular = seasons.filter((season) => season.number > 0);
  const episodes: ImportEpisodeWatch[] = [];
  const unmatched: ImportEpisodeTitle[] = [];
  const find = (title: string, scope: SeasonEpisodes[], minimum: number) => {
    let top = 0;
    let hits: { season: number; number: number }[] = [];
    for (const season of scope)
      for (const episode of season.episodes) {
        const value = score(title, episode.names);
        if (value < minimum || value < top) continue;
        if (value > top) {
          top = value;
          hits = [];
        }
        hits.push({ season: season.number, number: episode.number });
      }
    return hits.length === 1 ? hits[0]! : null;
  };
  for (const item of items) {
    let hit: { season: number; number: number } | null = null;
    const title = item.title ? normalizeTitle(item.title) : '';
    if (item.number !== undefined) {
      const season = item.season ?? (regular.length === 1 ? regular[0]!.number : null);
      const found = regular.find((entry) => entry.number === season);
      if (found?.episodes.some((episode) => episode.number === item.number))
        hit = { season: season!, number: item.number };
    }
    if (!hit && title) {
      const named = regular.filter((season) => season.number === item.season);
      hit =
        (named.length ? find(title, named, 1) : null) ??
        // Netflix splits and numbers seasons differently at times ("Season 1: Part 2").
        find(title, regular, named.length ? 2 : 1);
    }
    if (hit) episodes.push({ ...hit, date: item.date, key: '' });
    else unmatched.push(item);
  }
  return { episodes, unmatched };
}

const day = (value: string) => Math.floor(Date.parse(value + 'T00:00:00Z') / 86400000);

/** What the diary already has for one title (from `taleshelf_transfer_logged`). */
export interface Logged {
  entry: boolean;
  /** Library status of the title, if it has an entry. */
  status?: string | null;
  viewings: { day: string; precision: string }[];
  undated: number;
  episodes: string[];
}
/**
 * Leaves out what the diary already has, so a Netflix history never doubles a viewing: a film
 * viewing within three days of a logged one (or covered by a viewing without date), and every
 * episode already marked as watched. Returns how many were left out.
 */
export function dropLogged(row: ImportPayload, logged: Logged) {
  let dropped = 0;
  if (row.type === 'MOVIE') {
    const dated = [...logged.viewings];
    let undated = logged.undated;
    row.watches = row.watches.filter((watch) => {
      if (!watch.date) return true;
      const index = dated.findIndex((event) =>
        event.precision === 'YEAR'
          ? event.day.slice(0, 4) === watch.date!.slice(0, 4)
          : event.precision === 'MONTH'
            ? event.day.slice(0, 7) === watch.date!.slice(0, 7)
            : Math.abs(day(event.day) - day(watch.date!)) <= 3,
      );
      if (index >= 0) dated.splice(index, 1);
      else if (undated > 0) undated--;
      else return true;
      dropped++;
      return false;
    });
  } else if (row.episodes?.length) {
    const watched = new Set(logged.episodes);
    row.episodes = row.episodes.filter((episode) => {
      if (!watched.has(episode.season + 'x' + episode.number)) return true;
      dropped++;
      return false;
    });
  }
  return dropped;
}
async function loggedFor(db: PrismaClient, rowId: string, mediaId: string): Promise<Logged> {
  const [result] = await db.$queryRaw<{ logged: Logged | null }[]>`
    SELECT taleshelf_transfer_logged(${rowId}::uuid, ${mediaId}::uuid) AS logged`;
  return result?.logged ?? { entry: false, viewings: [], undated: 0, episodes: [] };
}

type Show = { tmdbId: string; episodes: ImportEpisodeWatch[]; unmatched: ImportEpisodeTitle[] };
export type NetflixOutcome = {
  status: 'READY' | 'REVIEW' | 'SKIPPED';
  mediaId: string | null;
  payload: ImportPayload;
  candidates: ImportCandidate[];
  message: string | null;
};

/** Regular seasons of a show with episode names in the given languages. */
async function seasonsOf(matcher: ImportMatcher, tmdbId: string, languages: string[]) {
  const detail = await matcher.cached(['detail', 'TV', tmdbId], () =>
    matcher.provider.fullDetail('TV', tmdbId),
  );
  const numbers = (detail.seasons ?? [])
    .map((season) => season.season_number)
    .filter((number) => number > 0)
    .slice(0, 40);
  const result: SeasonEpisodes[] = [];
  for (const number of numbers) {
    const load = async (language: string) => {
      try {
        // The instance language uses the key of the season import in `ensureEpisodes`, so
        // TMDB is asked once.
        if (language === matcher.language)
          return await matcher.cached(['season', tmdbId, number], () =>
            matcher.provider.season(tmdbId, number),
          );
        return await matcher.cached(['season', tmdbId, number, language], () =>
          matcher.provider.season(tmdbId, number, language),
        );
      } catch (error) {
        if (error instanceof TmdbError && error.status === 404) return null;
        throw error;
      }
    };
    const loaded = [];
    for (const language of languages) loaded.push(await load(language));
    const [main, ...other] = loaded;
    if (!main) continue;
    result.push({
      number,
      episodes: main.episodes.map((episode) => ({
        number: episode.episode_number,
        names: [
          ...new Set(
            [
              episode.name,
              ...other.map(
                (season) =>
                  season?.episodes.find((item) => item.episode_number === episode.episode_number)
                    ?.name ?? '',
              ),
            ].filter(Boolean),
          ),
        ],
      })),
    });
  }
  return result;
}
async function resolveShow(matcher: ImportMatcher, tmdbId: string, items: ImportEpisodeTitle[]) {
  // Netflix names episodes in the profile language, usually the interface language.
  const [first] = matcher.languages;
  let result = matchEpisodeTitles(items, await seasonsOf(matcher, tmdbId, [first!]));
  // Other languages only when needed: titles kept in English, or untranslated episodes.
  if (result.unmatched.length) {
    const second = matchEpisodeTitles(
      result.unmatched,
      await seasonsOf(matcher, tmdbId, matcher.languages),
    );
    result = {
      episodes: [...result.episodes, ...second.episodes],
      unmatched: second.unmatched,
    };
  }
  return { tmdbId, ...result };
}
/** Netflix, Netflix with ads and Netflix Kids in TMDB's provider list (JustWatch data). */
const NETFLIX_PROVIDERS = new Set([8, 175, 1796]);
export type PickReason = 'single' | 'netflix';
export const pickNotes: Record<PickReason, string> = {
  single: 'Automatisch zugeordnet: der einzige passende Titel bei TMDB. Bitte kurz prüfen.',
  netflix:
    'Automatisch zugeordnet: der einzige Vorschlag, der bei Netflix läuft. Bitte kurz prüfen.',
};
/** Whether a title streams on Netflix in any country, and its names in all languages. */
async function titleFacts(matcher: ImportMatcher, type: 'MOVIE' | 'TV', tmdbId: string) {
  // Same key as `ensure`, so the chosen title is not fetched twice.
  const detail = await matcher.cached(['detail', type, tmdbId], () =>
    matcher.provider.fullDetail(type, tmdbId),
  );
  const regions = Object.values(detail['watch/providers']?.results ?? {});
  const alternative = detail.alternative_titles;
  return {
    netflix: regions.some((region) =>
      [...(region.flatrate ?? []), ...(region.ads ?? [])].some((item) =>
        NETFLIX_PROVIDERS.has(item.provider_id),
      ),
    ),
    names: [...(alternative?.titles ?? []), ...(alternative?.results ?? [])].map(
      (item) => item.title,
    ),
  };
}
/**
 * When the name alone decides nothing: of the titles released by the first viewing (at most
 * four looked at), take the only one, if its name is close or it streams on Netflix, or else the
 * only one that streams on Netflix. Anything else stays for review.
 */
export async function netflixPick(
  matcher: ImportMatcher,
  type: 'MOVIE' | 'TV',
  title: string,
  seenBy: string | undefined,
  titles: SearchTitle[],
): Promise<{ id: string; reason: PickReason } | null> {
  const limit = seenBy ? dayAfter(seenBy) : '9999-12-31';
  const plausible = titles
    .filter((item) => !!releaseOf(item) && releaseOf(item) <= limit)
    .slice(0, 4);
  if (!plausible.length) return null;
  const wanted = normalizeTitle(title);
  const facts = [];
  for (const item of plausible) {
    const known = await titleFacts(matcher, type, String(item.id));
    facts.push({
      id: String(item.id),
      netflix: known.netflix,
      close: score(wanted, [...namesOf(item), ...known.names]) > 0,
    });
  }
  const [only] = facts;
  if (facts.length === 1 && only && (only.close || only.netflix))
    return { id: only.id, reason: 'single' };
  const streaming = facts.filter((item) => item.netflix);
  const chosen =
    streaming.length === 1
      ? streaming[0]
      : streaming.filter((item) => item.close).length === 1
        ? streaming.find((item) => item.close)
        : undefined;
  return chosen ? { id: chosen.id, reason: 'netflix' } : null;
}
/** Finds a show by name; namesakes are told apart by which one has the watched episode titles. */
async function findShow(
  matcher: ImportMatcher,
  title: string,
  items: ImportEpisodeTitle[],
  seenBy: string | undefined,
): Promise<{ show: Show | null; candidates: ImportCandidate[]; note?: PickReason }> {
  const all = await matcher.searchAll('TV', title);
  const exact = datelessMatch({ title, seenBy }, all).slice(0, 3);
  const candidates = candidatesOf([...exact, ...all.filter((t) => !exact.includes(t))]);
  const fallback = async () => {
    const pick = await netflixPick(matcher, 'TV', title, seenBy, all);
    return pick
      ? { show: await resolveShow(matcher, pick.id, items), candidates, note: pick.reason }
      : { show: null, candidates };
  };
  if (!exact.length) return fallback();
  const shows: Show[] = [];
  for (const candidate of exact)
    shows.push(await resolveShow(matcher, String(candidate.id), items));
  const ranked = shows
    .map((show, index) => ({ show, index }))
    .sort((a, b) => b.show.episodes.length - a.show.episodes.length || a.index - b.index);
  const [best, next] = ranked;
  if (!best || !best.show.episodes.length) return fallback();
  if (next && next.show.episodes.length === best.show.episodes.length) {
    // Same evidence for two namesakes: only a clearly more popular one decides.
    const favourite = clearFavourite(exact);
    return favourite && String(favourite.id) === best.show.tmdbId
      ? { show: best.show, candidates }
      : fallback();
  }
  return { show: best.show, candidates };
}

/**
 * Matches one Netflix title. Rebuilt from the source lines on every run, so choosing another
 * TMDB title in the preview starts from scratch.
 */
export async function matchNetflix(
  db: PrismaClient,
  matcher: ImportMatcher,
  rowId: string,
  source: ImportPayload,
): Promise<NetflixOutcome> {
  const row: ImportPayload = { ...source, alreadyLogged: 0, unmatchedEpisodes: [] };
  delete row.episodes;
  delete row.autoPicked;
  // Chosen in the preview as the show behind a "Title: Subtitle" line.
  if (row.type === 'TV' && !row.episodeTitles?.length && row.alternative)
    Object.assign(row, {
      title: row.alternative.title,
      status: 'WATCHING',
      watches: [],
      episodeTitles: row.alternative.episodeTitles,
    });
  let show: Show | null = null;
  let candidates: ImportCandidate[] = [];
  let mediaId: string | null = null;
  let note: PickReason | undefined;
  if (row.type === 'MOVIE') {
    const result = await matcher.match(row);
    candidates = result.candidates;
    mediaId = result.mediaId;
    if (!mediaId && row.alternative && !row.tmdbId) {
      const found = await findShow(
        matcher,
        row.alternative.title,
        row.alternative.episodeTitles,
        row.seenBy,
      );
      candidates = [
        ...candidates.slice(0, 6),
        ...found.candidates.slice(0, 4).map((candidate) => ({ ...candidate, type: 'TV' as const })),
      ];
      if (found.show && !found.note) {
        // Not a film after all: an episode of a show seen once.
        show = found.show;
        Object.assign(row, {
          type: 'TV',
          title: row.alternative.title,
          status: 'WATCHING',
          watches: [],
          episodeTitles: row.alternative.episodeTitles,
        });
      }
    }
    if (!mediaId && !show && !row.tmdbId) {
      const pick = await netflixPick(
        matcher,
        'MOVIE',
        row.title,
        row.seenBy,
        await matcher.searchAll('MOVIE', row.title),
      );
      if (pick) {
        row.tmdbId = pick.id;
        mediaId = await matcher.ensure(row, pick.id);
        note = pick.reason;
      }
    }
    if (!mediaId && !show)
      return {
        status: 'REVIEW',
        mediaId: null,
        payload: row,
        candidates,
        message: row.alternative
          ? `Kein eindeutiger Film gefunden – vielleicht eine Folge von „${row.alternative.title}“. Bitte auswählen oder überspringen.`
          : 'Keine eindeutige Zuordnung. Bitte TMDB-Titel auswählen.',
      };
  } else if (row.tmdbId) {
    show = await resolveShow(matcher, row.tmdbId, row.episodeTitles ?? []);
  } else {
    const found = await findShow(matcher, row.title, row.episodeTitles ?? [], row.seenBy);
    candidates = found.candidates;
    show = found.show;
    note = found.note;
    if (!show)
      return {
        status: 'REVIEW',
        mediaId: null,
        payload: row,
        candidates,
        message: candidates.length
          ? 'Serie nicht eindeutig: Keine der gefundenen Serien hat diese Folgen. Bitte auswählen oder überspringen.'
          : 'Keine Serie mit diesem Namen bei TMDB gefunden.',
      };
  }
  if (show) {
    row.tmdbId = show.tmdbId;
    mediaId = await matcher.ensure(row, show.tmdbId);
    row.episodes = show.episodes;
    row.unmatchedEpisodes = show.unmatched.map((item) => item.line).slice(0, 50);
    finalizeEpisodes(row);
    await matcher.ensureEpisodes(mediaId, show.tmdbId, row);
  }
  const media = await db.media.findUniqueOrThrow({
    where: { id: mediaId! },
    include: { references: { where: { provider: 'tmdb' } } },
  });
  const tmdbId = media.references[0]?.externalId ?? row.tmdbId;
  if (tmdbId) row.tmdbId = tmdbId;
  candidates = [
    {
      tmdbId: tmdbId ?? '',
      // The search result carries the name in the user's language; the catalogue title is the
      // instance language.
      title: candidates.find((candidate) => candidate.tmdbId === tmdbId)?.title || media.title,
      year: media.releaseDate?.getUTCFullYear() ?? null,
    },
    ...candidates.filter((candidate) => candidate.tmdbId !== tmdbId),
  ];
  const logged = await loggedFor(db, rowId, mediaId!);
  if (row.skipLogged) row.alreadyLogged = dropLogged(row, logged);
  const fresh = row.type === 'MOVIE' ? row.watches.length : (row.episodes?.length ?? 0);
  // Netflix's status only moves a planned title on (to watched or watching), and only when the
  // import is set to win; it never replaces any other status.
  row.providedFields = logged.status === 'PLANNING' && fresh ? ['status'] : [];
  if (!fresh) {
    if (logged.entry)
      return {
        status: 'SKIPPED',
        mediaId,
        payload: row,
        candidates,
        message: 'Schon in deinem Tagebuch – nichts Neues zu übernehmen.',
      };
    if (row.type === 'TV' && !source.tmdbId && !note)
      return {
        status: 'REVIEW',
        mediaId: null,
        payload: row,
        candidates,
        message: 'Keine Folge dieser Serie erkannt. Bitte Serie prüfen oder überspringen.',
      };
  }
  if (note) row.autoPicked = note;
  return {
    status: 'READY',
    mediaId,
    payload: row,
    candidates,
    message: note ? pickNotes[note] : null,
  };
}
