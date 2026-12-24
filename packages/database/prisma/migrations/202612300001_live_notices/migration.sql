-- Live notices: every change to a person's notifications or friend requests signals the API,
-- whoever made it (API, worker or SQL). The API passes the signal on to open browser tabs, which
-- then load the real data through the normal endpoints. The payload therefore only names the
-- account and whether something new arrived: '<user id>:new' or '<user id>:change'. Equal
-- payloads within one transaction are sent once.
CREATE FUNCTION taleshelf_notice_signal() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM pg_notify('taleshelf_notices', OLD."userId" || ':change');
  -- A bundled notice (reactions, join requests) moves up again with a new date.
  ELSIF TG_OP = 'INSERT' OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    PERFORM pg_notify('taleshelf_notices', NEW."userId" || ':new');
  ELSE
    PERFORM pg_notify('taleshelf_notices', NEW."userId" || ':change');
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER "Notification_signal" AFTER INSERT OR DELETE OR UPDATE OF "readAt", "createdAt"
  ON "Notification" FOR EACH ROW EXECUTE FUNCTION taleshelf_notice_signal();

CREATE FUNCTION taleshelf_friendship_signal() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE requester uuid; recipient uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    requester := OLD."requesterId"; recipient := OLD."recipientId";
  ELSE
    requester := NEW."requesterId"; recipient := NEW."recipientId";
  END IF;
  PERFORM pg_notify('taleshelf_notices', recipient || ':change');
  -- A request is declined quietly: the person who asked must not notice anything.
  IF TG_OP <> 'UPDATE' OR NEW."acceptedAt" IS DISTINCT FROM OLD."acceptedAt" THEN
    PERFORM pg_notify('taleshelf_notices', requester || ':change');
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER "Friendship_signal" AFTER INSERT OR UPDATE OR DELETE
  ON "Friendship" FOR EACH ROW EXECUTE FUNCTION taleshelf_friendship_signal();
