/**
 * TVmaze: optional second source for exact episode air times (no API key, CC BY-SA). Only
 * public show ids (IMDb/TVDB) are sent. Limit: 20 calls per 10 s per IP, so calls are spaced.
 */
const ORIGIN = 'https://api.tvmaze.com';
const SPACING_MS = 600;
let next = 0;

export type TvmazeEpisode = {
  season: number;
  number: number | null;
  airdate: string;
  airtime: string;
  airstamp: string | null;
};

async function request(path: string): Promise<unknown | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = next - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    next = Date.now() + SPACING_MS;
    const response = await fetch(ORIGIN + path, {
      headers: { accept: 'application/json', 'user-agent': 'TaleShelf calendar (self-hosted)' },
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 404) return null;
    if (response.status === 429) {
      next = Date.now() + 10000;
      continue;
    }
    if (!response.ok) throw new Error('TVmaze request failed (' + response.status + ')');
    return response.json();
  }
  throw new Error('TVmaze retry limit exceeded');
}

/** TVmaze show id via IMDb, then TVDB id; null when the show is unknown there. */
export async function lookupShow(ids: { imdb?: string | null; tvdb?: number | null }) {
  const attempts = [
    ids.imdb && /^tt\d{5,12}$/.test(ids.imdb) ? '/lookup/shows?imdb=' + ids.imdb : null,
    ids.tvdb && ids.tvdb > 0 ? '/lookup/shows?thetvdb=' + ids.tvdb : null,
  ];
  for (const path of attempts) {
    if (!path) continue;
    const show = (await request(path)) as { id?: unknown } | null;
    if (show && typeof show.id === 'number') return show.id;
  }
  return null;
}

export async function showEpisodes(showId: number): Promise<TvmazeEpisode[]> {
  const data = await request('/shows/' + showId + '/episodes');
  return Array.isArray(data) ? (data as TvmazeEpisode[]) : [];
}

const DAY = 86_400_000;
/**
 * Exact times for TMDB episodes. A time is taken only when TVmaze knows the air time and its
 * date is within one day of TMDB's date (guards against diverging numbering, e.g. anime).
 */
export function matchAirTimes(
  tmdb: { id: string; season: number; number: number; airDate: string | null }[],
  tvmaze: TvmazeEpisode[],
): Map<string, Date> {
  const byKey = new Map(
    tvmaze
      .filter((item) => item.number !== null && item.airtime && item.airstamp)
      .map((item) => [item.season + ':' + item.number, item]),
  );
  const result = new Map<string, Date>();
  for (const episode of tmdb) {
    const match = byKey.get(episode.season + ':' + episode.number);
    if (!match) continue;
    const at = new Date(match.airstamp!);
    if (Number.isNaN(at.getTime())) continue;
    if (episode.airDate) {
      const tmdbDay = new Date(episode.airDate + 'T00:00:00Z').getTime();
      const tvmazeDay = new Date(match.airdate + 'T00:00:00Z').getTime();
      if (Math.abs(tmdbDay - tvmazeDay) > DAY) continue;
    }
    result.set(episode.id, at);
  }
  return result;
}
