-- The film editor briefly saved "planning" to log a viewing; the viewing then completed the
-- title without updating the feed, which kept saying "plans" for a watched film. A "planned"
-- feed item is stale when the film had already been watched at that time (viewing at most
-- 15 minutes later) and the entry is no longer planned. Planned-then-watched-later stays.
DELETE FROM "ListActivity" la
USING "UserMediaEntry" e
WHERE e."userId" = la."userId"
  AND e."mediaId" = la."mediaId"
  AND la.status = 'PLANNING'
  AND e.status <> 'PLANNING'
  AND EXISTS (
    SELECT 1
    FROM "WatchEvent" w
    WHERE w."userId" = la."userId"
      AND w."mediaId" = la."mediaId"
      AND w."episodeId" IS NULL
      AND w."watchedAt" <= la."createdAt" + interval '15 minutes'
  );
