-- Community viewing routes: members propose an order across films, seasons and episodes, moderation
-- approves it (two moderators or one admin). A new version is a proposal of its own that
-- supersedes the published route on approval.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'ROUTE_PROPOSAL';

CREATE TABLE "ViewingRoute" (
  "id" UUID NOT NULL,
  "authorId" UUID,
  "title" VARCHAR(80) NOT NULL,
  "description" VARCHAR(500) NOT NULL DEFAULT '',
  "sourceUrl" VARCHAR(300),
  "steps" JSONB NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  "revision" INTEGER NOT NULL DEFAULT 1,
  "version" INTEGER NOT NULL DEFAULT 1,
  "replacesId" UUID,
  "decisionReason" VARCHAR(1000) NOT NULL DEFAULT '',
  "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "publishedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ViewingRoute_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ViewingRoute_values_check" CHECK (
    "status" IN ('PENDING','CHANGES_REQUESTED','APPROVED','REJECTED','WITHDRAWN','SUPERSEDED','ARCHIVED')
    AND "revision" > 0 AND "version" > 0
    AND length(trim("title")) >= 3
    AND jsonb_typeof("steps") = 'array' AND jsonb_array_length("steps") BETWEEN 2 AND 40
    AND ("sourceUrl" IS NULL OR "sourceUrl" LIKE 'https://%')
    AND ("status" NOT IN ('APPROVED','SUPERSEDED','ARCHIVED') OR "publishedAt" IS NOT NULL)
    AND ("replacesId" IS NULL OR "replacesId" <> "id")),
  CONSTRAINT "ViewingRoute_authorId_fkey" FOREIGN KEY ("authorId")
    REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "ViewingRoute_replacesId_fkey" FOREIGN KEY ("replacesId")
    REFERENCES "ViewingRoute"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "ViewingRoute_status_publishedAt_id_idx"
  ON "ViewingRoute"("status", "publishedAt" DESC, "id");
CREATE INDEX "ViewingRoute_authorId_createdAt_idx" ON "ViewingRoute"("authorId", "createdAt" DESC);
CREATE INDEX "ViewingRoute_replacesId_idx" ON "ViewingRoute"("replacesId");
-- A published route has one successor at most.
CREATE UNIQUE INDEX "ViewingRoute_successor_key" ON "ViewingRoute"("replacesId")
  WHERE "status" IN ('APPROVED','SUPERSEDED','ARCHIVED');

