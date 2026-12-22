-- "Is my subscription worth it?": own monthly price per subscription.
ALTER TABLE "StreamingSubscription"
  ADD COLUMN "priceCents" INTEGER CHECK ("priceCents" BETWEEN 0 AND 100000),
  ADD COLUMN "currency" CHAR(3) CHECK ("currency" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "StreamingSubscription_price_currency"
    CHECK (("priceCents" IS NULL) = ("currency" IS NULL));

-- System notices without an acting person: "now in your subscription".
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'NOW_STREAMING';
ALTER TABLE "Notification"
  ALTER COLUMN "actorId" DROP NOT NULL,
  ADD COLUMN "mediaId" UUID REFERENCES "Media"("id") ON DELETE CASCADE,
  ADD COLUMN "providerId" INTEGER,
  ADD COLUMN "providerName" VARCHAR(120),
  ADD COLUMN "providerLogo" VARCHAR(200);
CREATE INDEX "Notification_userId_mediaId_idx" ON "Notification"("userId", "mediaId")
  WHERE "mediaId" IS NOT NULL;

-- Queue of newly appearing subscription/free offers. Filled by a trigger on every snapshot
-- update (API and worker alike), only for tracked titles and services someone subscribes to.
CREATE TABLE "AvailabilityChange" (
  "id" BIGSERIAL PRIMARY KEY,
  "mediaId" UUID NOT NULL REFERENCES "Media"("id") ON DELETE CASCADE,
  "region" VARCHAR(2) NOT NULL,
  "providerId" INTEGER NOT NULL,
  "previous" INTEGER[] NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE FUNCTION taleshelf_queue_availability() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  -- The first snapshot is a baseline, not news.
  IF OLD."watchProviders" IS NULL OR NEW."watchProviders" IS NULL
     OR NEW."watchProviders" = OLD."watchProviders"
     OR jsonb_typeof(NEW."watchProviders") <> 'object' THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."UserMediaEntry"
                 WHERE "mediaId" = NEW.id AND status IN ('PLANNING', 'WATCHING', 'ON_HOLD')) THEN
    RETURN NEW;
  END IF;
  INSERT INTO public."AvailabilityChange" ("mediaId", "region", "providerId", "previous")
  SELECT NEW.id, r.region, p.id, o.ids
  FROM jsonb_object_keys(NEW."watchProviders") AS r(region)
  CROSS JOIN LATERAL (
    SELECT coalesce(array_agg(value::int), '{}') AS ids
    FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(OLD."watchProviders" -> r.region -> 's') = 'array'
           THEN OLD."watchProviders" -> r.region -> 's' ELSE '[]'::jsonb END)
  ) AS o
  CROSS JOIN LATERAL (
    SELECT value::int AS id
    FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(NEW."watchProviders" -> r.region -> 's') = 'array'
           THEN NEW."watchProviders" -> r.region -> 's' ELSE '[]'::jsonb END)
  ) AS p
  WHERE r.region ~ '^[A-Z]{2}$'
    AND NOT (p.id = ANY (o.ids))
    AND EXISTS (SELECT 1 FROM public."StreamingSubscription" s WHERE s."providerId" = p.id);
  RETURN NEW;
END $$;
CREATE TRIGGER "Media_availability_change"
  AFTER UPDATE OF "watchProviders" ON "Media"
  FOR EACH ROW EXECUTE FUNCTION taleshelf_queue_availability();

-- Drains the queue into notices: tracked title (planned, watching, paused), active own
-- subscription in the account country, not already in another active own subscription before,
-- in-app setting on, at most one notice per person and title in 30 days. Worker-only entry.
CREATE FUNCTION taleshelf_streaming_notices(default_region text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE created integer;
BEGIN
  WITH drained AS (
    DELETE FROM public."AvailabilityChange"
    WHERE id IN (SELECT id FROM public."AvailabilityChange" ORDER BY id LIMIT 5000
                 FOR UPDATE SKIP LOCKED)
    RETURNING "mediaId", "region", "providerId", "previous"
  ), candidates AS (
    SELECT DISTINCT ON (e."userId", d."mediaId")
           e."userId", d."mediaId", s."providerId", s."name", s."logoPath"
    FROM drained d
    JOIN public."UserMediaEntry" e
      ON e."mediaId" = d."mediaId" AND e.status IN ('PLANNING', 'WATCHING', 'ON_HOLD')
    JOIN public."User" u
      ON u.id = e."userId" AND coalesce(u."streamingRegion", default_region) = d."region"
    JOIN public."StreamingSubscription" s
      ON s."userId" = e."userId" AND s."providerId" = d."providerId"
     AND (s."endsOn" IS NULL OR s."endsOn" >= (now() AT TIME ZONE u.timezone)::date)
    WHERE coalesce((u."notificationSettings" -> 'NOW_STREAMING' ->> 'app')::boolean, true)
      AND NOT EXISTS (
        SELECT 1 FROM public."StreamingSubscription" o
        WHERE o."userId" = e."userId" AND o."providerId" = ANY (d."previous")
          AND (o."endsOn" IS NULL OR o."endsOn" >= (now() AT TIME ZONE u.timezone)::date))
      AND NOT EXISTS (
        SELECT 1 FROM public."Notification" n
        WHERE n."userId" = e."userId" AND n.type = 'NOW_STREAMING'
          AND n."mediaId" = d."mediaId" AND n."createdAt" > now() - interval '30 days')
    ORDER BY e."userId", d."mediaId", s."providerId"
  )
  INSERT INTO public."Notification"
    ("id", "userId", "actorId", "type", "mediaId", "providerId", "providerName", "providerLogo")
  SELECT gen_random_uuid(), "userId", NULL, 'NOW_STREAMING', "mediaId", "providerId", "name", "logoPath"
  FROM candidates;
  GET DIAGNOSTICS created = ROW_COUNT;
  RETURN created;
END $$;
REVOKE ALL ON FUNCTION taleshelf_queue_availability() FROM PUBLIC;
REVOKE ALL ON FUNCTION taleshelf_streaming_notices(text) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_streaming_notices(text) TO taleshelf_worker;
