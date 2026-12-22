-- Local database verification. Every fixture and role change is rolled back.
BEGIN;
CREATE TEMP TABLE onboarding_fixture (id uuid);
INSERT INTO onboarding_fixture VALUES (gen_random_uuid());
GRANT SELECT ON onboarding_fixture TO taleshelf_app;
SET LOCAL ROLE taleshelf_app;
DO $$
DECLARE member uuid := (SELECT id FROM onboarding_fixture); archive jsonb;
BEGIN
  -- Exactly what the first sign-in writes: the first steps start open and without interests.
  INSERT INTO "User" (id,issuer,subject,username,"displayName","updatedAt") VALUES
    (member,'https://test.invalid',member::text,'onb_'||substr(replace(member::text,'-',''),1,18),'Onboarding fixture',now());
  ASSERT (SELECT "onboardedAt" IS NULL AND interests = '{}'::jsonb FROM "User" WHERE id = member),
    'A new account does not start with open first steps';
  -- Column grants: without them these writes of the API fail.
  UPDATE "User" SET interests = '{"kinds":["TV"],"genres":["tmdb:TV:18"]}', "onboardedAt" = now()
    WHERE id = member;
  ASSERT (SELECT "onboardedAt" IS NOT NULL AND interests->'kinds' = '["TV"]'::jsonb
    FROM "User" WHERE id = member), 'First steps were not saved';
END $$;
ROLLBACK;
