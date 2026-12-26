import { describe, expect, it } from 'vitest';
import {
  byRelease,
  parseRouteSource,
  planRoute,
  routeFromListHref,
  type RouteSeason,
  type RouteTitle,
} from '../../apps/web/src/lib/route-draft';

const title = (id: string, type: 'MOVIE' | 'TV', releaseDate: string | null): RouteTitle => ({
  id,
  type,
  title: id,
  posterPath: null,
  releaseDate,
});
const season = (
  number: number,
  airDate: string | null,
  episodeCount: number | null = 8,
): RouteSeason => ({ number, airDate, episodeCount });
const seasons: Record<string, RouteSeason[]> = {
  show: [
    season(0, '2007-01-01'),
    season(2, '2010-05-01'),
    season(1, '2008-01-20'),
    season(3, null),
    season(4, null, 0),
  ],
};
const titles = [
  title('late', 'MOVIE', '2012-01-01'),
  title('show', 'TV', '2008-01-20'),
  title('early', 'MOVIE', '2009-01-01'),
  title('open', 'MOVIE', null),
];
const plan = (order: 'list' | 'release', series: 'all' | 'whole' | 'first') =>
  planRoute(titles, (id) => seasons[id] ?? [], { order, series }).map(({ media, kind, season }) =>
    kind === 'season' ? media.id + season : media.id,
  );

describe('route from a list', () => {
  it('keeps the order of the list, with the seasons of a series together', () => {
    expect(plan('list', 'all')).toEqual(['late', 'show1', 'show2', 'show3', 'early', 'open']);
    expect(plan('list', 'first')).toEqual(['late', 'show1', 'early', 'open']);
  });
  it('takes a series as one step, at its release', () => {
    expect(plan('list', 'whole')).toEqual(['late', 'show', 'early', 'open']);
    expect(plan('release', 'whole')).toEqual(['show', 'early', 'late', 'open']);
  });
  it('puts seasons between the films by release, undated titles last', () => {
    expect(plan('release', 'all')).toEqual(['show1', 'early', 'show2', 'show3', 'late', 'open']);
    expect(plan('release', 'first')).toEqual(['show1', 'early', 'late', 'open']);
  });
  it('starts with season 1 when the catalog has none, and takes nothing over but the title', () => {
    expect(planRoute([titles[1]!], () => [], { order: 'release', series: 'all' })).toEqual([
      {
        media: { id: 'show', type: 'TV', title: 'show', posterPath: null },
        kind: 'season',
        season: 1,
      },
    ]);
  });
  it('sorts without touching the list or the order of equal dates', () => {
    const items = ['b2020', 'a2020', 'c2019'];
    expect(byRelease(items, (item) => item.slice(1))).toEqual(['c2019', 'b2020', 'a2020']);
    expect(items[0]).toBe('b2020');
  });
  it('reads the list from the address and ignores anything else', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    for (const source of [
      { own: true, id },
      { own: false, id },
    ])
      expect(
        parseRouteSource(new URLSearchParams(routeFromListHref(source).split('?')[1]).get('from')),
      ).toEqual(source);
    for (const value of [null, '', id, 'own:', 'own:../me', 'other:' + id, 'list:' + id + '/x'])
      expect(parseRouteSource(value)).toBeNull();
  });
});
