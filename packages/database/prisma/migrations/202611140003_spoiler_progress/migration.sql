-- Progress-based spoiler protection (F02, first version).
-- Personal switch: hide titles, descriptions and stills of unseen episodes of own tracked series.
ALTER TABLE "User" ADD COLUMN "episodeShield" BOOLEAN NOT NULL DEFAULT false;

-- Reviews of series can require an episode ("spoilers up to S02E04"); both parts or neither.
ALTER TABLE "Review"
  ADD COLUMN "spoilerSeason" INTEGER,
  ADD COLUMN "spoilerEpisode" INTEGER,
  ADD CONSTRAINT "Review_spoilerMark_check" CHECK (
    ("spoilerSeason" IS NULL AND "spoilerEpisode" IS NULL)
    OR ("spoilerSeason" BETWEEN 1 AND 999 AND "spoilerEpisode" BETWEEN 1 AND 9999)
  );

-- Community posts mark the requirement per referenced series; every requirement must be met.
ALTER TABLE "CommunityReference"
  ADD COLUMN "spoilerSeason" INTEGER,
  ADD COLUMN "spoilerEpisode" INTEGER,
  ADD CONSTRAINT "CommunityReference_spoilerMark_check" CHECK (
    ("spoilerSeason" IS NULL AND "spoilerEpisode" IS NULL)
    OR ("mediaId" IS NOT NULL AND "postId" IS NOT NULL
        AND "spoilerSeason" BETWEEN 1 AND 999 AND "spoilerEpisode" BETWEEN 1 AND 9999)
  );
