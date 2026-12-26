export * from './mail.js';
export function safeReturnPath(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    /[\\\r\n]/.test(value)
  )
    return '/library';
  const parsed = new URL(value, 'https://taleshelf.invalid');
  return parsed.origin === 'https://taleshelf.invalid'
    ? parsed.pathname + parsed.search
    : '/library';
}
export function summarizeWatches(
  events: { runtimeMinutes: number; episodeId: string | null; mediaId: string }[],
) {
  return {
    watchMinutes: events.reduce((sum, event) => sum + Math.max(0, event.runtimeMinutes), 0),
    movieViews: events.filter((event) => event.episodeId === null).length,
    episodeViews: events.filter((event) => event.episodeId !== null).length,
    uniqueMovies: new Set(events.filter((event) => !event.episodeId).map((event) => event.mediaId))
      .size,
    uniqueEpisodes: new Set(
      events.filter((event) => event.episodeId).map((event) => event.episodeId),
    ).size,
  };
}

/* ───────────── Taleshelf popularity (shared by API and worker) ───────────── */

/** Shown (and ranked) only from this much activity on, like the other community values. */
export const POPULARITY_MIN_MEMBERS = 5;
export const POPULARITY_MIN_VIEWS = 25;
export const POPULARITY_WINDOW_DAYS = 30;
const HALF_LIFE_DAYS = 7;
const DAY = 86_400_000;

/** UTC day key used for view counters, e.g. "2026-11-09". */
export function dayKey(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}
/** Day keys of the window, today first. */
export function windowDays(now: number, days = POPULARITY_WINDOW_DAYS) {
  return Array.from({ length: days }, (_, index) => dayKey(now - index * DAY));
}
/**
 * Score from decayed member activity (already weighted in the database) plus unique visitors
 * per day (index 0 = today), each visitor-day worth one point and halving every seven days.
 */
export function popularityScore(activity: number, dailyViews: number[]) {
  const views = dailyViews.reduce(
    (sum, count, age) => sum + count * Math.pow(0.5, age / HALF_LIFE_DAYS),
    0,
  );
  return Math.round((Math.max(0, activity) + views) * 10) / 10;
}
export function popularityVisible(members: number, views: number) {
  return members >= POPULARITY_MIN_MEMBERS || views >= POPULARITY_MIN_VIEWS;
}
/** Competition ranks (1, 2, 2, 4) among visible titles with a positive score. */
export function popularityRanks(items: { id: string; score: number; visible: boolean }[]) {
  const ranked = items.filter((item) => item.visible && item.score > 0);
  ranked.sort((a, b) => b.score - a.score);
  const ranks = new Map<string, number>();
  ranked.forEach((item, index) => {
    const previous = ranked[index - 1];
    ranks.set(
      item.id,
      previous && previous.score === item.score ? ranks.get(previous.id)! : index + 1,
    );
  });
  return ranks;
}

/* ───────────── Analytical Site-Stats & Public User Rankings ───────────── */

export const ANALYTICS_CRON = '0 2 * * *';

/** Next scheduled 02:00 UTC analytical refresh after `now`. */
export function nextNightlyRefresh(now: number | Date = Date.now()): Date {
  const base = typeof now === 'number' ? new Date(now) : new Date(now.getTime());
  const next = new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), 2, 0, 0, 0),
  );
  if (next.getTime() <= base.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/** Standard competition ranks (1, 2, 2, 4) for positive values; 0 stays unranked (null). */
export function competitionRanks(items: { id: string; value: number }[]): Map<string, number> {
  const positive = items.filter((item) => item.value > 0);
  positive.sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));
  const ranks = new Map<string, number>();
  positive.forEach((item, index) => {
    const previous = positive[index - 1];
    ranks.set(
      item.id,
      previous && previous.value === item.value ? ranks.get(previous.id)! : index + 1,
    );
  });
  return ranks;
}

export interface UserRankingSignalRow {
  userId: string;
  watchMinutes: number;
  movieMinutes: number;
  tvMinutes: number;
  moviesCount: number;
  showsCount: number;
  episodesCount: number;
  entriesCount: number;
  ratingsCount: number;
  meanScore: number | null;
  reviewsCount: number;
  /** Not part of the view: the caller adds it from `UserAuraSignal` (contracts formula). */
  auraPoints?: number;
}

