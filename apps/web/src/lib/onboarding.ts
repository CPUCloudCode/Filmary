import { ONBOARDING_PATH, onboardingSteps, type OnboardingStep } from '@taleshelf/contracts';

const stepKey = 'taleshelf-onboarding-step';

export function isStep(value: unknown): value is OnboardingStep {
  return (onboardingSteps as readonly unknown[]).includes(value);
}
/** Where to go after the first steps: only pages of this site, never the setup itself. */
export function safeNext(value: string | null | undefined) {
  if (!value || !value.startsWith('/') || /^\/[/\\]|[\\\r\n\t]/.test(value)) return '/';
  const path = value.split(/[?#]/)[0]!;
  return path === ONBOARDING_PATH || path === '/api' || path.startsWith('/api/') ? '/' : value;
}
export function onboardingHref(step?: OnboardingStep, next?: string) {
  const params = new URLSearchParams({
    ...(step && step !== 'name' ? { step } : {}),
    ...(next && next !== '/' ? { next } : {}),
  }).toString();
  return ONBOARDING_PATH + (params ? '?' + params : '');
}
/** Leaving for an import and coming back continues at the same step (this browser only). */
export function rememberStep(step: OnboardingStep | null) {
  try {
    if (step) localStorage.setItem(stepKey, step);
    else localStorage.removeItem(stepKey);
  } catch {
    /* Without storage the setup simply starts over. */
  }
}
export function rememberedStep(): OnboardingStep | undefined {
  try {
    const value = localStorage.getItem(stepKey);
    return isStep(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** TMDB movie genres carry the choice; series-only genres join in when series are wanted. */
const SERIES_ONLY = [10762, 10764, 10766, 10767, 10763];
const TV_MOVIE = 10770;
export function genreChoices(
  movie: { id: number; name: string }[],
  tv: { id: number; name: string }[],
  withSeries: boolean,
) {
  return [
    ...movie
      .filter((genre) => genre.id !== TV_MOVIE)
      .map((genre) => ({ id: 'tmdb:MOVIE:' + genre.id, name: genre.name })),
    ...(withSeries
      ? tv
          .filter((genre) => SERIES_ONLY.includes(genre.id))
          .map((genre) => ({ id: 'tmdb:TV:' + genre.id, name: genre.name }))
      : []),
  ];
}
/** Alternates between lists, so movies and series appear mixed. */
export function interleave<T>(lists: T[][]) {
  const result: T[] = [];
  for (let index = 0; index < Math.max(0, ...lists.map((list) => list.length)); index++)
    for (const list of lists) if (index < list.length) result.push(list[index]!);
  return result;
}
