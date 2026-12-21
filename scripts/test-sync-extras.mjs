import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { createDatabase } from '../packages/database/dist/index.js';
import { syncExtras } from '../apps/api/dist/sync/extras.js';

// Own lists and episode ratings against the real local database, with an in-memory provider.
// No Trakt or TMDB request is sent from this script.
if (
  process.env.NODE_ENV === 'production' ||
  !['postgres', 'localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname)
)
  throw new Error('Local sync fixtures only.');
const db = createDatabase(process.env.DATABASE_URL);
const marker = randomUUID();
const base = 900000000 + randomInt(0, 90000000);
const showId = randomUUID();
const movieIds = Array.from({ length: 4 }, () => randomUUID());
const movieKey = (index) => 'MOVIE:' + (base + 1 + index);
const show = String(base);
let ownerId;

// --- In-memory provider (whole points like Trakt) ----------------------------------------------
const remote = {
  ratings: new Map([
    [show + ':1:2', 70],
    [show + ':1:3', 60],
  ]),
  lists: new Map([
    [
      'r1',
      { id: 'r1', name: ' abend ', description: '', items: new Set([movieKey(1), movieKey(3)]) },
    ],
    [
      'r2',
      {
        id: 'r2',
        name: 'Nur dort',
        description: 'Von drüben',
        items: new Set([movieKey(0), 'MOVIE:' + (base + 50)]),
      },
    ],
  ]),
  created: 0,
  refuseRename: false,
};
const adapter = {
  provider: 'trakt',
  precision: 10,
  async episodeRatings() {
    return [...remote.ratings].map(([key, value]) => {
      const [title, season, episode] = key.split(':');
      return { show: title, season: Number(season), episode: Number(episode), value };
    });
  },
  async writeEpisodeRatings(rows) {
    for (const row of rows) {
      const key = row.show + ':' + row.season + ':' + row.episode;
      if (row.value === null) remote.ratings.delete(key);
      else remote.ratings.set(key, row.value);
    }
    return new Set();
  },
  async lists() {
    return [...remote.lists.values()].map((list) => ({ ...list, items: [...list.items] }));
  },
  async createList(name, description) {
    const id = 'new' + ++remote.created;
    remote.lists.set(id, { id, name, description, items: new Set() });
    return id;
  },
  async updateList(id, name, description) {
    if (remote.refuseRename) {
      const { SyncRefused } = await import('../apps/api/dist/sync/extras.js');
      throw new SyncRefused('Umbenennen abgelehnt.');
    }
    Object.assign(remote.lists.get(id), { name, description });
  },
  async addItems(id, keys) {
    for (const key of keys) remote.lists.get(id).items.add(key);
    return new Set();
  },
  async removeItems(id, keys) {
    for (const key of keys) remote.lists.get(id).items.delete(key);
  },
};
const rules = {
  episodeRatings: 'TWO_WAY',
  lists: 'TWO_WAY',
  initial: 'MERGE',
  conflict: 'SKIP',
  removals: false,
};
const run = (apply, overrides = {}) =>
  syncExtras({
    db,
    userId: ownerId,
    rules: { ...rules, ...overrides },
    adapter,
    apply,
    active: async () => undefined,
    media: async (type, tmdb) =>
      (
        await db.externalReference.findUnique({
          where: { provider_type_externalId: { provider: 'tmdb', type, externalId: tmdb } },
          select: { mediaId: true },
        })
      )?.mediaId ?? null,
  });
const counts = (summary) => Object.fromEntries(Object.entries(summary).filter(([, v]) => v));
const ratingOf = async (episodeId) =>
  (
    await db.episodeProgress.findUnique({
      where: { userId_episodeId: { userId: ownerId, episodeId } },
      select: { rating: true },
    })
  )?.rating;
const listItems = async (name) => {
  const list = await db.customList.findFirst({
    where: { userId: ownerId, name },
    select: {
      visibility: true,
      items: { select: { mediaId: true }, orderBy: { position: 'asc' } },
    },
  });
  return (
    list && {
      visibility: list.visibility,
      items: list.items.map((item) => movieIds.indexOf(item.mediaId)),
    }
  );
};

try {
  const user = await db.user.create({
    data: {
      issuer: 'https://test.invalid',
      subject: marker,
      username: 'sync_extras_' + marker.replaceAll('-', '').slice(0, 12),
      displayName: 'Sync extras fixture',
    },
  });
  ownerId = user.id;
  await db.media.createMany({
    data: [
      {
        id: showId,
        type: 'TV',
        title: 'Extras show ' + marker,
        originalTitle: 'Extras show',
        language: 'de-DE',
        region: 'DE',
      },
      ...movieIds.map((id, index) => ({
        id,
        type: 'MOVIE',
        title: 'Extras movie ' + index + ' ' + marker,
        originalTitle: 'Extras movie',
        language: 'de-DE',
        region: 'DE',
      })),
    ],
  });
  await db.externalReference.createMany({
    data: [
      { mediaId: showId, provider: 'tmdb', type: 'TV', externalId: show },
      ...movieIds.map((mediaId, index) => ({
        mediaId,
        provider: 'tmdb',
        type: 'MOVIE',
        externalId: String(base + 1 + index),
      })),
    ],
  });
  const season = await db.season.create({ data: { mediaId: showId, number: 1, name: 'S1' } });
  const episodes = [];
  for (const number of [1, 2, 3])
    episodes.push(
      await db.episode.create({
        data: { seasonId: season.id, mediaId: showId, number, title: 'E' + number },
      }),
    );
  // Episode 1 rated, episode 2 watched without a score, episode 3 not watched.
  await db.episodeProgress.createMany({
    data: [
      { userId: ownerId, episodeId: episodes[0].id, completedAt: new Date(), rating: 84 },
      { userId: ownerId, episodeId: episodes[1].id, completedAt: new Date() },
    ],
  });
  const evening = await db.customList.create({
    data: { userId: ownerId, name: 'Abend', visibility: 'PRIVATE', position: 0 },
  });
  const onlyHere = await db.customList.create({
    data: { userId: ownerId, name: 'Nur hier', description: 'Von hier', position: 1 },
  });
  await db.customListItem.createMany({
    data: [
      { listId: evening.id, mediaId: movieIds[0], position: 0 },
      { listId: evening.id, mediaId: movieIds[1], position: 1 },
      { listId: onlyHere.id, mediaId: movieIds[2], position: 0 },
    ],
  });

  // Preview: counted, nothing written on either side.
  const preview = await run(false);
  assert.deepEqual(counts(preview.summary), {
    episodeRatingsIn: 1,
    episodeRatingsOut: 1,
    episodeRatingsSkipped: 1,
    listsPaired: 3,
    listsCreatedHere: 1,
    listsCreatedThere: 1,
    listItemsIn: 3,
    listItemsOut: 2,
  });
  assert.equal(await db.syncEpisodeRating.count({ where: { userId: ownerId } }), 0);
  assert.equal(await db.syncListLink.count({ where: { userId: ownerId } }), 0);
  assert.equal(await db.customList.count({ where: { userId: ownerId } }), 2);
  assert.equal(remote.created, 0);
  assert.equal(remote.ratings.has(show + ':1:1'), false);

  // First sync: additions on both sides, unknown and unwatched entries skipped.
  const first = await run(true);
  assert.deepEqual(counts(first.summary), {
    episodeRatingsIn: 1,
    episodeRatingsOut: 1,
    episodeRatingsSkipped: 1,
    listsPaired: 3,
    listsCreatedHere: 1,
    listsCreatedThere: 1,
    listItemsIn: 2,
    listItemsOut: 2,
    listItemsSkipped: 1,
  });
  assert.equal(remote.ratings.get(show + ':1:1'), 80, 'Taleshelf 84 becomes 8 of 10');
  assert.equal(await ratingOf(episodes[1].id), 70);
  assert.equal(await ratingOf(episodes[2].id), undefined, 'unwatched episodes stay unrated');
  assert.deepEqual(await listItems('Abend'), { visibility: 'PRIVATE', items: [0, 1, 3] });
  assert.deepEqual(await listItems('Nur dort'), { visibility: 'PRIVATE', items: [0] });
  assert.deepEqual(
    [...remote.lists.get('r1').items].sort(),
    [movieKey(0), movieKey(1), movieKey(3)].sort(),
  );
  assert.deepEqual(remote.lists.get('new1'), {
    id: 'new1',
    name: 'Nur hier',
    description: 'Von hier',
    items: new Set([movieKey(2)]),
  });
  assert.equal(await db.syncEpisodeRating.count({ where: { userId: ownerId } }), 2);
  assert.equal(await db.syncListLink.count({ where: { userId: ownerId } }), 3);

  // Nothing changed: nothing moves (the unknown and unwatched entries are counted again).
  const second = await run(true);
  assert.deepEqual(counts(second.summary), {
    episodeRatingsSkipped: 1,
    listsPaired: 3,
    listItemsSkipped: 1,
  });

  // One-sided changes move; a local removal without "transfer removals" stays local.
  await db.episodeProgress.update({
    where: { userId_episodeId: { userId: ownerId, episodeId: episodes[0].id } },
    data: { rating: 55 },
  });
  remote.ratings.set(show + ':1:2', 50);
  await db.customListItem.delete({
    where: { listId_mediaId: { listId: evening.id, mediaId: movieIds[1] } },
  });
  remote.lists.get('r1').name = 'Abendprogramm';
  const third = await run(true);
  assert.deepEqual(counts(third.summary), {
    episodeRatingsIn: 1,
    episodeRatingsOut: 1,
    episodeRatingsSkipped: 1,
    listsPaired: 3,
    listItemsSkipped: 1,
  });
  assert.equal(remote.ratings.get(show + ':1:1'), 60, '55 rounds to 6 of 10');
  assert.equal(await ratingOf(episodes[1].id), 50);
  assert.ok(remote.lists.get('r1').items.has(movieKey(1)), 'removal waits for the switch');
  assert.deepEqual((await listItems('Abendprogramm')).items, [0, 3]);

  // With removals: only new removals move, the earlier one stays decided.
  await db.customListItem.delete({
    where: { listId_mediaId: { listId: evening.id, mediaId: movieIds[0] } },
  });
  remote.ratings.delete(show + ':1:2');
  const fourth = await run(true, { removals: true });
  assert.equal(fourth.summary.listItemsRemoved, 1);
  assert.equal(fourth.summary.episodeRatingsRemoved, 1);
  assert.equal(remote.lists.get('r1').items.has(movieKey(0)), false);
  assert.ok(remote.lists.get('r1').items.has(movieKey(1)));
  assert.equal(await ratingOf(episodes[1].id), null);

  // Both sides changed: the conflict rule keeps both until one gives way.
  await db.episodeProgress.update({
    where: { userId_episodeId: { userId: ownerId, episodeId: episodes[0].id } },
    data: { rating: 30 },
  });
  remote.ratings.set(show + ':1:1', 90);
  const fifth = await run(true);
  assert.equal(fifth.summary.episodeRatingConflicts, 1);
  assert.equal(await ratingOf(episodes[0].id), 30);
  assert.equal(remote.ratings.get(show + ':1:1'), 90);
  const sixth = await run(true, { conflict: 'REMOTE' });
  assert.equal(sixth.summary.episodeRatingsIn, 1);
  assert.equal(await ratingOf(episodes[0].id), 90);

  // A refused rename keeps the old baseline and is retried, never pulled back.
  await db.customList.update({ where: { id: onlyHere.id }, data: { name: 'Nur hier, neu' } });
  remote.refuseRename = true;
  const refused = await run(true);
  assert.deepEqual(refused.notes, ['Umbenennen abgelehnt.']);
  assert.ok(await listItems('Nur hier, neu'), 'the Taleshelf name stays');
  remote.refuseRename = false;
  await run(true);
  assert.equal(remote.lists.get('new1').name, 'Nur hier, neu');

  // A deleted list ends its pairing; the other side stays and is not created again.
  await db.customList.delete({ where: { id: onlyHere.id } });
  remote.lists.delete('r2');
  const seventh = await run(true);
  assert.equal(seventh.summary.listsCreatedHere + seventh.summary.listsCreatedThere, 0);
  assert.ok(remote.lists.has('new1'), 'whole lists are never deleted');
  assert.ok(await listItems('Nur dort'), 'the Taleshelf copy of a deleted remote list stays');
  const links = await db.syncListLink.findMany({
    where: { userId: ownerId },
    select: { remoteId: true, listId: true, remoteGone: true },
  });
  assert.equal(links.find((link) => link.remoteId === 'new1').listId, null);
  assert.equal(links.find((link) => link.remoteId === 'r2').remoteGone, true);

  // A changed direction ignores old baselines: only additions move, never removals.
  remote.lists.get('r1').items.add(movieKey(2));
  const eighth = await run(true, { lists: 'IMPORT', removals: true });
  assert.equal(eighth.summary.listItemsRemoved, 0);
  assert.ok((await listItems('Abendprogramm')).items.includes(2));

  console.log(
    'Sync extras checks passed: preview without writes, two-way episode ratings with rounding, watched-only imports, list pairing by name, private list creation, unknown titles, removals switch, conflicts, refused renames, deleted lists and direction changes.',
  );
} finally {
  if (ownerId) await db.user.deleteMany({ where: { id: ownerId } });
  await db.media.deleteMany({ where: { id: { in: [showId, ...movieIds] } } });
  await db.$disconnect();
}
