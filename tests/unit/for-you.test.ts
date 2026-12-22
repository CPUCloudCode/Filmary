import { describe, expect, it } from 'vitest';
import {
  acclaim,
  buildProfile,
  isColdStart,
  rank,
  themesOf,
  type Candidate,
  type LibrarySignal,
} from '../../apps/api/src/for-you/scoring.js';
import { forYouMuteInput } from '../../packages/contracts/src/index.js';

const signal = (over: Partial<LibrarySignal> & { mediaId: string }): LibrarySignal => ({
  title: over.mediaId,
  status: 'COMPLETED',
  rating: null,
  favorite: false,
  priority: 0,
  genres: [],
  directors: [],
  ...over,
});
const candidate = (over: Partial<Candidate> & { id: string }): Candidate => ({
  genres: [],
  directors: [],
  score: 70,
  votes: 1000,
  providers: [],
  ...over,
});
const names = (id: string) => ({ 'tmdb:MOVIE:878': 'Science Fiction' })[id] ?? id;
const options = {
  mode: 'match' as const,
  mutedSeeds: new Set<string>(),
  limit: 24,
  genreName: names,
};

describe('for you: taste profile', () => {
  it('maps series genres onto the matching movie themes', () => {
    expect(themesOf('tmdb:TV:10765')).toEqual(['878', '14']);
    expect(themesOf('tmdb:MOVIE:18')).toEqual(['18']);
    expect(themesOf('tmdb:TV:18')).toEqual(['18']);
  });

  it('judges "liked" relative to the own rating habit', () => {
    const generous = buildProfile([
      signal({ mediaId: 'a', rating: 90 }),
      signal({ mediaId: 'b', rating: 88 }),
      signal({ mediaId: 'c', rating: 70 }),
    ]);
    // Mean 82.7 → threshold 85: only the two top ratings count.
    expect(generous.liked).toBe(2);
    expect(generous.seeds.get('c')?.liked).toBeFalsy();
    const favourite = buildProfile([signal({ mediaId: 'x', favorite: true })]);
    expect(favourite.liked).toBe(1);
  });

  it('turns low ratings and dropped titles into negative genre signals', () => {
    const profile = buildProfile([
      signal({ mediaId: 'a', rating: 95, genres: ['tmdb:MOVIE:878'] }),
      signal({ mediaId: 'b', rating: 10, genres: ['tmdb:MOVIE:27'] }),
      signal({ mediaId: 'c', status: 'DROPPED', genres: ['tmdb:MOVIE:27'] }),
    ]);
    expect(profile.themes.get('878')).toBeGreaterThan(0);
    expect(profile.themes.get('27')).toBeLessThan(0);
    expect(profile.seeds.has('b')).toBe(false);
  });

  it('uses the watchlist as weak seeds when nothing is liked yet', () => {
    const profile = buildProfile([signal({ mediaId: 'p', status: 'PLANNING', priority: 3 })]);
    expect(profile.liked).toBe(0);
    expect(profile.planned).toBe(1);
    expect(profile.seeds.get('p')?.weight).toBeCloseTo(0.55);
  });
});

