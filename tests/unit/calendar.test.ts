import { describe, expect, it } from 'vitest';
import {
  seasonKeyFor,
  seasonRange,
  shiftSeason,
  calendarSeasonInput,
} from '../../packages/contracts/src/index.js';
import { classifySeasonEntry, releaseDay } from '../../apps/worker/src/calendar.js';
import { matchAirTimes } from '../../apps/worker/src/tvmaze.js';
import type { ProviderFullTitle } from '../../packages/metadata/src/index.js';

const title = (value: Partial<ProviderFullTitle>) => value as ProviderFullTitle;

describe('calendar seasons', () => {
  it('maps days to AniChart-like seasons', () => {
    expect(seasonKeyFor('2026-01-01')).toBe('2026-WINTER');
    expect(seasonKeyFor('2026-06-30')).toBe('2026-SPRING');
    expect(seasonKeyFor('2026-07-01')).toBe('2026-SUMMER');
    expect(seasonKeyFor('2026-11-12')).toBe('2026-FALL');
  });
  it('knows the season range, including leap years', () => {
    expect(seasonRange('2026-FALL')).toEqual({ from: '2026-10-01', to: '2026-12-31' });
    expect(seasonRange('2028-WINTER')).toEqual({ from: '2028-01-01', to: '2028-03-31' });
    expect(seasonRange('2026-SPRING')).toEqual({ from: '2026-04-01', to: '2026-06-30' });
  });
  it('moves across year boundaries', () => {
    expect(shiftSeason('2026-FALL', 1)).toBe('2027-WINTER');
    expect(shiftSeason('2026-WINTER', -1)).toBe('2025-FALL');
    expect(shiftSeason('2026-SUMMER', 0)).toBe('2026-SUMMER');
  });
  it('validates chart queries', () => {
    expect(calendarSeasonInput.safeParse({ season: '2026-FALL' }).success).toBe(true);
    for (const season of ['2026-AUTUMN', '26-FALL', '2026-fall'])
      expect(calendarSeasonInput.safeParse({ season }).success).toBe(false);
  });
});

describe('season chart classification', () => {
  const { from, to } = seasonRange('2026-FALL');
  it('marks series premieres as new', () => {
    const entry = classifySeasonEntry(
      title({ first_air_date: '2026-10-03', seasons: [] }),
      from,
      to,
    );
    expect(entry).toMatchObject({ kind: 'NEW', startDate: '2026-10-03', seasonNumber: 1 });
  });
  it('marks a later season starting in the season as returning', () => {
    const entry = classifySeasonEntry(
      title({
        first_air_date: '2021-04-01',
        seasons: [
          { season_number: 0, air_date: '2026-10-01', name: '', overview: '', poster_path: null },
          { season_number: 3, air_date: '2026-11-07', name: '', overview: '', poster_path: null },
        ] as ProviderFullTitle['seasons'],
        next_episode_to_air: {
          season_number: 3,
          episode_number: 2,
          air_date: '2026-11-14',
          name: '',
        },
      }),
      from,
      to,
    );
    expect(entry).toMatchObject({
      kind: 'RETURNING',
      startDate: '2026-11-07',
      seasonNumber: 3,
      nextEpisode: { season: 3, number: 2, date: '2026-11-14' },
    });
  });
  it('treats running seasons as continuing', () => {
    const entry = classifySeasonEntry(
      title({
        first_air_date: '2020-01-01',
        seasons: [],
        last_episode_to_air: {
          season_number: 5,
          episode_number: 9,
          air_date: '2026-10-20',
          name: '',
        },
      }),
      from,
      to,
    );
    expect(entry).toMatchObject({ kind: 'CONTINUING', startDate: null, seasonNumber: 5 });
  });
});

describe('movie release days', () => {
  const movie = title({
    release_dates: {
      results: [
        {
          iso_3166_1: 'DE',
          release_dates: [
            { certification: '12', type: 1, release_date: '2026-10-01T00:00:00.000Z' },
            { certification: '12', type: 3, release_date: '2026-11-20T00:00:00.000Z' },
            { certification: '', type: 4, release_date: '2027-01-15T00:00:00.000Z' },
          ],
        },
        {
          iso_3166_1: 'US',
          release_dates: [
            { certification: 'PG', type: 3, release_date: '2026-11-07T00:00:00.000Z' },
          ],
        },
      ],
    },
  });
  it('uses the country’s own theatrical and digital dates', () => {
    expect(releaseDay(movie, 'DE', 'CINEMA', '2026-10-15', '2027-03-01')).toBe('2026-11-20');
    expect(releaseDay(movie, 'DE', 'DIGITAL', '2026-10-15', '2027-03-01')).toBe('2027-01-15');
    expect(releaseDay(movie, 'US', 'CINEMA', '2026-10-15', '2027-03-01')).toBe('2026-11-07');
    expect(releaseDay(movie, 'FR', 'CINEMA', '2026-10-15', '2027-03-01')).toBeNull();
    expect(releaseDay(movie, 'DE', 'DIGITAL', '2026-10-15', '2026-12-31')).toBeNull();
  });
});

describe('TVmaze air times', () => {
  const tvmaze = [
    {
      season: 2,
      number: 5,
      airdate: '2026-11-12',
      airtime: '21:00',
      airstamp: '2026-11-13T02:00:00+00:00',
    },
    {
      season: 2,
      number: 6,
      airdate: '2026-11-19',
      airtime: '',
      airstamp: '2026-11-19T12:00:00+00:00',
    },
    {
      season: 1,
      number: 30,
      airdate: '2026-11-12',
      airtime: '23:30',
      airstamp: '2026-11-12T14:30:00+00:00',
    },
  ];
  it('takes known times when the dates agree', () => {
    const times = matchAirTimes(
      [
        { id: 'a', season: 2, number: 5, airDate: '2026-11-12' },
        { id: 'b', season: 2, number: 6, airDate: '2026-11-19' },
        { id: 'c', season: 1, number: 30, airDate: '2025-04-01' },
        { id: 'd', season: 3, number: 1, airDate: null },
      ],
      tvmaze,
    );
    expect(times.get('a')?.toISOString()).toBe('2026-11-13T02:00:00.000Z');
    // No air time known, and diverging numbering (dates far apart) are both skipped.
    expect(times.has('b')).toBe(false);
    expect(times.has('c')).toBe(false);
    expect(times.has('d')).toBe(false);
  });
});
