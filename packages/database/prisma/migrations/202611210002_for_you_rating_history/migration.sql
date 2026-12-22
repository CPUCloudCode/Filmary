-- 1) "Für dich": TMDB recommendation edges between stored titles, plus private steering.
ALTER TABLE "Media" ADD COLUMN "linksAt" TIMESTAMPTZ(3);
CREATE TABLE "MediaLink" (
  "sourceId" UUID NOT NULL REFERENCES "Media"("id") ON DELETE CASCADE,
  "targetId" UUID NOT NULL REFERENCES "Media"("id") ON DELETE CASCADE,
  "rank" SMALLINT NOT NULL,
  CONSTRAINT "MediaLink_pkey" PRIMARY KEY ("sourceId", "targetId")
);
CREATE INDEX "MediaLink_targetId_idx" ON "MediaLink" ("targetId");

CREATE TABLE "ForYouFeedback" (
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "mediaId" UUID NOT NULL REFERENCES "Media"("id") ON DELETE CASCADE,
  "kind" VARCHAR(8) NOT NULL CHECK ("kind" IN ('HIDE', 'SNOOZE')),
  "untilDay" DATE,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "ForYouFeedback_pkey" PRIMARY KEY ("userId", "mediaId"),
  CHECK (("kind" = 'SNOOZE') = ("untilDay" IS NOT NULL))
);
CREATE TABLE "ForYouMute" (
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "kind" VARCHAR(8) NOT NULL CHECK ("kind" IN ('SEED', 'GENRE')),
  "key" VARCHAR(40) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "ForYouMute_pkey" PRIMARY KEY ("userId", "kind", "key")
);

-- 2) Own rating history ("früher 9, heute 7").
CREATE TABLE "RatingChange" (
  "id" UUID NOT NULL PRIMARY KEY,
  "entryId" UUID NOT NULL REFERENCES "UserMediaEntry"("id") ON DELETE CASCADE,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "mediaId" UUID NOT NULL REFERENCES "Media"("id") ON DELETE CASCADE,
  "rating" INTEGER,
  "previous" INTEGER,
  "kind" VARCHAR(12) NOT NULL
    CHECK ("kind" IN ('BASELINE', 'FIRST', 'CHANGE', 'AFTER_WATCH', 'REMOVED')),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "RatingChange_entryId_createdAt_idx" ON "RatingChange" ("entryId", "createdAt");
CREATE INDEX "RatingChange_userId_createdAt_idx" ON "RatingChange" ("userId", "createdAt");
CREATE INDEX "RatingChange_mediaId_idx" ON "RatingChange" ("mediaId");

/*
 * Every write path (editor, tracking, bulk edit, imports, data reset) changes ratings on
 * "UserMediaEntry", so the history is kept here. A change within 15 minutes of the last one is a
 * correction and amends that row (or drops it when the rating is back where it started).
 * AFTER_WATCH: a real (not back-filled) viewing was logged after the previous change.
 */
CREATE FUNCTION taleshelf_rating_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  before_value integer;
  last_id uuid;
  last_previous integer;
  last_kind varchar(12);
  last_at timestamptz;
  next_kind varchar(12);
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.rating IS NOT DISTINCT FROM OLD.rating THEN RETURN NULL; END IF;
    before_value := OLD.rating;
  ELSE
    IF NEW.rating IS NULL THEN RETURN NULL; END IF;
    before_value := NULL;
  END IF;
  SELECT r.id, r.previous, r.kind, r."createdAt"
    INTO last_id, last_previous, last_kind, last_at
    FROM "RatingChange" r WHERE r."entryId" = NEW.id
    ORDER BY r."createdAt" DESC, r.id DESC LIMIT 1;
  IF last_id IS NOT NULL AND last_kind <> 'BASELINE' AND last_at > now() - interval '15 minutes' THEN
    IF NEW.rating IS NOT DISTINCT FROM last_previous THEN
      DELETE FROM "RatingChange" WHERE id = last_id;
    ELSE
      UPDATE "RatingChange" SET
        rating = NEW.rating,
        kind = CASE
          WHEN NEW.rating IS NULL THEN 'REMOVED'
          WHEN last_kind = 'REMOVED' THEN 'CHANGE'
          ELSE last_kind END
      WHERE id = last_id;
    END IF;
    RETURN NULL;
  END IF;
  next_kind := CASE
    WHEN NEW.rating IS NULL THEN 'REMOVED'
    WHEN before_value IS NULL THEN 'FIRST'
    WHEN EXISTS (
      SELECT 1 FROM "WatchEvent" w
      WHERE w."userId" = NEW."userId" AND w."mediaId" = NEW."mediaId" AND NOT w.backfill
        AND w."watchedAt" > coalesce(last_at, OLD."updatedAt")
    ) THEN 'AFTER_WATCH'
    ELSE 'CHANGE' END;
  INSERT INTO "RatingChange" ("id", "entryId", "userId", "mediaId", "rating", "previous", "kind")
  VALUES (gen_random_uuid(), NEW.id, NEW."userId", NEW."mediaId", NEW.rating, before_value, next_kind);
  RETURN NULL;
END $$;
CREATE TRIGGER entry_rating_history AFTER INSERT OR UPDATE OF "rating" ON "UserMediaEntry"
  FOR EACH ROW EXECUTE FUNCTION taleshelf_rating_history();

-- The history starts today: current ratings become the starting point, nothing is reconstructed.
INSERT INTO "RatingChange" ("id", "entryId", "userId", "mediaId", "rating", "previous", "kind")
SELECT gen_random_uuid(), e.id, e."userId", e."mediaId", e.rating, NULL, 'BASELINE'
FROM "UserMediaEntry" e WHERE e.rating IS NOT NULL;

-- 3) Private account export: rating history and "Für dich" steering with their titles.
ALTER FUNCTION taleshelf_transfer_export(uuid) RENAME TO taleshelf_transfer_export_before_for_you;
CREATE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE result jsonb; owner_id uuid; rows jsonb;
BEGIN
  result := public.taleshelf_transfer_export_before_for_you(job_id);
  SELECT "userId" INTO STRICT owner_id FROM public."DataTransfer" WHERE id = job_id;
  SELECT coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('title', m.title) ORDER BY r."createdAt"), '[]')
    INTO rows
    FROM public."RatingChange" r JOIN public."Media" m ON m.id = r."mediaId"
    WHERE r."userId" = owner_id;
  result := result || jsonb_build_object('RatingChange', rows);
  SELECT coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object('title', m.title)), '[]') INTO rows
    FROM public."ForYouFeedback" f JOIN public."Media" m ON m.id = f."mediaId"
    WHERE f."userId" = owner_id;
  result := result || jsonb_build_object('ForYouFeedback', rows);
  SELECT coalesce(jsonb_agg(to_jsonb(u)), '[]') INTO rows
    FROM public."ForYouMute" u WHERE u."userId" = owner_id;
  RETURN result || jsonb_build_object('ForYouMute', rows);
END $$;
REVOKE ALL ON FUNCTION taleshelf_transfer_export_before_for_you(uuid) FROM PUBLIC, taleshelf_app, taleshelf_worker;
REVOKE ALL ON FUNCTION taleshelf_transfer_export(uuid) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_transfer_export(uuid) TO taleshelf_worker;
