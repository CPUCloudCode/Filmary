-- 0.14: multiple book sources, richer book fields and contribution drafts. Additive only.
ALTER TABLE "BookWork"
  ADD COLUMN "subtitle" VARCHAR(500),
  ADD COLUMN "seriesName" VARCHAR(200),
  ADD COLUMN "seriesPosition" VARCHAR(16),
  ADD COLUMN "characters" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "coverUrl" VARCHAR(1000),
  ADD COLUMN "fieldSources" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "sourcesSyncedAt" TIMESTAMPTZ(3),
  ADD CONSTRAINT "BookWork_sources_check" CHECK (
    jsonb_typeof("characters") = 'array' AND jsonb_array_length("characters") <= 80
    AND jsonb_typeof("fieldSources") = 'object'
    AND ("coverUrl" IS NULL OR "coverUrl" ~ '^https://')
    AND ("seriesPosition" IS NULL OR "seriesName" IS NOT NULL));

ALTER TABLE "BookEdition"
  ADD COLUMN "subtitle" VARCHAR(500),
  ADD COLUMN "description" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "coverUrl" VARCHAR(1000),
  ADD COLUMN "fieldSources" JSONB NOT NULL DEFAULT '{}',
  ADD CONSTRAINT "BookEdition_sources_check" CHECK (
    length("description") <= 20000 AND jsonb_typeof("fieldSources") = 'object'
    AND ("coverUrl" IS NULL OR "coverUrl" ~ '^https://'));

CREATE TABLE "BookSource" (
  "id" UUID NOT NULL,
  "provider" VARCHAR(16) NOT NULL,
  "externalId" VARCHAR(64) NOT NULL,
  "workExternalId" VARCHAR(64),
  "workId" UUID NOT NULL,
  "editionId" UUID,
  "payload" JSONB NOT NULL,
  "fetchedAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookSource_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BookSource_values_check" CHECK (
    "provider" IN ('openlibrary','dnb','hardcover','googlebooks')
    AND "externalId" ~ '^[A-Za-z0-9_.:-]{1,64}$'
    AND jsonb_typeof("payload") = 'object')
);
CREATE UNIQUE INDEX "BookSource_provider_externalId_key" ON "BookSource"("provider", "externalId");
CREATE INDEX "BookSource_provider_workExternalId_idx" ON "BookSource"("provider", "workExternalId");
CREATE INDEX "BookSource_workId_idx" ON "BookSource"("workId");
CREATE INDEX "BookSource_editionId_idx" ON "BookSource"("editionId");
CREATE INDEX "BookSource_expiresAt_idx" ON "BookSource"("expiresAt");
ALTER TABLE "BookSource" ADD CONSTRAINT "BookSource_workId_fkey" FOREIGN KEY ("workId") REFERENCES "BookWork"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BookSource" ADD CONSTRAINT "BookSource_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "BookEdition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Drafts: only visible to their author, resolved only once submitted and decided.
ALTER TABLE "BookContribution"
  ADD COLUMN "appliedPayload" JSONB,
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "submittedAt" TIMESTAMPTZ(3);
UPDATE "BookContribution" SET "submittedAt" = "createdAt", "updatedAt" = COALESCE("resolvedAt", "createdAt");
ALTER TABLE "BookContribution" DROP CONSTRAINT "BookContribution_values_check";
ALTER TABLE "BookContribution" ADD CONSTRAINT "BookContribution_values_check" CHECK (
  kind IN ('CREATE','EDIT_WORK','EDIT_EDITION','ADD_EDITION') AND "schemaVersion" = 1
  AND status IN ('DRAFT','PENDING','APPROVED','REJECTED','WITHDRAWN') AND jsonb_typeof(payload) = 'object'
  AND ("appliedPayload" IS NULL OR jsonb_typeof("appliedPayload") = 'object')
  AND revision > 0
  AND (kind = 'CREATE' OR "workId" IS NOT NULL)
  AND (kind <> 'EDIT_EDITION' OR "editionId" IS NOT NULL)
  AND (status IN ('DRAFT','PENDING') OR "resolvedAt" IS NOT NULL)
  AND (status = 'DRAFT' OR "submittedAt" IS NOT NULL));
CREATE INDEX "BookContribution_authorId_status_idx" ON "BookContribution"("authorId", "status");
