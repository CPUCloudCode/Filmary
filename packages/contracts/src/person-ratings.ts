import { z } from 'zod';
import type { TrackingStatus, UserRef, Visibility } from './index.js';

/**
 * Own ratings of people (actors, directors, …): an overall score plus optional criteria that fit
 * the person's main work. Scores use the internal 1–100 scale like titles.
 */
export const personCriteriaSets = {
  /** Acting: craft, range across roles, screen presence, choice of roles. */
  ACTING: ['acting', 'range', 'presence', 'choices'],
  /** Directing, writing and other crew work: craft, own signature, consistency, projects. */
  CREW: ['craft', 'style', 'consistency', 'choices'],
} as const;
export type PersonCriteriaSet = keyof typeof personCriteriaSets;
export const personCriteria = [
  'acting',
  'range',
  'presence',
  'craft',
  'style',
  'consistency',
  'choices',
] as const;
export type PersonCriterion = (typeof personCriteria)[number];
/** Which criteria a person gets: acting for performers, crew criteria for everyone else. */
export const criteriaSetFor = (department: string | null): PersonCriteriaSet =>
  department === 'Acting' || !department ? 'ACTING' : 'CREW';

export const PERSON_REVIEW_MAX = 2000;
const score = z.number().int().min(1).max(100);
export const personRatingInput = z
  .object({
    rating: score,
    /** Only the criteria of the person's set are kept; unset criteria are left out. */
    criteria: z.partialRecord(z.enum(personCriteria), score).default({}),
    /** Optional short review shown with the score; empty for a plain score. */
    body: z.string().trim().max(PERSON_REVIEW_MAX).default(''),
    /** Who may read the review text; the score itself only ever counts anonymously. */
    visibility: z.enum(['PUBLIC', 'FOLLOWERS', 'PRIVATE']).default('PUBLIC'),
  })
  .strict();
export type PersonRatingInput = z.input<typeof personRatingInput>;

export interface PersonRatingMine {
  rating: number;
  criteria: Partial<Record<PersonCriterion, number>>;
  body: string;
  visibility: Visibility;
  updatedAt: string;
  /** Hidden by the moderation team: still visible to the author, not to others. */
  hidden: boolean;
}
export interface PersonReview {
  id: string;
  author: UserRef;
  rating: number;
  criteria: Partial<Record<PersonCriterion, number>>;
  body: string;
  createdAt: string;
  updatedAt: string;
  own: boolean;
}
/** Taleshelf-wide aggregates for one person; scores only from `threshold` ratings on. */
export interface PersonRatingStats {
  threshold: number;
  set: PersonCriteriaSet;
  /** Number of ratings; 0 below the threshold. */
  count: number;
  /** True when there are some ratings, but fewer than the threshold. */
  few: boolean;
  mean: number | null;
  median: number | null;
  /** Ten buckets (10 … 100) with counts; empty below the threshold. */
  distribution: { bucket: number; count: number }[];
  criteria: { key: PersonCriterion; mean: number; count: number }[];
  /** People who marked the person as a favourite; null below the threshold. */
  favorites: number | null;
  mine: PersonRatingMine | null;
  reviews: PersonReview[];
}

/** Taleshelf and own data for every title of a person's filmography (no extra TMDB requests). */
export interface PersonTitleInsight {
  type: 'MOVIE' | 'TV';
  tmdbId: number;
  /** Taleshelf title id when the title is known to Taleshelf. */
  mediaId: string | null;
  /** Taleshelf mean score; null below the community threshold. */
  taleshelf: number | null;
  taleshelfVotes: number;
  /** Signed-in viewer's own status and score. */
  status: TrackingStatus | null;
  rating: number | null;
}
export interface PersonInsights {
  threshold: number;
  titles: PersonTitleInsight[];
}
