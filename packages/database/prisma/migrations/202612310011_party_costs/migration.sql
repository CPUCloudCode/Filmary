-- Tickets and costs of a cinema visit: whoever laid out money (the host or guests the host
-- picked) enters it per person, so everybody sees what they owe to whom and what is settled.
ALTER TABLE "WatchParty" ADD COLUMN "currency" CHAR(3) NOT NULL DEFAULT 'EUR'
  CONSTRAINT "WatchParty_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');

CREATE TABLE "WatchPartyPayer" (
  "partyId" UUID NOT NULL REFERENCES "WatchParty"("id") ON DELETE CASCADE,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "note" VARCHAR(120) NOT NULL DEFAULT '',
  "remindedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  PRIMARY KEY ("partyId", "userId")
);
CREATE INDEX "WatchPartyPayer_userId_idx" ON "WatchPartyPayer" ("userId");

CREATE TABLE "WatchPartyCost" (
  "id" UUID NOT NULL PRIMARY KEY,
  "partyId" UUID NOT NULL REFERENCES "WatchParty"("id") ON DELETE CASCADE,
  "payerId" UUID,
  "kind" VARCHAR(6) NOT NULL CONSTRAINT "WatchPartyCost_kind_check"
    CHECK ("kind" IN ('TICKET', 'EXTRA', 'OWN')),
  "label" VARCHAR(40) NOT NULL DEFAULT '',
  "amount" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "WatchPartyCost_amount_check"
    CHECK ("amount" BETWEEN 0 AND 100000),
  "debtorUserId" UUID REFERENCES "User"("id") ON DELETE CASCADE,
  "debtorInviteeId" UUID REFERENCES "WatchPartyInvitee"("id") ON DELETE CASCADE,
  "debtorName" VARCHAR(40),
  "reportedAt" TIMESTAMPTZ(3),
  "paidAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  FOREIGN KEY ("partyId", "payerId") REFERENCES "WatchPartyPayer"("partyId", "userId") ON DELETE CASCADE,
  CONSTRAINT "WatchPartyCost_debtor_check"
    CHECK (num_nonnulls("debtorUserId", "debtorInviteeId", "debtorName") = 1),
  -- "Gets an own ticket" is a mark without a payer and without an amount.
  CONSTRAINT "WatchPartyCost_own_check"
    CHECK (("kind" = 'OWN') = ("payerId" IS NULL) AND ("kind" <> 'OWN' OR "amount" = 0))
);
CREATE INDEX "WatchPartyCost_partyId_payerId_idx" ON "WatchPartyCost" ("partyId", "payerId");
CREATE INDEX "WatchPartyCost_debtorUserId_idx" ON "WatchPartyCost" ("debtorUserId");
CREATE INDEX "WatchPartyCost_debtorInviteeId_idx" ON "WatchPartyCost" ("debtorInviteeId");

-- Link guests' addresses go a day after the night (as before); the payers' notes on how to pay
-- them back go half a year after it.
CREATE OR REPLACE FUNCTION taleshelf_party_guest_mail_cleanup() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE cleared integer;
BEGIN
  UPDATE public."WatchPartyPayer" y SET note = ''
  FROM public."WatchParty" p
  WHERE p.id = y."partyId" AND y.note <> ''
    AND coalesce(p."cancelledAt", p."startsAt", p."createdAt") < now() - interval '180 days';
  UPDATE public."WatchPartyInvitee" i
  SET email = NULL, "emailConfirmedAt" = NULL, "emailLink" = NULL
  FROM public."WatchParty" p
  WHERE p.id = i."partyId" AND i.email IS NOT NULL
    AND (p."cancelledAt" < now() - interval '1 day'
      OR p."startsAt" < now() - interval '1 day'
      OR (p."startsAt" IS NULL AND p."createdAt" < now() - interval '180 days'));
  GET DIAGNOSTICS cleared = ROW_COUNT;
  RETURN cleared;
END $$;

