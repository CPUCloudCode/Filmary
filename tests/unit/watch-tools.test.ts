import { describe, expect, it } from 'vitest';
import {
  capsuleInput,
  savedViewInput,
  tonightInput,
} from '../../packages/contracts/src/watch-tools.js';
import { laterEpisode, redactRatings } from '../../apps/api/src/watch-tools/rules.js';
import {
  doubleFeature,
  movieDirectors,
  type ProgramFilm,
} from '../../apps/api/src/watch-tools/program.js';

describe('private watch tools', () => {
  it('prefers a shared director and includes the break in the time budget', () => {
    const directors = movieDirectors({ directors: [{ id: 8, name: 'Director' }] });
    const films = [
      { id: 'one', genres: ['drama'], directors },
      { id: 'two', genres: ['comedy'], directors: [] },
      { id: 'three', genres: ['drama'], directors },
    ].map(({ id, genres, directors }): ProgramFilm => ({
      pick: {
        media: {
          id,
          type: 'MOVIE',
          title: id,
          overview: '',
          posterPath: null,
          backdropPath: null,
          releaseDate: null,
          communityRating: null,
          voteCount: null,
          runtimeMinutes: 90,
          episodeCount: null,
          seasonCount: null,
          productionStatus: null,
          genres,
        },
        minutes: 90,
        episode: null,
        reason: 'planned',
      },
      genres,
      directors,
    }));
    expect(doubleFeature(films, 194)).toBeUndefined();
    const fit = doubleFeature(films, 195);
    expect(fit?.items.map((item) => item.media.id)).toEqual(['one', 'three']);
    expect(fit?.program).toEqual({
      minutes: 195,
      breakMinutes: 15,
      connection: 'director',
      director: 'Director',
    });
    expect(doubleFeature(films.slice(0, 2), 195)?.program.connection).toBe('genres');
  });
  it('accepts only supported versioned filter rules and bounded budgets', () => {
    expect(
      savedViewInput.parse({
        name: 'Short films',
        version: 1,
        filters: { type: 'MOVIE', maxRuntime: '90' },
      }).filters.maxRuntime,
    ).toBe(90);
    expect(savedViewInput.safeParse({ name: 'x', version: 2, filters: {} }).success).toBe(false);
    expect(
      savedViewInput.safeParse({ name: 'x', version: 1, filters: { ownerId: 'other' } }).success,
    ).toBe(false);
    expect(tonightInput.safeParse({ minutes: 0 }).success).toBe(false);
    expect(tonightInput.safeParse({ exclude: 'not-an-id' }).success).toBe(false);
    expect(
      capsuleInput.safeParse({ sourceEpisodeId: 'bad', targetEpisodeId: 'bad', body: ' ' }).success,
    ).toBe(false);
  });
  it('requires a genuinely later episode across season boundaries', () => {
    expect(laterEpisode({ season: 1, number: 10 }, { season: 2, number: 1 })).toBe(true);
    expect(laterEpisode({ season: 2, number: 1 }, { season: 1, number: 10 })).toBe(false);
    expect(laterEpisode({ season: 2, number: 1 }, { season: 2, number: 1 })).toBe(false);
  });
  it('redacts nested catalogue and ranking values while preserving personal ratings and cache objects', () => {
    const card = { id: 'film', type: 'MOVIE', communityRating: 82, voteCount: 900 };
    const result = redactRatings(
      { items: [{ media: card, meanScore: 90, weightedScore: 88, rating: 75 }] },
      new Set(),
      new Set(),
    ) as { items: { media: typeof card; meanScore: null; weightedScore: null; rating: number }[] };
    expect(result.items[0]).toMatchObject({
      meanScore: null,
      weightedScore: null,
      rating: 75,
      media: { communityRating: null, voteCount: null },
    });
    expect(card.communityRating).toBe(82);
    expect(redactRatings(card, new Set(['film']), new Set())).toEqual(card);
    const credit = { tmdbId: 550, type: 'MOVIE', communityRating: 82 };
    expect(redactRatings(credit, new Set(['MOVIE:550']), new Set())).toEqual(credit);
  });
  it('unlocks episodes independently and never reveals recommendations merely because the parent is rated', () => {
    const result = redactRatings(
      {
        id: 'show',
        type: 'TV',
        communityRating: 80,
        recommendations: [{ id: 'other', type: 'TV', communityRating: 99 }],
        seasons: [
          {
            episodes: [
              { id: 'one', number: 1, communityRating: 90 },
              { id: 'two', number: 2, communityRating: 95 },
            ],
          },
        ],
      },
      new Set(['show']),
      new Set(['one']),
    ) as {
      recommendations: { communityRating: null }[];
      seasons: { episodes: { communityRating: number | null }[] }[];
    };
    expect(result.recommendations[0]?.communityRating).toBeNull();
    expect(result.seasons[0]?.episodes.map((episode) => episode.communityRating)).toEqual([
      90,
      null,
    ]);
  });
  it('removes distributions from a scoped community response and preserves native response values', () => {
    const data = {
      meanScore: 80,
      scores: [{ bucket: 80, count: 10 }],
      statuses: [{ status: 'PLANNING', count: 2 }],
    };
    expect(redactRatings(data, new Set(), new Set(), 'film')).toEqual({
      meanScore: null,
      scores: [],
      statuses: data.statuses,
    });
    const at = new Date();
    expect(redactRatings(at, new Set(), new Set())).toBe(at);
    expect(
      redactRatings({ meanScore: 75, scores: [{ bucket: 80, count: 1 }] }, new Set(), new Set()),
    ).toEqual({ meanScore: 75, scores: [{ bucket: 80, count: 1 }] });
  });
});
