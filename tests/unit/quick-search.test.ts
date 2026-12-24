import { describe, expect, it } from 'vitest';
import { quickSearchQuery, quickSearchUsesTmdb } from '../../packages/contracts/src/index.js';
import { matchRank, ranked } from '../../apps/api/src/search/rank.js';

describe('quick search', () => {
  it('ranks exact names before prefixes, word starts and partial matches', () => {
    expect(matchRank('spielberg', 'Spielberg')).toBe(0);
    expect(matchRank('spiel', 'Spielberg')).toBe(1);
    expect(matchRank('spielberg', 'Steven Spielberg')).toBe(2);
    expect(matchRank('berg', 'Spielberg')).toBe(3);
    expect(matchRank('xyz', 'Spielberg')).toBe(4);
    // The best of several names counts (handle or display name).
    expect(matchRank('ava', 'lenni', 'Avatee')).toBe(1);
  });

  it('keeps the incoming order among equal ranks', () => {
    const names = ['Kirito Kamui', 'Akira', 'Kirito', 'Haya Kiritou'];
    expect(ranked(names, (name) => matchRank('kirito', name))).toEqual([
      'Kirito',
      'Kirito Kamui',
      'Haya Kiritou',
      'Akira',
    ]);
  });

  it('only asks TMDB for films, series and people', () => {
    expect(quickSearchUsesTmdb('all')).toBe(true);
    expect(quickSearchUsesTmdb('people')).toBe(true);
    expect(quickSearchUsesTmdb('members')).toBe(false);
    expect(quickSearchUsesTmdb('books')).toBe(false);
    expect(quickSearchUsesTmdb('communities')).toBe(false);
  });

  it('validates the query', () => {
    expect(quickSearchQuery.parse({ q: ' dune ' })).toEqual({ q: 'dune', scope: 'all' });
    expect(quickSearchQuery.safeParse({ q: 'd' }).success).toBe(false);
    expect(quickSearchQuery.safeParse({ q: 'dune', scope: 'reviews' }).success).toBe(false);
  });
});
