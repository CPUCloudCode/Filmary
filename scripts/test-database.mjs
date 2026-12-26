import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createDatabase } from '../packages/database/dist/index.js';
import { publicPrivacy, rankingQueryInput } from '../packages/contracts/dist/index.js';
import { AnalyticsService } from '../apps/api/dist/analytics/analytics.module.js';
import { ReviewsService } from '../apps/api/dist/reviews/reviews.module.js';
import { SpoilerService } from '../apps/api/dist/spoilers/spoilers.module.js';
import { reviewListInput, commentListInput } from '../apps/api/dist/reviews/query.js';
const db = createDatabase(process.env.DATABASE_URL);
const analytics = new AnalyticsService(db);
const fixture = randomUUID();
let mediaId;
let tvMediaId;
let peerId;
try {
  const user = await db.user.create({
    data: {
      issuer: 'https://test.invalid',
      subject: fixture,
      username: 'test_' + fixture.replaceAll('-', '').slice(0, 16),
      displayName: 'Database test fixture',
    },
  });
  const media = await db.media.create({
    data: {
      type: 'MOVIE',
      title: 'Database test fixture',
      originalTitle: 'Database test fixture',
      language: 'de-DE',
      region: 'DE',
    },
  });
  mediaId = media.id;
  await db.externalReference.create({
    data: { mediaId, provider: 'test', type: 'MOVIE', externalId: fixture },
  });
  await assert.rejects(
    db.season.create({ data: { mediaId, number: 1, name: 'Invalid film season' } }),
  );
  const tv = await db.media.create({
    data: {
      type: 'TV',
      title: 'TV database fixture',
      originalTitle: 'TV database fixture',
      language: 'de-DE',
      region: 'DE',
    },
  });
  tvMediaId = tv.id;
  const season = await db.season.create({ data: { mediaId: tv.id, number: 1, name: 'Season 1' } });
  const episode = await db.episode.create({
    data: { mediaId: tv.id, seasonId: season.id, number: 1, title: 'Episode fixture' },
  });
  await assert.rejects(
    db.watchEvent.create({
      data: { mediaId: tv.id, userId: user.id, watchedAt: new Date(), idempotencyKey: 'invalid' },
    }),
  );
  await db.watchEvent.create({
    data: {
      mediaId: tv.id,
      episodeId: episode.id,
      userId: user.id,
      watchedAt: new Date(),
      idempotencyKey: fixture,
    },
  });
  assert.equal(user.visibility, 'PRIVATE');
  assert.equal(user.privacy.library, 'PRIVATE');
  assert.equal(user.quickAdd, false);
  const entry = await db.userMediaEntry.create({ data: { userId: user.id, mediaId: media.id } });
  assert.equal(entry.visibility, 'PRIVATE');
  const tvEntryKey = { userId: user.id, mediaId: tv.id };
  const chosen = await db.userMediaEntry.create({
    data: { ...tvEntryKey, visibility: 'FOLLOWERS' },
  });
  assert.equal(chosen.visibility, 'FOLLOWERS');
  await db.userMediaEntry.delete({ where: { id: chosen.id } });
  await db.user.update({ where: { id: user.id }, data: { visibility: 'PUBLIC' } });
  const publicEntry = await db.userMediaEntry.create({ data: tvEntryKey });
  assert.equal(publicEntry.visibility, 'PUBLIC');
  assert.equal(
    (await db.userMediaEntry.findUniqueOrThrow({ where: { id: entry.id } })).visibility,
    'PRIVATE',
  );
  await db.userMediaEntry.delete({ where: { id: publicEntry.id } });
  await db.user.update({ where: { id: user.id }, data: { visibility: 'PRIVATE' } });
  await assert.rejects(db.userMediaEntry.create({ data: { userId: user.id, mediaId: media.id } }));
  await assert.rejects(
    db.userMediaEntry.updateMany({ where: { userId: user.id }, data: { rating: 101 } }),
  );
  const roles =
    await db.$queryRaw`SELECT rolname, rolsuper FROM pg_roles WHERE rolname IN ('taleshelf_app','taleshelf_worker')`;
  assert(roles.every((role) => !role.rolsuper));
  const permissions =
    await db.$queryRaw`SELECT has_table_privilege('taleshelf_worker', '"User"', 'SELECT') AS personal, has_table_privilege('taleshelf_worker', '"Media"', 'SELECT') AS metadata`;
  assert.equal(permissions[0].personal, false);
  assert.equal(permissions[0].metadata, true);
  // Popularity: the worker reads one aggregate view, never the activity tables behind it.
  const popularity =
    await db.$queryRaw`SELECT has_table_privilege('taleshelf_worker', '"MediaPopularitySignal"', 'SELECT') AS signal, has_table_privilege('taleshelf_worker', '"WatchEvent"', 'SELECT') AS watches, has_table_privilege('taleshelf_worker', '"ListActivity"', 'SELECT') AS activity`;
  assert.equal(popularity[0].signal, true);
  assert.equal(popularity[0].watches, false);
  assert.equal(popularity[0].activity, false);
  const analyticsPermissions =
    await db.$queryRaw`SELECT has_table_privilege('taleshelf_worker', '"SiteStatsSignal"', 'SELECT') AS site_signal, has_table_privilege('taleshelf_worker', '"SiteCommunitySignal"', 'SELECT') AS community_signal, has_table_privilege('taleshelf_worker', '"SiteCommunityDailySignal"', 'SELECT') AS community_daily, has_table_privilege('taleshelf_worker', '"SiteCommunityItem"', 'SELECT') AS community_items, has_table_privilege('taleshelf_worker', '"WatchCircle"', 'SELECT') AS circles, has_table_privilege('taleshelf_worker', '"CommunityPost"', 'SELECT') AS posts, has_table_privilege('taleshelf_worker', '"SiteStatsDailySignal"', 'SELECT') AS daily_signal, has_table_privilege('taleshelf_worker', '"UserRankingSignal"', 'SELECT') AS ranking_signal, has_table_privilege('taleshelf_worker', '"SiteStatsSnapshot"', 'INSERT') AS snapshot_write, has_table_privilege('taleshelf_worker', '"UserRanking"', 'INSERT') AS ranking_write`;
  assert.equal(analyticsPermissions[0].site_signal, true);
  assert.equal(analyticsPermissions[0].community_signal, true);
  assert.equal(analyticsPermissions[0].community_daily, true);
  assert.equal(analyticsPermissions[0].community_items, false);
  assert.equal(analyticsPermissions[0].circles, false);
  assert.equal(analyticsPermissions[0].posts, false);
  assert.equal(analyticsPermissions[0].daily_signal, true);
  assert.equal(analyticsPermissions[0].ranking_signal, true);
  assert.equal(analyticsPermissions[0].snapshot_write, true);
  assert.equal(analyticsPermissions[0].ranking_write, true);
  const review = await db.review.create({
    data: { authorId: user.id, mediaId, title: 'Draft', body: 'Draft' },
  });
  assert.equal(review.visibility, 'PUBLIC');
  await assert.rejects(
    db.review.create({
      data: { authorId: user.id, mediaId, title: 'Duplicate', body: 'Duplicate' },
    }),
  );
  await assert.rejects(
    db.review.update({
      where: { id: review.id },
      data: { published: true, publishedAt: new Date() },
    }),
  );
  await db.review.update({
    where: { id: review.id },
    data: { published: true, publishedAt: new Date(), body: 'x'.repeat(80) },
  });
  const comment = await db.reviewComment.create({
    data: { reviewId: review.id, authorId: user.id, body: 'Comment' },
  });
  const reply = await db.reviewComment.create({
    data: { reviewId: review.id, authorId: user.id, body: 'Reply', parentId: comment.id },
  });
  const otherReview = await db.review.create({
    data: { authorId: user.id, mediaId: tv.id, title: 'Other title', body: 'Draft' },
  });
  await assert.rejects(
    db.reviewComment.create({
      data: {
        reviewId: otherReview.id,
        authorId: user.id,
        body: 'Wrong thread',
        parentId: comment.id,
      },
    }),
  );
  await db.reviewComment.update({
    where: { id: comment.id },
    data: { deletedAt: new Date(), body: '' },
  });
  assert.equal(
    (await db.reviewComment.findUnique({ where: { id: reply.id } })).parentId,
    comment.id,
  );
  await db.reviewLike.create({ data: { reviewId: review.id, userId: user.id } });
  await assert.rejects(db.reviewLike.create({ data: { reviewId: review.id, userId: user.id } }));
  await db.reviewReport.create({
    data: {
      reviewId: review.id,
      commentId: comment.id,
      reporterId: user.id,
      targetKey: 'comment:' + comment.id,
      reason: 'Fixture report',
    },
  });
  await db.review.delete({ where: { id: review.id } });
  assert.equal(await db.reviewComment.count({ where: { reviewId: review.id } }), 0);
  assert.equal(await db.reviewLike.count({ where: { reviewId: review.id } }), 0);
  assert.equal(await db.reviewReport.count({ where: { reviewId: review.id } }), 0);
  const reviewPermissions =
    await db.$queryRaw`SELECT has_table_privilege('taleshelf_worker', '"Review"', 'SELECT') AS worker, has_table_privilege('taleshelf_app', '"Review"', 'INSERT') AS app`;
  assert.equal(reviewPermissions[0].worker, false);
  assert.equal(reviewPermissions[0].app, true);
  // Ranking precedes pagination; private rows must not consume public page slots.
  await db.user.createMany({
    data: Array.from({ length: 25 }, (_, i) => ({
      issuer: 'https://test.invalid',
      subject: fixture + '-rank-' + i,
      username: 'rank_' + fixture.replaceAll('-', '').slice(0, 12) + '_' + i,
      displayName: 'Ranking fixture',
      // New accounts start private; these reviewers publish deliberately.
      visibility: 'PUBLIC',
      privacy: publicPrivacy,
    })),
  });
  const reviewers = await db.user.findMany({
    where: { issuer: 'https://test.invalid', subject: { startsWith: fixture + '-rank-' } },
    orderBy: { username: 'asc' },
  });
  for (const [index, author] of reviewers.entries()) {
    const item = await db.review.create({
      data: {
        authorId: author.id,
        mediaId,
        title: 'Ranking fixture',
        body: 'x'.repeat(80),
        published: true,
        publishedAt: new Date(),
        visibility: index === 0 ? 'PRIVATE' : 'PUBLIC',
      },
    });
    await db.userMediaEntry.create({
      data: { userId: author.id, mediaId, status: null, rating: 40 + index, visibility: 'PUBLIC' },
    });
    if (index)
      await db.reviewLike.createMany({
        data: reviewers.slice(0, index).map((liker) => ({ userId: liker.id, reviewId: item.id })),
      });
  }
  const service = new ReviewsService(db, new SpoilerService(db));
  const firstPage = await service.list(null, reviewListInput.parse({ mediaId }), 'de-DE');
  assert.equal(firstPage.items.length, 20);
  assert(firstPage.nextCursor);
  assert.equal(firstPage.items[0].likes, 24);
  const secondPage = await service.list(
    null,
    reviewListInput.parse({ mediaId, cursor: firstPage.nextCursor }),
    'de-DE',
  );
  assert.equal(secondPage.items.length, 4);
  assert.equal(secondPage.nextCursor, null);
  assert.equal(new Set([...firstPage.items, ...secondPage.items].map((item) => item.id)).size, 24);
  await assert.rejects(
    service.list(
      null,
      reviewListInput.parse({ mediaId, sort: 'newest', cursor: firstPage.nextCursor }),
      'de-DE',
    ),
  );
  const highest = await service.list(
    null,
    reviewListInput.parse({ mediaId, sort: 'score_high', minScore: 60 }),
    'de-DE',
  );
  assert.deepEqual(
    highest.items.map((item) => item.rating),
    [64, 63, 62, 61, 60],
  );
  const peer = await db.user.create({
    data: {
      issuer: 'https://test.invalid',
      subject: fixture + '-peer',
      username: 'test_peer_' + fixture.replaceAll('-', '').slice(0, 14),
      displayName: 'Thread deletion fixture',
      visibility: 'PUBLIC',
      privacy: publicPrivacy,
    },
  });
  peerId = peer.id;
  const peerReview = await db.review.create({
    data: {
      authorId: peer.id,
      mediaId,
      title: 'Peer review',
      body: 'x'.repeat(800),
      published: true,
      publishedAt: new Date(),
    },
  });
  const authored = await db.reviewComment.create({
    data: { reviewId: peerReview.id, authorId: user.id, body: 'Author text to erase' },
  });
  const survivingReply = await db.reviewComment.create({
    data: {
      reviewId: peerReview.id,
      authorId: peer.id,
      body: 'Reply to preserve',
      parentId: authored.id,
    },
  });
  await db.reviewComment.createMany({
    data: Array.from({ length: 32 }, (_, index) => ({
      reviewId: peerReview.id,
      authorId: reviewers[index % reviewers.length].id,
      body: 'Vote fixture ' + index,
      createdAt: new Date(Date.now() + index * 1000),
    })),
  });
  const votedRoots = await db.reviewComment.findMany({
    where: { reviewId: peerReview.id, body: { startsWith: 'Vote fixture ' } },
    orderBy: { createdAt: 'asc' },
  });
  for (const [index, root] of votedRoots.entries()) {
    const voters = reviewers.filter((person) => person.id !== root.authorId).slice(0, index % 7);
    if (voters.length)
      await db.reviewCommentVote.createMany({
        data: voters.map((person) => ({ commentId: root.id, userId: person.id })),
      });
  }
  const topRoot = votedRoots[27];
  const comments = await service.comments(
    peerReview.id,
    user.id,
    commentListInput.parse({ limit: 1 }),
  );
  assert.equal(comments.items.length, 1);
  assert.equal(comments.items[0].id, topRoot.id);
  assert.equal(comments.items[0].votes, 6);
  await db.reviewCommentVote.create({ data: { commentId: topRoot.id, userId: user.id } });
  await assert.rejects(
    db.reviewCommentVote.create({ data: { commentId: topRoot.id, userId: user.id } }),
  );
  const voted = await service.comments(
    peerReview.id,
    user.id,
    commentListInput.parse({ limit: 1 }),
  );
  assert.equal(voted.items[0].votes, 7);
  assert.equal(voted.items[0].voted, true);
  const allComments = [...voted.items];
  let nextCommentCursor = voted.nextCursor;
  while (nextCommentCursor) {
    const next = await service.comments(
      peerReview.id,
      user.id,
      commentListInput.parse({ cursor: nextCommentCursor, limit: 10 }),
    );
    allComments.push(...next.items);
    nextCommentCursor = next.nextCursor;
  }
  assert.equal(allComments.length, 33);
  assert.equal(new Set(allComments.map((item) => item.id)).size, 33);
  await assert.rejects(
    service.comments(
      peerReview.id,
      user.id,
      commentListInput.parse({ cursor: voted.nextCursor, sort: 'newest' }),
    ),
  );
  assert.equal(
    (
      await service.comments(
        peerReview.id,
        null,
        commentListInput.parse({ sort: 'newest', limit: 1 }),
      )
    ).items[0].id,
    votedRoots[31].id,
  );
  assert.equal(
    (
      await service.comments(
        peerReview.id,
        null,
        commentListInput.parse({ sort: 'oldest', limit: 1 }),
      )
    ).items[0].id,
    authored.id,
  );
  assert.equal(
    (await service.comments(peerReview.id, null, commentListInput.parse({ parentId: authored.id })))
      .items[0].id,
    survivingReply.id,
  );
  await db.block.create({ data: { blockerId: user.id, blockedId: topRoot.authorId } });
  assert.notEqual(
    (await service.comments(peerReview.id, user.id, commentListInput.parse({ limit: 1 }))).items[0]
      .id,
    topRoot.id,
  );
  await db.block.delete({
    where: { blockerId_blockedId: { blockerId: user.id, blockedId: topRoot.authorId } },
  });
  await analytics.refresh();
  const siteStats = await analytics.siteStats(null);
  assert(siteStats.updatedAt && siteStats.nextUpdateAt);
  assert(siteStats.totals.users >= 26);
  assert.equal(siteStats.daily.length, 30);
  assert.equal(siteStats.monthly.length, 12);
  const topReviewer = reviewers.at(-1);
  // Existing installations can have more highly ranked users than the fixtures.
  async function publiclyRanked(username) {
    for (let page = 1; ; page++) {
      const result = await analytics.rankings(
        null,
        rankingQueryInput.parse({ category: 'ratings', page }),
      );
      if (result.items.some((item) => item.user.username === username)) return true;
      if (page >= result.totalPages) return false;
    }
  }
  assert(await publiclyRanked(topReviewer.username));
  await db.user.update({
    where: { id: topReviewer.id },
    data: {
      privacy: { library: 'PUBLIC', stats: 'PRIVATE', diary: 'PRIVATE', activity: 'PRIVATE' },
    },
  });
  assert(!(await publiclyRanked(topReviewer.username)));
  await db.user.delete({ where: { id: user.id } });
  const tombstone = await db.reviewComment.findUnique({ where: { id: authored.id } });
  assert.equal(tombstone.authorId, null);
  assert.equal(tombstone.body, '');
  assert(tombstone.deletedAt);
  assert.equal(
    (await db.reviewComment.findUnique({ where: { id: survivingReply.id } })).parentId,
    authored.id,
  );
  assert.equal(await db.userMediaEntry.count({ where: { userId: user.id } }), 0);
  console.log(
    'Database integration checks passed: private profiles, profile-based entry defaults, uniqueness, rating constraints, limited roles and cascades.',
  );
} finally {
  await db.user.deleteMany({ where: { subject: fixture } });
  if (peerId) await db.user.deleteMany({ where: { id: peerId } });
  await db.user.deleteMany({
    where: { issuer: 'https://test.invalid', subject: { startsWith: fixture + '-rank-' } },
  });
  if (mediaId) await db.media.deleteMany({ where: { id: mediaId } });
  if (tvMediaId) await db.media.deleteMany({ where: { id: tvMediaId } });
  await analytics.refresh().catch(() => {});
  await db.$disconnect();
}
