import { mediaCard, type MediaRecord } from '@taleshelf/metadata';
import type { LibraryEntry, Progress, SeasonProgress, TrackingStatus } from '@taleshelf/contracts';
import { criteriaOf } from '@taleshelf/contracts';
import type { PrismaClient } from '../platform.js';
import { refSelect, toRef } from '../users/access.js';

export function isoDay(value: Date | null | undefined) {
  return value ? value.toISOString().slice(0, 10) : null;
}
export function dayDate(value: string | null | undefined) {
  return value ? new Date(value + 'T00:00:00.000Z') : null;
}
/**
 * List status after progress changed (AniList-like automation). Watching anything puts a planned,
 * paused or dropped title back to watching; a new episode of a completed series that is not
 * finished (a new season of a running show) does too. Every aired regular episode seen completes
 * the series (also a running one), which counts a rewatch; removing progress below the total
 * reopens a completed series.
 */
export function seriesStatus(
  current: TrackingStatus | null,
  change: {
    increased: boolean;
    backfill: boolean;
    /** Every aired regular episode seen. */
    finished: boolean;
    watched: number;
    total: number | null;
  },
) {
  let status = current;
  if (
    change.increased &&
    (status === null || status === 'PLANNING' || status === 'ON_HOLD' || status === 'DROPPED')
  )
    status = 'WATCHING';
  if (change.increased && !change.backfill && status === 'COMPLETED' && !change.finished)
    status = 'WATCHING';
  const completes = change.finished && (status === 'WATCHING' || status === 'REWATCHING');
  const rewatch = completes && status === 'REWATCHING';
  if (completes) status = 'COMPLETED';
  if (!change.increased && status === 'COMPLETED' && change.total && change.watched < change.total)
    status = 'WATCHING';
  return { status, completes, rewatch };
}
/**
 * What setting the progress to the first `target.length` aired episodes changes. Every added
 * episode is a viewing of now, also when the progress jumps ahead: dates can be corrected later in
 * the diary. `target` is in episode order; `seen` are the regular episodes already marked.
 */
export function progressChanges(target: string[], seen: Iterable<string>) {
  const have = new Set(seen);
  const wanted = new Set(target);
  return {
    remove: [...have].filter((id) => !wanted.has(id)),
    watchedNow: target.filter((id) => !have.has(id)),
  };
}
/** Calendar day in the user's timezone as YYYY-MM-DD. */
export function localDay(timezone: string, at = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}
/**
 * Entries that are not snoozed today in the owner's time zone: the snooze date is the day the
 * title comes back, so it is hidden while that day lies in the future.
 */
export async function notSnoozed(db: PrismaClient, userId: string) {
  const today = dayDate(localDay(await userTimezone(db, userId)))!;
  return { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: today } }] };
}
/**
 * Waiting strategy: own series marked "wait for the season" whose next season to watch (first
 * regular season with unseen or missing episodes) has not fully aired yet. The value is the
 * day its last episode airs when all episodes are known and dated, else null. Seasons without
 * imported episodes are unknown and never hold a series back.
 */
