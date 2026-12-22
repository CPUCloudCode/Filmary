-- Queued mail must respect deletion, changed addresses and opt-out. All changes roll back.
BEGIN;
DO $$
DECLARE fan uuid := gen_random_uuid(); address text := gen_random_uuid()::text || '@example.test';
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", email, "notificationSettings", "updatedAt")
  VALUES (fan, 'https://test.invalid', fan::text, 'mail_' || substr(replace(fan::text,'-',''),1,16),
    'Mail delivery fixture', address, '{"FOLLOW":{"app":true,"email":true}}', now());
  ASSERT taleshelf_mail_recipient(address, 'FOLLOW') = fan, 'Active recipient must match';
  ASSERT taleshelf_mail_recipient(address, 'DAILY_EPISODES') IS NULL, 'Mail must respect opt-in';
  UPDATE "User" SET "notificationSettings" = '{}' WHERE id = fan;
  ASSERT taleshelf_mail_recipient(address, 'FOLLOW') IS NULL, 'Opt-out must cancel queued mail';
  UPDATE "User" SET "notificationSettings" = '{"FOLLOW":{"email":true}}', email = 'changed-' || address WHERE id = fan;
  ASSERT taleshelf_mail_recipient(address, 'FOLLOW') IS NULL, 'Old address must not receive mail';
  DELETE FROM "User" WHERE id = fan;
  ASSERT taleshelf_mail_recipient('changed-' || address, 'FOLLOW') IS NULL, 'Deleted recipient must not receive mail';
  ASSERT has_function_privilege('taleshelf_worker', 'taleshelf_mail_recipient(text,text)', 'EXECUTE');
  ASSERT NOT has_function_privilege('taleshelf_app', 'taleshelf_mail_recipient(text,text)', 'EXECUTE');
  ASSERT NOT has_table_privilege('taleshelf_worker', '"User"', 'SELECT');
END $$;
DO $$
DECLARE fan uuid := gen_random_uuid(); channel uuid := gen_random_uuid(); thread uuid := gen_random_uuid();
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", "updatedAt")
  VALUES (fan, 'https://test.invalid', fan::text, 'mail_' || substr(replace(fan::text,'-',''),1,16),
    'Community notice fixture', now());
  INSERT INTO "Community" (id, slug, name, access, "updatedAt")
  VALUES (channel, 'notice_' || substr(replace(channel::text,'-',''),1,16), 'Closed notice fixture', 'REQUEST', now());
  INSERT INTO "CommunityPost" (id, "communityId", title, body)
  VALUES (thread, channel, 'A title', 'A body');
  ASSERT NOT taleshelf_community_notice_allowed(fan, thread, NULL), 'Closed thread without membership';
  INSERT INTO "CommunityMember" ("communityId", "userId") VALUES (channel, fan);
  ASSERT taleshelf_community_notice_allowed(fan, thread, NULL), 'Membership permits a notice';
  ASSERT NOT taleshelf_community_notice_allowed(fan, thread, gen_random_uuid()), 'Missing comment';
  DELETE FROM "CommunityMember" WHERE "communityId" = channel AND "userId" = fan;
  ASSERT NOT taleshelf_community_notice_allowed(fan, thread, NULL), 'Revoked membership';
  UPDATE "Community" SET access = 'OPEN' WHERE id = channel;
  ASSERT taleshelf_community_notice_allowed(fan, thread, NULL), 'Open thread';
  UPDATE "CommunityPost" SET "removedAt" = now() WHERE id = thread;
  ASSERT NOT taleshelf_community_notice_allowed(fan, thread, NULL), 'Moderated thread';
  ASSERT has_function_privilege('taleshelf_worker', 'taleshelf_community_notice_allowed(uuid,uuid,uuid)', 'EXECUTE');
  ASSERT NOT has_function_privilege('taleshelf_app', 'taleshelf_community_notice_allowed(uuid,uuid,uuid)', 'EXECUTE');
END $$;
ROLLBACK;
