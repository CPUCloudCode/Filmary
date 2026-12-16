import { describe, expect, it } from 'vitest';
import type { ProviderTitle } from '../../packages/metadata/src/index.js';
import {
  netflixDate,
  parseNetflix,
  slashOrder,
  splitNetflixTitle,
} from '../../apps/worker/src/transfers/netflix.js';
import {
  dropLogged,
  matchEpisodeTitles,
  netflixPick,
} from '../../apps/worker/src/transfers/netflix-match.js';
import {
  clearFavourite,
  datelessMatch,
  mergeResults,
  type ImportMatcher,
} from '../../apps/worker/src/transfers/match.js';

const csv = (lines: string[]) =>
  new TextEncoder().encode(
    'Title,Date\n' + lines.map((line) => line.replace(/^(.*),(.*)$/, '"$1","$2"')).join('\n'),
  );
const today = new Date('2026-12-16T12:00:00Z');

describe('Netflix titles', () => {
  it('splits shows, seasons and episodes', () => {
    expect(splitNetflixTitle('Rick and Morty: Staffel 2: Ein alter Schwarm')).toEqual({
      kind: 'episode',
      show: 'Rick and Morty',
      season: 2,
      title: 'Ein alter Schwarm',
    });
    expect(splitNetflixTitle('Below: Miniserie: Glücksrad')).toMatchObject({
      show: 'Below',
      season: 1,
      title: 'Glücksrad',
    });
    expect(splitNetflixTitle('Agent Kim Reactivated: Folge 8')).toEqual({
      kind: 'episode',
      show: 'Agent Kim Reactivated',
      season: null,
      number: 8,
      title: null,
    });
    expect(splitNetflixTitle('KENGAN ASHURA: Staffel 1: Teil 1: Rauferei')).toMatchObject({
      show: 'KENGAN ASHURA',
      season: 1,
      title: 'Rauferei',
    });
    expect(splitNetflixTitle('Teach You a Lesson: Miniserie: Folge 6')).toMatchObject({
      season: 1,
      number: 6,
      title: null,
    });
    // A colon alone says nothing; markers without an episode after them name a film.
    expect(splitNetflixTitle('UNTAMED: Terces')).toEqual({
      kind: 'maybe',
      full: 'UNTAMED: Terces',
      show: 'UNTAMED',
      rest: 'Terces',
    });
    expect(splitNetflixTitle('Kill Bill: Vol. 1')).toEqual({
      kind: 'title',
      title: 'Kill Bill: Vol. 1',
    });
    expect(splitNetflixTitle('28 Years Later')).toEqual({ kind: 'title', title: '28 Years Later' });
  });

  it('reads US, European and ISO dates', () => {
    expect(slashOrder(['2/24/26', '12/16/26'])).toBe('MDY');
    expect(slashOrder(['24/02/2026'])).toBe('DMY');
    expect(netflixDate('2/24/26', 'MDY', today)).toBe('2026-02-24');
    expect(netflixDate('24/02/2026', 'DMY', today)).toBe('2026-02-24');
    expect(netflixDate('16.12.26', 'MDY', today)).toBe('2026-12-16');
    expect(netflixDate('2026-12-16', 'MDY', today)).toBe('2026-12-16');
    expect(netflixDate('2/30/26', 'MDY', today)).toBeNull();
    expect(netflixDate('1/5/27', 'MDY', today)).toBeNull();
  });

  it('groups episodes into shows and keeps films apart', () => {
    const parsed = parseNetflix(
      csv([
        'Rick and Morty: Staffel 2: Ein alter Schwarm,12/16/26',
        'Rick and Morty: Staffel 1: Die Monster-Party,12/15/26',
        'UNTAMED: Terces,12/10/26',
        'UNTAMED: Goldrausch,12/9/26',
        'Trap: No Way Out,12/1/26',
        '28 Years Later,11/20/26',
        '28 Years Later: The Bone Temple,11/21/26',
        'The Noel Diary,11/2/26',
        'The Noel Diary,11/2/26',
        'Kaputt,13/45/26',
      ]),
      today,
    );
    const byTitle = new Map(parsed.rows.map((row) => [row.title, row]));
    expect(byTitle.get('Rick and Morty')).toMatchObject({
      type: 'TV',
      status: 'WATCHING',
      seenBy: '2026-12-15',
      skipLogged: true,
    });
    expect(byTitle.get('Rick and Morty')!.episodeTitles).toHaveLength(2);
    // Several titles after the same name without markers: a show with one season.
    expect(byTitle.get('UNTAMED')!.episodeTitles!.map((item) => item.season)).toEqual([null, null]);
    // Seen once: a film first, the show as an alternative.
    expect(byTitle.get('Trap: No Way Out')).toMatchObject({
      type: 'MOVIE',
      status: 'COMPLETED',
      alternative: { title: 'Trap' },
    });
    expect(byTitle.get('28 Years Later')!.type).toBe('MOVIE');
    expect(byTitle.get('28 Years Later: The Bone Temple')!.type).toBe('MOVIE');
    expect(byTitle.get('The Noel Diary')!.watches).toEqual([
      { date: '2026-11-02', key: '2026-11-02:1' },
    ]);
    expect(parsed.rejected).toBe(1);
    expect(parsed.rows.every((row) => row.year === null && row.rating === undefined)).toBe(true);
  });

  it('reads Windows-1252 files and rejects other CSVs', () => {
    const latin = new Uint8Array([
      ...new TextEncoder().encode('Title,Date\n"Man on Fire: F'),
      0xfc,
      ...new TextEncoder().encode('nf","2/1/26"\n'),
    ]);
    expect(parseNetflix(latin, today).rows[0]!.title).toBe('Man on Fire: Fünf');
    expect(() => parseNetflix(new TextEncoder().encode('Name,Year\nDune,2021'), today)).toThrow(
      /Netflix/,
    );
  });
});

