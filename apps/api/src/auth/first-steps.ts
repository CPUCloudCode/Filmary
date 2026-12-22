import { ONBOARDING_PATH } from '@taleshelf/contracts';

/**
 * Where a brand-new account goes first: the first steps, which then lead on to `returnTo`.
 * Hand-overs between services (OAuth consent, API continuations) must not be interrupted.
 */
export function firstStepsPath(returnTo: string, choice: unknown) {
  if (choice === 'later' || /^\/(api|oauth)(\/|$)/.test(returnTo)) return returnTo;
  if (returnTo === ONBOARDING_PATH || returnTo.startsWith(ONBOARDING_PATH + '?')) return returnTo;
  return returnTo === '/'
    ? ONBOARDING_PATH
    : ONBOARDING_PATH + '?next=' + encodeURIComponent(returnTo);
}
