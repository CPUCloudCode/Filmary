import { z } from 'zod';

/** The first steps after signing up, in order. Only the name step cannot be skipped. */
export const onboardingSteps = ['name', 'look', 'interests', 'bring', 'done'] as const;
export type OnboardingStep = (typeof onboardingSteps)[number];
export const ONBOARDING_PATH = '/onboarding';
/**
 * Set to `later`, this cookie keeps a first sign-in from opening the first steps. The home page
 * still offers them. Browser tests that create accounts use it to land where they asked to go.
 */
export const ONBOARDING_COOKIE = 'taleshelf_onboarding';

export const interestKinds = ['MOVIE', 'TV', 'BOOK'] as const;
export type InterestKind = (typeof interestKinds)[number];
export const INTEREST_GENRES_MAX = 12;
const distinct = (list: readonly string[]) => new Set(list).size === list.length;
export const interestsInput = z
  .object({
    kinds: z.array(z.enum(interestKinds)).max(interestKinds.length).refine(distinct),
    /** Genre ids as delivered by `/catalog/genres`, e.g. `tmdb:MOVIE:18`. */
    genres: z
      .array(z.string().regex(/^tmdb:(MOVIE|TV):\d{1,8}$/))
      .max(INTEREST_GENRES_MAX)
      .refine(distinct),
  })
  .strict();
export type Interests = z.infer<typeof interestsInput>;
/** Stored interests; anything unreadable counts as "nothing chosen". */
export function interestsOf(value: unknown): Interests {
  const parsed = interestsInput.safeParse(value);
  return parsed.success ? parsed.data : { kinds: [], genres: [] };
}

/** What the name step starts with. */
export interface OnboardingStart {
  /** The handle is a placeholder (e.g. after signing in with Google): the form replaces it. */
  generatedHandle: boolean;
  /** Free handles that fit the display name; empty when the current one looks chosen. */
  suggestions: string[];
}
export const handleStates = ['OWN', 'FREE', 'TAKEN', 'RESERVED', 'INVALID'] as const;
export type HandleState = (typeof handleStates)[number];
export interface HandleCheck {
  state: HandleState;
}
