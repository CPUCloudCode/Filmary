import { describe, expect, it } from 'vitest';
import {
  countCrossings,
  firstTimes,
  streakCrossings,
  sumCrossings,
} from '../../apps/api/src/milestones/compute.js';
import { imageUrl, safeUrl, size, youtubeId } from '../../apps/web/src/lib/bio.js';
import {
  featuredMilestonesInput,
  MILESTONE_TIERS,
  milestoneCategories,
  milestoneThresholds,
  plannedMilestones,
  profileInput,
} from '../../packages/contracts/src/index.js';

const at = (day: number, hour = 12) => new Date(Date.UTC(2026, 0, day, hour));

describe('milestone definitions', () => {
  it('gives every category seven strictly rising tiers', () => {
    for (const category of milestoneCategories) {
      const steps = milestoneThresholds[category];
      expect(steps, category).toHaveLength(MILESTONE_TIERS);
      steps.forEach((step, index) => index && expect(step).toBeGreaterThan(steps[index - 1]!));
    }
  });
  it('enables reviews now that published reviews are measured', () => {
    expect(plannedMilestones).toEqual([]);
  });
});

describe('milestone arithmetic', () => {
  it('dates a count threshold by the n-th item', () => {
    const times = [at(1), at(2), at(3)];
    expect(countCrossings(times, [1, 3, 10])).toEqual([at(1), at(3), null]);
  });
  it('counts only the first viewing of a title or episode (rewatches do not inflate)', () => {
    const events = [
      { id: 'a', at: at(1) },
      { id: 'a', at: at(2) },
      { id: 'b', at: at(3) },
      { id: null, at: at(4) },
    ];
    expect(
      firstTimes(
        events,
        (event) => event.id,
        (event) => event.at,
      ),
    ).toEqual([at(1), at(3)]);
  });
  it('dates a running total when it first reaches each threshold', () => {
    const items = [
      { at: at(1), amount: 900 },
      { at: at(2), amount: 600 },
      { at: at(3), amount: -50 },
      { at: at(4), amount: 1500 },
    ];
    expect(sumCrossings(items, [1440, 2880, 10_000])).toEqual([at(2), at(4), null]);
  });
  it('finds the longest run of consecutive days and when it reached each length', () => {
    const days = [
      '2026-01-01',
      '2026-01-02',
      '2026-01-02',
      '2026-01-03',
      '2026-01-05',
      '2026-01-06',
    ];
    const result = streakCrossings(
      days.map((day, index) => ({ day, at: at(index + 1) })),
      [2, 3, 4],
    );
    expect(result.longest).toBe(3);
    expect(result.crossings).toEqual([at(2), at(4), null]);
  });
  it('restarts a streak after a gap and handles month boundaries', () => {
    const result = streakCrossings(
      ['2026-01-31', '2026-02-01', '2026-02-03'].map((day, index) => ({ day, at: at(index + 1) })),
      [2],
    );
    expect(result.longest).toBe(2);
  });
});

describe('bio safety rules', () => {
  it('allows only http(s) links without embedded credentials', () => {
    expect(safeUrl('https://example.org/a?b=1')).toBe('https://example.org/a?b=1');
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(safeUrl('https://user:secret@example.org')).toBeNull();
    expect(safeUrl('not a url')).toBeNull();
  });
  it('loads images and videos over https only', () => {
    expect(imageUrl('https://i.example.org/x.gif')).toBe('https://i.example.org/x.gif');
    expect(imageUrl('http://i.example.org/x.gif')).toBeNull();
    expect(imageUrl('data:image/png;base64,AAAA')).toBeNull();
  });
  it('clamps image widths and ignores anything that is not a size', () => {
    expect(size('220')).toBe('220px');
    expect(size('50%')).toBe('50%');
    expect(size('9999')).toBe('1200px');
    expect(size('500%')).toBe('100%');
    expect(size('0')).toBeUndefined();
    expect(size('100;position:fixed')).toBeUndefined();
    expect(size('calc(100vw)')).toBeUndefined();
  });
  it('extracts YouTube ids from common links and rejects other hosts', () => {
    expect(youtubeId('https://www.youtube.com/watch?v=7ez0AjMYvek')).toBe('7ez0AjMYvek');
    expect(youtubeId('https://youtu.be/JzqWO5vTqvA')).toBe('JzqWO5vTqvA');
    expect(youtubeId('https://youtube.com/shorts/JzqWO5vTqvA?x=1')).toBe('JzqWO5vTqvA');
    expect(youtubeId('JzqWO5vTqvA')).toBe('JzqWO5vTqvA');
    expect(youtubeId('https://evil.example/watch?v=JzqWO5vTqvA')).toBeNull();
    expect(youtubeId('https://www.youtube.com/watch?v=short')).toBeNull();
  });
  it('accepts longer bios up to the new limit', () => {
    const valid = { username: 'cine_friend', displayName: 'A', bio: '', visibility: 'PUBLIC' };
    expect(profileInput.safeParse({ ...valid, bio: 'x'.repeat(5000) }).success).toBe(true);
    expect(profileInput.safeParse({ ...valid, bio: 'x'.repeat(5001) }).success).toBe(false);
  });
});

describe('pinned profile categories', () => {
  const valid = (categories: unknown[]) =>
    featuredMilestonesInput.safeParse({ categories }).success;
  it('accepts no choice (automatic) up to three distinct categories', () => {
    expect(valid([])).toBe(true);
    expect(valid(['episodes', 'days', 'movies'])).toBe(true);
  });
  it('rejects more than three, duplicates, unknown categories and single tiers', () => {
    expect(valid(['movies', 'shows', 'days', 'streak'])).toBe(false);
    expect(valid(['movies', 'movies'])).toBe(false);
    expect(valid(['secret'])).toBe(false);
    expect(valid([{ category: 'movies', tier: 1 }])).toBe(false);
    expect(featuredMilestonesInput.safeParse({ badges: [] }).success).toBe(false);
  });
});
