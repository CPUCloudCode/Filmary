-- FAQ categories become a maintained catalogue with translations, FAQ get translations,
-- editorial content remembers who created it, and deleting someone else's content goes
-- through an approval (one admin or two other team members).

CREATE TABLE "SupportFaqCategory" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "SupportFaqCategory_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SupportFaqCategory_name_key" ON "SupportFaqCategory"("name");
ALTER TABLE "SupportFaqCategory" ADD CONSTRAINT "SupportFaqCategory_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing free-text categories, in the order they appeared.
INSERT INTO "SupportFaqCategory" ("id", "name", "position", "updatedAt")
SELECT gen_random_uuid(), "category", (row_number() OVER (ORDER BY min("position"), "category")) * 10, CURRENT_TIMESTAMP
FROM "SupportFaq"
GROUP BY "category";

ALTER TABLE "SupportFaq" ADD COLUMN "categoryId" UUID, ADD COLUMN "createdById" UUID;
UPDATE "SupportFaq" f SET "categoryId" = c."id" FROM "SupportFaqCategory" c WHERE c."name" = f."category";
ALTER TABLE "SupportFaq" ALTER COLUMN "categoryId" SET NOT NULL;
ALTER TABLE "SupportFaq" DROP COLUMN "category";
CREATE INDEX "SupportFaq_categoryId_idx" ON "SupportFaq"("categoryId");
ALTER TABLE "SupportFaq" ADD CONSTRAINT "SupportFaq_categoryId_fkey"
    FOREIGN KEY ("categoryId") REFERENCES "SupportFaqCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupportFaq" ADD CONSTRAINT "SupportFaq_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "RoadmapItem" ADD COLUMN "createdById" UUID;
ALTER TABLE "RoadmapItem" ADD CONSTRAINT "RoadmapItem_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Creators of existing entries, as far as the audit log knows them.
UPDATE "SupportFaq" f SET "createdById" = a."actorId"
FROM "StaffAudit" a WHERE a."action" = 'faq.create' AND a."target" = f."id"::text;
UPDATE "RoadmapItem" r SET "createdById" = a."actorId"
FROM "StaffAudit" a WHERE a."action" = 'roadmap.create' AND a."target" = r."id"::text;

CREATE TABLE "SupportFaqTranslation" (
    "faqId" UUID NOT NULL,
    "locale" VARCHAR(5) NOT NULL,
    "question" VARCHAR(200) NOT NULL,
    "answer" VARCHAR(10000) NOT NULL,
    "sourceHash" VARCHAR(64) NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "SupportFaqTranslation_pkey" PRIMARY KEY ("faqId", "locale"),
    CONSTRAINT "SupportFaqTranslation_locale_valid" CHECK ("locale" IN ('en', 'fr', 'es', 'it'))
);
ALTER TABLE "SupportFaqTranslation" ADD CONSTRAINT "SupportFaqTranslation_faqId_fkey"
    FOREIGN KEY ("faqId") REFERENCES "SupportFaq"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "StaffDeletionRequest" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "targetId" UUID NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "reason" VARCHAR(500) NOT NULL DEFAULT '',
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "requestedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(3),
    CONSTRAINT "StaffDeletionRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StaffDeletionRequest_kind_valid" CHECK ("kind" IN ('FAQ', 'FAQ_CATEGORY', 'ROADMAP')),
    CONSTRAINT "StaffDeletionRequest_status_valid"
        CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'))
);
CREATE INDEX "StaffDeletionRequest_status_kind_idx" ON "StaffDeletionRequest"("status", "kind");
-- At most one open request per entry.
CREATE UNIQUE INDEX "StaffDeletionRequest_pending_target"
    ON "StaffDeletionRequest"("kind", "targetId") WHERE "status" = 'PENDING';
ALTER TABLE "StaffDeletionRequest" ADD CONSTRAINT "StaffDeletionRequest_requestedById_fkey"
    FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "StaffDeletionVote" (
    "requestId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "approve" BOOLEAN NOT NULL,
    "admin" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffDeletionVote_pkey" PRIMARY KEY ("requestId", "userId")
);
ALTER TABLE "StaffDeletionVote" ADD CONSTRAINT "StaffDeletionVote_requestId_fkey"
    FOREIGN KEY ("requestId") REFERENCES "StaffDeletionRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StaffDeletionVote" ADD CONSTRAINT "StaffDeletionVote_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Decisions stay traceable: the app role cannot delete requests.
REVOKE DELETE ON "StaffDeletionRequest" FROM taleshelf_app;
