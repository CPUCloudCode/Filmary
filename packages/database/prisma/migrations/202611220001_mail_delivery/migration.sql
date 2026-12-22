-- A narrow worker capability: verify the current owner of a confirmed address before
-- delivering a queued message. No direct worker access to personal tables is granted.
CREATE FUNCTION taleshelf_mail_recipient(recipient_email text, mail_type text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT id FROM public."User"
  WHERE email = recipient_email
    AND coalesce(("notificationSettings" -> mail_type ->> 'email')::boolean, false)
  ORDER BY id LIMIT 1;
$$;
REVOKE ALL ON FUNCTION taleshelf_mail_recipient(text, text) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_mail_recipient(text, text) TO taleshelf_worker;
