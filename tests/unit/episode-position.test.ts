import { describe, expect, it } from 'vitest';
import { countFromPosition, positionFromCount } from '../../apps/web/src/lib/episodes.js';

const seasons = [
  { season: 1, episodes: 22 },
  { season: 2, episodes: 22 },
  { season: 3, episodes: 16 },
  { season: 4, episodes: 22 },
  { season: 5, episodes: 22 },
  { season: 6, episodes: 22 },
];

describe('episode position', () => {
  it('converts season and episode into a running count', () => {
    expect(countFromPosition(seasons, { season: 6, episode: 8 })).toBe(112);
    expect(countFromPosition(seasons, { season: 1, episode: 0 })).toBe(0);
    expect(countFromPosition(seasons, { season: 3, episode: 0 })).toBe(44);
  });
  it('clamps an episode beyond the season length', () => {
    expect(countFromPosition(seasons, { season: 3, episode: 40 })).toBe(60);
  });
  it('converts a count back into the last watched episode', () => {
    expect(positionFromCount(seasons, 112)).toEqual({ season: 6, episode: 8 });
    expect(positionFromCount(seasons, 0)).toEqual({ season: 1, episode: 0 });
    expect(positionFromCount(seasons, 1)).toEqual({ season: 1, episode: 1 });
  });
  it('keeps a season finale on its own season', () => {
    expect(positionFromCount(seasons, 22)).toEqual({ season: 1, episode: 22 });
    expect(positionFromCount(seasons, 23)).toEqual({ season: 2, episode: 1 });
  });
  it('keeps a just-picked season at a boundary', () => {
    expect(positionFromCount(seasons, 22, 2)).toEqual({ season: 2, episode: 0 });
    expect(positionFromCount(seasons, 25, 2)).toEqual({ season: 2, episode: 3 });
    // A count outside the picked season falls back to the plain conversion.
    expect(positionFromCount(seasons, 50, 2)).toEqual({ season: 3, episode: 6 });
  });
  it('round-trips every count', () => {
    const total = seasons.reduce((sum, season) => sum + season.episodes, 0);
    for (let count = 0; count <= total; count++)
      expect(countFromPosition(seasons, positionFromCount(seasons, count))).toBe(count);
  });
  it('handles series without season data', () => {
    expect(positionFromCount([], 5)).toEqual({ season: 1, episode: 0 });
  });
});