describe('for you: ranking and reasons', () => {
  const profile = buildProfile([
    signal({
      mediaId: 'inception',
      title: 'Inception',
      rating: 95,
      genres: ['tmdb:MOVIE:878'],
      directors: [{ id: 525, name: 'Christopher Nolan' }],
    }),
    signal({ mediaId: 'other', rating: 60 }),
  ]);

  it('explains suggestions with the liked title, director and genres', () => {
    const ranked = rank(
      profile,
      [
        candidate({
          id: 'interstellar',
          genres: ['tmdb:MOVIE:878'],
          directors: [{ id: 525, name: 'Christopher Nolan' }],
        }),
        candidate({ id: 'tenet', genres: ['tmdb:MOVIE:28'] }),
      ],
      [
        { sourceId: 'inception', targetId: 'interstellar', rank: 0 },
        { sourceId: 'inception', targetId: 'tenet', rank: 5 },
      ],
      options,
    );
    expect(ranked.map((item) => item.id)).toEqual(['interstellar', 'tenet']);
    const kinds = ranked[0]!.reasons.map((reason) => reason.kind);
    expect(kinds).toEqual(['similar', 'director', 'genres']);
    expect(ranked[0]!.reasons[0]).toEqual({
      kind: 'similar',
      seeds: [{ id: 'inception', title: 'Inception' }],
    });
    expect(ranked[0]!.reasons[2]).toEqual({ kind: 'genres', genres: ['Science Fiction'] });
    expect(ranked[0]!.seeds[0]!.id).toBe('inception');
  });

  it('drops titles without a personal signal and respects muted seeds', () => {
    const unrelated = rank(
      profile,
      [candidate({ id: 'x', genres: ['tmdb:MOVIE:99'] })],
      [],
      options,
    );
    expect(unrelated).toEqual([]);
    const muted = rank(
      profile,
      [candidate({ id: 'interstellar' })],
      [{ sourceId: 'inception', targetId: 'interstellar', rank: 0 }],
      { ...options, mutedSeeds: new Set(['inception']) },
    );
    expect(muted).toEqual([]);
  });

  it('names acclaim and own subscriptions as separate, non-personal reasons', () => {
    const [item] = rank(
      profile,
      [candidate({ id: 'interstellar', score: 84, votes: 30000, providers: ['Netflix'] })],
      [{ sourceId: 'inception', targetId: 'interstellar', rank: 0 }],
      options,
    );
    expect(item!.reasons.map((reason) => reason.kind)).toEqual([
      'similar',
      'acclaim',
      'subscription',
    ]);
    expect(item!.reasons[2]).toEqual({ kind: 'subscription', providers: ['Netflix'] });
  });

  it('lets one liked title lead at most two suggestions', () => {
    const many = ['a', 'b', 'c', 'd'].map((id) => candidate({ id }));
    const ranked = rank(
      profile,
      many,
      many.map((item, index) => ({ sourceId: 'inception', targetId: item.id, rank: index })),
      options,
    );
    expect(ranked).toHaveLength(2);
  });

  it('explore mode only suggests well-received titles outside the usual genres', () => {
    const ranked = rank(
      profile,
      [
        candidate({ id: 'scifi', genres: ['tmdb:MOVIE:878'], score: 85, votes: 5000 }),
        candidate({ id: 'western', genres: ['tmdb:MOVIE:37'], score: 85, votes: 5000 }),
      ],
      [],
      { ...options, mode: 'explore' },
    );
    expect(ranked.map((item) => item.id)).toEqual(['western']);
    expect(ranked[0]!.reasons[0]).toEqual({ kind: 'outside', genres: ['tmdb:MOVIE:37'] });
  });

  it('scores acclaim from score and number of votes', () => {
    expect(acclaim(null, 100)).toBe(0);
    expect(acclaim(90, 5)).toBeLessThan(acclaim(90, 50000));
    expect(acclaim(55, 50000)).toBe(0);
  });

  it('validates mute keys', () => {
    expect(forYouMuteInput.safeParse({ kind: 'GENRE', key: 'tmdb:TV:10765' }).success).toBe(true);
    expect(forYouMuteInput.safeParse({ kind: 'GENRE', key: 'drop table' }).success).toBe(false);
  });
});

describe('for you: genres chosen in the first steps', () => {
  const chosen = ['tmdb:MOVIE:878'];
  it('carries a new account without any library', () => {
    const empty = buildProfile([]);
    const profile = buildProfile([], chosen);
    expect(isColdStart(empty)).toBe(true);
    expect(isColdStart(profile)).toBe(false);
    expect(profile).toMatchObject({ liked: 0, genres: 1 });
    const ranked = rank(
      profile,
      [
        candidate({ id: 'romance', genres: ['tmdb:MOVIE:10749'], score: 90, votes: 20000 }),
        candidate({ id: 'space', genres: ['tmdb:TV:10765'] }),
        candidate({ id: 'scifi', genres: ['tmdb:MOVIE:878'] }),
      ],
      [],
      options,
    );
    expect(ranked.map((item) => item.id)).toEqual(['scifi', 'space']);
    expect(ranked[0]!.reasons[0]).toEqual({ kind: 'genres', genres: ['Science Fiction'] });
  });
  it('fades once the library says more', () => {
    const profile = buildProfile(
      Array.from({ length: 8 }, (_, index) =>
        signal({ mediaId: 'drama' + index, favorite: true, genres: ['tmdb:MOVIE:18'] }),
      ),
      chosen,
    );
    expect(profile.themes.get('18')).toBe(1);
    expect(profile.themes.get('878')).toBeLessThan(0.1);
  });
});
