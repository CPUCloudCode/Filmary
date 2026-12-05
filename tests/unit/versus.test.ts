import { describe, expect, it } from 'vitest';
import type { LibraryStats } from '../../packages/contracts/src/index.js';
import {
  roundWinner,
  versusLibrary,
  versusPeople,
  versusRounds,
  type VersusEntry,
} from '../../apps/api/src/users/versus.js';

const entry = (
  mediaId: string,
  status: string | null,
  rating: number | null = null,
  favorite = false,
): VersusEntry => ({ mediaId, status, rating, favorite });

const stats = (over: Partial<LibraryStats>) =>
  ({
    watchMinutes: 0,
    uniqueEpisodes: 0,
    rated: 0,
    favorites: 0,
    meanScore: null,
    byType: {
      MOVIE: { completed: 0 },
      TV: { completed: 0 },
    },
    ...over,
  }) as unknown as LibraryStats;

describe('profile duel', () => {
  it('finds shared lists, plans, mutual tips and favourites', () => {
    const mine = [
      entry('a', 'PLANNING'),
      entry('b', 'COMPLETED', 90),
      entry('c', 'PLANNING'),
      entry('d', 'COMPLETED', 60, true),
      entry('f', null, null, true),
    ];
    const theirs = [
      entry('a', 'PLANNING'),
      entry('b', 'PLANNING'),
      entry('c', 'COMPLETED', 80),
      entry('d', 'REWATCHING', 95, true),
      entry('e', 'COMPLETED', 99),
      entry('f', null, null, true),
    ];
    const result = versusLibrary(mine, theirs, true);
    // Favourite-only rows count for favourites, not for lists.
    expect(result).toMatchObject({ mine: 4, theirs: 5, shared: 4 });
    expect(result.bothPlanned).toEqual(['a']);
    expect(result.tipsForMe).toEqual([{ mediaId: 'c', score: 80 }]);
    expect(result.tipsForThem).toEqual([{ mediaId: 'b', score: 90 }]);
    expect(result.bothFavorites).toEqual(['d', 'f']);
    // Without the favourites release, shared favourites stay hidden.
    expect(versusLibrary(mine, theirs, false).bothFavorites).toEqual([]);
  });

  it('only counts loved, watched titles as tips', () => {
    const mine = [entry('x', 'PLANNING'), entry('y', 'PLANNING')];
    const theirs = [entry('x', 'COMPLETED', 74), entry('y', 'WATCHING', 100)];
    const result = versusLibrary(mine, theirs, true);
    expect(result.tipsForMe).toEqual([]);
  });

  it('builds rounds and picks winners, the stricter judge winning "critic"', () => {
    const mine = stats({
      watchMinutes: 600,
      meanScore: 70,
      favorites: 3,
      byType: { MOVIE: { completed: 5 }, TV: { completed: 1 } } as LibraryStats['byType'],
    });
    const theirs = stats({
      watchMinutes: 900,
      meanScore: 80,
      favorites: 9,
      byType: { MOVIE: { completed: 5 }, TV: { completed: 0 } } as LibraryStats['byType'],
    });
    const rounds = versusRounds(mine, theirs, true);
    const byKey = Object.fromEntries(rounds.map((round) => [round.key, round]));
    expect(roundWinner(byKey.watchTime!)).toBe('theirs');
    expect(roundWinner(byKey.movies!)).toBe('tie');
    expect(roundWinner(byKey.shows!)).toBe('mine');
    expect(roundWinner(byKey.critic!)).toBe('mine');
    expect(byKey.favorites!.theirs).toBe(9);
    // Without releases the other side has no values and nobody wins.
    expect(versusRounds(mine, theirs, false).find((r) => r.key === 'favorites')!.theirs).toBe(null);
    expect(versusRounds(mine, null, true).every((round) => roundWinner(round) === null)).toBe(true);
  });

  it('compares favourite people, companies and networks', () => {
    const mine = [
      { kind: 'PERSON', externalId: '1' },
      { kind: 'PERSON', externalId: '2' },
      { kind: 'COMPANY', externalId: '1' },
    ];
    const theirs = [
      { kind: 'PERSON', externalId: '1' },
      { kind: 'NETWORK', externalId: '1' },
      { kind: 'PERSON', externalId: '3' },
    ];
    expect(versusPeople(mine, theirs)).toEqual({
      shared: [{ kind: 'PERSON', externalId: '1' }],
      mineOnly: 2,
      theirsOnly: 2,
      discover: [
        { kind: 'NETWORK', externalId: '1' },
        { kind: 'PERSON', externalId: '3' },
      ],
    });
  });
});
