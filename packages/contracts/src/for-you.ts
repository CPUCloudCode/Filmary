import { z } from 'zod';
import type { MediaCard } from './index.js';

/* ---------- "Für dich": explainable suggestions ---------- */

export const forYouModes = ['match', 'explore'] as const;
export type ForYouMode = (typeof forYouModes)[number];
export const forYouQuery = z
  .object({
    type: z.enum(['MOVIE', 'TV']).optional(),
    mode: z.enum(forYouModes).default('match'),
  })
  .strict();

export interface ForYouTitleRef {
  id: string;
  title: string;
}
/**
 * Why a title is suggested. Every reason comes from stored data: own library entries (personal
 * signal), TMDB's own recommendations, director credits, genres, TMDB/Taleshelf scores (popularity
 * signal) and the stored availability snapshot against own subscriptions (availability signal).
 */
export type ForYouReason =
  /** TMDB lists it among the recommendations of titles the viewer liked. */
  | { kind: 'similar'; seeds: ForYouTitleRef[] }
  /** Same director as a title the viewer liked. */
  | { kind: 'director'; person: { id: number; name: string }; seed: ForYouTitleRef }
  /** Genres the viewer rates well. */
  | { kind: 'genres'; genres: string[] }
  /** Explore mode: well-rated title from genres the viewer rarely watches. */
  | { kind: 'outside'; genres: string[] }
  /** General acclaim (TMDB score 0–100 and number of votes); not personal. */
  | { kind: 'acclaim'; score: number; votes: number }
  /** Included in own active subscriptions in the account country (stored snapshot). */
  | { kind: 'subscription'; providers: string[] };

export interface ForYouItem {
  media: MediaCard;
  reasons: ForYouReason[];
  /** Liked titles this suggestion is based on (for "not because of …"). */
  seeds: ForYouTitleRef[];
  /** Stored genre ids with their names (for "not this genre"). */
  genres: { id: string; name: string }[];
}
export interface ForYouPage {
  items: ForYouItem[];
  mode: ForYouMode;
  /** What the suggestions are built from. */
  basis: {
    liked: number;
    rated: number;
    planned: number;
    /** Genres chosen in the first steps. */
    genres: number;
  };
  /** Too little own data: suggestions come from genres of the watchlist or general acclaim. */
  coldStart: boolean;
}

export const forYouFeedbackKinds = ['HIDE', 'SNOOZE'] as const;
export const forYouFeedbackInput = z.object({ kind: z.enum(forYouFeedbackKinds) }).strict();
export const forYouMuteKinds = ['SEED', 'GENRE'] as const;
export type ForYouMuteKind = (typeof forYouMuteKinds)[number];
export const forYouMuteInput = z
  .object({
    kind: z.enum(forYouMuteKinds),
    key: z.union([z.uuid(), z.string().regex(/^tmdb:(MOVIE|TV):\d{1,9}$/)]),
  })
  .strict();
/** Everything the viewer switched off, to undo it. */
export interface ForYouSteering {
  hidden: { media: MediaCard; kind: 'HIDE' | 'SNOOZE'; untilDay: string | null }[];
  mutes: { kind: ForYouMuteKind; key: string; label: string }[];
}

/* ---------- own rating history ---------- */

export const ratingChangeKinds = ['BASELINE', 'FIRST', 'CHANGE', 'AFTER_WATCH', 'REMOVED'] as const;
export type RatingChangeKind = (typeof ratingChangeKinds)[number];
export interface RatingChangeItem {
  /** 1–100; null = rating removed. */
  rating: number | null;
  previous: number | null;
  kind: RatingChangeKind;
  at: string;
}
/** Newest first; BASELINE marks the state when the history was introduced. */
export interface RatingHistory {
  items: RatingChangeItem[];
}