describe('Netflix matching', () => {
  const seasons = [
    {
      number: 1,
      episodes: [
        { number: 1, names: ['Pilot'] },
        { number: 2, names: ['Ein alter Schwarm'] },
        { number: 3, names: ['Episode 3', 'The Long Night'] },
      ],
    },
    {
      number: 2,
      episodes: [
        { number: 1, names: ['Die Monster-Party'] },
        { number: 2, names: ['Goldrausch'] },
      ],
    },
  ];
  const line = (title: string | null, season: number | null, number?: number) => ({
    season,
    title,
    date: '2026-12-01',
    line: String(title),
    ...(number !== undefined ? { number } : {}),
  });

  it('finds episodes by title, number and across seasons', () => {
    const result = matchEpisodeTitles(
      [
        line('Ein alter Schwarm', 1),
        line('Die Monster-Party', 1), // Netflix season differs from TMDB
        line('the long night', null),
        line(null, 2, 2),
        line('Gold-Rausch', null),
        line('Unbekannt', 1),
      ],
      seasons,
    );
    expect(result.episodes.map((item) => item.season + 'x' + item.number)).toEqual([
      '1x2',
      '2x1',
      '1x3',
      '2x2',
      '2x2',
    ]);
    expect(result.unmatched.map((item) => item.title)).toEqual(['Unbekannt']);
  });

  it('needs a single best episode and a known number', () => {
    const twins = [
      { number: 1, episodes: [{ number: 1, names: ['Finale'] }] },
      { number: 2, episodes: [{ number: 1, names: ['Finale'] }] },
    ];
    expect(matchEpisodeTitles([line('Finale', null)], twins).unmatched).toHaveLength(1);
    expect(matchEpisodeTitles([line('Finale', 2)], twins).episodes[0]).toMatchObject({
      season: 2,
      number: 1,
    });
    // "Episode 8" without a season only works for a show with one season.
    expect(matchEpisodeTitles([line(null, null, 1)], twins).unmatched).toHaveLength(1);
    expect(matchEpisodeTitles([line(null, null, 1)], twins.slice(0, 1)).episodes).toHaveLength(1);
  });

  it('matches films without a year by name, release and popularity', () => {
    const title = (id: number, name: string, date: string, popularity: number) =>
      ({ id, title: name, release_date: date, popularity }) as ProviderTitle;
    const results = [
      title(1, 'Dune', '1984-12-14', 20),
      title(2, 'Dune', '2021-09-15', 90),
      title(3, 'Dune', '2030-01-01', 500),
      title(4, 'Dune: Part Two', '2024-02-27', 300),
    ];
    const found = datelessMatch({ title: 'Dune', seenBy: '2026-03-01' }, results);
    expect(found.map((item) => item.id)).toEqual([2, 1]);
    expect(clearFavourite(found)?.id).toBe(2);
    expect(clearFavourite([results[0]!, title(5, 'Dune', '2000-01-01', 15)])).toBeNull();
    // Released only after the viewing: not this film.
    expect(
      datelessMatch({ title: 'Dune', seenBy: '1990-01-01' }, results).map((i) => i.id),
    ).toEqual([1]);
  });

  it('leaves out what the diary already has', () => {
    const film = parseNetflix(
      csv(['Fight Club,3/11/26', 'Fight Club,6/1/26', 'Fight Club,9/1/26', 'Fight Club,12/1/26']),
      today,
    ).rows[0]!;
    const dropped = dropLogged(film, {
      entry: true,
      // One day off (time zone or logged the next morning), the same month, one without a date.
      viewings: [
        { day: '2026-03-10', precision: 'DAY' },
        { day: '2026-06-01', precision: 'MONTH' },
      ],
      undated: 1,
      episodes: [],
    });
    expect(dropped).toBe(3);
    expect(film.watches.map((watch) => watch.date)).toEqual(['2026-12-01']);
    const show = {
      ...film,
      type: 'TV' as const,
      watches: [],
      episodes: [
        { season: 1, number: 1, date: '2026-03-12', key: 'a' },
        { season: 1, number: 2, date: '2026-03-13', key: 'b' },
      ],
    };
    expect(dropLogged(show, { entry: true, viewings: [], undated: 0, episodes: ['1x1'] })).toBe(1);
    expect(show.episodes.map((episode) => episode.number)).toEqual([2]);
  });

  it('keeps the local name when English search finds the same title', () => {
    const local = [
      { id: 7, name: 'Das Universum', first_air_date: '2022-11-22' },
    ] as ProviderTitle[];
    const english = [
      { id: 7, name: 'Our Universe', first_air_date: '2022-11-22' },
      { id: 8, name: 'How the Universe Works', first_air_date: '2010-04-25' },
    ] as ProviderTitle[];
    const merged = mergeResults(local, english);
    expect(merged.map((item) => item.name)).toEqual(['Das Universum', 'How the Universe Works']);
    expect(merged[0]!.aliases).toEqual(['Our Universe']);
    expect(datelessMatch({ title: 'Das Universum', seenBy: '2026-08-06' }, merged)).toHaveLength(1);
    expect(datelessMatch({ title: 'Our Universe', seenBy: '2026-08-06' }, merged)).toHaveLength(1);
  });

  it('picks the only plausible title or the only one on Netflix', async () => {
    const netflix = {
      results: { DE: { flatrate: [{ provider_id: 8, provider_name: 'Netflix' }] } },
    };
    const details: Record<string, unknown> = {
      '1': { 'watch/providers': netflix },
      '2': { 'watch/providers': { results: {} } },
      '3': { 'watch/providers': { results: {} }, alternative_titles: { titles: [] } },
    };
    const matcher = {
      cached: (_key: unknown, load: () => Promise<unknown>) => load(),
      provider: { fullDetail: async (_type: string, id: string) => details[id] },
    } as unknown as ImportMatcher;
    const show = (id: number, name: string, date = '2025-01-01') =>
      ({ id, name, first_air_date: date }) as ProviderTitle;
    // Two namesakes, one on Netflix.
    expect(
      await netflixPick(matcher, 'TV', 'Nur für dein Leben', '2026-08-23', [
        show(2, 'Find You'),
        show(1, 'I Will Find You'),
      ]),
    ).toEqual({ id: '1', reason: 'netflix' });
    // Only one title, with a close name.
    expect(
      await netflixPick(matcher, 'MOVIE', 'G.O.A.T. – Bock auf große Sprünge', '2026-08-01', [
        show(3, 'GOAT – Bock auf große Sprünge'),
      ]),
    ).toEqual({ id: '3', reason: 'single' });
    // One title, but neither a close name nor on Netflix; or released after the viewing.
    expect(
      await netflixPick(matcher, 'TV', 'Kaoru und Rin', '2026-02-28', [show(2, 'X')]),
    ).toBeNull();
    expect(
      await netflixPick(matcher, 'TV', 'I Will Find You', '2024-01-01', [
        show(1, 'I Will Find You'),
      ]),
    ).toBeNull();
    // Several on Netflix: nothing decided.
    details['2'] = { 'watch/providers': netflix };
    expect(
      await netflixPick(matcher, 'TV', 'Something', '2026-08-23', [show(1, 'A'), show(2, 'B')]),
    ).toBeNull();
  });
});
