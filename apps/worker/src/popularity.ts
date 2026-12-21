import type { Redis } from 'ioredis';
import type { createDatabase } from '@taleshelf/database';
import { popularityRanks, popularityScore, popularityVisible, windowDays } from '@taleshelf/utils';

type Database = ReturnType<typeof createDatabase>;
type Signal = { mediaId: string; activity: number; members: number };

/**
 * Recomputes TaleShelf's popularity for every title with recent activity or visits. Reads only the
 * aggregate view (no user ids) and the anonymous per-day visitor counters.
 */
export async function refreshPopularity(db: Database, redis: Redis, now = Date.now()) {
  const signals = await db.$queryRaw<Signal[]>`
    SELECT "mediaId", "activity", "members" FROM "MediaPopularitySignal"`;
  const days = windowDays(now);
  const viewedPerDay = await Promise.all(days.map((day) => redis.smembers('pop:viewed:' + day)));
  const ids = new Set([...signals.map((row) => row.mediaId), ...viewedPerDay.flat()]);
  // Only titles that still exist; visitor counters may outlive a removed title.
  const known = new Set(
    (await db.media.findMany({ where: { id: { in: [...ids] } }, select: { id: true } })).map(
      (row) => row.id,
    ),
  );
  const byId = new Map(signals.map((row) => [row.mediaId, row]));
  const rows: { id: string; score: number; members: number; views: number; visible: boolean }[] =
    [];
  for (const id of known) {
    const pipeline = redis.pipeline();
    for (const day of days) pipeline.pfcount('pop:views:' + day + ':' + id);
    const daily = ((await pipeline.exec()) ?? []).map(([, value]) => Number(value) || 0);
    const signal = byId.get(id);
    const views = daily.reduce((sum, value) => sum + value, 0);
    const members = signal?.members ?? 0;
    rows.push({
      id,
      score: popularityScore(Number(signal?.activity ?? 0), daily),
      members,
      views,
      visible: popularityVisible(members, views),
    });
  }
  const ranks = popularityRanks(rows);
  const updatedAt = new Date(now);
  await db.$transaction([
    db.mediaPopularity.deleteMany({ where: { mediaId: { notIn: [...known] } } }),
    ...rows.map((row) =>
      db.mediaPopularity.upsert({
        where: { mediaId: row.id },
        create: {
          mediaId: row.id,
          score: row.score,
          members: row.members,
          views: row.views,
          rank: ranks.get(row.id) ?? null,
          updatedAt,
        },
        update: {
          score: row.score,
          members: row.members,
          views: row.views,
          rank: ranks.get(row.id) ?? null,
          updatedAt,
        },
      }),
    ),
  ]);
  return { titles: rows.length, ranked: ranks.size };
}