export async function waitingSeries(db: PrismaClient, userId: string, mediaIds: string[]) {
  const result = new Map<string, string | null>();
  if (!mediaIds.length) return result;
  const today = localDay(await userTimezone(db, userId));
  const rows = await db.$queryRaw<{ mediaId: string; until: Date | null }[]>`
    SELECT "mediaId", "until"
    FROM taleshelf_waiting_series(${userId}::uuid, ${mediaIds}::uuid[], ${today}::date)`;
  for (const row of rows)
    result.set(row.mediaId, row.until ? row.until.toISOString().slice(0, 10) : null);
  return result;
}
export async function userTimezone(db: PrismaClient, userId: string) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { timezone: true } });
  return user?.timezone ?? 'UTC';
}
/** Denominator of the progress: aired regular episodes; season summaries until imported. */
export async function regularTotals(db: PrismaClient, mediaIds: string[]) {
  const totals = new Map<string, number | null>();
  if (mediaIds.length === 0) return totals;
  const [media, seasons, aired] = await Promise.all([
    db.media.findMany({
      where: { id: { in: mediaIds } },
      select: { id: true, type: true, episodeCount: true },
    }),
    db.season.findMany({
      where: { mediaId: { in: mediaIds }, number: { gt: 0 } },
      select: { id: true, mediaId: true, episodeCount: true, episodesImportedAt: true },
    }),
    db.episode.groupBy({
      by: ['seasonId'],
      where: {
        mediaId: { in: mediaIds },
        season: { number: { gt: 0 } },
        airDate: { lte: new Date() },
      },
      _count: { _all: true },
    }),
  ]);
  const airedBySeason = new Map(aired.map((row) => [row.seasonId, row._count._all]));
  for (const item of media) {
    if (item.type !== 'TV') continue;
    const own = seasons.filter((season) => season.mediaId === item.id);
    totals.set(
      item.id,
      own.length
        ? own.reduce(
            (sum, season) =>
              sum +
              (season.episodesImportedAt
                ? (airedBySeason.get(season.id) ?? 0)
                : (season.episodeCount ?? 0)),
            0,
          )
        : item.episodeCount,
    );
  }
  return totals;
}
/**
 * Per-season split of the progress denominator (same counting as `regularTotals`), so a
 * position like "season 6, episode 8" can be converted to and from an episode count.
 */
export async function seasonBreakdown(
  db: PrismaClient,
  mediaId: string,
): Promise<SeasonProgress[]> {
  const [seasons, aired] = await Promise.all([
    db.season.findMany({
      where: { mediaId, number: { gt: 0 } },
      orderBy: { number: 'asc' },
      select: { id: true, number: true, episodeCount: true, episodesImportedAt: true },
    }),
    db.episode.groupBy({
      by: ['seasonId'],
      where: { mediaId, season: { number: { gt: 0 } }, airDate: { lte: new Date() } },
      _count: { _all: true },
    }),
  ]);
  const airedBySeason = new Map(aired.map((row) => [row.seasonId, row._count._all]));
  return seasons
    .map((season) => ({
      season: season.number,
      episodes: season.episodesImportedAt
        ? (airedBySeason.get(season.id) ?? 0)
        : (season.episodeCount ?? 0),
    }))
    .filter((season) => season.episodes > 0);
}
export async function watchedCounts(db: PrismaClient, userId: string, mediaIds: string[]) {
  const counts = new Map<string, number>();
  if (mediaIds.length === 0) return counts;
  const rows = await db.episodeProgress.findMany({
    where: { userId, episode: { mediaId: { in: mediaIds }, season: { number: { gt: 0 } } } },
    select: { episode: { select: { mediaId: true } } },
  });
  for (const row of rows)
    counts.set(row.episode.mediaId, (counts.get(row.episode.mediaId) ?? 0) + 1);
  return counts;
}
export async function movieWatchCounts(db: PrismaClient, userId: string, mediaIds: string[]) {
  if (mediaIds.length === 0) return new Map<string, number>();
  const rows = await db.watchEvent.groupBy({
    by: ['mediaId'],
    where: { userId, mediaId: { in: mediaIds }, episodeId: null },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.mediaId, row._count._all]));
}
export async function progressFor(
  db: PrismaClient,
  userId: string,
  mediaId: string,
): Promise<Progress> {
  const [totals, watched] = await Promise.all([
    regularTotals(db, [mediaId]),
    watchedCounts(db, userId, [mediaId]),
  ]);
  const total = totals.get(mediaId) ?? null;
  const count = watched.get(mediaId) ?? 0;
  return { watched: count, total: total === null ? null : Math.max(total, count) };
}
type EntryRecord = {
  id: string;
  mediaId: string;
  status: TrackingStatus | null;
  rating: number | null;
  favorite: boolean;
  rewatchCount: number;
  priority: number;
  snoozedUntil: Date | null;
  plannedAt: Date | null;
  bingeWait: boolean;
  tags: string[];
  withFriends: string[];
  withNames: string[];
  notes: string;
  /** Stored JSON; read through `criteriaOf`. */
  criteria: unknown;
  visibility: 'PRIVATE' | 'FOLLOWERS' | 'PUBLIC';
  criteriaVisibility: 'PRIVATE' | 'FOLLOWERS' | 'PUBLIC' | null;
  notesVisibility: 'PRIVATE' | 'FOLLOWERS' | 'PUBLIC' | null;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};
