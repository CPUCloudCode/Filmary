import { z } from 'zod';
import type { MediaCard, UserRef, WatchPlace } from './index.js';

export const yearReviewInput = z
  .object({ year: z.coerce.number().int().min(1900).max(2100).optional() })
  .strict();

export interface YearReviewTitle {
  media: MediaCard;
  minutes: number;
  /** Episode or film viewings in the year. */
  views: number;
  /** Own current overall rating (1–100) or null. */
  rating: number | null;
}
export interface YearReviewGenre {
  name: string;
  minutes: number;
  titles: number;
}
export interface YearReviewBook {
  id: string;
  title: string;
  authors: string[];
  coverUrl: string | null;
  /** Own current rating (1–100) or null. */
  rating: number | null;
  pages: number | null;
  /** Day the book was finished (YYYY-MM-DD). */
  completedAt: string;
}
/**
 * Books finished in the year, from the own reading library. A finished book counts once, on its
 * own completion day; rereads have no separate dates and are not counted again.
 */
export interface YearReviewBooks {
  finished: number;
  /** Pages of the finished books (page count of the edition, else pages read). */
  pages: number;
  rated: number;
  meanScore: number | null;
  /** Finished books per month, 1–12. */
  months: { month: number; books: number }[];
  /** Books finished in the previous year. */
  previous: number;
  /** Known pages of the books finished in the previous year. */
  previousPages: number;
  longest: YearReviewBook | null;
  /** Up to five, best rated first. */
  top: YearReviewBook[];
  /** Up to five authors with the most finished books. */
  authors: { name: string; count: number }[];
}
/**
 * Personal year in review from dated own viewings. Catch-up entries without a real date
 * (backfill) are excluded, because they did not happen on a known day of that year.
 */
export interface YearReview {
  year: number;
  /** Years with at least one dated viewing, newest first. */
  years: number[];
  timezone: string;
  /** True while the year is still running. */
  partial: boolean;
  totals: {
    minutes: number;
    movieViews: number;
    episodeViews: number;
    movies: number;
    shows: number;
    episodes: number;
    activeDays: number;
    longestStreak: number;
    /** Series completed in the year (own completion date). */
    completedShows: number;
    /** Published, not moderated reviews written in the year. */
    reviews: number;
    /** Viewings with an unknown runtime (count 0 minutes). */
    unknownRuntime: number;
  };
  previous: { minutes: number; views: number } | null;
  months: { month: number; minutes: number; views: number }[];
  weekdays: { weekday: number; minutes: number; views: number }[];
  busiestDay: { date: string; minutes: number; views: number } | null;
  first: {
    media: MediaCard;
    date: string;
    episode: { season: number; number: number } | null;
  } | null;
  last: {
    media: MediaCard;
    date: string;
    episode: { season: number; number: number } | null;
  } | null;
  topShows: YearReviewTitle[];
  topMovies: YearReviewTitle[];
  genres: YearReviewGenre[];
  /** Own viewings of the year with a place set, most frequent first (never shared). */
  places: { place: WatchPlace; views: number }[];
  books: YearReviewBooks;
  /**
   * Own viewings without a real date (catch-up, imports without date), in no year: films with no
   * dated viewing at all and episode viewings. Never part of a share link.
   */
  undated: { movies: number; episodes: number };
}

/** Opt-in share link for one year; at most one per person and year, revocable. */
export const yearShareInput = z.object({ year: z.number().int().min(1900).max(2100) }).strict();
/** The year in review opens in December only, in the account time zone. */
export interface YearReviewAvailability {
  open: boolean;
  /** Year the review is about (the current one in the account time zone). */
  year: number;
  /** First day it opens again (YYYY-MM-DD); today while it is open. */
  opensOn: string;
}

export interface YearShareStatus {
  year: number;
  /** Unguessable token of the public link; null while the year is not shared. */
  token: string | null;
  createdAt: string | null;
}
export interface SharedYearTitle {
  media: MediaCard;
  minutes: number;
  views: number;
}
/**
 * Reduced public year in review behind a share link: totals, months, genres and top titles.
 * Ratings, dates of single viewings and titles the owner did not mark as public stay out.
 */
export interface SharedYearReview {
  owner: UserRef;
  year: number;
  partial: boolean;
  totals: Omit<YearReview['totals'], 'unknownRuntime'>;
  months: YearReview['months'];
  genres: YearReviewGenre[];
  topShows: SharedYearTitle[];
  topMovies: SharedYearTitle[];
  /** Only counts; titles of books stay out of share links. */
  books: { finished: number; pages: number };
}
