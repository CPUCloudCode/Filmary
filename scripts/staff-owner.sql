\set ON_ERROR_STOP on
\if :{?previous_owner_id}
\else
  \set previous_owner_id ''
\endif
BEGIN;
LOCK TABLE public."StaffOwner" IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE owner_request (issuer text, subject text, previous_id text) ON COMMIT DROP;
INSERT INTO owner_request VALUES (:'owner_issuer', :'owner_subject', :'previous_owner_id');
DO $$
DECLARE
  request owner_request%ROWTYPE;
  current_id uuid;
  next_id uuid;
BEGIN
  SELECT * INTO STRICT request FROM owner_request;
  SELECT id INTO next_id FROM public."User"
  WHERE issuer = request.issuer AND subject = request.subject AND email IS NOT NULL
  FOR UPDATE;
  IF next_id IS NULL THEN RAISE EXCEPTION 'No verified TaleShelf account for this identity'; END IF;
  SELECT "userId" INTO current_id FROM public."StaffOwner" WHERE id = 'owner';
  IF current_id = next_id THEN
    RAISE NOTICE 'Staff owner is already assigned to this identity';
    RETURN;
  END IF;
  IF coalesce(current_id::text, '') <> request.previous_id
  THEN RAISE EXCEPTION 'The current owner does not match the confirmed previous account'; END IF;
  IF EXISTS (
    SELECT 1 FROM public."UserSanction" WHERE "userId" = next_id AND kind = 'SUSPEND'
      AND "liftedAt" IS NULL AND ("endsAt" IS NULL OR "endsAt" > now())
  ) THEN RAISE EXCEPTION 'This TaleShelf account has an active suspension'; END IF;

  INSERT INTO public."StaffOwner" (id, "userId") VALUES ('owner', next_id)
  ON CONFLICT (id) DO UPDATE SET "userId" = EXCLUDED."userId";
  INSERT INTO public."StaffAudit" (id, action, target, detail)
  VALUES (gen_random_uuid(),
    CASE WHEN current_id IS NULL THEN 'team.owner.initialized' ELSE 'team.owner.rotated' END,
    next_id::text, jsonb_build_object('previousOwnerId', current_id));
END $$;
COMMIT;
