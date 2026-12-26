import type { MediaCard, SeasonSummary, ViewingRouteMedia } from '@taleshelf/contracts';

/** Turning the titles of a list into the steps of a viewing route. */
export const routeOrders = ['list', 'release'] as const;
export type RouteOrder = (typeof routeOrders)[number];
export const routeSeriesScopes = ['all', 'whole', 'first'] as const;
export type RouteSeriesScope = (typeof routeSeriesScopes)[number];
export type RouteTitle = Pick<MediaCard, 'id' | 'type' | 'title' | 'posterPath' | 'releaseDate'>;
export type RouteSeason = Pick<SeasonSummary, 'number' | 'airDate' | 'episodeCount'>;
export interface PlannedStep {
  media: ViewingRouteMedia;
  kind: 'movie' | 'series' | 'season';
  /** 1 for films and whole series, which do not use it. */
  season: number;
}

/** Oldest first; whatever has no date yet comes last. Keeps the order of equal dates. */
export function byRelease<T>(items: readonly T[], date: (item: T) => string | null): T[] {
  return items
    .map((item, index) => ({ item, index, at: date(item) ?? '9999' }))
    .sort((a, b) => (a.at === b.at ? a.index - b.index : a.at < b.at ? -1 : 1))
    .map(({ item }) => item);
}

/** Seasons a route can name: no specials, and none that is only announced. */
const watchable = (seasons: readonly RouteSeason[]) =>
  seasons
    .filter(({ number, episodeCount }) => number > 0 && episodeCount !== 0)
    .sort((a, b) => a.number - b.number);

/**
 * One step per film and season, or per series if it stays whole. By release, the seasons of a series stand between the films that
 * came out in the meantime; in the order of the list they stay together.
 */
export function planRoute(
  titles: readonly RouteTitle[],
  seasonsOf: (id: string) => readonly RouteSeason[],
  { order, series }: { order: RouteOrder; series: RouteSeriesScope },
): PlannedStep[] {
  const steps = titles.flatMap<{ step: PlannedStep; date: string | null }>(
    ({ releaseDate, ...title }) => {
      const media = {
        id: title.id,
        title: title.title,
        type: title.type,
        posterPath: title.posterPath,
      };
      if (title.type === 'MOVIE')
        return [{ step: { media, kind: 'movie', season: 1 }, date: releaseDate }];
      if (series === 'whole')
        return [{ step: { media, kind: 'series', season: 1 }, date: releaseDate }];
      const seasons = watchable(seasonsOf(title.id));
      // A season without a date stays right behind the one before it.
      let date = releaseDate;
      return (seasons.length ? seasons : [{ number: 1, airDate: null, episodeCount: null }])
        .slice(0, series === 'first' ? 1 : undefined)
        .map(({ number, airDate }) => {
          date = airDate ?? date;
          return { step: { media, kind: 'season', season: number }, date };
        });
    },
  );
  return (order === 'release' ? byRelease(steps, ({ date }) => date) : steps).map(
    ({ step }) => step,
  );
}

/** Where a new route takes its first titles from: `own:<id>` or `list:<id>` in the address. */
export interface RouteListSource {
  own: boolean;
  id: string;
}
export const routeFromListHref = ({ own, id }: RouteListSource) =>
  '/routes/new?from=' + (own ? 'own:' : 'list:') + id;
export function parseRouteSource(value: string | null | undefined): RouteListSource | null {
  const match = /^(own|list):([0-9a-f-]{36})$/.exec(value ?? '');
  return match ? { own: match[1] === 'own', id: match[2]! } : null;
}