export function serializeEntry(
  entry: EntryRecord,
  media?: MediaRecord,
  genres?: Map<string, string>,
): Omit<LibraryEntry, 'media'> & { media?: LibraryEntry['media'] } {
  return {
    id: entry.id,
    mediaId: entry.mediaId,
    status: entry.status,
    rating: entry.rating,
    favorite: entry.favorite,
    rewatchCount: entry.rewatchCount,
    priority: Math.min(3, Math.max(0, entry.priority)) as LibraryEntry['priority'],
    snoozedUntil: isoDay(entry.snoozedUntil),
    plannedAt: entry.plannedAt?.toISOString() ?? null,
    bingeWait: entry.bingeWait,
    tags: entry.tags,
    // Friends are resolved to profiles by `withCompanions`.
    companions: { friends: [], names: entry.withNames },
    criteria: criteriaOf(entry.criteria),
    notes: entry.notes,
    criteriaVisibility: entry.criteriaVisibility,
    notesVisibility: entry.notesVisibility,
    visibility: entry.visibility,
    startedAt: isoDay(entry.startedAt),
    completedAt: isoDay(entry.completedAt),
    createdAt: entry.createdAt.toISOString(),
    updatedAt: entry.updatedAt.toISOString(),
    ...(media ? { media: mediaCard(media, genres) } : {}),
  };
}
/**
 * Resolves the companion friends of serialized entries (same order as `records`). Accounts that
 * no longer exist simply drop out.
 */
export async function withCompanions<T extends { companions: LibraryEntry['companions'] }>(
  db: PrismaClient,
  rows: T[],
  records: { withFriends: string[] }[],
): Promise<T[]> {
  const ids = [...new Set(records.flatMap((record) => record.withFriends))];
  if (!ids.length) return rows;
  const users = await db.user.findMany({ where: { id: { in: ids } }, select: refSelect });
  const refs = new Map(users.map((user) => [user.id, toRef(user)]));
  return rows.map((row, index) => ({
    ...row,
    companions: {
      ...row.companions,
      friends: (records[index]?.withFriends ?? []).flatMap((id) => refs.get(id) ?? []),
    },
  }));
}
/** One own entry for the API, companions included. */
export async function entryOut(db: PrismaClient, entry: EntryRecord) {
  return (await withCompanions(db, [serializeEntry(entry)], [entry]))[0]!;
}
/** Attaches progress (series) and watch counts (films) to library rows. */
export async function withProgress(
  db: PrismaClient,
  userId: string,
  entries: (EntryRecord & { media: MediaRecord })[],
  genres?: Map<string, string>,
): Promise<LibraryEntry[]> {
  const tvIds = entries.filter((entry) => entry.media.type === 'TV').map((entry) => entry.mediaId);
  const movieIds = entries
    .filter((entry) => entry.media.type === 'MOVIE')
    .map((entry) => entry.mediaId);
  const [totals, watched, views] = await Promise.all([
    regularTotals(db, tvIds),
    watchedCounts(db, userId, tvIds),
    movieWatchCounts(db, userId, movieIds),
  ]);
  const rows = entries.map((entry) => {
    const base = serializeEntry(entry, entry.media, genres) as LibraryEntry;
    if (entry.media.type === 'TV') {
      const total = totals.get(entry.mediaId) ?? null;
      const count = watched.get(entry.mediaId) ?? 0;
      return {
        ...base,
        progress: { watched: count, total: total === null ? null : Math.max(total, count) },
      };
    }
    return { ...base, watchCount: views.get(entry.mediaId) ?? 0 };
  });
  return withCompanions(db, rows, entries);
}
