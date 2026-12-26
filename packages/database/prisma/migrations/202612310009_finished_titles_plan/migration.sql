-- A plan is about watching a title: once it is seen, dropped or off every list, the priority, the
-- planned evening, the snooze and "wait for the whole season" have served their purpose. A trigger
-- covers every writer (web, logging a viewing, series progress, syncs, imports and the worker).
CREATE FUNCTION taleshelf_clear_finished_plan() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE caught_up boolean;
BEGIN
  -- Only what this statement leaves alone is cleared: a plan set together with the status stays.
  IF NEW."snoozedUntil" IS NOT DISTINCT FROM OLD."snoozedUntil" THEN
    NEW."snoozedUntil" := NULL;
  END IF;
  -- Caught up with a running series: it goes on with the next episode, and so does its plan.
  caught_up := NEW.status = 'COMPLETED' AND EXISTS (
    SELECT 1 FROM public."Media" m WHERE m.id = NEW."mediaId" AND m.type = 'TV'
      AND coalesce(m."productionStatus", '') NOT IN ('Ended', 'Canceled', 'Released'));
  IF NEW."plannedAt" IS NOT DISTINCT FROM OLD."plannedAt"
    AND (caught_up IS NOT TRUE OR NEW."plannedAt" < now()) THEN
    NEW."plannedAt" := NULL;
  END IF;
  IF caught_up IS NOT TRUE THEN
    IF NEW.priority = OLD.priority THEN NEW.priority := 0; END IF;
    IF NEW."bingeWait" = OLD."bingeWait" THEN NEW."bingeWait" := false; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION taleshelf_clear_finished_plan() FROM PUBLIC;
CREATE TRIGGER clear_finished_plan BEFORE UPDATE OF status ON "UserMediaEntry"
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status
    AND (NEW.status IS NULL OR NEW.status IN ('COMPLETED', 'DROPPED')))
  EXECUTE FUNCTION taleshelf_clear_finished_plan();

-- Titles finished before this version, by the same rules. A date that is still ahead was set for
-- another viewing and stays, together with its priority.
UPDATE "UserMediaEntry" e
SET "plannedAt" = NULL, "snoozedUntil" = NULL,
  priority = CASE WHEN m.type = 'TV' AND e.status = 'COMPLETED'
    AND coalesce(m."productionStatus", '') NOT IN ('Ended', 'Canceled', 'Released')
    THEN e.priority ELSE 0 END,
  "bingeWait" = e."bingeWait" AND m.type = 'TV' AND e.status = 'COMPLETED'
    AND coalesce(m."productionStatus", '') NOT IN ('Ended', 'Canceled', 'Released')
FROM "Media" m
WHERE m.id = e."mediaId" AND e.status IN ('COMPLETED', 'DROPPED')
  AND (e."plannedAt" IS NULL OR e."plannedAt" < now())
  AND (e."plannedAt" IS NOT NULL OR e."snoozedUntil" IS NOT NULL OR e.priority > 0 OR e."bingeWait");
