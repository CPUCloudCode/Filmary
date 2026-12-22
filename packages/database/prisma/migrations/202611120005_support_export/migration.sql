-- Read-only extension of the established worker export; no account deletion changes.
ALTER FUNCTION taleshelf_transfer_export(uuid) RENAME TO taleshelf_transfer_export_before_support;
CREATE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE result jsonb; owner_id uuid; rows jsonb;
BEGIN
  result := public.taleshelf_transfer_export_before_support(job_id);
  SELECT "userId" INTO STRICT owner_id FROM public."DataTransfer" WHERE id=job_id;
  SELECT coalesce(jsonb_agg(to_jsonb(t)-'sourceKey'),'[]') INTO rows
    FROM public."SupportTicket" t WHERE "requesterId"=owner_id;
  result := result || jsonb_build_object('SupportTicket',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(m)),'[]') INTO rows FROM public."SupportMessage" m
    JOIN public."SupportTicket" t ON t.id=m."ticketId"
    WHERE t."requesterId"=owner_id AND NOT m.internal;
  result := result || jsonb_build_object('SupportMessage',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(i)),'[]') INTO rows
    FROM public."ImprovementIdea" i WHERE "authorId"=owner_id;
  result := result || jsonb_build_object('ImprovementIdea',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(v)),'[]') INTO rows
    FROM public."ImprovementVote" v WHERE "userId"=owner_id;
  result := result || jsonb_build_object('ImprovementVote',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(c)),'[]') INTO rows
    FROM public."ImprovementComment" c WHERE "authorId"=owner_id;
  RETURN result || jsonb_build_object('ImprovementComment',rows);
END $$;
REVOKE ALL ON FUNCTION taleshelf_transfer_export(uuid) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_transfer_export(uuid) TO taleshelf_worker;
