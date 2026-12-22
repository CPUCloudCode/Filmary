import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { createDatabase } from '../packages/database/dist/index.js';
import { tmdbSettingsInput } from '../packages/contracts/dist/index.js';
import { prepareRun } from '../apps/api/dist/tmdb/prepare.js';
import { applyTask, StalePlan } from '../apps/api/dist/tmdb/apply.js';
import { TmdbSyncEngine } from '../apps/api/dist/tmdb/sync-engine.js';
import { encrypt } from '../apps/api/dist/auth/auth.service.js';

if (
  process.env.NODE_ENV === 'production' ||
  !['postgres', 'localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname)
)
  throw new Error('Local TMDB sync fixtures only.');
let db = createDatabase(process.env.DATABASE_URL);
const marker = randomUUID();
const mediaIds = Array.from({ length: 957 }, () => randomUUID());
let ownerId;
const remote = new Map();
const writes = [];
let failOnce = true;
let reviewBody = 'This is the account owner’s public review. '.repeat(4);
let base;
const settings = tmdbSettingsInput.parse({
  mode: 'TWO_WAY',
  schedule: 'MANUAL',
  syncRatings: true,
  syncFavorites: true,
  syncWatchlist: true,
  conflictPolicy: 'TALESHELF',
  importReviews: true,
});
const typeAt = (index) => (index >= 900 && index < 937 ? 'TV' : 'MOVIE');
const keyAt = (index) => typeAt(index) + ':' + (base + index);
const empty = () => ({ rating: null, favorite: false, watchlist: false });
// Only this isolated test client is substituted. No TMDB request is sent from this script.
const client = {
  async reviewDetails(id) {
    const index = Number(id.slice(4));
    return {
      id,
      content: index === 3 ? 'x'.repeat(12001) : reviewBody,
      media_id: base + index,
      media_type: typeAt(index) === 'MOVIE' ? 'movie' : 'tv',
      author_details: { username: index === 4 ? 'somebody-else' : 'reader' },
    };
  },
  async page(_account, _session, category, type, page) {
    const kind = type === 'movies' ? 'MOVIE' : 'TV';
    const field =
      category === 'rated' ? 'rating' : category === 'favorite' ? 'favorite' : 'watchlist';
    const selected = [...remote]
      .filter(([key, value]) => key.startsWith(kind + ':') && !!value[field])
      .sort(([a], [b]) => a.localeCompare(b));
    return {
      page,
      total_pages: Math.ceil(selected.length / 20),
      total_results: selected.length,
      results: selected.slice((page - 1) * 20, page * 20).map(([key, value]) => ({
        id: Number(key.split(':')[1]),
        ...(field === 'rating' ? { rating: value.rating / 10 } : {}),
      })),
    };
  },
  async state(type, id) {
    return { ...(remote.get((type === 'movie' ? 'MOVIE' : 'TV') + ':' + id) ?? empty()) };
  },
  async set(_account, _session, type, id, field, value) {
    writes.push({ type, id, field, value });
    const key = (type === 'movie' ? 'MOVIE' : 'TV') + ':' + id;
    const row = remote.get(key) ?? empty();
    row[field] = field === 'rating' && value !== null ? value * 10 : value;
    if (field === 'rating' && value !== null) row.watchlist = false;
    remote.set(key, row);
    if (id === base + 700 && field === 'rating' && failOnce) {
      failOnce = false;
      throw new Error('Simulated response lost after TMDB accepted the value');
    }
  },
  async reviews(_type, id, page) {
    const index = id - base;
    const content = index === 3 ? 'x'.repeat(12001) : reviewBody;
    const results = [0, 1, 3, 4].includes(index)
      ? [
          {
            id: 'own-' + index,
            content,
            updated_at: new Date().toISOString(),
            author: 'reader',
            author_details: { username: index === 4 ? 'somebody-else' : 'reader' },
          },
        ]
      : [];
    return { page, total_pages: results.length ? 1 : 0, total_results: results.length, results };
  },
};
async function contextFor(run) {
  return {
    db,
    run: {
      ...run,
      connection: await db.tmdbConnection.findUniqueOrThrow({ where: { userId: ownerId } }),
    },
    client,
    provider: {
      detail() {
        throw new Error('All fixture metadata is already present');
      },
    },
    settings: tmdbSettingsInput.parse(run.settings),
    session: 'test-session',
    username: 'reader',
    language: 'de-DE',
    region: 'DE',
    assertActive: async () => undefined,
  };
}
async function newPreview(config = settings) {
  // PREVIEW keeps the running API's background processor out of these isolated fixtures.
  const run = await db.tmdbSyncRun.create({
    data: { userId: ownerId, tmdbUserId: base, settings: config, status: 'PREVIEW' },
  });
  const context = await contextFor(run);
  await prepareRun(context, 'reader');
  return {
    run,
    context,
    tasks: await db.tmdbSyncTask.findMany({ where: { runId: run.id }, orderBy: { id: 'asc' } }),
  };
}
async function applyOne(context, task) {
  await db.tmdbSyncTask.update({ where: { id: task.id }, data: { attempts: { increment: 1 } } });
  try {
    await applyTask(context, task);
  } catch (error) {
    if (error instanceof StalePlan)
      await db.tmdbSyncTask.update({
        where: { id: task.id },
        data: { status: 'SKIPPED', error: error.reason },
      });
    else if (!(error instanceof Error) || !error.message.startsWith('Simulated response lost'))
      throw error;
  }
}
try {
  do {
    base = randomInt(1000000000, 1100000000);
  } while (
    (await db.externalReference.count({
      where: {
        provider: 'tmdb',
        externalId: { in: mediaIds.map((_, index) => String(base + index)) },
      },
    })) ||
    (await db.tmdbConnection.count({ where: { tmdbUserId: base } }))
  );
  const user = await db.user.create({
    data: {
      issuer: 'https://test.invalid',
      subject: marker,
      username: 'tmdb_sync_' + marker.replaceAll('-', '').slice(0, 12),
      displayName: 'TMDB large sync fixture',
      visibility: 'PUBLIC',
    },
  });
  ownerId = user.id;
  await db.media.createMany({
    data: mediaIds.map((id, index) => ({
      id,
      type: typeAt(index),
      title: 'TMDB fixture ' + marker + ' ' + index,
      originalTitle: 'TMDB sync fixture',
      language: 'de-DE',
      region: 'DE',
    })),
  });
  await db.externalReference.createMany({
    data: mediaIds.map((mediaId, index) => ({
      mediaId,
      provider: 'tmdb',
      type: typeAt(index),
      externalId: String(base + index),
    })),
  });
  await db.userMediaEntry.createMany({
    data: mediaIds.slice(0, 937).map((mediaId, index) => ({
      userId: ownerId,
      mediaId,
      status:
        index >= 900 ? 'WATCHING' : ['COMPLETED', 'WATCHING', 'PLANNING', 'DROPPED'][index % 4],
      rating: 60 + (index % 9) * 5,
      favorite: index % 7 === 0,
      notes: 'Private fixture note',
      visibility: 'PRIVATE',
    })),
  });
  await db.tmdbConnection.create({
    data: {
      userId: ownerId,
      tmdbUserId: base,
      username: 'reader',
      sessionToken: encrypt('test-session', 'ab'.repeat(32)),
      ...settings,
    },
  });
  const season = await db.season.create({
    data: { mediaId: mediaIds[900], number: 1, name: 'Fixture season' },
  });
  const episode = await db.episode.create({
    data: {
      seasonId: season.id,
      mediaId: mediaIds[900],
      number: 1,
      title: 'Fixture episode',
      runtimeMinutes: 42,
    },
  });
  await db.episodeProgress.create({
    data: { userId: ownerId, episodeId: episode.id, completedAt: new Date(), rating: 95 },
  });
  await db.watchEvent.create({
    data: {
      userId: ownerId,
      mediaId: mediaIds[900],
      episodeId: episode.id,
      watchedAt: new Date(),
      runtimeMinutes: 42,
      idempotencyKey: marker,
    },
  });
  const existingReview = 'My already published Taleshelf review. '.repeat(5);
  await db.review.create({
    data: {
      authorId: ownerId,
      mediaId: mediaIds[1],
      title: 'My review',
      body: existingReview,
      published: true,
      publishedAt: new Date(),
    },
  });
  for (let index = 0; index < 957; index++)
    if (index < 500 || index >= 900)
      remote.set(keyAt(index), {
        rating: index >= 937 ? 90 : 80,
        favorite: index % 11 === 0,
        watchlist: true,
      });
  let { run, context, tasks } = await newPreview();
  assert.equal(tasks.length, 957);
  assert.equal(
    await db.userMediaEntry.count({ where: { userId: ownerId } }),
    937,
    'Preview cannot import personal values',
  );
  assert.equal(writes.length, 0, 'Preview cannot mutate TMDB');
  const info = await new TmdbSyncEngine(db, {}, {}, {}).info(ownerId);
  assert.equal(info.total, 957);
  assert(
    info.samples.length > 0,
    'Changed examples must be visible, including JSON null reason values',
  );
  // Both sides can change after a preview. Neither newer edit may be overwritten.
  await db.userMediaEntry.update({
    where: { userId_mediaId: { userId: ownerId, mediaId: mediaIds[701] } },
    data: { rating: 97, notes: 'Edited after preview' },
  });
  remote.set(keyAt(702), { rating: 40, favorite: true, watchlist: true });
  for (const task of tasks.slice(0, 100)) await applyOne(context, task);
  assert((await db.tmdbSyncTask.count({ where: { runId: run.id, status: 'APPLIED' } })) > 0);
  // Drop the client and all context objects. Resume solely from persisted tasks and acknowledgements.
  await db.$disconnect();
  db = createDatabase(process.env.DATABASE_URL);
  context = await contextFor(await db.tmdbSyncRun.findUniqueOrThrow({ where: { id: run.id } }));
  tasks = await db.tmdbSyncTask.findMany({ where: { runId: run.id, status: 'PENDING' } });
  for (const task of tasks) await applyOne(context, task);
  for (const task of await db.tmdbSyncTask.findMany({
    where: { runId: run.id, status: 'PENDING' },
  }))
    await applyOne(context, task);
  assert.equal(await db.tmdbSyncTask.count({ where: { runId: run.id, status: 'PENDING' } }), 0);
  assert.equal(await db.userMediaEntry.count({ where: { userId: ownerId } }), 957);
  assert.equal(remote.get(keyAt(700)).rating, 95);
  assert.equal(
    writes.filter((write) => write.id === base + 700 && write.field === 'rating').length,
    1,
    'Unknown outcome must not duplicate a rating',
  );
  assert.equal(
    writes.filter((write) => write.id === base + 701 || write.id === base + 702).length,
    0,
    'Newer edits must prevent writes',
  );
  const local = await db.userMediaEntry.findUniqueOrThrow({
    where: { userId_mediaId: { userId: ownerId, mediaId: mediaIds[701] } },
  });
  assert.equal(local.rating, 97);
  assert.equal(local.notes, 'Edited after preview');
  assert.equal(
    (
      await db.userMediaEntry.findUniqueOrThrow({
        where: { userId_mediaId: { userId: ownerId, mediaId: mediaIds[0] } },
      })
    ).status,
    'COMPLETED',
  );
  assert.equal(
    (
      await db.userMediaEntry.findUniqueOrThrow({
        where: { userId_mediaId: { userId: ownerId, mediaId: mediaIds[900] } },
      })
    ).status,
    'WATCHING',
  );
  const imported = await db.userMediaEntry.findUniqueOrThrow({
    where: { userId_mediaId: { userId: ownerId, mediaId: mediaIds[950] } },
  });
  assert.equal(imported.visibility, 'PRIVATE');
  assert.equal(imported.rating, 90);
  assert.equal(await db.watchEvent.count({ where: { userId: ownerId } }), 1);
  assert.equal(
    (
      await db.episodeProgress.findUniqueOrThrow({
        where: { userId_episodeId: { userId: ownerId, episodeId: episode.id } },
      })
    ).rating,
    95,
  );
  const draft = await db.review.findUniqueOrThrow({
    where: { authorId_mediaId: { authorId: ownerId, mediaId: mediaIds[0] } },
  });
  assert.equal(draft.published, false);
  assert.equal(draft.visibility, 'PRIVATE');
  assert.equal(draft.spoiler, true);
  assert.equal(
    (
      await db.review.findUniqueOrThrow({
        where: { authorId_mediaId: { authorId: ownerId, mediaId: mediaIds[1] } },
      })
    ).body,
    existingReview,
  );
  assert.equal(
    await db.review.count({
      where: { authorId: ownerId, mediaId: { in: [mediaIds[3], mediaIds[4]] } },
    }),
    0,
    'Oversized and somebody else’s reviews must not be imported',
  );
  await db.tmdbSyncRun.update({ where: { id: run.id }, data: { status: 'PARTIAL' } });
  reviewBody = 'Updated TMDB text. '.repeat(8);
  const second = await newPreview({ ...settings, updateReviewDrafts: true });
  const task0 = second.tasks.find((task) => task.plan.mediaId === mediaIds[0]);
  assert(task0.plan.review, 'An unchanged imported draft can be updated with explicit opt-in');
  await applyOne(second.context, task0);
  assert.equal(
    (
      await db.review.findUniqueOrThrow({
        where: { authorId_mediaId: { authorId: ownerId, mediaId: mediaIds[0] } },
      })
    ).body,
    reviewBody,
  );
  await db.review.delete({ where: { id: draft.id } });
  await db.tmdbSyncRun.update({ where: { id: second.run.id }, data: { status: 'CANCELLED' } });
  const third = await newPreview({ ...settings, updateReviewDrafts: true });
  assert.equal(
    third.tasks.find((task) => task.plan.mediaId === mediaIds[0]).plan.review,
    null,
    'A deliberately deleted draft must not reappear',
  );
  const profileUrl = 'http://gateway:8080/api/users/' + user.username;
  const profile = async () => {
    const response = await fetch(profileUrl);
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.equal((await profile()).tmdbBadge, false);
  await db.tmdbConnection.update({ where: { userId: ownerId }, data: { showBadge: true } });
  assert.equal((await profile()).tmdbBadge, true);
  await db.tmdbConnection.update({ where: { userId: ownerId }, data: { needsReauth: true } });
  assert.equal((await profile()).tmdbBadge, false);
  console.log(
    'TMDB sync checks passed: 900 local films + 37 series, 20 remote titles, 957 persisted plans, client restart, unknown write outcome, concurrent edits, private review drafts, deletion tombstones, episode/viewing preservation and profile badge.',
  );
} finally {
  if (ownerId) await db.user.deleteMany({ where: { id: ownerId } });
  await db.media.deleteMany({ where: { id: { in: mediaIds } } });
  await db.$disconnect();
}
