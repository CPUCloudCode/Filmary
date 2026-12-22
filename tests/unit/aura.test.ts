import { describe, expect, it } from 'vitest';
import {
  AURA_LEVELS,
  auraBreakdown,
  auraLevel,
  auraSourceKeys,
  milestoneCategories,
  milestoneThresholds,
  rankingQueryInput,
} from '../../packages/contracts/src/index.js';
import { computeUserRankingRows } from '../../packages/utils/src/index.js';

const empty = {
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
};

describe('Aura', () => {
  it('weights contributions with caps and resonance without caps', () => {
    const { parts, points } = auraBreakdown({
      reviews: 3,
      ratings: 5000,
      reviewLikes: 40,
      followers: 2,
    });
    expect(parts.map((part) => part.source)).toEqual(auraSourceKeys);
    const ratings = parts.find((part) => part.source === 'ratings')!;
    // Mass rating stops counting at the cap.
    expect(ratings).toMatchObject({ count: 5000, counted: 1000, points: 1000 });
    expect(parts.find((part) => part.source === 'reviewLikes')).toMatchObject({
      count: 40,
      counted: 40,
      points: 200,
    });
    expect(points).toBe(3 * 20 + 1000 + 40 * 5 + 2 * 5);
  });

  it('reads database numbers safely and never goes negative', () => {
    expect(auraBreakdown({ posts: '4', comments: -3, upvotes: null }).points).toBe(40);
    expect(auraBreakdown({}).points).toBe(0);
  });

  it('maps points to levels with the next threshold', () => {
    expect(auraLevel(0)).toEqual({ level: 0, floor: 0, next: 50 });
    expect(auraLevel(49)).toMatchObject({ level: 0 });
    expect(auraLevel(50)).toEqual({ level: 1, floor: 50, next: 150 });
    expect(auraLevel(1_000_000)).toEqual({ level: 7, floor: AURA_LEVELS.at(-1), next: null });
  });

  it('ranks members by Aura, also those with forum activity only', () => {
    const rows = computeUserRankingRows([
      { userId: 'writer', ...empty, reviewsCount: 2, auraPoints: 340 },
      { userId: 'forum', ...empty, auraPoints: 900 },
      { userId: 'quiet', ...empty },
    ]);
    expect(rows.map((row) => [row.userId, row.auraRank, row.auraPoints])).toEqual([
      ['writer', 2, 340],
      ['forum', 1, 900],
    ]);
    expect(rankingQueryInput.parse({ category: 'aura' }).category).toBe('aura');
  });

  it('has book milestones with seven ascending tiers', () => {
    for (const category of ['books', 'pages'] as const) {
      expect(milestoneCategories).toContain(category);
      const tiers = milestoneThresholds[category];
      expect(tiers).toHaveLength(7);
      expect([...tiers].sort((a, b) => a - b)).toEqual(tiers);
    }
  });
});