export interface ComputedUserRankingRow extends UserRankingSignalRow {
  auraPoints: number;
  auraRank: number | null;
  watchTimeRank: number | null;
  moviesRank: number | null;
  showsRank: number | null;
  episodesRank: number | null;
  ratingsRank: number | null;
  reviewsRank: number | null;
}

/** Computes competition ranks across all public ranking disciplines. */
export function computeUserRankingRows(rows: UserRankingSignalRow[]): ComputedUserRankingRow[] {
  const active = rows.filter(
    (row) =>
      (row.auraPoints ?? 0) > 0 ||
      row.watchMinutes > 0 ||
      row.moviesCount > 0 ||
      row.showsCount > 0 ||
      row.episodesCount > 0 ||
      row.ratingsCount > 0 ||
      row.reviewsCount > 0 ||
      row.entriesCount > 0,
  );
  const watchTimeRanks = competitionRanks(
    active.map((row) => ({ id: row.userId, value: row.watchMinutes })),
  );
  const moviesRanks = competitionRanks(
    active.map((row) => ({ id: row.userId, value: row.moviesCount })),
  );
  const showsRanks = competitionRanks(
    active.map((row) => ({ id: row.userId, value: row.showsCount })),
  );
  const episodesRanks = competitionRanks(
    active.map((row) => ({ id: row.userId, value: row.episodesCount })),
  );
  const ratingsRanks = competitionRanks(
    active.map((row) => ({ id: row.userId, value: row.ratingsCount })),
  );
  const reviewsRanks = competitionRanks(
    active.map((row) => ({ id: row.userId, value: row.reviewsCount })),
  );
  const auraRanks = competitionRanks(
    active.map((row) => ({ id: row.userId, value: row.auraPoints ?? 0 })),
  );
  return active.map((row) => ({
    ...row,
    auraPoints: row.auraPoints ?? 0,
    auraRank: auraRanks.get(row.userId) ?? null,
    watchTimeRank: watchTimeRanks.get(row.userId) ?? null,
    moviesRank: moviesRanks.get(row.userId) ?? null,
    showsRank: showsRanks.get(row.userId) ?? null,
    episodesRank: episodesRanks.get(row.userId) ?? null,
    ratingsRank: ratingsRanks.get(row.userId) ?? null,
    reviewsRank: reviewsRanks.get(row.userId) ?? null,
  }));
}

export interface RawDailySignalPoint {
  day: string;
  users: number;
  movieViews: number;
  episodeViews: number;
  minutes: number;
  entries: number;
  reviews: number;
  posts: number;
}

/** The last twelve UTC months as `YYYY-MM`, oldest first. */
function lastMonths(now: number) {
  const current = new Date(now);
  return Array.from({ length: 12 }, (_, index) =>
    new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - 11 + index, 15))
      .toISOString()
      .slice(0, 7),
  );
}

/**
 * Builds the 30-day daily series and 12-month monthly series (oldest first) from raw daily
 * aggregate rows, reconstructing cumulative `totalUsers` backwards from `usersTotal`.
 */
