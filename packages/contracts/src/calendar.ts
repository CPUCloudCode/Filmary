import { z } from 'zod';
import type { MediaCard, WatchProvider } from './index.js';
import type { WatchPartyItem } from './parties.js';

/** Seasons like AniChart: Winter Jan–Mar, Spring Apr–Jun, Summer Jul–Sep, Fall Oct–Dec. */
export const calendarSeasons = ['WINTER', 'SPRING', 'SUMMER', 'FALL'] as const;
export type CalendarSeason = (typeof calendarSeasons)[number];
export const seasonKeyPattern = /^(\d{4})-(WINTER|SPRING|SUMMER|FALL)$/;

/** Season key ("2026-FALL") of a calendar day (YYYY-MM-DD). */
export function seasonKeyFor(day: string): string {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  return year + '-' + calendarSeasons[Math.floor((month - 1) / 3)];
}
/** First and last day (inclusive) of a season key. */
export function seasonRange(key: string): { from: string; to: string } {
  const match = seasonKeyPattern.exec(key);
  if (!match) throw new Error('Invalid season key');
  const index = calendarSeasons.indexOf(match[2] as CalendarSeason);
  const startMonth = index * 3 + 1;
  const end = new Date(Date.UTC(Number(match[1]), startMonth + 2, 0));
  return {
    from: match[1] + '-' + String(startMonth).padStart(2, '0') + '-01',
    to: end.toISOString().slice(0, 10),
  };
}
/** Season key `delta` seasons before/after `key`. */
export function shiftSeason(key: string, delta: number): string {
  const match = seasonKeyPattern.exec(key);
  if (!match) throw new Error('Invalid season key');
  const position =
    Number(match[1]) * 4 + calendarSeasons.indexOf(match[2] as CalendarSeason) + delta;
  return Math.floor(position / 4) + '-' + calendarSeasons[((position % 4) + 4) % 4];
}

export const calendarWeekInput = z
  .object({ days: z.coerce.number().int().min(7).max(28).default(14) })
  .strict();
export const calendarSeasonInput = z
  .object({
    season: z.string().regex(seasonKeyPattern).optional(),
    kind: z.enum(['NEW', 'RETURNING', 'CONTINUING']).optional(),
    genre: z.coerce.number().int().positive().max(1_000_000).optional(),
    mine: z.enum(['true']).optional(),
    sort: z.enum(['popularity', 'start', 'next', 'title']).default('popularity'),
    page: z.coerce.number().int().min(1).max(50).default(1),
  })
  .strict();
export const calendarReleasesInput = z
  .object({
    kind: z.enum(['CINEMA', 'DIGITAL']).optional(),
    mine: z.enum(['true']).optional(),
  })
  .strict();

