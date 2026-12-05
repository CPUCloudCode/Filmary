-- Queued mail must respect deletion, changed addresses and opt-out. All changes roll back.
BEGIN;
DO $$
DECLARE fan uuid := gen_random_uuid(); address text := gen_random_uuid()::text || '@example.test';
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", email, "notificationSettings", "updatedAt")
  VALUES (fan, 'https://test.invalid', fan::text, 'mail_' || substr(replace(fan::text,'-',''),1,16),
    'Mail delivery fixture', address, '{"FOLLOW":{"app":true,"email":true}}', now());
  ASSERT filmary_mail_recipient(address, 'FOLLOW') = fan, 'Active recipient must match';
  ASSERT filmary_mail_recipient(address, 'DAILY_EPISODES') IS NULL, 'Mail must respect opt-in';
  UPDATE "User" SET "notificationSettings" = '{}' WHERE id = fan;
  ASSERT filmary_mail_recipient(address, 'FOLLOW') IS NULL, 'Opt-out must cancel queued mail';
  UPDATE "User" SET "notificationSettings" = '{"FOLLOW":{"email":true}}', email = 'changed-' || address WHERE id = fan;
  ASSERT filmary_mail_recipient(address, 'FOLLOW') IS NULL, 'Old address must not receive mail';
  DELETE FROM "User" WHERE id = fan;
  ASSERT filmary_mail_recipient('changed-' || address, 'FOLLOW') IS NULL, 'Deleted recipient must not receive mail';
  ASSERT has_function_privilege('filmary_worker', 'filmary_mail_recipient(text,text)', 'EXECUTE');
  ASSERT NOT has_function_privilege('filmary_app', 'filmary_mail_recipient(text,text)', 'EXECUTE');
  ASSERT NOT has_table_privilege('filmary_worker', '"User"', 'SELECT');
END $$;
ROLLBACK;
