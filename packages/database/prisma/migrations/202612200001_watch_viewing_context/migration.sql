-- Context labels belong to the owner of the viewing and are exported with their WatchEvent rows.
ALTER TABLE "WatchEvent" ADD COLUMN "viewingContext" VARCHAR(60);

-- Keep old import undo snapshots comparable with viewing rows that have no label.
UPDATE "ImportRow" r SET "changes" = jsonb_set(r."changes", '{watches}', (
  SELECT coalesce(jsonb_agg(w || '{"viewingContext":null}'::jsonb ORDER BY n), '[]'::jsonb)
  FROM jsonb_array_elements(r."changes"->'watches') WITH ORDINALITY AS t(w, n)))
WHERE jsonb_typeof(r."changes"->'watches') = 'array'
  AND r."changes"->'watches' <> '[]'::jsonb;