export function buildSiteStatsSeries(
  rows: RawDailySignalPoint[],
  usersTotal: number,
  now = Date.now(),
) {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const days365: RawDailySignalPoint[] = [];
  for (let offset = 365; offset >= 0; offset--) {
    const key = dayKey(now - offset * DAY);
    days365.push(
      byDay.get(key) ?? {
        day: key,
        users: 0,
        movieViews: 0,
        episodeViews: 0,
        minutes: 0,
        entries: 0,
        reviews: 0,
        posts: 0,
      },
    );
  }
  // Cumulative user total at the end of each day, reconstructed backwards from today's total.
  const cumulativeByDay = new Map<string, number>();
  let runningTotal = Math.max(0, usersTotal);
  for (let index = days365.length - 1; index >= 0; index--) {
    const point = days365[index]!;
    cumulativeByDay.set(point.day, runningTotal);
    runningTotal = Math.max(0, runningTotal - Math.max(0, point.users));
  }
  const daily = days365.slice(-30).map((point) => ({
    day: point.day,
    users: point.users,
    totalUsers: cumulativeByDay.get(point.day) ?? usersTotal,
    views: point.movieViews + point.episodeViews,
    movieViews: point.movieViews,
    episodeViews: point.episodeViews,
    minutes: point.minutes,
    entries: point.entries,
    reviews: point.reviews,
    posts: point.posts,
  }));
  const monthKeys = lastMonths(now);
  const monthBuckets = new Map(
    monthKeys.map((month) => [
      month,
      {
        month,
        users: 0,
        totalUsers: 0,
        views: 0,
        minutes: 0,
        entries: 0,
        reviews: 0,
        posts: 0,
      },
    ]),
  );
  for (const point of days365) {
    const bucket = monthBuckets.get(point.day.slice(0, 7));
    if (!bucket) continue;
    bucket.users += point.users;
    bucket.views += point.movieViews + point.episodeViews;
    bucket.minutes += point.minutes;
    bucket.entries += point.entries;
    bucket.reviews += point.reviews;
    bucket.posts += point.posts;
    bucket.totalUsers = cumulativeByDay.get(point.day) ?? usersTotal;
  }
  let previousTotal = runningTotal;
  const monthly = monthKeys.map((month) => {
    const bucket = monthBuckets.get(month)!;
    if (bucket.totalUsers === 0 && bucket.users === 0) bucket.totalUsers = previousTotal;
    previousTotal = bucket.totalUsers;
    return bucket;
  });
  return { daily, monthly };
}

/** One row of the anonymous `SiteStatsSignal` view (Postgres may hand counts back as strings). */
export interface SiteStatsSignalRow {
  usersTotal: number;
  users30d: number;
  publicUsers: number;
  mediaTotal: number;
  moviesCatalog: number;
  showsCatalog: number;
  episodesCatalog: number;
  entriesTotal: number;
  entries30d: number;
  movieEntries: number;
  tvEntries: number;
  favoritesTotal: number;
  movieViewsTotal: number;
  episodeViewsTotal: number;
  views30d: number;
  watchMinutesTotal: number;
  movieMinutesTotal: number;
  tvMinutesTotal: number;
  watchMinutes30d: number;
  ratingsTotal: number;
  meanScore: number | null;
  reviewsTotal: number;
  reviews30d: number;
  listsTotal: number;
  postsTotal: number;
  commentsTotal: number;
  scores: { bucket: number; count: number }[];
  statuses: { status: string; count: number; movies: number; shows: number }[];
  genres: { id: string; entries: number; meanScore: number | null }[];
}

const siteCounters = [
  'usersTotal',
  'users30d',
  'publicUsers',
  'mediaTotal',
  'moviesCatalog',
  'showsCatalog',
  'episodesCatalog',
  'entriesTotal',
  'entries30d',
  'movieEntries',
  'tvEntries',
  'favoritesTotal',
  'movieViewsTotal',
  'episodeViewsTotal',
  'views30d',
  'watchMinutesTotal',
  'movieMinutesTotal',
  'tvMinutesTotal',
  'watchMinutes30d',
  'ratingsTotal',
  'reviewsTotal',
  'reviews30d',
  'listsTotal',
  'postsTotal',
  'commentsTotal',
] as const;
type SiteCounter = (typeof siteCounters)[number];

const communityMetrics = [
  'lists',
  'routes',
  'parties',
  'circles',
  'communities',
  'posts',
  'comments',
  'reviews',
] as const;
const communityTotals = [
  ...communityMetrics,
  'officialLists',
  'routeSteps',
  'cinemaParties',
  'circleMembers',
  'communityMembers',
  'polls',
  'reviewComments',
  'bookReviews',
] as const;
type CommunityCounts = Record<(typeof communityMetrics)[number], number>;
/** The one row of the anonymous `SiteCommunitySignal` view. */
export type SiteCommunitySignalRow = Record<(typeof communityTotals)[number], number>;
/** One day of the anonymous `SiteCommunityDailySignal` view; days without anything are missing. */
export type SiteCommunityDailyRow = { day: string } & CommunityCounts;

