import type { createDatabase } from '@taleshelf/database';
import {
  buildAnalyticsRefresh,
  type RawDailySignalPoint,
  type SiteStatsSignalRow,
  type UserRankingSignalRow,
} from '@taleshelf/utils';

type Database = ReturnType<typeof createDatabase>;
type DistributionRow = { metric: string; population: number; thresholds: number[] };

/**
 * Populates the analytical tables (`SiteStatsSnapshot`, `SiteStatsHistory`, `UserRanking`) from
 * the read-only aggregate views (`SiteStatsSignal`, `SiteStatsDailySignal`, `UserRankingSignal`).
 * The worker never queries personal tables directly.
 */
export async function refreshAnalytics(db: Database, now = Date.now()) {
  const [siteRows, dailyRows, rankingRows, distributions] = await Promise.all([
    db.$queryRaw<SiteStatsSignalRow[]>`SELECT * FROM "SiteStatsSignal"`,
    db.$queryRaw<RawDailySignalPoint[]>`SELECT * FROM "SiteStatsDailySignal"`,
    db.$queryRaw<UserRankingSignalRow[]>`SELECT * FROM "UserRankingSignal"`,
    // Anonymous percentile limits for "compared with Taleshelf members" (no user ids).
    db.$queryRaw<DistributionRow[]>`SELECT * FROM "StatsDistributionSignal"`,
  ]);
  const { snapshot, history, ranked, day, updatedAt } = buildAnalyticsRefresh(
    siteRows[0],
    dailyRows,
    rankingRows,
    now,
  );
  const rankedIds = ranked.map((row) => row.userId);
  const metrics = distributions.map((row) => row.metric);
  await db.$transaction([
    db.statsDistribution.deleteMany({
      where: metrics.length ? { metric: { notIn: metrics } } : {},
    }),
    ...distributions.map((row) => {
      const data = { population: row.population, thresholds: row.thresholds, updatedAt };
      return db.statsDistribution.upsert({
        where: { metric: row.metric },
        create: { metric: row.metric, ...data },
        update: data,
      });
    }),
    db.siteStatsSnapshot.upsert({
      where: { id: 'global' },
      create: { id: 'global', ...snapshot },
      update: snapshot,
    }),
    db.siteStatsHistory.upsert({
      where: { day },
      create: { day, ...history },
      update: history,
    }),
    db.userRanking.deleteMany({
      where: rankedIds.length ? { userId: { notIn: rankedIds } } : {},
    }),
    ...ranked.map((row) =>
      db.userRanking.upsert({
        where: { userId: row.userId },
        create: { ...row, updatedAt },
        update: { ...row, updatedAt },
      }),
    ),
  ]);
  return {
    users: snapshot.usersTotal,
    entries: snapshot.entriesTotal,
    watchMinutes: snapshot.watchMinutesTotal,
    rankedUsers: ranked.length,
    distributions: distributions.length,
  };
}
