import { describe, expect, it } from 'vitest';
import {
  VIEWING_ROUTE_LIMITS,
  auraBreakdown,
  viewingRouteCreateInput,
  viewingRouteGoalId,
  viewingRouteNoteFor,
  viewingRouteStepId,
  viewingRouteStepInGoal,
  viewingRouteVoteInput,
  viewingRoutes,
} from '../../packages/contracts/src/index.js';
import { routeTally } from '../../apps/api/src/viewing-routes/rules.js';

const film = (n: number) => ({
  kind: 'movie' as const,
  mediaId: '00000000-0000-4000-8000-' + String(n).padStart(12, '0'),
});
const route = (steps: unknown[], more: object = {}) => ({
  language: 'de',
  texts: { de: { title: 'Mittelerde' }, en: { title: 'Middle-earth' } },
  goal: { mediaId: film(999).mediaId },
  steps,
  ...more,
});

describe('viewing route input', () => {
  it('fills defaults and accepts films, seasons and episodes', () => {
    const value = viewingRouteCreateInput.parse(
      route([
        film(1),
        { ...film(2), kind: 'season', season: 0 },
        {
          ...film(2),
          kind: 'episode',
          season: 0,
          episode: 3,
          optional: true,
          notes: { de: ' davor ', en: 'before', fr: ' ' },
        },
      ]),
    );
    expect(value.replacesId).toBeNull();
    expect(value.goal).toEqual({ mediaId: film(999).mediaId, season: null, notes: {} });
    expect(value.texts.de).toEqual({ title: 'Mittelerde', description: '', sourceUrl: null });
    expect(value.steps[0]!.notes).toEqual({});
    expect(value.steps[2]).toMatchObject({ optional: true });
    expect(value.steps[2]!.notes).toEqual({ de: 'davor', en: 'before' });
    expect(new Set(value.steps.map(viewingRouteStepId)).size).toBe(3);
  });

  it('needs a main step, each once, within the limit', () => {
    const ok = (steps: unknown[]) => viewingRouteCreateInput.safeParse(route(steps)).success;
    expect(ok([film(1), film(2)])).toBe(true);
    expect(ok([film(1)])).toBe(true);
    expect(ok([])).toBe(false);
    expect(ok([{ ...film(2), optional: true }])).toBe(false);
    expect(ok([film(1), film(2), { ...film(1), notes: { en: 'again' } }])).toBe(false);
    const many = Array.from({ length: VIEWING_ROUTE_LIMITS.maxSteps + 1 }, (_, n) => film(n));
    expect(ok(many)).toBe(false);
    expect(ok(many.slice(1))).toBe(true);
    // A film has no season, a season needs one.
    expect(ok([film(1), { ...film(2), season: 1 }])).toBe(false);
    expect(ok([film(1), { ...film(2), kind: 'season' }])).toBe(false);
  });

  it('takes a series as a whole or in parts, not both', () => {
    const ok = (steps: unknown[], goal: object = { mediaId: film(999).mediaId }) =>
      viewingRouteCreateInput.safeParse(route(steps, { goal })).success;
    const { mediaId } = film(2);
    const series = { kind: 'series', mediaId };
    const part = (season: number) => ({ kind: 'season', mediaId, season });
    expect(ok([series, film(1)])).toBe(true);
    expect(ok([series, series])).toBe(false);
    expect(ok([series, part(1)])).toBe(false);
    expect(ok([{ kind: 'episode', mediaId, season: 2, episode: 1 }, series])).toBe(false);
    // Specials are not part of it.
    expect(ok([series, part(0)])).toBe(true);
    expect(ok([series, { ...part(1), mediaId: film(3).mediaId }])).toBe(true);
    expect(ok([{ ...series, season: 1 }])).toBe(false);
    // It cannot come before itself or one of its seasons.
    expect(ok([series], { mediaId })).toBe(false);
    expect(ok([series], { mediaId, season: 2 })).toBe(false);
  });

  it('leads to a title that is not a step itself', () => {
    const ok = (goal: unknown, steps: unknown[] = [film(1)]) =>
      viewingRouteCreateInput.safeParse(route(steps, { goal })).success;
    const { mediaId } = film(2);
    const season = (number: number) => ({ mediaId, kind: 'season', season: number });
    const episode = { mediaId, kind: 'episode', season: 2, episode: 1 };
    expect(ok(undefined)).toBe(false);
    expect(ok({ mediaId })).toBe(true);
    expect(ok({ mediaId }, [film(2)])).toBe(false);
    // Season 1 comes before season 2, whose episodes belong to the goal.
    expect(ok({ mediaId, season: 2 }, [season(1)])).toBe(true);
    expect(ok({ mediaId, season: 2 }, [season(1), season(2)])).toBe(false);
    expect(ok({ mediaId, season: 2 }, [season(1), episode])).toBe(false);
    // A route to the whole series may go through its episodes.
    expect(ok({ mediaId }, [episode, season(1)])).toBe(true);
    expect(ok({ mediaId, notes: { de: 'Endlich!' } })).toBe(false);
    expect(ok({ mediaId, notes: { de: 'Endlich!', en: 'Finally!' } })).toBe(true);
  });

  it('keeps the built-in routes within the same rules', () => {
    for (const { goal, steps } of viewingRoutes)
      expect(
        steps.some(
          (step) =>
            (step.kind === 'movie') === (goal.type === 'MOVIE') &&
            viewingRouteStepInGoal(
              { mediaId: goal.tmdbId, season: goal.season },
              { ...step, mediaId: step.tmdbId },
            ),
        ),
      ).toBe(false);
    expect(viewingRouteGoalId({ mediaId: 'a', season: null })).toBe('a');
    expect(viewingRouteGoalId({ mediaId: 'a', season: 0 })).toBe('a:0');
  });

  it('only links https sources without credentials', () => {
    const ok = (sourceUrl: string) =>
      viewingRouteCreateInput.safeParse(
        route([film(1), film(2)], {
          texts: { de: { title: 'Mittelerde' }, en: { title: 'Middle-earth', sourceUrl } },
        }),
      ).success;
    expect(ok('https://www.starwars.com/news/order')).toBe(true);
    for (const url of ['http://example.org', 'javascript:alert(1)', 'https://a:b@example.org', 'x'])
      expect(ok(url)).toBe(false);
  });

  it('needs English and the original language, for names, descriptions and notes', () => {
    const steps = [film(1), film(2)];
    const ok = (more: object, list: unknown[] = steps) =>
      viewingRouteCreateInput.safeParse(route(list, more)).success;
    const en = { title: 'Middle-earth' };
    expect(ok({ language: 'en', texts: { en } })).toBe(true);
    expect(ok({ language: 'de', texts: { en } })).toBe(false);
    expect(ok({ language: 'de', texts: { de: { title: 'Mittelerde' } } })).toBe(false);
    expect(ok({ texts: { de: { title: 'Mittelerde', description: 'Von vorn.' }, en } })).toBe(
      false,
    );
    expect(ok({}, [film(1), { ...film(2), notes: { de: 'danach' } }])).toBe(false);
    expect(ok({}, [film(1), { ...film(2), notes: { de: 'danach', en: 'after' } }])).toBe(true);
    expect(ok({}, [film(1), { ...film(2), notes: { en: 'after' } }])).toBe(true);
    expect(ok({}, [film(1), { ...film(2), notes: { pt: 'depois', en: 'after' } }])).toBe(false);
  });

  it('shows a note in the language of the reader, then in English, then as written', () => {
    const notes = { de: 'danach', en: 'after' };
    expect(viewingRouteNoteFor(notes, 'de', 'de')).toBe('danach');
    expect(viewingRouteNoteFor(notes, 'fr', 'de')).toBe('after');
    // Routes from before translations have no English version.
    expect(viewingRouteNoteFor({ de: 'danach' }, 'fr', 'de')).toBe('danach');
    expect(viewingRouteNoteFor({}, 'fr', 'de')).toBe('');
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