CREATE TABLE "ViewingRouteReview" (
  "routeId" UUID NOT NULL,
  "reviewerId" UUID NOT NULL,
  "revision" INTEGER NOT NULL,
  "verdict" VARCHAR(16) NOT NULL,
  "comment" VARCHAR(1000) NOT NULL DEFAULT '',
  "admin" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ViewingRouteReview_pkey" PRIMARY KEY ("routeId", "reviewerId", "revision"),
  CONSTRAINT "ViewingRouteReview_values_check" CHECK (
    "verdict" IN ('APPROVE','REQUEST_CHANGES','REJECT') AND "revision" > 0
    AND ("verdict" = 'APPROVE' OR length(trim("comment")) >= 5)),
  CONSTRAINT "ViewingRouteReview_routeId_fkey" FOREIGN KEY ("routeId")
    REFERENCES "ViewingRoute"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ViewingRouteReview_reviewerId_fkey" FOREIGN KEY ("reviewerId")
    REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ViewingRouteReview_reviewerId_idx" ON "ViewingRouteReview"("reviewerId");

ALTER TABLE "Notification"
  ADD COLUMN "routeId" UUID REFERENCES "ViewingRoute"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "Notification_routeId_idx" ON "Notification"("routeId") WHERE "routeId" IS NOT NULL;

-- Deleting an account keeps published routes without a name and removes everything else.
CREATE FUNCTION taleshelf_drop_unpublished_routes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  DELETE FROM public."ViewingRoute" WHERE "authorId" = OLD.id AND "publishedAt" IS NULL;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION taleshelf_drop_unpublished_routes() FROM PUBLIC;
CREATE TRIGGER "User_drop_unpublished_routes" BEFORE DELETE ON "User"
  FOR EACH ROW EXECUTE FUNCTION taleshelf_drop_unpublished_routes();

-- Aura: approved routes count as a contribution. New column at the end; grants stay.
CREATE OR REPLACE VIEW "UserAuraSignal" AS
WITH members AS (
  SELECT
    u."id",
    coalesce(u."privacy"->>'library', 'PRIVATE') = 'PUBLIC' AS library_public,
    coalesce(u."privacy"->>'lists', 'PRIVATE') = 'PUBLIC' AS lists_public,
    coalesce(u."privacy"->>'activity', 'PRIVATE') = 'PUBLIC' AS activity_public,
    coalesce(u."privacy"->>'social', 'PRIVATE') = 'PUBLIC' AS social_public
  FROM "User" u
)
SELECT
  m."id" AS "userId",
  (
    CASE WHEN m.library_public THEN
      (
        SELECT count(*)
        FROM "Review" r
        WHERE r."authorId" = m."id"
          AND r."published" = true
          AND r."hiddenAt" IS NULL
          AND r."visibility" = 'PUBLIC'
          AND NOT EXISTS (
            SELECT 1 FROM "UserMediaEntry" e
            WHERE e."userId" = r."authorId" AND e."mediaId" = r."mediaId" AND e."visibility" <> 'PUBLIC'
          )
      ) + (
        SELECT count(*)
        FROM "BookReview" r
        WHERE r."authorId" = m."id"
          AND r."published" = true
          AND r."hiddenAt" IS NULL
          AND r."visibility" = 'PUBLIC'
          AND NOT EXISTS (
            SELECT 1 FROM "BookEntry" e
            WHERE e."userId" = r."authorId" AND e."workId" = r."workId" AND e."visibility" <> 'PUBLIC'
          )
      )
    ELSE 0 END
  )::int AS "reviews",
  (
    SELECT count(*)
    FROM "CommunityPost" p
    JOIN "Community" c ON c."id" = p."communityId"
    WHERE p."authorId" = m."id" AND p."deletedAt" IS NULL AND p."removedAt" IS NULL AND c."access" = 'OPEN'
  )::int AS "posts",
  (
    (
      SELECT count(*)
      FROM "CommunityComment" cc
      JOIN "CommunityPost" p ON p."id" = cc."postId"
      JOIN "Community" c ON c."id" = p."communityId"
      WHERE cc."authorId" = m."id"
        AND cc."deletedAt" IS NULL AND cc."removedAt" IS NULL
        AND p."deletedAt" IS NULL AND p."removedAt" IS NULL
        AND c."access" = 'OPEN'
    ) + (
      SELECT count(*)
      FROM "ReviewComment" rc
      JOIN "Review" r ON r."id" = rc."reviewId"
      JOIN "User" ra ON ra."id" = r."authorId"
      WHERE rc."authorId" = m."id"
        AND rc."deletedAt" IS NULL AND rc."hiddenAt" IS NULL
        AND r."published" = true AND r."hiddenAt" IS NULL AND r."visibility" = 'PUBLIC'
        AND ra."visibility" = 'PUBLIC'
    )
  )::int AS "comments",
  (
    CASE WHEN m.library_public THEN
      (
        SELECT count(*) FROM "UserMediaEntry" e
        WHERE e."userId" = m."id" AND e."visibility" = 'PUBLIC' AND e."rating" IS NOT NULL
      ) + (
        SELECT count(*) FROM "BookEntry" e
        WHERE e."userId" = m."id" AND e."visibility" = 'PUBLIC' AND e."rating" IS NOT NULL
      )
    ELSE 0 END
  )::int AS "ratings",
  (
    CASE WHEN m.lists_public THEN
      (SELECT count(*) FROM "CustomList" l WHERE l."userId" = m."id" AND l."visibility" = 'PUBLIC')
      + (SELECT count(*) FROM "BookList" l WHERE l."ownerId" = m."id" AND l."visibility" = 'PUBLIC')
    ELSE 0 END
  )::int AS "lists",
  (
    SELECT count(*) FROM "BookContribution" bc
    WHERE bc."authorId" = m."id" AND bc."status" = 'APPROVED'
  )::int AS "contributions",
  (
    CASE WHEN m.library_public THEN (
      SELECT count(*)
      FROM "ReviewLike" l
      JOIN "Review" r ON r."id" = l."reviewId"
      WHERE r."authorId" = m."id"
        AND l."userId" <> m."id"
        AND r."published" = true
        AND r."hiddenAt" IS NULL
        AND r."visibility" = 'PUBLIC'
        AND NOT EXISTS (
          SELECT 1 FROM "UserMediaEntry" e
          WHERE e."userId" = r."authorId" AND e."mediaId" = r."mediaId" AND e."visibility" <> 'PUBLIC'
        )
    ) ELSE 0 END
  )::int AS "reviewLikes",
  (
    (
      SELECT count(*)
      FROM "CommunityPostVote" v
      JOIN "CommunityPost" p ON p."id" = v."postId"
      JOIN "Community" c ON c."id" = p."communityId"
      WHERE p."authorId" = m."id" AND v."userId" <> m."id" AND v."value" = 1
        AND p."deletedAt" IS NULL AND p."removedAt" IS NULL AND c."access" = 'OPEN'
    ) + (
      SELECT count(*)
      FROM "CommunityCommentVote" v
      JOIN "CommunityComment" cc ON cc."id" = v."commentId"
      JOIN "CommunityPost" p ON p."id" = cc."postId"
      JOIN "Community" c ON c."id" = p."communityId"
      WHERE cc."authorId" = m."id" AND v."userId" <> m."id" AND v."value" = 1
        AND cc."deletedAt" IS NULL AND cc."removedAt" IS NULL
        AND p."deletedAt" IS NULL AND p."removedAt" IS NULL
        AND c."access" = 'OPEN'
    )
  )::int AS "upvotes",
  (
    SELECT count(*)
    FROM "ReviewCommentVote" v
    JOIN "ReviewComment" rc ON rc."id" = v."commentId"
    JOIN "Review" r ON r."id" = rc."reviewId"
    JOIN "User" ra ON ra."id" = r."authorId"
    WHERE rc."authorId" = m."id" AND v."userId" <> m."id"
      AND rc."deletedAt" IS NULL AND rc."hiddenAt" IS NULL
      AND r."published" = true AND r."hiddenAt" IS NULL AND r."visibility" = 'PUBLIC'
      AND ra."visibility" = 'PUBLIC'
  )::int AS "commentVotes",
  (
    CASE WHEN m.activity_public THEN (
      SELECT count(*) FROM "ActivityReaction" a
      WHERE a."ownerId" = m."id" AND a."userId" <> m."id"
    ) ELSE 0 END
  )::int AS "reactions",
  (
    CASE WHEN m.social_public THEN (
      SELECT count(*) FROM "Follow" f WHERE f."followingId" = m."id"
    ) ELSE 0 END
  )::int AS "followers",
  (
    -- Published routes, including versions someone else improved on later; a member's own update
    -- of a route does not count twice.
    SELECT count(*) FROM "ViewingRoute" vr
    WHERE vr."authorId" = m."id"
      AND (
        vr."status" = 'APPROVED'
        OR (
          vr."status" = 'SUPERSEDED'
          AND NOT EXISTS (
            SELECT 1 FROM "ViewingRoute" next
            WHERE next."replacesId" = vr."id"
              AND next."authorId" = vr."authorId"
              AND next."status" IN ('APPROVED', 'SUPERSEDED', 'ARCHIVED')
          )
        )
      )
  )::int AS "routes"
FROM members m;

-- Data export: own routes and proposals, and reviews written as moderator.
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
    ['lists','FavoriteEntity','userId'], ['lists','SavedLibraryView','userId'],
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
    ELSE
      EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t)),''[]'') FROM public.%I t WHERE %I = $1',
        spec[2], spec[3]) INTO rows USING owner_id;
    END IF;
    result := result || jsonb_build_object(spec[2], rows);
  END LOOP;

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
      'WatchCircleCandidate','WatchCircleVote','WatchCircleSeries','SharedListItem',
      'CommunityReference','Notification','ForYouFeedback','ImportRow','ForYouMute','FavoriteEntity'
    ) THEN entry.value ELSE '[]' END) item
  ) refs WHERE value ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
  -- Titles named in the steps of own viewing routes.
  SELECT coalesce(media_ids, '{}') || coalesce(array_agg(DISTINCT (step->>'mediaId')::uuid), '{}') INTO media_ids
    FROM jsonb_array_elements(coalesce(result->'ViewingRoute', '[]')) route
    CROSS JOIN LATERAL jsonb_array_elements(route->'steps') step;
  IF cardinality(media_types) > 0 OR sections ? 'lists' OR cardinality(media_ids) > 0 THEN
    SELECT coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('references',
      (SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]') FROM public."ExternalReference" r WHERE r."mediaId" = m.id))), '[]')
      INTO rows FROM public."Media" m WHERE m.id = ANY(media_ids);
    result := result || jsonb_build_object('Media', rows);
  END IF;
  RETURN result;
END $$;
