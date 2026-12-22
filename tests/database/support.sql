-- Isolated fixture assertions; always roll back, including successful checks.
BEGIN;
DO $$
DECLARE owner_id uuid := gen_random_uuid(); peer_id uuid := gen_random_uuid();
  ticket_id uuid := gen_random_uuid(); idea_id uuid := gen_random_uuid();
  comment_id uuid := gen_random_uuid(); job_id uuid := gen_random_uuid(); snapshot jsonb;
BEGIN
  INSERT INTO "User" (id,issuer,subject,username,"displayName","updatedAt") VALUES
    (owner_id,'https://test.invalid',owner_id::text,'spdb_'||substr(replace(owner_id::text,'-',''),1,16),'Support DB fixture',now()),
    (peer_id,'https://test.invalid',peer_id::text,'spdb_'||substr(replace(peer_id::text,'-',''),1,16),'Support DB peer',now());
  ASSERT (SELECT visibility = 'PRIVATE' AND privacy =
    '{"library":"PRIVATE","stats":"PRIVATE","activity":"PRIVATE","favorites":"PRIVATE","lists":"PRIVATE","social":"PRIVATE"}'::jsonb
    FROM "User" WHERE id = owner_id), 'New profiles and all sections must start private';
  INSERT INTO "SupportTicket" (id,category,title,body,"requesterId","sourceKey","updatedAt")
    VALUES (ticket_id,'QUESTION','Fixture support question','Private fixture question',owner_id,'private-source-fixture',now());
  INSERT INTO "SupportMessage" (id,"ticketId","authorId",body,internal) VALUES
    (gen_random_uuid(),ticket_id,peer_id,'Public staff reply',false),
    (gen_random_uuid(),ticket_id,peer_id,'Internal staff secret',true);
  INSERT INTO "ImprovementIdea" (id,"authorId",title,body,"acceptedAt","updatedAt")
    VALUES (idea_id,owner_id,'Fixture public idea','Personal idea text',now(),now());
  INSERT INTO "ImprovementComment" (id,"ideaId","authorId",body)
    VALUES (comment_id,idea_id,owner_id,'Personal comment text');
  INSERT INTO "DataTransfer" (id,"userId",kind,status,filename,fingerprint,"expiresAt","updatedAt")
    VALUES (job_id,owner_id,'EXPORT','QUEUED','fixture.zip','fixture',now()+interval '1 hour',now());
  snapshot := taleshelf_transfer_export(job_id);
  ASSERT jsonb_array_length(snapshot->'SupportTicket')=1, 'Own tickets must be exported';
  ASSERT NOT (snapshot->'SupportTicket'->0 ? 'sourceKey'), 'Private source key must not be exported';
  ASSERT jsonb_array_length(snapshot->'SupportMessage')=1, 'Only public replies may be exported';
  ASSERT snapshot->'SupportMessage'->0->>'body'='Public staff reply', 'Internal note leaked';
  ASSERT jsonb_array_length(snapshot->'ImprovementIdea')=1, 'Own ideas must be exported';
  ASSERT jsonb_array_length(snapshot->'ImprovementComment')=1, 'Own comments must be exported';
  UPDATE "User" SET email = 'reply-fixture@example.test' WHERE id = owner_id;
  UPDATE "SupportTicket" SET "notifyOnReply" = true WHERE id = ticket_id;
  INSERT INTO "SupportMessage" (id,"ticketId","authorId",body,internal) VALUES
    (gen_random_uuid(),ticket_id,owner_id,'Requester follow-up',false),
    (gen_random_uuid(),ticket_id,peer_id,'Another internal note',true);
  ASSERT NOT EXISTS (SELECT 1 FROM "SupportReplyMail" WHERE "ticketId"=ticket_id),
    'Requester replies and internal notes may not trigger a message';
  INSERT INTO "SupportMessage" (id,"ticketId","authorId",body,internal) VALUES
    (gen_random_uuid(),ticket_id,peer_id,'Private fixture response',false),
    (gen_random_uuid(),ticket_id,peer_id,'Second fixture response in the same digest',false);
  ASSERT (SELECT count(*) FROM "SupportReplyMail" WHERE "ticketId"=ticket_id)=1,
    'A burst of staff replies creates one generic mail notification';
  UPDATE "SupportReplyMail" SET "createdAt"=now()-interval '31 seconds' WHERE "ticketId"=ticket_id;
  ASSERT (SELECT email='reply-fixture@example.test' FROM taleshelf_due_support_reply_mail() WHERE "ticketId"=ticket_id),
    'The worker receives the verified recipient, never any ticket text';
  UPDATE "SupportTicket" SET "notifyOnReply" = false WHERE id = ticket_id;
  ASSERT taleshelf_support_reply_address(ticket_id, owner_id) IS NULL,
    'Opt-out must stop a message already queued';
  ASSERT NOT has_table_privilege('taleshelf_app','"StaffOwner"','DELETE'), 'App may not delete owner';
  ASSERT NOT has_table_privilege('taleshelf_app','"StaffOwner"','INSERT'), 'App may not assign owner';
  ASSERT NOT has_table_privilege('taleshelf_app','"StaffOwner"','UPDATE'), 'App may not change owner';
  ASSERT NOT has_table_privilege('taleshelf_app','"StaffAudit"','UPDATE'), 'App may not rewrite audit';
  ASSERT NOT has_table_privilege('taleshelf_worker','"SupportTicket"','SELECT'), 'Worker may not read tickets directly';
  ASSERT has_table_privilege('taleshelf_support','"SupportTicket"','INSERT'), 'Support must open tickets';
  ASSERT has_sequence_privilege('taleshelf_support','"SupportTicket_number_seq"','USAGE'), 'Support needs ticket numbering';
  ASSERT NOT has_table_privilege('taleshelf_support','"UserMediaEntry"','SELECT'), 'Support must not read library entries';
  ASSERT NOT has_table_privilege('taleshelf_support','"WatchEvent"','SELECT'), 'Support must not read the diary';
  ASSERT NOT has_table_privilege('taleshelf_support','"DataTransfer"','SELECT'), 'Support must not read transfer payloads';
  ASSERT NOT has_table_privilege('taleshelf_support','"StaffOwner"','DELETE'), 'Support may not delete owner';
  ASSERT NOT has_table_privilege('taleshelf_support','"StaffAudit"','UPDATE'), 'Support may not rewrite audit';
  ASSERT has_table_privilege('taleshelf_support','"SupportFaqTranslation"','INSERT'), 'Editors must translate FAQ';
  ASSERT has_table_privilege('taleshelf_support','"StaffDeletionVote"','INSERT'), 'Staff must vote on deletions';
  ASSERT NOT has_table_privilege('taleshelf_support','"StaffDeletionRequest"','DELETE'), 'Deletion requests stay traceable';
  ASSERT NOT has_column_privilege('taleshelf_support','"User"','visibility','UPDATE'), 'Support may not change privacy';
  ASSERT NOT has_column_privilege('taleshelf_app','"User"','staffRoles','UPDATE'), 'Main API may not change staff roles';
  ASSERT NOT has_column_privilege('taleshelf_app','"User"','staffRoles','INSERT'), 'Main API may not initialize staff roles';
  ASSERT NOT has_column_privilege('taleshelf_support','"User"','staffRoles','UPDATE'), 'Support may not write roles directly';
  ASSERT NOT has_column_privilege('taleshelf_support','"User"','staffRoles','INSERT'), 'Support may not initialize staff roles directly';
  ASSERT NOT has_function_privilege('taleshelf_app','taleshelf_set_staff_roles(uuid,uuid,text[],text[])','EXECUTE'), 'Main API may not call role management';
  ASSERT has_function_privilege('taleshelf_support','taleshelf_set_staff_roles(uuid,uuid,text[],text[])','EXECUTE'), 'Support needs the audited role management function';
  ASSERT has_column_privilege('taleshelf_support','"Community"','postCount','UPDATE'), 'Staff moderation must update the visible post count';
  ASSERT has_column_privilege('taleshelf_support','"Community"','updatedAt','UPDATE'), 'Staff moderation updates the community timestamp';
  ASSERT NOT has_table_privilege('taleshelf_worker','"SupportReplyMail"','SELECT'), 'Worker may only access the mail outbox through scoped functions';
  RAISE NOTICE 'Support database checks passed: private exports, internal note filtering and privileges.';
END $$;
ROLLBACK;
