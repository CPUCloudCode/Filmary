-- Comments can presuppose a later episode than their thread; replies inherit it (API rule).
ALTER TABLE "CommunityComment"
  ADD COLUMN "spoilerMediaId" UUID REFERENCES "Media"("id") ON DELETE RESTRICT,
  ADD COLUMN "spoilerSeason" INTEGER,
  ADD COLUMN "spoilerEpisode" INTEGER,
  ADD CONSTRAINT "CommunityComment_spoilerMark_check" CHECK (
    ("spoilerMediaId" IS NULL AND "spoilerSeason" IS NULL AND "spoilerEpisode" IS NULL)
    OR ("spoilerMediaId" IS NOT NULL
        AND "spoilerSeason" BETWEEN 1 AND 999 AND "spoilerEpisode" BETWEEN 1 AND 9999)
  );
CREATE INDEX "CommunityComment_spoilerMediaId_idx" ON "CommunityComment" ("spoilerMediaId")
  WHERE "spoilerMediaId" IS NOT NULL;

ALTER TABLE "ReviewComment"
  ADD COLUMN "spoilerSeason" INTEGER,
  ADD COLUMN "spoilerEpisode" INTEGER,
  ADD CONSTRAINT "ReviewComment_spoilerMark_check" CHECK (
    ("spoilerSeason" IS NULL AND "spoilerEpisode" IS NULL)
    OR ("spoilerSeason" BETWEEN 1 AND 999 AND "spoilerEpisode" BETWEEN 1 AND 9999)
  );