const pickCounts = <K extends string>(keys: readonly K[], row: Partial<Record<K, unknown>> = {}) =>
  Object.fromEntries(keys.map((key) => [key, Number(row[key]) || 0])) as Record<K, number>;

/** Totals with the last 30 days and 12 months, as stored in `SiteStatsSnapshot.community`. */
export function buildSiteCommunityStats(
  totals: Partial<SiteCommunitySignalRow> | undefined,
  rows: SiteCommunityDailyRow[],
  now = Date.now(),
) {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const daily = Array.from({ length: 30 }, (_, index) => {
    const day = dayKey(now - (29 - index) * DAY);
    return { day, ...pickCounts(communityMetrics, byDay.get(day)) };
  });
  const monthly = lastMonths(now).map((month) => {
    const sum = { month, ...pickCounts(communityMetrics) };
    for (const row of rows)
      if (row.day.startsWith(month))
        for (const key of communityMetrics) sum[key] += Number(row[key]) || 0;
    return sum;
  });
  return { totals: pickCounts(communityTotals, totals), daily, monthly };
}
/** Null for a snapshot from before these numbers, which has to be refreshed. */
export function storedSiteCommunityStats(stored: unknown) {
  const value = (stored ?? {}) as Partial<ReturnType<typeof buildSiteCommunityStats>>;
  return value.totals && Array.isArray(value.daily) && Array.isArray(value.monthly)
    ? {
        totals: pickCounts(communityTotals, value.totals),
        daily: value.daily,
        monthly: value.monthly,
      }
    : null;
}

/**
 * Turns the aggregate views into the rows the API and the worker store, so both run the
 * exact same calculation. Only the database writes stay with the caller.
 */
export function buildAnalyticsRefresh(
  site: Partial<SiteStatsSignalRow> | undefined,
  community: ReturnType<typeof buildSiteCommunityStats>,
  dailyRows: RawDailySignalPoint[],
  rankingRows: UserRankingSignalRow[],
  now = Date.now(),
) {
  const counters = Object.fromEntries(
    siteCounters.map((key) => [key, Number(site?.[key]) || 0]),
  ) as Record<SiteCounter, number>;
  const meanScore =
    site?.meanScore === null || site?.meanScore === undefined ? null : Number(site.meanScore);
  const { daily, monthly } = buildSiteStatsSeries(dailyRows, counters.usersTotal, now);
  const ranked = computeUserRankingRows(
    rankingRows.map((row) => ({
      userId: row.userId,
      watchMinutes: Number(row.watchMinutes) || 0,
      movieMinutes: Number(row.movieMinutes) || 0,
      tvMinutes: Number(row.tvMinutes) || 0,
      moviesCount: Number(row.moviesCount) || 0,
      showsCount: Number(row.showsCount) || 0,
      episodesCount: Number(row.episodesCount) || 0,
      entriesCount: Number(row.entriesCount) || 0,
      ratingsCount: Number(row.ratingsCount) || 0,
      meanScore: row.meanScore === null ? null : Number(row.meanScore),
      reviewsCount: Number(row.reviewsCount) || 0,
      auraPoints: Number(row.auraPoints) || 0,
    })),
  );
  const updatedAt = new Date(now);
  const snapshot = {
    ...counters,
    meanScore,
    scores: site?.scores ?? [],
    statuses: site?.statuses ?? [],
    genres: site?.genres ?? [],
    daily,
    monthly,
    community,
    updatedAt,
  };
  const history = {
    usersTotal: counters.usersTotal,
    entriesTotal: counters.entriesTotal,
    movieViewsTotal: counters.movieViewsTotal,
    episodeViewsTotal: counters.episodeViewsTotal,
    watchMinutesTotal: counters.watchMinutesTotal,
    ratingsTotal: counters.ratingsTotal,
    reviewsTotal: counters.reviewsTotal,
    postsTotal: counters.postsTotal,
    updatedAt,
  };
  return {
    snapshot,
    history,
    ranked,
    day: new Date(dayKey(now) + 'T00:00:00.000Z'),
    updatedAt,
  };
}
