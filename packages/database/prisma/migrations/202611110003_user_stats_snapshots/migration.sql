-- Precomputed personal statistics. Every change to a user's entries or viewings bumps
-- "UserStatsVersion" (statement-level triggers, so bulk writes bump once); a snapshot is only
-- served while its version, calendar day and time zone still match.
CREATE TABLE "UserStatsVersion" (
  "userId" UUID NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 0,
  "changedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserStatsVersion_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "UserStatsVersion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "UserStatsSnapshot" (
  "userId" UUID NOT NULL,
  "variant" VARCHAR(48) NOT NULL,
  "version" INTEGER NOT NULL,
  "day" VARCHAR(10) NOT NULL,
  "timezone" VARCHAR(64) NOT NULL,
  "data" JSONB NOT NULL,
  "computedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserStatsSnapshot_pkey" PRIMARY KEY ("userId", "variant"),
  CONSTRAINT "UserStatsSnapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE FUNCTION taleshelf_stats_touch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Rows removed by an account deletion cascade belong to a user that no longer exists.
  INSERT INTO "UserStatsVersion" ("userId", "version", "changedAt")
  SELECT DISTINCT c."userId", 1, now() FROM changed_rows c
  WHERE EXISTS (SELECT 1 FROM "User" u WHERE u."id" = c."userId")
  ON CONFLICT ("userId") DO UPDATE
    SET "version" = "UserStatsVersion"."version" + 1, "changedAt" = now();
  RETURN NULL;
END $$;

CREATE TRIGGER entry_stats_insert AFTER INSERT ON "UserMediaEntry"
  REFERENCING NEW TABLE AS changed_rows FOR EACH STATEMENT EXECUTE FUNCTION taleshelf_stats_touch();
CREATE TRIGGER entry_stats_update AFTER UPDATE ON "UserMediaEntry"
  REFERENCING NEW TABLE AS changed_rows FOR EACH STATEMENT EXECUTE FUNCTION taleshelf_stats_touch();
CREATE TRIGGER entry_stats_delete AFTER DELETE ON "UserMediaEntry"
  REFERENCING OLD TABLE AS changed_rows FOR EACH STATEMENT EXECUTE FUNCTION taleshelf_stats_touch();
CREATE TRIGGER watch_stats_insert AFTER INSERT ON "WatchEvent"
  REFERENCING NEW TABLE AS changed_rows FOR EACH STATEMENT EXECUTE FUNCTION taleshelf_stats_touch();
CREATE TRIGGER watch_stats_update AFTER UPDATE ON "WatchEvent"
  REFERENCING NEW TABLE AS changed_rows FOR EACH STATEMENT EXECUTE FUNCTION taleshelf_stats_touch();
CREATE TRIGGER watch_stats_delete AFTER DELETE ON "WatchEvent"
  REFERENCING OLD TABLE AS changed_rows FOR EACH STATEMENT EXECUTE FUNCTION taleshelf_stats_touch();
