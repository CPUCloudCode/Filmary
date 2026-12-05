import type { PrismaClient } from './generated/client.js';

/**
 * Rebuilds `MediaStats` from the aggregate view `MediaStatsSignal` in one statement: titles
 * without public activity are removed, all others inserted or updated. Used by the worker
 * (hourly) and by the API once when the table is still empty.
 */
export async function refreshMediaStats(db: PrismaClient, now = new Date()) {
  return db.$executeRaw`
    WITH fresh AS MATERIALIZED (SELECT * FROM "MediaStatsSignal"),
    removed AS (
      DELETE FROM "MediaStats" s
      WHERE NOT EXISTS (SELECT 1 FROM fresh f WHERE f."mediaId" = s."mediaId")
    )
    INSERT INTO "MediaStats" (
      "mediaId", "type", "members", "watchers", "views", "ratings", "meanScore", "weightedScore",
      "favorites", "watchedRank", "scoreRank", "favoritesRank", "membersRank", "updatedAt"
    )
    SELECT
      "mediaId", "type", "members", "watchers", "views", "ratings", "meanScore", "weightedScore",
      "favorites", "watchedRank", "scoreRank", "favoritesRank", "membersRank", ${now}::timestamptz
    FROM fresh
    ON CONFLICT ("mediaId") DO UPDATE SET
      "type" = EXCLUDED."type",
      "members" = EXCLUDED."members",
      "watchers" = EXCLUDED."watchers",
      "views" = EXCLUDED."views",
      "ratings" = EXCLUDED."ratings",
      "meanScore" = EXCLUDED."meanScore",
      "weightedScore" = EXCLUDED."weightedScore",
      "favorites" = EXCLUDED."favorites",
      "watchedRank" = EXCLUDED."watchedRank",
      "scoreRank" = EXCLUDED."scoreRank",
      "favoritesRank" = EXCLUDED."favoritesRank",
      "membersRank" = EXCLUDED."membersRank",
      "updatedAt" = EXCLUDED."updatedAt"`;
}
