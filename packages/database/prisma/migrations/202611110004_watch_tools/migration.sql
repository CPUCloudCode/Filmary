ALTER TABLE "User" ADD COLUMN "blindRatings" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "SavedLibraryView" (
  "id" UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "name" VARCHAR(60) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" = 1),
  "filters" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SavedLibraryView_userId_createdAt_idx" ON "SavedLibraryView"("userId", "createdAt");
CREATE TABLE "TheoryCapsule" (
  "id" UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "mediaId" UUID NOT NULL,
  "sourceEpisodeId" UUID NOT NULL,
  "targetEpisodeId" UUID NOT NULL,
  "body" VARCHAR(3000) NOT NULL CHECK (length(trim("body")) > 0),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "openedAt" TIMESTAMPTZ(3),
  CONSTRAINT "TheoryCapsule_source_fkey" FOREIGN KEY ("sourceEpisodeId", "mediaId") REFERENCES "Episode"("id", "mediaId") ON DELETE CASCADE,
  CONSTRAINT "TheoryCapsule_target_fkey" FOREIGN KEY ("targetEpisodeId", "mediaId") REFERENCES "Episode"("id", "mediaId") ON DELETE CASCADE,
  CHECK ("sourceEpisodeId" <> "targetEpisodeId")
);
CREATE INDEX "TheoryCapsule_userId_mediaId_createdAt_idx" ON "TheoryCapsule"("userId", "mediaId", "createdAt");

-- Extend the job-scoped private export; no direct worker access.
CREATE OR REPLACE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE owner_id uuid; result jsonb; spec text[]; rows jsonb;
BEGIN
  SELECT "userId" INTO STRICT owner_id FROM public."DataTransfer"
    WHERE id=job_id AND kind='EXPORT' AND status='QUEUED' AND "expiresAt">now() FOR UPDATE;
    SELECT to_jsonb(u)-'issuer'-'subject' INTO result FROM public."User" u WHERE id=owner_id;
  result := jsonb_build_object('profile',result);
  FOREACH spec SLICE 1 IN ARRAY ARRAY[
    ['UserMediaEntry','userId'], ['EpisodeProgress','userId'], ['WatchEvent','userId'],
    ['SavedLibraryView','userId'], ['TheoryCapsule','userId'], ['CustomList','userId'], ['FavoriteEntity','userId'], ['UserMilestone','userId'],
    ['ListActivity','userId'], ['AuditEvent','userId'], ['Notification','userId'],
    ['Review','authorId'], ['ReviewLike','userId'], ['ReviewComment','authorId'],
    ['ReviewCommentVote','userId'], ['ReviewReport','reporterId'],
    ['Community','creatorId'], ['CommunityMember','userId'], ['CommunityPost','authorId'],
    ['CommunityComment','authorId'], ['CommunityPostVote','userId'],
    ['CommunityCommentVote','userId'], ['CommunityReport','reporterId'],
    ['CommunitySave','userId'], ['CommunityPollVote','userId'], ['UserRanking','userId']
  ] LOOP
    EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t)),''[]''::jsonb) FROM public.%I t WHERE %I=$1',spec[1],spec[2]) INTO rows USING owner_id;
    result := result || jsonb_build_object(spec[1],rows);
  END LOOP;
  SELECT coalesce(jsonb_agg(to_jsonb(i)), '[]') INTO rows FROM public."CustomListItem" i
    JOIN public."CustomList" l ON l.id=i."listId" WHERE l."userId"=owner_id;
  result := result || jsonb_build_object('CustomListItem',rows);
  SELECT coalesce(jsonb_agg(jsonb_build_object('kind',kind,'mime',mime,'version',version,
    'updatedAt',"updatedAt",'base64',encode(data,'base64'))),'[]') INTO rows
    FROM public."UserImage" WHERE "userId"=owner_id;
  result := result || jsonb_build_object('UserImage',rows);
  -- Peer handles are sufficient for portability; never export peers' private records.
  SELECT coalesce(jsonb_agg(jsonb_build_object('username',u.username,'createdAt',f."createdAt")),'[]') INTO rows
    FROM public."Follow" f JOIN public."User" u ON u.id=f."followingId" WHERE f."followerId"=owner_id;
  result := result || jsonb_build_object('following',rows);
  SELECT coalesce(jsonb_agg(jsonb_build_object('username',u.username,'createdAt',f."createdAt")),'[]') INTO rows
    FROM public."Follow" f JOIN public."User" u ON u.id=f."followerId" WHERE f."followingId"=owner_id;
  result := result || jsonb_build_object('followers',rows);
  SELECT coalesce(jsonb_agg(jsonb_build_object('username',u.username,'createdAt',b."createdAt")),'[]') INTO rows
    FROM public."Block" b JOIN public."User" u ON u.id=b."blockedId" WHERE b."blockerId"=owner_id;
  result := result || jsonb_build_object('blocking',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(f)),'[]') INTO rows FROM public."Friendship" f
    WHERE "requesterId"=owner_id OR "recipientId"=owner_id;
  result := result || jsonb_build_object('Friendship',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(p)),'[]') INTO rows FROM public."CommunityPoll" p
    JOIN public."CommunityPost" post ON post.id=p."postId" WHERE post."authorId"=owner_id;
  result := result || jsonb_build_object('CommunityPoll',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(o)),'[]') INTO rows FROM public."CommunityPollOption" o
    JOIN public."CommunityPost" post ON post.id=o."postId" WHERE post."authorId"=owner_id;
  result := result || jsonb_build_object('CommunityPollOption',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(ref)),'[]') INTO rows FROM public."CommunityReference" ref
    LEFT JOIN public."CommunityPost" post ON post.id=ref."postId"
    LEFT JOIN public."Community" channel ON channel.id=ref."communityId"
    WHERE post."authorId"=owner_id OR channel."creatorId"=owner_id;
  result := result || jsonb_build_object('CommunityReference',rows);
  SELECT coalesce(jsonb_agg(jsonb_build_object('communityId',i."communityId",'mime',i.mime,
    'version',i.version,'updatedAt',i."updatedAt",'base64',encode(i.data,'base64'))),'[]') INTO rows
    FROM public."CommunityImage" i JOIN public."Community" c ON c.id=i."communityId" WHERE c."creatorId"=owner_id;
  result := result || jsonb_build_object('CommunityImage',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(t)-'upload'-'download'),'[]') INTO rows FROM public."DataTransfer" t
    WHERE t."userId"=owner_id AND t.id<>job_id;
  result := result || jsonb_build_object('DataTransfer',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]') INTO rows FROM public."ImportRow" r
    JOIN public."DataTransfer" t ON t.id=r."transferId" WHERE t."userId"=owner_id;
  result := result || jsonb_build_object('ImportRow',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('references',
    (SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]') FROM public."ExternalReference" r WHERE r."mediaId"=m.id))),'[]')
    INTO rows FROM public."Media" m WHERE m.id IN (
      SELECT "mediaId" FROM public."UserMediaEntry" WHERE "userId"=owner_id UNION
      SELECT "mediaId" FROM public."WatchEvent" WHERE "userId"=owner_id UNION
      SELECT i."mediaId" FROM public."CustomListItem" i JOIN public."CustomList" l ON l.id=i."listId" WHERE l."userId"=owner_id UNION
      SELECT "mediaId" FROM public."Review" WHERE "authorId"=owner_id UNION
      SELECT e."mediaId" FROM public."Episode" e JOIN public."EpisodeProgress" p ON e.id=p."episodeId" WHERE p."userId"=owner_id);
  result := result || jsonb_build_object('Media',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object('seasonNumber',s.number)),'[]') INTO rows
    FROM public."Episode" e JOIN public."Season" s ON s.id=e."seasonId"
    WHERE e.id IN (SELECT "episodeId" FROM public."EpisodeProgress" WHERE "userId"=owner_id UNION
      SELECT "episodeId" FROM public."WatchEvent" WHERE "userId"=owner_id);
  RETURN result || jsonb_build_object('Episode',rows);
END $$;

