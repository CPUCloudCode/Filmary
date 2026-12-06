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
  snapshot := filmary_transfer_export(job_id);
  ASSERT jsonb_array_length(snapshot->'SupportTicket')=1, 'Own tickets must be exported';
  ASSERT NOT (snapshot->'SupportTicket'->0 ? 'sourceKey'), 'Private source key must not be exported';
  ASSERT jsonb_array_length(snapshot->'SupportMessage')=1, 'Only public replies may be exported';
  ASSERT snapshot->'SupportMessage'->0->>'body'='Public staff reply', 'Internal note leaked';
  ASSERT jsonb_array_length(snapshot->'ImprovementIdea')=1, 'Own ideas must be exported';
  ASSERT jsonb_array_length(snapshot->'ImprovementComment')=1, 'Own comments must be exported';
  ASSERT NOT has_table_privilege('filmary_app','"StaffOwner"','DELETE'), 'App may not delete owner';
  ASSERT NOT has_table_privilege('filmary_app','"StaffOwner"','INSERT'), 'App may not assign owner';
  ASSERT NOT has_table_privilege('filmary_app','"StaffOwner"','UPDATE'), 'App may not change owner';
  ASSERT NOT has_table_privilege('filmary_app','"StaffAudit"','UPDATE'), 'App may not rewrite audit';
  ASSERT NOT has_table_privilege('filmary_worker','"SupportTicket"','SELECT'), 'Worker may not read tickets directly';
  ASSERT has_table_privilege('filmary_support','"SupportTicket"','INSERT'), 'Support must open tickets';
  ASSERT has_sequence_privilege('filmary_support','"SupportTicket_number_seq"','USAGE'), 'Support needs ticket numbering';
  ASSERT NOT has_table_privilege('filmary_support','"UserMediaEntry"','SELECT'), 'Support must not read library entries';
  ASSERT NOT has_table_privilege('filmary_support','"WatchEvent"','SELECT'), 'Support must not read the diary';
  ASSERT NOT has_table_privilege('filmary_support','"DataTransfer"','SELECT'), 'Support must not read transfer payloads';
  ASSERT NOT has_table_privilege('filmary_support','"StaffOwner"','DELETE'), 'Support may not delete owner';
  ASSERT NOT has_table_privilege('filmary_support','"StaffAudit"','UPDATE'), 'Support may not rewrite audit';
  ASSERT NOT has_column_privilege('filmary_support','"User"','visibility','UPDATE'), 'Support may not change privacy';
  RAISE NOTICE 'Support database checks passed: private exports, internal note filtering and privileges.';
END $$;
ROLLBACK;
