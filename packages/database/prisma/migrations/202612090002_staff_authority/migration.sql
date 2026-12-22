BEGIN;

ALTER TABLE public."User" ADD COLUMN "staffRealmRoles" text[] NOT NULL DEFAULT '{}';
ALTER TABLE public."User" ADD CONSTRAINT "User_staffRealmRoles_valid"
  CHECK ("staffRealmRoles" <@ ARRAY['admin', 'moderator']::text[]);

ALTER TABLE public."UserSanction" ADD COLUMN scope varchar(16) NOT NULL DEFAULT 'GLOBAL';
ALTER TABLE public."UserSanction" ADD CONSTRAINT "UserSanction_scope_valid"
  CHECK (scope IN ('GLOBAL', 'COMMUNITY'));
UPDATE public."UserSanction" AS sanction SET scope = 'COMMUNITY'
FROM public."SupportTicket" AS ticket
WHERE sanction."ticketId" = ticket.id
  AND ticket."targetKind" IN ('COMMUNITY_POST', 'COMMUNITY_COMMENT');

REVOKE INSERT, UPDATE ON public."User" FROM taleshelf_app, taleshelf_support;
REVOKE INSERT ("staffRoles"), UPDATE ("staffRoles") ON public."User"
  FROM taleshelf_app, taleshelf_support;
DO $$
DECLARE columns text;
BEGIN
  SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO columns
  FROM pg_catalog.pg_attribute
  WHERE attrelid = 'public."User"'::regclass
    AND attnum > 0 AND NOT attisdropped AND attname <> 'staffRoles';
  EXECUTE format('GRANT INSERT (%s), UPDATE (%s) ON public."User" TO taleshelf_app', columns, columns);
  EXECUTE format('GRANT INSERT (%s) ON public."User" TO taleshelf_support', columns);
END $$;
GRANT UPDATE ("displayName", "bio", "email", "locale", "staffRealmRoles", "updatedAt")
  ON public."User" TO taleshelf_support;

CREATE FUNCTION public.taleshelf_set_staff_roles(
  actor_id uuid, target_id uuid, previous_roles text[], next_roles text[]
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  actor_is_owner boolean;
  actor_can_manage boolean;
  target_roles text[];
  target_is_admin boolean;
BEGIN
  IF actor_id = target_id THEN RETURN 'protected'; END IF;
  IF next_roles IS NULL OR previous_roles IS NULL OR cardinality(next_roles) > 6
     OR cardinality(next_roles) <> (SELECT count(DISTINCT role) FROM unnest(next_roles) AS role)
     OR NOT (next_roles <@ ARRAY['ADMIN','DEVELOPER','SUPPORT','MODERATOR','COMMUNITY_EXPERT','EDITOR']::text[])
  THEN RETURN 'invalid'; END IF;

  LOCK TABLE public."StaffOwner" IN SHARE MODE;
  PERFORM id FROM public."User" WHERE id IN (actor_id, target_id) ORDER BY id FOR UPDATE;
  SELECT EXISTS (SELECT 1 FROM public."StaffOwner" WHERE "userId" = actor_id) INTO actor_is_owner;
  SELECT coalesce(actor_is_owner OR 'ADMIN' = ANY("staffRoles") OR 'admin' = ANY("staffRealmRoles"), false)
  INTO actor_can_manage FROM public."User" WHERE id = actor_id;
  IF actor_can_manage IS DISTINCT FROM true THEN RETURN 'forbidden'; END IF;

  SELECT "staffRoles", 'admin' = ANY("staffRealmRoles")
  INTO target_roles, target_is_admin FROM public."User" WHERE id = target_id;
  IF NOT FOUND THEN RETURN 'missing'; END IF;
  IF EXISTS (SELECT 1 FROM public."StaffOwner" WHERE "userId" = target_id)
     OR (NOT actor_is_owner AND (target_is_admin OR 'ADMIN' = ANY(target_roles) OR 'ADMIN' = ANY(next_roles)))
  THEN RETURN 'protected'; END IF;
  IF target_roles IS DISTINCT FROM previous_roles THEN RETURN 'changed'; END IF;
  IF target_roles = next_roles THEN RETURN 'ok'; END IF;

  UPDATE public."User" SET "staffRoles" = next_roles, "updatedAt" = now() WHERE id = target_id;
  INSERT INTO public."StaffAudit" (id, "actorId", action, target, detail)
  VALUES (gen_random_uuid(), actor_id, 'team.roles', target_id::text,
    jsonb_build_object('before', target_roles, 'after', next_roles));
  RETURN 'ok';
END $$;
REVOKE ALL ON FUNCTION public.taleshelf_set_staff_roles(uuid, uuid, text[], text[]) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION public.taleshelf_set_staff_roles(uuid, uuid, text[], text[]) TO taleshelf_support;

COMMIT;
