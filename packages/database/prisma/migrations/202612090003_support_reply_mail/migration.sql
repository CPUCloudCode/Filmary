BEGIN;

ALTER TABLE public."SupportTicket" ADD COLUMN "notifyOnReply" boolean NOT NULL DEFAULT false;
CREATE TABLE public."SupportReplyMail" (
  id uuid PRIMARY KEY,
  "ticketId" uuid NOT NULL UNIQUE REFERENCES public."SupportTicket"(id) ON DELETE CASCADE,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "SupportReplyMail_createdAt_idx" ON public."SupportReplyMail"("createdAt");
REVOKE ALL ON public."SupportReplyMail" FROM PUBLIC, taleshelf_app, taleshelf_support, taleshelf_worker;

CREATE FUNCTION public.taleshelf_enqueue_support_reply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT NEW.internal AND NEW."authorId" IS NOT NULL THEN
    INSERT INTO public."SupportReplyMail" (id, "ticketId")
    SELECT NEW.id, ticket.id
    FROM public."SupportTicket" AS ticket
    JOIN public."User" AS requester ON requester.id = ticket."requesterId"
    WHERE ticket.id = NEW."ticketId" AND ticket."notifyOnReply"
      AND requester.id <> NEW."authorId" AND requester.email IS NOT NULL
    ON CONFLICT ("ticketId") DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.taleshelf_enqueue_support_reply() FROM PUBLIC;
CREATE TRIGGER taleshelf_support_public_reply AFTER INSERT ON public."SupportMessage"
  FOR EACH ROW EXECUTE FUNCTION public.taleshelf_enqueue_support_reply();

CREATE FUNCTION public.taleshelf_support_reply_address(ticket_id uuid, requester_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT requester.email FROM public."SupportTicket" AS ticket
  JOIN public."User" AS requester ON requester.id = ticket."requesterId"
  WHERE ticket.id = ticket_id AND requester.id = requester_id AND ticket."notifyOnReply"
    AND NOT EXISTS (
      SELECT 1 FROM public."UserSanction" AS sanction
      WHERE sanction."userId" = requester.id AND sanction.kind = 'SUSPEND' AND sanction."liftedAt" IS NULL
        AND (sanction."endsAt" IS NULL OR sanction."endsAt" > now())
    );
$$;
CREATE FUNCTION public.taleshelf_due_support_reply_mail()
RETURNS TABLE (id uuid, "ticketId" uuid, "recipientId" uuid, email text, locale text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  DELETE FROM public."SupportReplyMail" AS notice
  WHERE notice."createdAt" < now() - interval '7 days'
    OR EXISTS (
      SELECT 1 FROM public."SupportTicket" AS ticket
      WHERE ticket.id = notice."ticketId" AND (
        NOT ticket."notifyOnReply" OR ticket."requesterId" IS NULL
        OR public.taleshelf_support_reply_address(ticket.id, ticket."requesterId") IS NULL
      )
    );
  RETURN QUERY
  SELECT notice.id, ticket.id, requester.id, requester.email::text, requester.locale::text
  FROM public."SupportReplyMail" AS notice
  JOIN public."SupportTicket" AS ticket ON ticket.id = notice."ticketId"
  JOIN public."User" AS requester ON requester.id = ticket."requesterId"
  WHERE notice."createdAt" <= now() - interval '30 seconds'
  ORDER BY notice."createdAt", notice.id
  LIMIT 100;
END $$;
CREATE FUNCTION public.taleshelf_ack_support_reply_mail(notice_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  DELETE FROM public."SupportReplyMail" WHERE id = notice_id;
$$;
REVOKE ALL ON FUNCTION public.taleshelf_support_reply_address(uuid, uuid),
  public.taleshelf_due_support_reply_mail(), public.taleshelf_ack_support_reply_mail(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.taleshelf_support_reply_address(uuid, uuid),
  public.taleshelf_due_support_reply_mail(), public.taleshelf_ack_support_reply_mail(uuid) TO taleshelf_worker;

COMMIT;