-- The export gains the own entries: what the person laid out and what they were asked to pay.
CREATE OR REPLACE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  owner_id uuid;
  options jsonb;
  sections jsonb;
  output_format text;
  media_types public."MediaType"[] := ARRAY[]::public."MediaType"[];
  result jsonb := '{}'::jsonb;
  spec text[];
  rows jsonb;
  media_ids uuid[];
  episode_ids uuid[];
  work_ids uuid[];
  author_ids uuid[];
BEGIN
  SELECT "userId", t.options INTO STRICT owner_id, options FROM public."DataTransfer" t
    WHERE id = job_id AND kind = 'EXPORT' AND status = 'QUEUED' AND "expiresAt" > now() FOR UPDATE;
  output_format := coalesce(options->>'format', 'archive');
  sections := coalesce(options->'sections',
    '["movies","series","books","lists","social","planning","profile","support"]'::jsonb);
  IF sections ? 'movies' THEN media_types := array_append(media_types, 'MOVIE'); END IF;
  IF sections ? 'series' THEN media_types := array_append(media_types, 'TV'); END IF;

  SELECT jsonb_build_object('_timeZone', timezone) INTO result FROM public."User" WHERE id = owner_id;
  IF output_format = 'archive' AND sections ? 'profile' THEN
    SELECT result || jsonb_build_object('profile', to_jsonb(u) - ARRAY['issuer','subject','staffRoles'])
      INTO result FROM public."User" u WHERE id = owner_id;
    SELECT coalesce(jsonb_agg(to_jsonb(i) - 'data' || jsonb_build_object('base64', encode(data, 'base64'))), '[]')
      INTO rows FROM public."UserImage" i WHERE "userId" = owner_id;
    result := result || jsonb_build_object('UserImage', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(t) - ARRAY['upload','download']), '[]') INTO rows
      FROM public."DataTransfer" t WHERE t."userId" = owner_id AND t.id <> job_id;
    result := result || jsonb_build_object('DataTransfer', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]') INTO rows FROM public."ImportRow" r
      JOIN public."DataTransfer" t ON t.id = r."transferId" WHERE t."userId" = owner_id;
    result := result || jsonb_build_object('ImportRow', rows);
    SELECT jsonb_build_object(
      'username', t.username, 'mode', t.mode, 'schedule', t.schedule,
      'syncRatings', t."syncRatings", 'syncFavorites', t."syncFavorites", 'syncWatchlist', t."syncWatchlist",
      'ratingsDirection', t."ratingsDirection", 'favoritesDirection', t."favoritesDirection",
      'watchlistDirection', t."watchlistDirection", 'initialPolicy', t."initialPolicy", 'conflictPolicy', t."conflictPolicy",
      'syncRemovals', t."syncRemovals", 'importReviews', t."importReviews", 'updateReviewDrafts', t."updateReviewDrafts",
      'reviewLanguage', t."reviewLanguage", 'showBadge', t."showBadge")
      INTO rows FROM public."TmdbConnection" t WHERE "userId" = owner_id;
    IF rows IS NOT NULL THEN result := result || jsonb_build_object('TmdbPreferences', rows); END IF;
    SELECT jsonb_build_object(
      'username', c.username, 'mode', c.mode, 'schedule', c.schedule, 'showBadge', c."showBadge",
      'syncReviews', c."syncReviews", 'syncLists', c."syncLists", 'syncGoals', c."syncGoals", 'syncFollows', c."syncFollows")
      INTO rows FROM public."HardcoverConnection" c WHERE "userId" = owner_id;
    IF rows IS NOT NULL THEN result := result || jsonb_build_object('HardcoverPreferences', rows); END IF;
  END IF;

  IF cardinality(media_types) > 0 THEN
    FOREACH spec SLICE 1 IN ARRAY ARRAY[
      ['UserMediaEntry','userId'], ['WatchEvent','userId'], ['Review','authorId'],
      ['RatingChange','userId'], ['ListActivity','userId'], ['SeasonRating','userId']
    ] LOOP
      CONTINUE WHEN output_format <> 'archive' AND spec[1] IN ('RatingChange','ListActivity','SeasonRating')
        AND NOT (output_format IN ('trakt','spreadsheet') AND spec[1] = 'SeasonRating');
      CONTINUE WHEN output_format = 'trakt' AND spec[1] = 'Review';
      CONTINUE WHEN output_format = 'simkl' AND spec[1] = 'Review';
      EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) || %s),''[]'') FROM public.%I t
        JOIN public."Media" m ON m.id = t."mediaId" WHERE t.%I = $1 AND m.type = ANY($2)',
        CASE WHEN spec[1] IN ('RatingChange','SeasonRating') THEN 'jsonb_build_object(''title'', m.title)'
          ELSE '''{}''::jsonb' END, spec[1], spec[2])
        INTO rows USING owner_id, media_types;
      result := result || jsonb_build_object(spec[1], rows);
    END LOOP;
    IF sections ? 'series' AND output_format IN ('archive','simkl','trakt','spreadsheet') THEN
      SELECT coalesce(jsonb_agg(to_jsonb(p)), '[]') INTO rows
        FROM public."EpisodeProgress" p WHERE "userId" = owner_id;
      result := result || jsonb_build_object('EpisodeProgress', rows);
    END IF;
  END IF;

  IF sections ? 'lists' AND output_format IN ('archive','letterboxd','trakt') THEN
    SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.position, l.id), '[]') INTO rows
      FROM public."CustomList" l WHERE "userId" = owner_id;
    result := result || jsonb_build_object('CustomList', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(i) - 'addedById' ORDER BY i."listId", i.position), '[]') INTO rows
      FROM public."CustomListItem" i JOIN public."CustomList" l ON l.id = i."listId"
      JOIN public."Media" m ON m.id = i."mediaId"
      WHERE l."userId" = owner_id AND (output_format IN ('archive','trakt') OR m.type = 'MOVIE');
    result := result || jsonb_build_object('CustomListItem', rows);
    IF output_format = 'archive' THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'mediaId', e."mediaId", 'position', e."favoritePosition") ORDER BY e."favoritePosition", e.id), '[]')
        INTO rows FROM public."UserMediaEntry" e WHERE e."userId" = owner_id AND e.favorite;
      result := result || jsonb_build_object('FavoriteMedia', rows);
    END IF;
  END IF;

  FOREACH spec SLICE 1 IN ARRAY ARRAY[
    ['books','BookEntry','userId'], ['books','BookReview','authorId'],
    ['books','BookContribution','authorId'], ['books','BookReviewReport','reporterId'],
    ['books','BookList','ownerId'], ['books','BookGoal','userId'],
    ['lists','PublicList','authorId'], ['lists','PublicListProposal','authorId'], ['lists','PublicListSave','userId'],
    ['lists','ShelfItem','userId'], ['lists','FavoriteEntity','userId'], ['lists','SavedLibraryView','userId'],
    ['social','PersonRating','userId'], ['social','ActivityReaction','userId'],
    ['social','ReviewLike','userId'], ['social','ReviewComment','authorId'],
    ['social','ReviewCommentVote','userId'], ['social','ReviewReport','reporterId'],
    ['social','Community','creatorId'], ['social','CommunityMember','userId'],
    ['social','CommunityJoinRequest','userId'], ['social','CommunityPost','authorId'],
    ['social','CommunityComment','authorId'], ['social','CommunityPostVote','userId'],
    ['social','CommunityCommentVote','userId'], ['social','CommunityReport','reporterId'],
    ['social','CommunitySave','userId'], ['social','CommunityPollVote','userId'],
    ['social','BookContributionReview','reviewerId'],
    ['social','ViewingRoute','authorId'], ['social','ViewingRouteReview','reviewerId'],
    ['social','PublicListReview','reviewerId'],
    ['planning','TheoryCapsule','userId'], ['planning','SeriesBookmark','userId'],
    ['planning','StreamingSubscription','userId'], ['planning','ForYouFeedback','userId'],
    ['planning','ForYouMute','userId'], ['planning','WatchPartyGuest','userId'],
    ['profile','Notification','userId'], ['profile','AuditEvent','userId'],
    ['profile','UserMilestone','userId'], ['profile','UserRanking','userId'],
    ['support','ImprovementIdea','authorId'], ['support','ImprovementVote','userId'],
    ['support','ImprovementComment','authorId']
  ] LOOP
    CONTINUE WHEN NOT (sections ? spec[1]);
    CONTINUE WHEN output_format <> 'archive' AND NOT
      (output_format = 'goodreads' AND spec[2] IN ('BookEntry','BookList'));
    IF spec[2] IN ('SeriesBookmark','ForYouFeedback') THEN
      EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object(''title'', m.title)),''[]'')
        FROM public.%I t JOIN public."Media" m ON m.id = t."mediaId" WHERE t.%I = $1',
        spec[2], spec[3]) INTO rows USING owner_id;
    ELSIF spec[2] = 'BookReviewReport' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(r) - ARRAY['reviewerId','decisionReason']), '[]') INTO rows
        FROM public."BookReviewReport" r WHERE "reporterId" = owner_id;
    ELSIF spec[2] = 'ShelfItem' THEN
      -- With the title, since books are not part of the lists section.
      SELECT coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('title', coalesce(m.title, w.title))
        ORDER BY s.board, s.place), '[]') INTO rows
        FROM public."ShelfItem" s LEFT JOIN public."Media" m ON m.id = s."mediaId"
        LEFT JOIN public."BookWork" w ON w.id = s."workId" WHERE s."userId" = owner_id;
    ELSIF spec[2] = 'PublicListSave' THEN
      -- With the name, so that an entry says something outside of Taleshelf.
      SELECT coalesce(jsonb_agg(jsonb_build_object('listId', s."listId", 'createdAt', s."createdAt",
        'title', l.texts->l.language->>'title') ORDER BY s."createdAt", s."listId"), '[]') INTO rows
        FROM public."PublicListSave" s JOIN public."PublicList" l ON l.id = s."listId"
        WHERE s."userId" = owner_id;
    ELSE
      EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t)),''[]'') FROM public.%I t WHERE %I = $1',
        spec[2], spec[3]) INTO rows USING owner_id;
    END IF;
    result := result || jsonb_build_object(spec[2], rows);
  END LOOP;

  IF output_format = 'archive' AND sections ? 'lists' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i."listId", i.position), '[]') INTO rows
      FROM public."PublicListItem" i JOIN public."PublicList" l ON l.id = i."listId"
      WHERE l."authorId" = owner_id;
    result := result || jsonb_build_object('PublicListItem', rows);
    -- Names of the books on own published and proposed lists.
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'title', w.title, 'authors', w.authors)), '[]')
      INTO rows FROM public."BookWork" w WHERE w.id IN (
        SELECT (item->>'workId')::uuid FROM jsonb_array_elements(result->'PublicListItem') item
        UNION
        SELECT (entry->>'id')::uuid FROM jsonb_array_elements(result->'PublicListProposal') proposal
          CROSS JOIN LATERAL jsonb_array_elements(proposal->'items') entry
          WHERE entry->>'kind' = 'book');
    result := result || jsonb_build_object('PublicListBook', rows);
  END IF;

  IF sections ? 'books' AND output_format IN ('archive','goodreads') THEN
    SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i."listId", i.position), '[]') INTO rows
      FROM public."BookListItem" i JOIN public."BookList" l ON l.id = i."listId" WHERE l."ownerId" = owner_id;
    result := result || jsonb_build_object('BookListItem', rows);
    IF output_format = 'archive' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(c) - 'data' || jsonb_build_object('base64', encode(data, 'base64'))), '[]')
        INTO rows FROM public."BookCoverUpload" c WHERE "uploaderId" = owner_id;
      result := result || jsonb_build_object('BookCoverUpload', rows);
    END IF;
    SELECT array_agg(DISTINCT (item->>'workId')::uuid) INTO work_ids
      FROM jsonb_each(result) AS entry(key, value)
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN entry.key IN ('BookEntry','BookListItem','BookReview','BookContribution')
        THEN entry.value ELSE '[]' END) item WHERE item->>'workId' IS NOT NULL;
    SELECT coalesce(jsonb_agg(to_jsonb(w) - 'providerData'), '[]') INTO rows
      FROM public."BookWork" w WHERE id = ANY(work_ids);
    result := result || jsonb_build_object('BookWork', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(e) - 'providerData' || jsonb_build_object('isbns',
      (SELECT coalesce(jsonb_agg(i.isbn ORDER BY i.isbn), '[]') FROM public."BookIsbn" i WHERE i."editionId" = e.id))), '[]')
      INTO rows FROM public."BookEdition" e WHERE "workId" = ANY(work_ids);
    result := result || jsonb_build_object('BookEdition', rows);
    IF output_format = 'archive' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(s) - 'payload'), '[]') INTO rows
        FROM public."BookSource" s WHERE "workId" = ANY(work_ids);
      result := result || jsonb_build_object('BookSource', rows);
      SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]'), array_agg(DISTINCT a."authorId")
        INTO rows, author_ids FROM public."BookWorkAuthor" a WHERE "workId" = ANY(work_ids);
      result := result || jsonb_build_object('BookWorkAuthor', rows);
      SELECT coalesce(jsonb_agg(to_jsonb(a) - 'sourceData'), '[]') INTO rows FROM public."BookAuthor" a
        WHERE id = ANY(author_ids) OR id IN
          (SELECT "bookAuthorId" FROM public."BookContribution" WHERE "authorId" = owner_id);
      result := result || jsonb_build_object('BookAuthor', rows);
    END IF;
  END IF;

  IF output_format = 'archive' AND sections ? 'social' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('username', u.username, 'createdAt', f."createdAt")), '[]')
      INTO rows FROM public."Follow" f JOIN public."User" u ON u.id = f."followingId" WHERE f."followerId" = owner_id;
    result := result || jsonb_build_object('following', rows);
    SELECT coalesce(jsonb_agg(jsonb_build_object('username', u.username, 'createdAt', f."createdAt")), '[]')
      INTO rows FROM public."Follow" f JOIN public."User" u ON u.id = f."followerId" WHERE f."followingId" = owner_id;
    result := result || jsonb_build_object('followers', rows);
    SELECT coalesce(jsonb_agg(jsonb_build_object('username', u.username, 'createdAt', b."createdAt")), '[]')
      INTO rows FROM public."Block" b JOIN public."User" u ON u.id = b."blockedId" WHERE b."blockerId" = owner_id;
    result := result || jsonb_build_object('blocking', rows);
    SELECT coalesce(jsonb_agg(
      (CASE WHEN f."requesterId" = owner_id THEN to_jsonb(f) - 'declinedAt' ELSE to_jsonb(f) END)
      || jsonb_build_object('username', u.username)), '[]') INTO rows FROM public."Friendship" f
      JOIN public."User" u ON u.id = CASE WHEN f."requesterId" = owner_id THEN f."recipientId" ELSE f."requesterId" END
      WHERE owner_id IN (f."requesterId", f."recipientId");
    result := result || jsonb_build_object('Friendship', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(p)), '[]') INTO rows FROM public."CommunityPoll" p
      JOIN public."CommunityPost" post ON post.id = p."postId" WHERE post."authorId" = owner_id;
    result := result || jsonb_build_object('CommunityPoll', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(o)), '[]') INTO rows FROM public."CommunityPollOption" o
      JOIN public."CommunityPost" post ON post.id = o."postId" WHERE post."authorId" = owner_id;
    result := result || jsonb_build_object('CommunityPollOption', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]') INTO rows FROM public."CommunityReference" r
      LEFT JOIN public."CommunityPost" p ON p.id = r."postId"
      LEFT JOIN public."Community" c ON c.id = r."communityId"
      WHERE p."authorId" = owner_id OR c."creatorId" = owner_id;
    result := result || jsonb_build_object('CommunityReference', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(i) - 'data' || jsonb_build_object('base64', encode(data, 'base64'))), '[]')
      INTO rows FROM public."CommunityImage" i JOIN public."Community" c ON c.id = i."communityId"
      WHERE c."creatorId" = owner_id;
    result := result || jsonb_build_object('CommunityImage', rows);
    SELECT coalesce(jsonb_agg(
      CASE WHEN r."recipientId" = owner_id THEN to_jsonb(r) ELSE to_jsonb(r) - 'dismissedAt' END), '[]')
      INTO rows FROM public."MediaRecommendation" r
      WHERE owner_id IN (r."senderId", r."recipientId");
    result := result || jsonb_build_object('MediaRecommendation', rows);
  END IF;

  IF output_format = 'archive' AND sections ? 'planning' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'mediaId', e."mediaId", 'plannedAt', e."plannedAt", 'priority', e.priority,
      'snoozedUntil', e."snoozedUntil", 'bingeWait', e."bingeWait",
      'withFriends', e."withFriends", 'withNames', e."withNames")), '[]')
      INTO rows FROM public."UserMediaEntry" e WHERE e."userId" = owner_id AND
        (e."plannedAt" IS NOT NULL OR e.priority > 0 OR e."snoozedUntil" IS NOT NULL OR e."bingeWait"
         OR cardinality(e."withFriends") > 0 OR cardinality(e."withNames") > 0);
    result := result || jsonb_build_object('MediaPlan', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(f) - 'tokenHash'), '[]') INTO rows
      FROM public."CalendarFeed" f WHERE "userId" = owner_id;
    result := result || jsonb_build_object('CalendarFeed', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(s) - 'token'), '[]') INTO rows
      FROM public."YearReviewShare" s WHERE "userId" = owner_id;
    result := result || jsonb_build_object('YearReviewShare', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(p) - 'inviteToken'), '[]') INTO rows
      FROM public."WatchParty" p WHERE "hostId" = owner_id;
    result := result || jsonb_build_object('WatchParty', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(o)), '[]') INTO rows FROM public."WatchPartyOption" o
      JOIN public."WatchParty" p ON p.id = o."partyId" WHERE p."hostId" = owner_id;
    result := result || jsonb_build_object('WatchPartyOption', rows);
    SELECT coalesce(jsonb_agg(jsonb_build_object('partyId', g."partyId", 'username', u.username)), '[]')
      INTO rows FROM public."WatchPartyGuest" g JOIN public."WatchParty" p ON p.id = g."partyId"
      JOIN public."User" u ON u.id = g."userId" WHERE p."hostId" = owner_id;
    result := result || jsonb_build_object('WatchPartyGuestHandle', rows);
    -- A link guest's address and mail settings are theirs, not the host's.
    SELECT coalesce(jsonb_agg(to_jsonb(i) - ARRAY['tokenHash','email','emailConfirmedAt',
      'emailLocale','timezone','emailLink']), '[]') INTO rows
      FROM public."WatchPartyInvitee" i JOIN public."WatchParty" p ON p.id = i."partyId" WHERE p."hostId" = owner_id;
    result := result || jsonb_build_object('WatchPartyInvitee', rows);
    -- Tickets and costs: own entries as the one who paid, and what others entered for them.
    SELECT coalesce(jsonb_agg(jsonb_build_object('partyId', y."partyId", 'note', y.note,
      'createdAt', y."createdAt")), '[]') INTO rows FROM public."WatchPartyPayer" y WHERE y."userId" = owner_id;
    result := result || jsonb_build_object('WatchPartyPayer', rows);
    SELECT coalesce(jsonb_agg(jsonb_build_object('partyId', c."partyId", 'kind', c.kind,
      'label', c.label, 'amount', c.amount, 'currency', p.currency,
      'paidBy', payer.username, 'for', coalesce(debtor.username, guest.name, c."debtorName"),
      'reportedAt', c."reportedAt", 'paidAt', c."paidAt", 'createdAt', c."createdAt")), '[]')
      INTO rows FROM public."WatchPartyCost" c JOIN public."WatchParty" p ON p.id = c."partyId"
      LEFT JOIN public."User" payer ON payer.id = c."payerId"
      LEFT JOIN public."User" debtor ON debtor.id = c."debtorUserId"
      LEFT JOIN public."WatchPartyInvitee" guest ON guest.id = c."debtorInviteeId"
      WHERE c."payerId" = owner_id OR c."debtorUserId" = owner_id;
    result := result || jsonb_build_object('WatchPartyCost', rows);
    -- Watch circles: own memberships (with the circle's name), own proposals and own votes.
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'circleId', c.id, 'name', c.name, 'description', c.description, 'role', m.role,
      'joinedAt', m."joinedAt", 'createdAt', m."createdAt",
      'shareWatchlist', m."shareWatchlist", 'shareServices', m."shareServices")), '[]')
      INTO rows FROM public."WatchCircleMember" m JOIN public."WatchCircle" c ON c.id = m."circleId"
      WHERE m."userId" = owner_id;
    result := result || jsonb_build_object('WatchCircleMembership', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]') INTO rows
      FROM public."WatchCircleCandidate" c WHERE c."addedById" = owner_id;
    result := result || jsonb_build_object('WatchCircleCandidate', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(v) || jsonb_build_object('circleId', c."circleId", 'mediaId', c."mediaId")), '[]')
      INTO rows FROM public."WatchCircleVote" v JOIN public."WatchCircleCandidate" c ON c.id = v."candidateId"
      WHERE v."userId" = owner_id;
    result := result || jsonb_build_object('WatchCircleVote', rows);
    -- Series added to a circle (the shared position belongs to the circle, not to one person).
    SELECT coalesce(jsonb_agg(jsonb_build_object('circleId', s."circleId", 'mediaId', s."mediaId",
      'createdAt', s."createdAt")), '[]')
      INTO rows FROM public."WatchCircleSeries" s WHERE s."addedById" = owner_id;
    result := result || jsonb_build_object('WatchCircleSeries', rows);
    -- Shared lists of other people: own memberships (with the list's name) and own additions.
    SELECT coalesce(jsonb_agg(jsonb_build_object('listId', l.id, 'name', l.name,
      'joinedAt', m."joinedAt", 'createdAt', m."createdAt")), '[]')
      INTO rows FROM public."CustomListMember" m JOIN public."CustomList" l ON l.id = m."listId"
      WHERE m."userId" = owner_id;
    result := result || jsonb_build_object('SharedListMembership', rows);
    SELECT coalesce(jsonb_agg(jsonb_build_object('listId', i."listId", 'mediaId', i."mediaId",
      'addedAt', i."addedAt")), '[]')
      INTO rows FROM public."CustomListItem" i JOIN public."CustomList" l ON l.id = i."listId"
      WHERE i."addedById" = owner_id AND l."userId" <> owner_id;
    result := result || jsonb_build_object('SharedListItem', rows);
  END IF;

  IF output_format = 'archive' AND sections ? 'support' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(t) - ARRAY['sourceKey','assigneeId']), '[]') INTO rows
      FROM public."SupportTicket" t WHERE "requesterId" = owner_id;
    result := result || jsonb_build_object('SupportTicket', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(m)), '[]') INTO rows FROM public."SupportMessage" m
      JOIN public."SupportTicket" t ON t.id = m."ticketId" WHERE t."requesterId" = owner_id AND NOT m.internal;
    result := result || jsonb_build_object('SupportMessage', rows);
    -- Attachment metadata only; the files themselves stay downloadable in the request.
    SELECT coalesce(jsonb_agg(to_jsonb(a) - ARRAY['data','uploaderId']), '[]') INTO rows
      FROM public."SupportAttachment" a JOIN public."SupportTicket" t ON t.id = a."ticketId"
      WHERE t."requesterId" = owner_id AND NOT a.internal;
    result := result || jsonb_build_object('SupportAttachment', rows);
  END IF;

  -- Resolve catalog references from selected rows, never from unselected personal records.
  SELECT array_agg(DISTINCT value::uuid) INTO episode_ids FROM (
    SELECT item->>field AS value FROM jsonb_each(result) AS entry(key, value)
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN entry.key IN ('EpisodeProgress','WatchEvent','TheoryCapsule')
      THEN entry.value ELSE '[]' END) item
    CROSS JOIN unnest(ARRAY['episodeId','sourceEpisodeId','targetEpisodeId']) field
  ) refs WHERE value IS NOT NULL;
  IF cardinality(episode_ids) > 0 THEN
    SELECT coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object('seasonNumber', s.number)), '[]') INTO rows
      FROM public."Episode" e JOIN public."Season" s ON s.id = e."seasonId" WHERE e.id = ANY(episode_ids);
    result := result || jsonb_build_object('Episode', rows);
  ELSIF output_format = 'archive' AND sections ? 'series' THEN
    result := result || jsonb_build_object('Episode', '[]'::jsonb);
  END IF;
  SELECT array_agg(DISTINCT value::uuid) INTO media_ids FROM (
    SELECT CASE
      WHEN entry.key = 'ForYouMute' AND item->>'kind' = 'SEED' THEN item->>'key'
      WHEN entry.key = 'FavoriteEntity' AND item->>'kind' = 'CHARACTER' THEN split_part(item->>'externalId', '_', 1)
      ELSE item->>'mediaId'
    END AS value
    FROM jsonb_each(result) AS entry(key, value)
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN entry.key IN (
      'UserMediaEntry','WatchEvent','Episode','Review','RatingChange','SeasonRating','ListActivity',
      'CustomListItem','FavoriteMedia','MediaPlan','TheoryCapsule','SeriesBookmark','WatchParty','MediaRecommendation',
      'WatchCircleCandidate','WatchCircleVote','WatchCircleSeries','SharedListItem','PublicListItem',
      'CommunityReference','Notification','ForYouFeedback','ImportRow','ForYouMute','FavoriteEntity','ShelfItem'
    ) THEN entry.value ELSE '[]' END) item
  ) refs WHERE value ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
  -- Titles own viewing routes lead to and name in their steps.
  SELECT coalesce(media_ids, '{}') || coalesce(array_agg(DISTINCT title.id::uuid), '{}') INTO media_ids
    FROM jsonb_array_elements(coalesce(result->'ViewingRoute', '[]')) route
    CROSS JOIN LATERAL (SELECT route->>'goalId' AS id
      UNION ALL SELECT step->>'mediaId' FROM jsonb_array_elements(route->'steps') step) title;
  -- Titles on own list proposals.
  SELECT coalesce(media_ids, '{}') || coalesce(array_agg(DISTINCT (entry->>'id')::uuid), '{}') INTO media_ids
    FROM jsonb_array_elements(coalesce(result->'PublicListProposal', '[]')) proposal
    CROSS JOIN LATERAL jsonb_array_elements(proposal->'items') entry WHERE entry->>'kind' = 'media';
  IF cardinality(media_types) > 0 OR sections ? 'lists' OR cardinality(media_ids) > 0 THEN
    SELECT coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('references',
      (SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]') FROM public."ExternalReference" r WHERE r."mediaId" = m.id))), '[]')
      INTO rows FROM public."Media" m WHERE m.id = ANY(media_ids);
    result := result || jsonb_build_object('Media', rows);
  END IF;
  RETURN result;
END $$;
