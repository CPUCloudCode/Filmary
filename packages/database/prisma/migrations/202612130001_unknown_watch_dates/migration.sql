-- Trakt (and other sources) store a play of unknown date at the Unix epoch. Imports took it as a
-- real viewing on 1 January 1970, so year reviews offered "1970". Such viewings become undated
-- catch-up entries (backfill) like other imports without a date: their time is the import's
-- creation time when the transfer still exists. New imports treat the epoch day as unknown.
UPDATE "WatchEvent" w
SET backfill = true,
    "watchedAt" = coalesce(
      (SELECT t."createdAt"
       FROM "ImportRow" r
       JOIN "DataTransfer" t ON t.id = r."transferId"
       WHERE w."idempotencyKey" LIKE 'import:%'
         AND r.id::text = split_part(w."idempotencyKey", ':', 2)),
      w."watchedAt")
WHERE w."watchedAt" >= TIMESTAMPTZ '1970-01-01 00:00:00+00'
  AND w."watchedAt" < TIMESTAMPTZ '1970-01-02 00:00:00+00'
  AND NOT w.backfill
  AND w."datePrecision" = 'DAY';
