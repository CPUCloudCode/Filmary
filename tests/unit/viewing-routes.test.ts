import { describe, expect, it } from 'vitest';
import {
  VIEWING_ROUTE_LIMITS,
  auraBreakdown,
  viewingRouteCreateInput,
  viewingRouteNoteFor,
  viewingRouteStepId,
  viewingRouteVoteInput,
} from '../../packages/contracts/src/index.js';
import { routeTally } from '../../apps/api/src/viewing-routes/rules.js';

const film = (n: number) => ({
  kind: 'movie' as const,
  mediaId: '00000000-0000-4000-8000-' + String(n).padStart(12, '0'),
});
const route = (steps: unknown[], more: object = {}) => ({
  language: 'de',
  texts: { de: { title: 'Mittelerde' }, en: { title: 'Middle-earth' } },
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
    expect(value.texts.de).toEqual({ title: 'Mittelerde', description: '', sourceUrl: null });
    expect(value.steps[0]!.notes).toEqual({});
    expect(value.steps[2]).toMatchObject({ optional: true });
    expect(value.steps[2]!.notes).toEqual({ de: 'davor', en: 'before' });
    expect(new Set(value.steps.map(viewingRouteStepId)).size).toBe(3);
  });

  it('needs two main steps, each once, within the limit', () => {
    const ok = (steps: unknown[]) => viewingRouteCreateInput.safeParse(route(steps)).success;
    expect(ok([film(1), film(2)])).toBe(true);
    expect(ok([film(1)])).toBe(false);
    expect(ok([film(1), { ...film(2), optional: true }])).toBe(false);
    expect(ok([film(1), film(2), { ...film(1), notes: { en: 'again' } }])).toBe(false);
    const many = Array.from({ length: VIEWING_ROUTE_LIMITS.maxSteps + 1 }, (_, n) => film(n));
    expect(ok(many)).toBe(false);
    expect(ok(many.slice(1))).toBe(true);
    // A film has no season, a season needs one.
    expect(ok([film(1), { ...film(2), season: 1 }])).toBe(false);
    expect(ok([film(1), { ...film(2), kind: 'season' }])).toBe(false);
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
