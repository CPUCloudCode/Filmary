-- Run against an isolated test database or restore. Roll back fixture writes and cleanup.
BEGIN;
DO $$
DECLARE
  requester uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  ticket uuid := gen_random_uuid();
  note uuid := gen_random_uuid();
  fresh_pending uuid := gen_random_uuid();
  old_pending uuid := gen_random_uuid();
  orphan_pending uuid := gen_random_uuid();
  on_ticket uuid := gen_random_uuid();
  on_note uuid := gen_random_uuid();
  exported jsonb;
  export_job uuid := gen_random_uuid();
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", "updatedAt")
  SELECT actor, 'https://test.invalid', actor::text,
    'att_' || left(replace(actor::text, '-', ''), 12), 'Attachment fixture', now()
  FROM unnest(ARRAY[requester, other]) AS actor;
  INSERT INTO "SupportTicket" (id, kind, category, title, body, status, "requesterId", "updatedAt")
  VALUES (ticket, 'SUPPORT', 'BUG', 'With files', 'Ticket text', 'OPEN', requester, now());
  INSERT INTO "SupportMessage" (id, "ticketId", body, internal)
  VALUES (note, ticket, 'Internal note', true);

  INSERT INTO "SupportAttachment" (id, "ticketId", "messageId", "uploaderId", internal, name, mime, size, data, "createdAt") VALUES
    (fresh_pending, NULL, NULL, requester, false, 'fresh.txt', 'text/plain', 5, 'hello'::bytea, now()),
    (old_pending, NULL, NULL, requester, false, 'old.txt', 'text/plain', 5, 'hello'::bytea, now() - interval '25 hours'),
    (orphan_pending, NULL, NULL, other, false, 'orphan.txt', 'text/plain', 5, 'hello'::bytea, now()),
    (on_ticket, ticket, NULL, requester, false, 'shot.txt', 'text/plain', 5, 'hello'::bytea, now() - interval '30 days'),
    (on_note, ticket, note, other, true, 'note.txt', 'text/plain', 5, 'hello'::bytea, now());

  -- Constraints: size must match the bytes, only known types, a reply file needs its ticket.
  BEGIN
    INSERT INTO "SupportAttachment" (id, name, mime, size, data)
    VALUES (gen_random_uuid(), 'x.txt', 'text/plain', 9, 'hello'::bytea);
    RAISE EXCEPTION 'size mismatch accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "SupportAttachment" (id, name, mime, size, data)
    VALUES (gen_random_uuid(), 'x.html', 'text/html', 5, 'hello'::bytea);
    RAISE EXCEPTION 'html accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "SupportAttachment" (id, "messageId", name, mime, size, data)
    VALUES (gen_random_uuid(), note, 'x.txt', 'text/plain', 5, 'hello'::bytea);
    RAISE EXCEPTION 'reply file without ticket accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Only the support BFF reads files; the main app and the worker never do.
  ASSERT has_table_privilege('taleshelf_support', '"SupportAttachment"', 'SELECT');
  ASSERT has_table_privilege('taleshelf_support', '"SupportAttachment"', 'INSERT');
  ASSERT NOT has_table_privilege('taleshelf_app', '"SupportAttachment"', 'SELECT');
  ASSERT NOT has_table_privilege('taleshelf_worker', '"SupportAttachment"', 'SELECT');

  -- Export: metadata of the requester's visible files, never bytes or internal notes.
  INSERT INTO "DataTransfer" (id, "userId", kind, filename, fingerprint, options, "expiresAt", "updatedAt")
  VALUES (export_job, requester, 'EXPORT', 'export.zip', repeat('0', 64),
    '{"format":"archive","sections":["support"]}'::jsonb, now() + interval '1 hour', now());
  exported := taleshelf_transfer_export(export_job);
  ASSERT jsonb_array_length(exported->'SupportAttachment') = 1, 'Only the visible request file is exported';
  ASSERT exported->'SupportAttachment'->0->>'id' = on_ticket::text;
  ASSERT NOT (exported->'SupportAttachment'->0 ? 'data'), 'Export carries no file bytes';

  -- A deleted uploader leaves the sent file with the ticket and expires unsent ones.
  DELETE FROM "User" WHERE id = other;
  ASSERT (SELECT "uploaderId" IS NULL FROM "SupportAttachment" WHERE id = on_note);

  SET LOCAL ROLE taleshelf_worker;
  PERFORM taleshelf_prune_support();
  RESET ROLE;
  ASSERT EXISTS (SELECT 1 FROM "SupportAttachment" WHERE id = fresh_pending), 'Fresh uploads stay';
  ASSERT NOT EXISTS (SELECT 1 FROM "SupportAttachment" WHERE id IN (old_pending, orphan_pending)),
    'Unsent uploads expire after a day or with their account';
  ASSERT EXISTS (SELECT 1 FROM "SupportAttachment" WHERE id IN (on_ticket)), 'Sent files follow the ticket';

  DELETE FROM "SupportMessage" WHERE id = note;
  ASSERT NOT EXISTS (SELECT 1 FROM "SupportAttachment" WHERE id = on_note), 'Note files go with the note';
  DELETE FROM "SupportTicket" WHERE id = ticket;
  ASSERT NOT EXISTS (SELECT 1 FROM "SupportAttachment" WHERE id = on_ticket), 'Ticket files go with the ticket';
  RAISE NOTICE 'Support attachment checks passed.';
END $$;
ROLLBACK;
