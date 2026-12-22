import { describe, expect, it } from 'vitest';
import { firstStepsPath } from '../../apps/api/src/auth/first-steps.js';
import {
  genreChoices,
  interleave,
  onboardingHref,
  safeNext,
} from '../../apps/web/src/lib/onboarding.js';
import {
  INTEREST_GENRES_MAX,
  interestsInput,
  interestsOf,
  preferencesInput,
} from '../../packages/contracts/src/index.js';

describe('first steps: where a new account goes', () => {
  it('opens the first steps and keeps the wanted page', () => {
    expect(firstStepsPath('/', undefined)).toBe('/onboarding');
    expect(firstStepsPath('/settings?section=data', undefined)).toBe(
      '/onboarding?next=%2Fsettings%3Fsection%3Ddata',
    );
    expect(firstStepsPath('/onboarding?step=look', undefined)).toBe('/onboarding?step=look');
  });
  it('never interrupts service hand-overs or someone who put them off', () => {
    for (const path of ['/api/oauth/continue?request=x', '/oauth/tester?invite=x'])
      expect(firstStepsPath(path, undefined)).toBe(path);
    expect(firstStepsPath('/calendar', 'later')).toBe('/calendar');
    expect(firstStepsPath('/calendar', 'something')).toBe('/onboarding?next=%2Fcalendar');
  });
  it('only leads on to pages of this site', () => {
    expect(safeNext('/calendar?view=week#today')).toBe('/calendar?view=week#today');
    for (const bad of [
      null,
      '',
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/\t/evil.example',
      'javascript:alert(1)',
      '/api/auth/logout',
      '/onboarding?next=/onboarding',
    ])
      expect(safeNext(bad), String(bad)).toBe('/');
  });
  it('builds short links', () => {
    expect(onboardingHref()).toBe('/onboarding');
    expect(onboardingHref('name', '/')).toBe('/onboarding');
    expect(onboardingHref('interests', '/for-you')).toBe(
      '/onboarding?step=interests&next=%2Ffor-you',
    );
  });
});

describe('first steps: interests', () => {
  it('accepts known kinds and genre ids once each, within the limit', () => {
    const value = { kinds: ['MOVIE', 'BOOK'], genres: ['tmdb:MOVIE:18', 'tmdb:TV:10764'] };
    expect(interestsInput.parse(value)).toEqual(value);
    expect(preferencesInput.safeParse({ interests: value }).success).toBe(true);
    const many = Array.from({ length: INTEREST_GENRES_MAX + 1 }, (_, id) => 'tmdb:MOVIE:' + id);
    for (const bad of [
      { kinds: ['MOVIE', 'MOVIE'], genres: [] },
      { kinds: ['GAME'], genres: [] },
      { kinds: [], genres: ['18'] },
      { kinds: [], genres: many },
      { kinds: [], genres: [], extra: 1 },
    ])
      expect(interestsInput.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
  it('treats unreadable stored values as nothing chosen', () => {
    for (const stored of [{}, null, 'x', { kinds: 'MOVIE' }])
      expect(interestsOf(stored)).toEqual({ kinds: [], genres: [] });
  });
  it('offers movie genres, plus series-only ones when series are wanted', () => {
    const movie = [
      { id: 18, name: 'Drama' },
      { id: 10770, name: 'TV Movie' },
    ];
    const tv = [
      { id: 18, name: 'Drama' },
      { id: 10764, name: 'Reality' },
      { id: 10765, name: 'Sci-Fi & Fantasy' },
    ];
    expect(genreChoices(movie, tv, false).map((genre) => genre.id)).toEqual(['tmdb:MOVIE:18']);
    expect(genreChoices(movie, tv, true).map((genre) => genre.id)).toEqual([
      'tmdb:MOVIE:18',
      'tmdb:TV:10764',
    ]);
  });
  it('mixes movies and series evenly', () => {
    expect(interleave([[1, 2, 3], [10]])).toEqual([1, 10, 2, 3]);
    expect(interleave([])).toEqual([]);
  });
});
