import { describe, expect, it } from 'vitest';
import { rankingQueryInput } from '../../packages/contracts/src/index.js';
import {
  ANALYTICS_CRON,
  buildAnalyticsRefresh,
  buildSiteStatsSeries,
  competitionRanks,
  buildSiteCommunityStats,
  storedSiteCommunityStats,
  computeUserRankingRows,
  nextNightlyRefresh,
} from '../../packages/utils/src/index.js';
import { runningTotals } from '../../apps/web/src/lib/running-totals.js';

describe('Analytical Site-Stats & User Rankings', () => {
  it('computes the next nightly 02:00 UTC refresh timestamp', () => {
    expect(ANALYTICS_CRON).toBe('0 2 * * *');
    const beforeTwo = new Date('2026-11-09T01:15:00.000Z');
    expect(nextNightlyRefresh(beforeTwo).toISOString()).toBe('2026-11-09T02:00:00.000Z');

    const exactTwo = new Date('2026-11-09T02:00:00.000Z');
    expect(nextNightlyRefresh(exactTwo).toISOString()).toBe('2026-11-10T02:00:00.000Z');

    const afterTwo = new Date('2026-11-09T18:45:00.000Z');
    expect(nextNightlyRefresh(afterTwo).toISOString()).toBe('2026-11-10T02:00:00.000Z');
  });

  it('assigns competition ranks with tie handling and ignores zero values', () => {
    const ranks = competitionRanks([
      { id: 'u1', value: 120 },
      { id: 'u2', value: 300 },
      { id: 'u3', value: 120 },
      { id: 'u4', value: 90 },
      { id: 'zero', value: 0 },
    ]);
    expect(Object.fromEntries(ranks)).toEqual({
      u2: 1,
      u1: 2,
      u3: 2,
      u4: 4,
    });
  });

  it('computes multi-category user ranking rows and skips empty signals', () => {
    const rows = computeUserRankingRows([
      {
        userId: 'cinephile',
        watchMinutes: 14400,
        movieMinutes: 12000,
        tvMinutes: 2400,
        moviesCount: 100,
        showsCount: 8,
        episodesCount: 80,
        entriesCount: 130,
        ratingsCount: 95,
        meanScore: 80,
        reviewsCount: 12,
      },
      {
        userId: 'bingewatcher',
        watchMinutes: 18000,
        movieMinutes: 2000,
        tvMinutes: 16000,
        moviesCount: 15,
        showsCount: 42,
        episodesCount: 520,
        entriesCount: 90,
        ratingsCount: 60,
        meanScore: 85,
        reviewsCount: 4,
      },
      {
        userId: 'inactive',
        watchMinutes: 0,
        movieMinutes: 0,
        tvMinutes: 0,
        moviesCount: 0,
        showsCount: 0,
        episodesCount: 0,
        entriesCount: 0,
        ratingsCount: 0,
        meanScore: null,
        reviewsCount: 0,
      },
    ]);

    expect(rows).toHaveLength(2);
    const cinephile = rows.find((row) => row.userId === 'cinephile')!;
    const bingewatcher = rows.find((row) => row.userId === 'bingewatcher')!;

    expect(cinephile.watchTimeRank).toBe(2);
    expect(cinephile.moviesRank).toBe(1);
    expect(cinephile.ratingsRank).toBe(1);
    expect(cinephile.reviewsRank).toBe(1);
    expect(cinephile.meanScore).toBe(80);

    expect(bingewatcher.watchTimeRank).toBe(1);
    expect(bingewatcher.showsRank).toBe(1);
    expect(bingewatcher.episodesRank).toBe(1);
    expect(bingewatcher.meanScore).toBe(85);
  });

  it('builds 30-day and 12-month cumulative time series anchored to platform totals', () => {
    const now = Date.parse('2026-11-09T12:00:00.000Z');
    const series = buildSiteStatsSeries(
      [
        {
          day: '2026-11-08',
          users: 3,
          movieViews: 4,
          episodeViews: 8,
          minutes: 600,
          entries: 10,
          reviews: 2,
          posts: 1,
        },
        {
          day: '2026-11-09',
          users: 2,
          movieViews: 3,
          episodeViews: 5,
          minutes: 420,
          entries: 5,
          reviews: 1,
          posts: 2,
        },
      ],
      50,
      now,
    );

    expect(series.daily).toHaveLength(30);
    expect(series.monthly).toHaveLength(12);
    expect(series.daily.at(-1)).toMatchObject({
      day: '2026-11-09',
      users: 2,
      totalUsers: 50,
      views: 8,
      movieViews: 3,
      episodeViews: 5,
      minutes: 420,
      entries: 5,
      reviews: 1,
      posts: 2,
    });
    expect(series.daily.at(-2)?.totalUsers).toBe(48);
    expect(series.daily.at(-3)?.totalUsers).toBe(45);
    expect(series.monthly.at(-1)).toMatchObject({
      month: '2026-11',
      users: 5,
      totalUsers: 50,
      views: 20,
      minutes: 1020,
      entries: 15,
      reviews: 3,
      posts: 3,
    });
  });

  it('builds the stored snapshot from raw view rows for API and worker alike', () => {
    const now = Date.parse('2026-11-09T12:00:00.000Z');
    const refresh = buildAnalyticsRefresh(
      // Postgres may return bigint counts as strings.
      {
        usersTotal: '12',
        entriesTotal: 7,
        meanScore: '81.5',
        scores: [{ bucket: 80, count: 2 }],
      } as never,
      buildSiteCommunityStats(undefined, [], now),
      [],
      [
        {
          userId: 'u1',
          watchMinutes: '90',
          movieMinutes: 90,
          tvMinutes: 0,
          moviesCount: 1,
          showsCount: 0,
          episodesCount: 0,
          entriesCount: 1,
          ratingsCount: 0,
          meanScore: null,
          reviewsCount: 0,
        } as never,
      ],
      now,
    );
    expect(refresh.snapshot).toMatchObject({
      usersTotal: 12,
      entriesTotal: 7,
      reviewsTotal: 0,
      meanScore: 81.5,
      scores: [{ bucket: 80, count: 2 }],
      statuses: [],
    });
    expect(refresh.snapshot.daily).toHaveLength(30);
    expect(refresh.history).toMatchObject({ usersTotal: 12, entriesTotal: 7 });
    expect(refresh.day.toISOString()).toBe('2026-11-09T00:00:00.000Z');
    expect(refresh.ranked).toEqual([
      expect.objectContaining({
        userId: 'u1',
        watchMinutes: 90,
        watchTimeRank: 1,
        showsRank: null,
      }),
    ]);
    expect(
      buildAnalyticsRefresh(undefined, refresh.snapshot.community, [], [], now).snapshot.meanScore,
    ).toBeNull();
  });

  it('builds what members made together with 30 days and 12 months', () => {
    const now = Date.parse('2026-11-09T12:00:00.000Z');
    const stats = buildSiteCommunityStats(
      { lists: '13', officialLists: 1 } as never,
      [
        { day: '2025-11-30', lists: 9 },
        { day: '2025-12-01', lists: 4 },
        { day: '2026-10-02', lists: 2 },
        { day: '2026-11-08', lists: '1', posts: 5 },
        { day: '2026-11-09', lists: 2 },
      ] as never,
      now,
    );
    expect(stats.totals).toMatchObject({ lists: 13, officialLists: 1, circles: 0 });
    expect(stats.daily).toHaveLength(30);
    expect(stats.daily[0]).toMatchObject({ day: '2026-10-11', lists: 0, reviews: 0 });
    expect(stats.daily.at(-2)).toMatchObject({ day: '2026-11-08', lists: 1, posts: 5 });
    expect(stats.monthly).toHaveLength(12);
    expect(stats.monthly[0]).toMatchObject({ month: '2025-12', lists: 4 });
    expect(stats.monthly.at(-1)).toMatchObject({ month: '2026-11', lists: 3, posts: 5 });
    // Snapshots from before these numbers are filled on the next read, and only once.
    expect(storedSiteCommunityStats({})).toBeNull();
    expect(storedSiteCommunityStats(null)).toBeNull();
    expect(storedSiteCommunityStats(JSON.parse(JSON.stringify(stats)))).toEqual(stats);
  });

  it('validates ranking query parameters with defaults', () => {
    expect(rankingQueryInput.parse({})).toEqual({
      category: 'watchTime',
      page: 1,
    });
    expect(rankingQueryInput.parse({ category: 'episodes', page: '2' })).toEqual({
      category: 'episodes',
      page: 2,
    });
  });

  it('reconstructs running totals backwards from the current total', () => {
    expect(runningTotals([2, 0, 3], 10)).toEqual([7, 7, 10]);
    // Periods counted differently than the overall total never push it below zero.
    expect(runningTotals([5, 5, 5], 8)).toEqual([0, 3, 8]);
    expect(runningTotals([], 4)).toEqual([]);
  });
});
