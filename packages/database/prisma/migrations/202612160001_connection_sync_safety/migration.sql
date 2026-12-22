ALTER TABLE "BookEntry"
  ADD COLUMN "hardcoverSnapshot" JSONB,
  ADD COLUMN "hardcoverReviewSnapshot" JSONB;
ALTER TABLE "BookGoal" ADD COLUMN "hardcoverSnapshot" JSONB;
ALTER TABLE "BookReview"
  ADD COLUMN "hardcoverSync" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "hardcoverReplaceVersion" VARCHAR(64),
  ADD CONSTRAINT "BookReview_hardcoverSync_check" CHECK ("hardcoverSync" IN ('INHERIT','OFF','EXPORT'));
ALTER TABLE "HardcoverConnection"
  ADD COLUMN "syncLibrary" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "syncRatings" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "libraryDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "ratingsDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "reviewsDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "listsDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "goalsDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "followsDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "conflictPolicy" VARCHAR(16) NOT NULL DEFAULT 'SKIP',
  ADD COLUMN "syncRemovals" BOOLEAN NOT NULL DEFAULT false,
  DROP CONSTRAINT "HardcoverConnection_values_check",
  ADD CONSTRAINT "HardcoverConnection_values_check" CHECK (
    "mode" IN ('OFF','IMPORT','EXPORT','TWO_WAY') AND "schedule" IN ('MANUAL','AUTO')
    AND "hardcoverUserId" > 0 AND jsonb_typeof("lastSyncSummary") = 'object'
    AND ("lastSyncStatus" IS NULL OR "lastSyncStatus" IN ('OK','PARTIAL','FAILED'))
    AND "libraryDirection" IN ('INHERIT','IMPORT','EXPORT','TWO_WAY')
    AND "ratingsDirection" IN ('INHERIT','IMPORT','EXPORT','TWO_WAY')
    AND "reviewsDirection" IN ('INHERIT','IMPORT','EXPORT','TWO_WAY')
    AND "listsDirection" IN ('INHERIT','IMPORT','EXPORT','TWO_WAY')
    AND "goalsDirection" IN ('INHERIT','IMPORT','EXPORT','TWO_WAY')
    AND "followsDirection" IN ('INHERIT','IMPORT','EXPORT','TWO_WAY')
    AND "conflictPolicy" IN ('SKIP','TALESHELF','HARDCOVER'));
