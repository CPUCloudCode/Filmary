import { z } from 'zod';
import type { readingStatus } from './books.js';

/**
 * How a profile shows its statistics: which panels appear in which order and width, whether
 * books take part, which summaries lead the overview and the colour of each media type.
 * Chosen by the owner and shown the same way to everyone allowed to see the statistics.
 */
export const statsWidgets = [
  'summary',
  'tiles',
  'scores',
  'community',
  'ranking',
  'monthly',
  'weekdays',
  'genres',
  'library',
  'cast',
  'directors',
  'decades',
  'criteria',
  'boxOffice',
  'activity',
  'bookTiles',
  'bookMonthly',
  'bookScores',
  'bookAuthors',
] as const;
export type StatsWidget = (typeof statsWidgets)[number];
/** Book panels; the rest describe films and series. `summary` and `ranking` cover all types. */
export const bookWidgets: readonly StatsWidget[] = [
  'bookTiles',
  'bookMonthly',
  'bookScores',
  'bookAuthors',
];
/** Rows above the panels: always across the full width. */
export const fixedWidthWidgets: readonly StatsWidget[] = ['summary', 'tiles', 'bookTiles'];
/** Panels that read best across the whole row by default. */
const wideByDefault: readonly StatsWidget[] = [
  'summary',
  'tiles',
  'ranking',
  'boxOffice',
  'activity',
  'bookTiles',
];
export const statsTypes = ['TV', 'MOVIE', 'BOOK'] as const;
export type StatsType = (typeof statsTypes)[number];
/** `accent` follows the profile accent; the others are the shared palette. */
export const paletteTypeColor = z.enum([
  'accent',
  'violet',
  'blue',
  'cyan',
  'green',
  'amber',
  'orange',
  'red',
  'pink',
]);
/** A palette entry or an own colour (#rrggbb); readable variants are derived per theme. */
export const typeColor = z.union([
  paletteTypeColor,
  z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .transform((value) => value.toLowerCase() as `#${string}`),
]);
export type TypeColor = z.infer<typeof paletteTypeColor> | `#${string}`;
const widgetItem = z
  .object({ id: z.enum(statsWidgets), visible: z.boolean(), wide: z.boolean() })
  .strict();
export const statsLayoutInput = z
  .object({
    overview: z.array(z.enum(statsTypes)).max(statsTypes.length),
    books: z.boolean(),
    colors: z.object({ TV: typeColor, MOVIE: typeColor, BOOK: typeColor }).strict(),
    widgets: z.array(widgetItem).max(statsWidgets.length),
  })
  .strict()
  .refine((value) => new Set(value.overview).size === value.overview.length, {
    message: 'Doppelte Übersicht.',
    path: ['overview'],
  })
  .refine((value) => new Set(value.widgets.map((item) => item.id)).size === value.widgets.length, {
    message: 'Doppeltes Element.',
    path: ['widgets'],
  });
export type StatsLayout = z.infer<typeof statsLayoutInput>;
export type StatsWidgetItem = StatsLayout['widgets'][number];

export const defaultStatsLayout: StatsLayout = {
  overview: ['TV', 'MOVIE'],
  books: true,
  colors: { TV: 'accent', MOVIE: 'cyan', BOOK: 'pink' },
  widgets: statsWidgets.map((id) => ({ id, visible: true, wide: wideByDefault.includes(id) })),
};

/**
 * Reads a stored layout defensively: unknown panels are dropped, missing ones (e.g. added in a
 * later release) are appended with their defaults, invalid parts fall back to the defaults.
 */
export function statsLayoutOf(value: unknown): StatsLayout {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const overview = z.array(z.enum(statsTypes)).safeParse(raw.overview);
  const books = z.boolean().safeParse(raw.books);
  const colors = z
    .object({ TV: typeColor, MOVIE: typeColor, BOOK: typeColor })
    .partial()
    .safeParse(raw.colors);
  const widgets: StatsWidgetItem[] = [];
  if (Array.isArray(raw.widgets))
    for (const item of raw.widgets) {
      const parsed = widgetItem.safeParse(item);
      if (parsed.success && !widgets.some((known) => known.id === parsed.data.id))
        widgets.push(parsed.data);
    }
  for (const item of defaultStatsLayout.widgets)
    if (!widgets.some((known) => known.id === item.id)) widgets.push(item);
  return {
    overview: overview.success ? [...new Set(overview.data)] : defaultStatsLayout.overview,
    books: books.success ? books.data : defaultStatsLayout.books,
    colors: { ...defaultStatsLayout.colors, ...(colors.success ? colors.data : {}) },
    widgets,
  };
}

/** TaleShelf members compared by these figures; nothing else leaves the nightly aggregate. */
export const rankMetrics = [
  'movies',
  'episodes',
  'minutes',
  'rated',
  'books',
  'meanScore',
] as const;
export type RankMetric = (typeof rankMetrics)[number];
/** Comparisons appear only once this many members have a value for the figure. */
export const RANK_MIN_POPULATION = 10;
export interface CommunityRank {
  metric: RankMetric;
  /** The figure as the viewer may see it (visible titles only). */
  value: number;
  /** Share of members (with a value) below this figure, 0–99; null below the minimum. */
  below: number | null;
  population: number;
}
export interface CommunityRanking {
  ranks: CommunityRank[];
  /** When the anonymous distribution was last computed (nightly); null before the first run. */
  updatedAt: string | null;
}

/** Reading statistics of one shelf as the viewer may see it. */
export interface BookStats {
  total: number;
  favorites: number;
  statuses: { status: z.infer<typeof readingStatus>; count: number }[];
  completed: number;
  reading: number;
  /** Pages read: finished books with their page count (rereads included), others their progress. */
  pages: number;
  /** Books finished in the current calendar year. */
  thisYear: number;
  /** Finished books and known pages by completion date. Rereads have no individual date. */
  yearly: { year: number; books: number; pages: number }[];
  /** Rereads recorded separately from completion dates. */
  rereads: number;
  averagePages: number | null;
  rated: number;
  meanScore: number | null;
  medianScore: number | null;
  scores: { bucket: number; count: number }[];
  /** The last 12 months by finishing date, oldest first. */
  monthly: { month: string; books: number; pages: number }[];
  authors: { name: string; count: number; meanScore: number | null }[];
  longest: { id: string; title: string; coverUrl: string | null; pages: number } | null;
}

/**
 * Share of members below a figure (0–99) from the percentile limits of the nightly distribution;
 * ties count as not below, so nobody is placed higher than they are.
 */
export function shareBelow(thresholds: readonly number[], value: number) {
  if (!(value > 0)) return 0;
  let below = 0;
  for (const limit of thresholds) if (limit < value) below += 1;
  return below;
}
