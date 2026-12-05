-- 0.18: author pages, change history with one restorable version, character pictures.

CREATE TABLE "BookAuthor" (
  "id" UUID NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "nameKey" VARCHAR(200) NOT NULL,
  "hardcoverId" INTEGER,
  "slug" VARCHAR(200),
  "bio" TEXT NOT NULL DEFAULT '',
  "photoUrl" VARCHAR(1000),
  "bornYear" INTEGER,
  "diedYear" INTEGER,
  "location" VARCHAR(200),
  "website" VARCHAR(500),
  "translations" JSONB NOT NULL DEFAULT '{}',
  "fieldSources" JSONB NOT NULL DEFAULT '{}',
  "localFields" JSONB NOT NULL DEFAULT '{}',
  "lockedFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "sourceData" JSONB NOT NULL DEFAULT '{}',
  "revision" INTEGER NOT NULL DEFAULT 1,
  "fetchedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookAuthor_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BookAuthor_values_check" CHECK (
    length(btrim("name")) > 0 AND length("bio") <= 10000 AND "revision" > 0
    AND jsonb_typeof("translations") = 'object' AND jsonb_typeof("fieldSources") = 'object'
    AND jsonb_typeof("localFields") = 'object'
    AND ("photoUrl" IS NULL OR "photoUrl" ~ '^https://'
      OR "photoUrl" ~ '^/api/books/covers/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    AND ("website" IS NULL OR "website" ~ '^https://'))
);
CREATE UNIQUE INDEX "BookAuthor_nameKey_key" ON "BookAuthor"("nameKey");
CREATE UNIQUE INDEX "BookAuthor_hardcoverId_key" ON "BookAuthor"("hardcoverId");

CREATE TABLE "BookWorkAuthor" (
  "workId" UUID NOT NULL,
  "authorId" UUID NOT NULL,
  "position" INTEGER NOT NULL,
  CONSTRAINT "BookWorkAuthor_pkey" PRIMARY KEY ("workId", "authorId")
);
CREATE INDEX "BookWorkAuthor_authorId_idx" ON "BookWorkAuthor"("authorId");
ALTER TABLE "BookWorkAuthor" ADD CONSTRAINT "BookWorkAuthor_workId_fkey" FOREIGN KEY ("workId") REFERENCES "BookWork"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BookWorkAuthor" ADD CONSTRAINT "BookWorkAuthor_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "BookAuthor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing works: one author page per normalized name (same rule as authorKey() in the app).
INSERT INTO "BookAuthor" ("id", "name", "nameKey")
SELECT gen_random_uuid(), min(btrim(name)), key
FROM (
  SELECT name, lower(regexp_replace(btrim(normalize(name, NFKC)), '\s+', ' ', 'g')) AS key
  FROM "BookWork", unnest("authors") AS name
) names
WHERE key <> ''
GROUP BY key
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "BookWorkAuthor" ("workId", "authorId", "position")
SELECT w."id", a."id", min(t.position)::int
FROM "BookWork" w
CROSS JOIN LATERAL unnest(w."authors") WITH ORDINALITY AS t(name, position)
JOIN "BookAuthor" a ON a."nameKey" = lower(regexp_replace(btrim(normalize(t.name, NFKC)), '\s+', ' ', 'g'))
GROUP BY w."id", a."id"
ON CONFLICT DO NOTHING;

ALTER TABLE "BookContribution"
  ADD COLUMN "bookAuthorId" UUID,
  ADD COLUMN "snapshot" JSONB,
  ADD COLUMN "revertedAt" TIMESTAMPTZ(3),
  ADD COLUMN "targetId" UUID;
ALTER TABLE "BookContribution" ADD CONSTRAINT "BookContribution_bookAuthorId_fkey" FOREIGN KEY ("bookAuthorId") REFERENCES "BookAuthor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BookContribution" ADD CONSTRAINT "BookContribution_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "BookContribution"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "BookContribution_workId_status_resolvedAt_idx" ON "BookContribution"("workId", "status", "resolvedAt");
CREATE INDEX "BookContribution_bookAuthorId_status_resolvedAt_idx" ON "BookContribution"("bookAuthorId", "status", "resolvedAt");
ALTER TABLE "BookContribution" DROP CONSTRAINT "BookContribution_values_check";
ALTER TABLE "BookContribution" ADD CONSTRAINT "BookContribution_values_check" CHECK (
  kind IN ('CREATE','EDIT_WORK','EDIT_EDITION','ADD_EDITION','EDIT_BOOK','EDIT_AUTHOR','RESTORE')
  AND "schemaVersion" = 1
  AND status IN ('DRAFT','PENDING','CHANGES_REQUESTED','APPROVED','REJECTED','WITHDRAWN')
  AND jsonb_typeof(payload) = 'object'
  AND ("appliedPayload" IS NULL OR jsonb_typeof("appliedPayload") = 'object')
  AND ("snapshot" IS NULL OR jsonb_typeof("snapshot") = 'object')
  AND revision > 0
  AND (kind IN ('CREATE','EDIT_AUTHOR','RESTORE') OR "workId" IS NOT NULL)
  AND (kind <> 'EDIT_EDITION' OR "editionId" IS NOT NULL)
  AND (kind <> 'EDIT_AUTHOR' OR "bookAuthorId" IS NOT NULL)
  AND (kind <> 'RESTORE' OR "targetId" IS NOT NULL OR status <> 'PENDING')
  AND (status IN ('DRAFT','PENDING','CHANGES_REQUESTED') OR "resolvedAt" IS NOT NULL)
  AND (status = 'DRAFT' OR "submittedAt" IS NOT NULL));

ALTER TABLE "BookCoverUpload" ADD COLUMN "kind" VARCHAR(16) NOT NULL DEFAULT 'COVER';
ALTER TABLE "BookCoverUpload" ADD CONSTRAINT "BookCoverUpload_kind_check"
  CHECK ("kind" IN ('COVER','CHARACTER','AUTHOR'));