export interface CalendarEpisode {
  id: string;
  season: number;
  number: number;
  title: string;
  airDate: string | null;
  /** Exact broadcast time (ISO, UTC) when known from TVmaze. */
  airsAt: string | null;
  /** Calendar day in the viewer's time zone. */
  day: string;
  seen: boolean;
  premiere: boolean;
  finale: boolean;
}
export interface CalendarShowEpisode {
  media: MediaCard;
  episode: CalendarEpisode;
  /** Own active subscriptions that include the series; null without data or subscriptions. */
  streaming: WatchProvider[] | null;
  /**
   * Waiting strategy: the person waits for the season to finish; `until` is the day its last
   * episode airs when known.
   */
  waiting: { until: string | null } | null;
}
/** Next dated event of a title on the own lists (countdown), or an open date. */
export interface CalendarUpcoming {
  media: MediaCard;
  /** Calendar day in the viewer's time zone; null = date still open. */
  date: string | null;
  /**
   * CINEMA / DIGITAL: local theatrical or streaming start (account country); RELEASE: global
   * date when no local one is known; series: premiere, season premiere or next episode.
   */
  kind: 'CINEMA' | 'DIGITAL' | 'RELEASE' | 'SERIES_PREMIERE' | 'SEASON_PREMIERE' | 'EPISODE';
  season: number | null;
  number: number | null;
  /** Movies: the later streaming start when the cinema start is shown. */
  later: { kind: 'DIGITAL'; date: string } | null;
  streaming: WatchProvider[] | null;
}
export interface CalendarWeek {
  timezone: string;
  today: string;
  /** Days from today on, each with the episodes airing that day. */
  days: { date: string; items: CalendarShowEpisode[] }[];
  /** Aired during the last seven days and not yet watched. */
  recent: CalendarShowEpisode[];
  /** Number of tracked series (watching, rewatching, planned, on hold). */
  tracked: number;
  /** Number of tracked movies. */
  trackedMovies: number;
  /** Movies and series on the own lists with their next date after the shown days. */
  upcoming: CalendarUpcoming[];
  /** Upcoming titles on the own lists whose date is still open. */
  undated: CalendarUpcoming[];
  /** Titles whose schedule or release dates are still being loaded in the background. */
  pending: number;
  /** True when at least one time comes from TVmaze (attribution). */
  timesFromTvmaze: boolean;
}
export interface CalendarSeasonItem {
  media: MediaCard;
  kind: 'NEW' | 'RETURNING' | 'CONTINUING';
  startDate: string | null;
  seasonNumber: number | null;
  nextEpisode: { season: number; number: number; date: string | null } | null;
  network: { name: string; logoPath: string | null } | null;
  streaming: WatchProvider[] | null;
}
export interface CalendarSeasonPage {
  season: string;
  /** Precomputed seasons with their number of series, newest first. */
  available: { season: string; count: number }[];
  updatedAt: string | null;
  items: CalendarSeasonItem[];
  page: number;
  totalPages: number;
  total: number;
  counts: { NEW: number; RETURNING: number; CONTINUING: number };
}
export interface CalendarReleaseItem {
  media: MediaCard;
  kind: 'CINEMA' | 'DIGITAL';
  date: string;
  streaming: WatchProvider[] | null;
}
export interface CalendarReleases {
  region: string;
  updatedAt: string | null;
  /** The country is new and its releases are being loaded in the background. */
  pending: boolean;
  items: CalendarReleaseItem[];
}

/** BullMQ queue of the scheduled calendar jobs (worker only). */
export const CALENDAR_QUEUE = 'taleshelf-calendar';
/**
 * Calendar jobs the API requests for single titles (new entries, a new country). A queue of their
 * own so they never wait behind a long scheduled run.
 */
export const CALENDAR_REQUEST_QUEUE = 'taleshelf-calendar-requests';

/** Own iCal subscription; the secret link is only returned when it is created. */
export interface CalendarFeedState {
  active: boolean;
  includeMovies: boolean;
  createdAt: string | null;
  lastUsedAt: string | null;
}
export const calendarFeedInput = z.object({ includeMovies: z.boolean().default(true) }).strict();
export interface CalendarFeedCreated extends CalendarFeedState {
  /** https URL of the feed; shown once. */
  url: string;
}

/** Own month calendar: a range of up to six weeks (the visible month grid). */
export const calendarMineInput = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .strict()
  .refine((value) => value.from <= value.to, 'Ungültiger Zeitraum.')
  .refine(
    (value) => Date.parse(value.to) - Date.parse(value.from) <= 42 * 86_400_000,
    'Höchstens sechs Wochen auf einmal.',
  );
/** One entry of the own calendar; `day` is the local day (YYYY-MM-DD) in the own time zone. */
export type CalendarMineEvent =
  | {
      kind: 'EPISODE';
      id: string;
      day: string;
      /** Exact air time when known (TVmaze), else only the day. */
      at: string | null;
      media: MediaCard;
      season: number;
      number: number;
      seen: boolean;
    }
  | {
      kind: 'RELEASE';
      id: string;
      day: string;
      at: null;
      media: MediaCard;
      /** Local cinema or digital start in the own country. */
      release: 'CINEMA' | 'DIGITAL';
    }
  | {
      /** Own private plan to watch a title; movable. */
      kind: 'PLAN';
      id: string;
      day: string;
      at: string;
      media: MediaCard;
    }
  | {
      kind: 'PARTY';
      id: string;
      day: string;
      at: string;
      party: WatchPartyItem;
    }
  | {
      /** One date of a poll (an invitation without a fixed date yet). */
      kind: 'OPTION';
      id: string;
      day: string;
      at: string;
      party: WatchPartyItem;
      optionId: string;
    };
export interface CalendarMine {
  timezone: string;
  today: string;
  events: CalendarMineEvent[];
  /** Invitations without a date yet (open suggestions), own and received. */
  undated: WatchPartyItem[];
}
