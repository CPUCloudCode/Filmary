-- A book proposal that disappears (withdrawn draft, deleted account) closes its support ticket.
-- Before, such tickets stayed open forever because their status follows the proposal.
CREATE FUNCTION public.taleshelf_close_proposal_ticket() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE ticket_id uuid;
BEGIN
  UPDATE public."SupportTicket"
  SET status = 'CLOSED', "updatedAt" = now(), version = version + 1
  WHERE "sourceKey" = 'book-proposal:' || OLD.id AND status NOT IN ('RESOLVED', 'CLOSED')
  RETURNING id INTO ticket_id;
  IF ticket_id IS NOT NULL THEN
    INSERT INTO public."SupportEvent" (id, "ticketId", "actorId", action, "createdAt")
    VALUES (gen_random_uuid(), ticket_id, NULL,
      'Vorschlag gelöscht · Status: Geschlossen', now());
  END IF;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.taleshelf_close_proposal_ticket() FROM PUBLIC;
CREATE TRIGGER taleshelf_book_proposal_deleted AFTER DELETE ON public."BookContribution"
  FOR EACH ROW EXECUTE FUNCTION public.taleshelf_close_proposal_ticket();

-- Tickets whose proposal is already gone.
WITH orphaned AS (
  UPDATE public."SupportTicket" AS ticket
  SET status = 'CLOSED', "updatedAt" = now(), version = ticket.version + 1
  WHERE ticket."targetKind" = 'BOOK_PROPOSAL'
    AND ticket.status NOT IN ('RESOLVED', 'CLOSED')
    AND NOT EXISTS (SELECT 1 FROM public."BookContribution" c WHERE c.id = ticket."targetId")
  RETURNING ticket.id
)
INSERT INTO public."SupportEvent" (id, "ticketId", "actorId", action, "createdAt")
SELECT gen_random_uuid(), orphaned.id, NULL, 'Vorschlag gelöscht · Status: Geschlossen', now()
FROM orphaned;
