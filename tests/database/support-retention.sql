-- Run against an isolated test database or restore. Roll back fixture writes and cleanup.
BEGIN;
DO $$
DECLARE
  requester uuid := gen_random_uuid();
  watcher uuid := gen_random_uuid();
  reopened uuid := gen_random_uuid();
  resolved uuid := gen_random_uuid();
  expired uuid := gen_random_uuid();
  private_ticket uuid := gen_random_uuid();
  recent_private_ticket uuid := gen_random_uuid();
  open_report uuid := gen_random_uuid();
  past_audit uuid := gen_random_uuid();
  recent_audit uuid := gen_random_uuid();
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", "updatedAt")
  SELECT actor, 'https://test.invalid', actor::text,
    'ret_' || left(replace(actor::text, '-', ''), 12), 'Retention fixture', now()
  FROM unnest(ARRAY[requester, watcher]) AS actor;

  INSERT INTO "SupportTicket" (id, kind, category, title, body, status, "requesterId", "updatedAt") VALUES
    (reopened, 'SUPPORT', 'QUESTION', 'Reopened', 'Ticket text', 'OPEN', NULL, now() - interval '1000 days'),
    (resolved, 'SUPPORT', 'QUESTION', 'Resolved', 'Ticket text', 'RESOLVED', NULL, now() - interval '100 days'),
    (expired, 'REPORT', 'QUESTION', 'Expired', 'Report text', 'CLOSED', NULL, now() - interval '1000 days'),
    (private_ticket, 'SUPPORT', 'QUESTION', 'Private', 'Ticket text', 'OPEN', requester, now()),
    (recent_private_ticket, 'SUPPORT', 'QUESTION', 'Recent private', 'Ticket text', 'OPEN', requester, now()),
    (open_report, 'REPORT', 'QUESTION', 'Open report', 'Report text', 'OPEN', requester, now());

  INSERT INTO "SupportMessage" (id, "ticketId", body, internal) VALUES
    (gen_random_uuid(), reopened, 'Active note', true),
    (gen_random_uuid(), resolved, 'Old note', true),
    (gen_random_uuid(), resolved, 'Requester-visible reply', false),
    (gen_random_uuid(), expired, 'Old report reply', false);
  INSERT INTO "SupportEvent" (id, "ticketId", action)
  VALUES (gen_random_uuid(), expired, 'Closed');
  INSERT INTO "SupportWatcher" ("ticketId", "userId") VALUES (expired, watcher);
  INSERT INTO "SupportReplyMail" (id, "ticketId") VALUES (gen_random_uuid(), expired);
  INSERT INTO "StaffAudit" (id, "actorId", action, target, "createdAt") VALUES
    (past_audit, requester, 'ticket.update', expired::text, now() - interval '1000 days'),
    (recent_audit, requester, 'ticket.update', expired::text, now());

  DELETE FROM "User" WHERE id = requester;
  ASSERT (SELECT "requesterId" IS NULL AND "requesterDeletedAt" IS NOT NULL
    FROM "SupportTicket" WHERE id = private_ticket), 'Account deletion must start private ticket retention';
  ASSERT (SELECT "requesterId" IS NULL AND "requesterDeletedAt" IS NULL
    FROM "SupportTicket" WHERE id = open_report), 'Deleting a reporter must not expire open reports';
  ASSERT (SELECT "actorId" IS NULL FROM "StaffAudit" WHERE id = recent_audit),
    'Audit is detached from the deleted account';
  UPDATE "SupportTicket" SET "requesterDeletedAt" = now() - interval '31 days' WHERE id = private_ticket;

  ASSERT NOT has_function_privilege('taleshelf_app', 'taleshelf_prune_support()', 'EXECUTE');
  ASSERT NOT has_function_privilege('taleshelf_support', 'taleshelf_prune_support()', 'EXECUTE');
  ASSERT NOT has_table_privilege('taleshelf_worker', '"SupportTicket"', 'DELETE');
  ASSERT NOT has_table_privilege('taleshelf_worker', '"StaffAudit"', 'DELETE');
  SET LOCAL ROLE taleshelf_worker;
  PERFORM taleshelf_prune_support();
  RESET ROLE;

  ASSERT NOT EXISTS (SELECT 1 FROM "SupportTicket" WHERE id IN (expired, private_ticket)),
    'Expired terminal and orphaned private tickets must be deleted';
  ASSERT NOT EXISTS (SELECT 1 FROM "SupportEvent" WHERE "ticketId" = expired);
  ASSERT NOT EXISTS (SELECT 1 FROM "SupportWatcher" WHERE "ticketId" = expired);
  ASSERT NOT EXISTS (SELECT 1 FROM "SupportReplyMail" WHERE "ticketId" = expired);
  ASSERT NOT EXISTS (SELECT 1 FROM "SupportMessage" WHERE "ticketId" = expired);
  ASSERT (SELECT count(*) FROM "SupportTicket" WHERE id IN (reopened, resolved, open_report, recent_private_ticket)) = 4,
    'Open cases, recently resolved cases and private tickets in the grace period stay available';
  ASSERT EXISTS (SELECT 1 FROM "SupportMessage" WHERE "ticketId" = reopened AND internal);
  ASSERT NOT EXISTS (SELECT 1 FROM "SupportMessage" WHERE "ticketId" = resolved AND internal);
  ASSERT EXISTS (SELECT 1 FROM "SupportMessage" WHERE "ticketId" = resolved AND NOT internal);
  ASSERT NOT EXISTS (SELECT 1 FROM "StaffAudit" WHERE id = past_audit);
  ASSERT EXISTS (SELECT 1 FROM "StaffAudit" WHERE id = recent_audit);
  RAISE NOTICE 'Support retention checks passed.';
END $$;
ROLLBACK;
