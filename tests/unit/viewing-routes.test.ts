import { describe, expect, it } from 'vitest';
import {
  VIEWING_ROUTE_LIMITS,
  auraBreakdown,
  viewingRouteCreateInput,
  viewingRouteInput,
  viewingRouteStepId,
  viewingRouteVoteInput,
} from '../../packages/contracts/src/index.js';
import { routeTally } from '../../apps/api/src/viewing-routes/rules.js';

const film = (n: number) => ({
  kind: 'movie' as const,
  mediaId: '00000000-0000-4000-8000-' + String(n).padStart(12, '0'),
});
const route = (steps: unknown[], more: object = {}) => ({ title: 'Mittelerde', steps, ...more });

describe('viewing route input', () => {
  it('fills defaults and accepts films, seasons and episodes', () => {
    const value = viewingRouteCreateInput.parse(
      route([
        film(1),
        { ...film(2), kind: 'season', season: 0 },
        { ...film(2), kind: 'episode', season: 0, episode: 3, optional: true, note: ' davor ' },
      ]),
    );
    expect(value).toMatchObject({ description: '', sourceUrl: null, replacesId: null });
    expect(value.steps[2]).toMatchObject({ optional: true, note: 'davor' });
    expect(new Set(value.steps.map(viewingRouteStepId)).size).toBe(3);
  });

  it('needs two main steps, each once, within the limit', () => {
    const ok = (steps: unknown[]) => viewingRouteInput.safeParse(route(steps)).success;
    expect(ok([film(1), film(2)])).toBe(true);
    expect(ok([film(1)])).toBe(false);
    expect(ok([film(1), { ...film(2), optional: true }])).toBe(false);
    expect(ok([film(1), film(2), { ...film(1), note: 'noch mal' }])).toBe(false);
    const many = Array.from({ length: VIEWING_ROUTE_LIMITS.maxSteps + 1 }, (_, n) => film(n));
    expect(ok(many)).toBe(false);
    expect(ok(many.slice(1))).toBe(true);
    // A film has no season, a season needs one.
    expect(ok([film(1), { ...film(2), season: 1 }])).toBe(false);
    expect(ok([film(1), { ...film(2), kind: 'season' }])).toBe(false);
  });

  it('only links https sources without credentials', () => {
    const ok = (sourceUrl: string) =>
      viewingRouteInput.safeParse(route([film(1), film(2)], { sourceUrl })).success;
    expect(ok('https://www.starwars.com/news/order')).toBe(true);
    for (const url of ['http://example.org', 'javascript:alert(1)', 'https://a:b@example.org', 'x'])
      expect(ok(url)).toBe(false);
  });

  it('asks for a reason unless the vote approves', () => {
    const ok = (verdict: string, comment = '') =>
      viewingRouteVoteInput.safeParse({ verdict, comment, revision: 1 }).success;
    expect(ok('APPROVE')).toBe(true);
    expect(ok('REJECT')).toBe(false);
    expect(ok('REQUEST_CHANGES', '    ')).toBe(false);
    expect(ok('REQUEST_CHANGES', 'Reihenfolge prüfen')).toBe(true);
  });
});

describe('routeTally', () => {
  const vote = (reviewerId: string, verdict = 'APPROVE', admin = false, revision = 2) => ({
    reviewerId,
    verdict,
    admin,
    revision,
  });
  const proposal = { authorId: 'author', revision: 2 };

  it('takes one admin or two moderators', () => {
    expect(routeTally(proposal, [vote('a')])).toMatchObject({ approved: false, rejected: false });
    expect(routeTally(proposal, [vote('a'), vote('b')]).approved).toBe(true);
    expect(routeTally(proposal, [vote('a', 'APPROVE', true)]).approved).toBe(true);
    expect(routeTally(proposal, [vote('a', 'REJECT'), vote('b', 'REJECT')]).rejected).toBe(true);
    expect(routeTally(proposal, [vote('a'), vote('b', 'REJECT')])).toEqual({
      approvals: { admins: 0, moderators: 1 },
      approved: false,
      rejected: false,
    });
  });

  it('ignores earlier revisions and own votes, except an admin’s', () => {
    expect(routeTally(proposal, [vote('a', 'APPROVE', true, 1), vote('b')]).approved).toBe(false);
    expect(routeTally(proposal, [vote('author'), vote('b')]).approved).toBe(false);
    expect(routeTally(proposal, [vote('author', 'APPROVE', true)]).approved).toBe(true);
  });
});

it('counts approved routes for Aura up to a cap', () => {
  expect(auraBreakdown({ routes: 2 }).points).toBe(50);
  expect(auraBreakdown({ routes: 1000 }).points).toBe(2500);
});
