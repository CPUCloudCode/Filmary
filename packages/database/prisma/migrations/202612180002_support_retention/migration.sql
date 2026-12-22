BEGIN;

ALTER TABLE public."SupportTicket" ADD COLUMN "requesterDeletedAt" timestamptz(3);
CREATE INDEX "SupportTicket_status_updatedAt_idx" ON public."SupportTicket" (status, "updatedAt");
CREATE INDEX "SupportTicket_requesterDeletedAt_idx" ON public."SupportTicket" ("requesterDeletedAt");

-- Give previously unlinked private tickets a grace period from this migration. Account
-- deletion unlinks tickets through the existing foreign key, including for direct DB deletes.
UPDATE public."SupportTicket"
SET "requesterDeletedAt" = statement_timestamp()
WHERE kind = 'SUPPORT' AND "requesterId" IS NULL;

CREATE FUNCTION public.taleshelf_mark_support_requester_deleted() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  NEW."requesterDeletedAt" := statement_timestamp();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.taleshelf_mark_support_requester_deleted() FROM PUBLIC;
CREATE TRIGGER taleshelf_support_requester_deleted
  BEFORE UPDATE OF "requesterId" ON public."SupportTicket"
  FOR EACH ROW
  WHEN (OLD."requesterId" IS NOT NULL AND NEW."requesterId" IS NULL AND NEW.kind = 'SUPPORT')
  EXECUTE FUNCTION public.taleshelf_mark_support_requester_deleted();

-- Only aggregate counts leave this function. Lock each ticket before removing it or its
-- notes, so a concurrent reopen or staff update cannot race the retention decision.
CREATE FUNCTION public.taleshelf_prune_support()
RETURNS TABLE (tickets integer, notes integer, audit integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  WITH expired AS (
    SELECT ticket.id
    FROM public."SupportTicket" AS ticket
    WHERE (ticket.kind = 'SUPPORT' AND ticket."requesterId" IS NULL
        AND ticket."requesterDeletedAt" <= now() - interval '30 days')
      OR (ticket.status IN ('RESOLVED', 'CLOSED') AND ticket."updatedAt" <= now() - interval '180 days')
    ORDER BY ticket."updatedAt", ticket.id
    LIMIT 250
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public."SupportTicket" AS ticket USING expired WHERE ticket.id = expired.id;
  GET DIAGNOSTICS tickets = ROW_COUNT;

  WITH expired AS (
    SELECT note.id
    FROM public."SupportMessage" AS note
    JOIN public."SupportTicket" AS ticket ON ticket.id = note."ticketId"
    WHERE note.internal
      AND ticket.status IN ('RESOLVED', 'CLOSED')
      AND ticket."updatedAt" <= now() - interval '90 days'
    ORDER BY ticket."updatedAt", note.id
    LIMIT 250
    FOR UPDATE OF ticket SKIP LOCKED
  )
  DELETE FROM public."SupportMessage" AS note USING expired WHERE note.id = expired.id;
  GET DIAGNOSTICS notes = ROW_COUNT;

  WITH expired AS (
    SELECT entry.id
    FROM public."StaffAudit" AS entry
    WHERE entry."createdAt" <= now() - interval '365 days'
    ORDER BY entry."createdAt", entry.id
    LIMIT 250
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public."StaffAudit" AS entry USING expired WHERE entry.id = expired.id;
  GET DIAGNOSTICS audit = ROW_COUNT;
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION public.taleshelf_prune_support() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.taleshelf_prune_support() TO taleshelf_worker;

COMMIT;
