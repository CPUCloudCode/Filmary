import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDatabase } from '../packages/database/dist/index.js';
import { processTransfer } from '../apps/worker/dist/transfers/worker.js';
import { parseTaleshelfArchive } from '../apps/worker/dist/transfers/archive.js';
import { unzipSync, strFromU8, strToU8 } from '../apps/worker/node_modules/fflate/esm/index.mjs';

const db = createDatabase(process.env.DATABASE_URL);
const marker = randomUUID();
const users = [];
const mediaIds = [];
const bookIds = [];
const expiresAt = new Date(Date.now() + 3600000);
async function makeJob(userId, kind = 'IMPORT', status = 'PREVIEW', options = {}) {
  return db.dataTransfer.create({
    data: {
      userId,
      kind,
      status,
      filename: 'fixture.csv',
      fingerprint: marker,
      options,
      expiresAt,
      summary: {
        total: 0,
        ready: 0,
        review: 0,
        applied: 0,
        skipped: 0,
        processed: 0,
        warnings: [],
      },
    },
  });
}
try {
  for (let i = 0; i < 2; i++)
    users.push(
      await db.user.create({
        data: {
          issuer: 'https://transfer-test.invalid',
          subject: marker + '-' + i,
          username: 't_' + randomUUID().replaceAll('-', '').slice(0, 20),
          displayName: 'Transfer fixture ' + i,
        },
      }),
    );
  const owner = users[0];
  const peer = users[1];
  for (let i = 0; i < 2; i++) {
    const media = await db.media.create({
      data: {
        type: 'MOVIE',
        title: 'Transfer fixture ' + i,
        originalTitle: 'Transfer fixture ' + i,
        runtimeMinutes: 123,
        language: 'de-DE',
        region: 'DE',
        releaseDate: new Date('2001-01-01'),
      },
    });
    mediaIds.push(media.id);
    await db.externalReference.create({
      data: { mediaId: media.id, provider: 'test', type: 'MOVIE', externalId: marker + '-' + i },
    });
  }
  const payload = {
    title: 'Transfer fixture',
    year: 2001,
    type: 'MOVIE',
    sourceKey: marker,
    status: 'COMPLETED',
    rating: 90,
    favorite: true,
    notes: 'Imported notes',
    reviews: [{ body: 'A private imported review', date: null }],
    watches: [{ date: null, key: 'undated:1' }],
    lists: ['Private imported list'],
    listMetadata: { 'Private imported list': { description: 'Imported description', position: 7 } },
  };
  const matcher = {
    match: async () => ({ mediaId: mediaIds[0], candidates: [] }),
    // Imports search in the owner's interface language; the fake ignores it.
    forLanguage() {
      return this;
    },
  };
  const job = await makeJob(owner.id);
  const row = await db.importRow.create({
    data: { transferId: job.id, position: 0, payload, status: 'READY', mediaId: mediaIds[0] },
  });
  await db.$queryRaw`SELECT taleshelf_transfer_apply(${row.id}::uuid)::text`;
  assert.equal(
    await db.userMediaEntry.count({ where: { userId: owner.id } }),
    0,
    'Preview must not write personal data',
  );
  await db.dataTransfer.update({ where: { id: job.id }, data: { status: 'IMPORTING' } });
  await processTransfer(db, matcher, job.id);
  let entry = await db.userMediaEntry.findUniqueOrThrow({
    where: { userId_mediaId: { userId: owner.id, mediaId: mediaIds[0] } },
  });
  assert.equal(entry.rating, 90);
  assert.equal(entry.visibility, 'PRIVATE');
  let watches = await db.watchEvent.findMany({ where: { userId: owner.id } });
  assert.equal(watches.length, 1);
  assert(watches[0].backfill);
  assert.equal(watches[0].runtimeMinutes, 123);
  const review = await db.review.findFirstOrThrow({ where: { authorId: owner.id } });
  assert(!review.published);
  assert.equal(review.visibility, 'PRIVATE');
  assert.equal(
    (await db.customList.findFirstOrThrow({ where: { userId: owner.id } })).visibility,
    'PRIVATE',
  );
  assert.equal(
    (await db.customList.findFirstOrThrow({ where: { userId: owner.id } })).description,
    'Imported description',
  );
  assert.equal(
    (await db.customListItem.findFirstOrThrow({ where: { mediaId: mediaIds[0] } })).position,
    7,
  );
  const again = await makeJob(owner.id, 'IMPORT', 'IMPORTING');
  await db.importRow.create({
    data: { transferId: again.id, position: 0, payload, status: 'READY', mediaId: mediaIds[0] },
  });
  await processTransfer(db, matcher, again.id);
  assert.equal(
    await db.watchEvent.count({ where: { userId: owner.id } }),
    1,
    'Repeat import must be idempotent',
  );
  await db.dataTransfer.update({ where: { id: again.id }, data: { status: 'UNDOING' } });
  await processTransfer(db, matcher, again.id);
  assert.equal(
    await db.watchEvent.count({ where: { userId: owner.id } }),
    1,
    'Undoing a repeat must preserve the original view',
  );
  const views = await makeJob(owner.id, 'IMPORT', 'IMPORTING');
  await db.importRow.create({
    data: {
      transferId: views.id,
      position: 0,
      status: 'READY',
      mediaId: mediaIds[1],
      payload: {
        ...payload,
        reviews: [],
        lists: [],
        watches: [
          { date: '2020-01-02', key: '2020-01-02:1' },
          { date: '2020-01-02', key: '2020-01-02:2' },
        ],
      },
    },
  });
  await processTransfer(db, matcher, views.id);
  assert.equal(
    await db.watchEvent.count({ where: { userId: owner.id, mediaId: mediaIds[1] } }),
    2,
    'Same-day rewatches must survive',
  );
  await db.dataTransfer.update({ where: { id: views.id }, data: { status: 'UNDOING' } });
  await processTransfer(db, matcher, views.id);
  assert.equal(await db.watchEvent.count({ where: { userId: owner.id, mediaId: mediaIds[1] } }), 0);
  assert.equal(
    await db.userMediaEntry.count({ where: { userId: owner.id, mediaId: mediaIds[1] } }),
    0,
  );

  await db.userMediaEntry.update({
    where: { id: entry.id },
    data: { notes: 'Edited after import' },
  });
  await db.customList.updateMany({
    where: { userId: owner.id },
    data: { name: 'Renamed after import' },
  });
  await db.review.update({ where: { id: review.id }, data: { body: 'Edited after import' } });
  await db.dataTransfer.update({ where: { id: job.id }, data: { status: 'UNDOING' } });
  await processTransfer(db, matcher, job.id);
  entry = await db.userMediaEntry.findUniqueOrThrow({ where: { id: entry.id } });
  assert.equal(entry.notes, 'Edited after import', 'Undo preserves later edits');
  assert.equal(
    (await db.review.findUniqueOrThrow({ where: { id: review.id } })).body,
    'Edited after import',
  );
  assert.equal(
    (await db.customList.findFirstOrThrow({ where: { userId: owner.id } })).name,
    'Renamed after import',
  );
  assert.equal(await db.watchEvent.count({ where: { userId: owner.id } }), 0);
  for (const visibility of ['PUBLIC', 'FOLLOWERS']) {
    const existingList = await db.customList.create({
      data: { userId: owner.id, name: 'Visibility fixture list', visibility: 'PRIVATE' },
    });
    const visibleJob = await makeJob(owner.id, 'IMPORT', 'IMPORTING');
    await db.dataTransfer.update({
      where: { id: visibleJob.id },
      data: { options: { visibility } },
    });
    await db.importRow.create({
      data: {
        transferId: visibleJob.id,
        position: 0,
        status: 'READY',
        mediaId: mediaIds[1],
        payload: { ...payload, lists: ['Visibility fixture list'] },
      },
    });
    await db.importRow.create({
      data: {
        transferId: visibleJob.id,
        position: 1,
        status: 'READY',
        mediaId: mediaIds[0],
        payload: { ...payload, reviews: [], lists: [], watches: [], notes: '', favorite: false },
      },
    });
    await processTransfer(db, matcher, visibleJob.id);
    assert.equal(
      (
        await db.userMediaEntry.findUniqueOrThrow({
          where: { userId_mediaId: { userId: owner.id, mediaId: mediaIds[0] } },
        })
      ).visibility,
      'PRIVATE',
      'A public import must never publish an existing private entry',
    );
    assert.equal(
      (
        await db.userMediaEntry.findUniqueOrThrow({
          where: { userId_mediaId: { userId: owner.id, mediaId: mediaIds[1] } },
        })
      ).visibility,
      visibility,
    );
    const importedList = await db.customList.findFirstOrThrow({
      where: { userId: owner.id, name: 'Visibility fixture list', visibility },
    });
    assert.notEqual(
      importedList.id,
      existingList.id,
      'An existing private list must not be made public',
    );
    const draft = await db.review.findFirstOrThrow({
      where: { authorId: owner.id, mediaId: mediaIds[1] },
    });
    assert.equal(draft.visibility, 'PRIVATE');
    assert.equal(draft.published, false);
    const privateRepeat = await makeJob(owner.id, 'IMPORT', 'IMPORTING');
    await db.importRow.create({
      data: {
        transferId: privateRepeat.id,
        position: 0,
        status: 'READY',
        mediaId: mediaIds[1],
        payload: { ...payload, lists: ['Visibility fixture list'] },
      },
    });
    await processTransfer(db, matcher, privateRepeat.id);
    assert.equal(
      (
        await db.userMediaEntry.findUniqueOrThrow({
          where: { userId_mediaId: { userId: owner.id, mediaId: mediaIds[1] } },
        })
      ).visibility,
      visibility,
      'Repeat imports preserve existing entry visibility',
    );
    for (const id of [privateRepeat.id, visibleJob.id]) {
      await db.dataTransfer.update({ where: { id }, data: { status: 'UNDOING' } });
      await processTransfer(db, matcher, id);
    }
    assert.equal(
      await db.userMediaEntry.count({ where: { userId: owner.id, mediaId: mediaIds[1] } }),
      0,
    );
    assert.equal(
      (await db.customList.findUniqueOrThrow({ where: { id: existingList.id } })).visibility,
      'PRIVATE',
    );
    await db.customList.delete({ where: { id: existingList.id } });
  }
  const previous = await db.userMediaEntry.create({
    data: {
      userId: owner.id,
      mediaId: mediaIds[1],
      rating: 42,
      notes: 'Existing',
      status: 'WATCHING',
      visibility: 'PUBLIC',
    },
  });
  const merge = await makeJob(owner.id, 'IMPORT', 'IMPORTING');
  await db.importRow.create({
    data: {
      transferId: merge.id,
      position: 0,
      payload: { ...payload, reviews: [], lists: [] },
      status: 'READY',
      mediaId: mediaIds[1],
    },
  });
  await processTransfer(db, matcher, merge.id);
  const merged = await db.userMediaEntry.findUniqueOrThrow({ where: { id: previous.id } });
  assert.equal(merged.rating, 42);
  assert.equal(merged.notes, 'Existing');
  assert.equal(merged.status, 'WATCHING');
  assert.equal(merged.visibility, 'PUBLIC');
  assert.equal(merged.favorite, false, 'Keep preserves an existing false favorite');
  await db.dataTransfer.update({ where: { id: merge.id }, data: { status: 'UNDOING' } });
  await processTransfer(db, matcher, merge.id);
  assert.equal(
    (await db.userMediaEntry.findUniqueOrThrow({ where: { id: previous.id } })).favorite,
    false,
  );

  await db.userMediaEntry.update({ where: { id: previous.id }, data: { favorite: true } });
  const baseline = await db.userMediaEntry.findUniqueOrThrow({ where: { id: previous.id } });
  const publishedReview = await db.review.create({
    data: {
      authorId: owner.id,
      mediaId: mediaIds[1],
      title: 'Existing review',
      body: 'Existing published review. This text deliberately meets the minimum length for a published review.',
      visibility: 'PUBLIC',
      published: true,
      publishedAt: new Date(),
    },
  });
  const originalWatch = await db.watchEvent.create({
    data: {
      userId: owner.id,
      mediaId: mediaIds[1],
      watchedAt: new Date('2020-01-02T18:00:00Z'),
      runtimeMinutes: 123,
      idempotencyKey: 'original:' + marker,
    },
  });
  const overwritePayload = {
    ...payload,
    favorite: false,
    providedFields: ['status', 'favorite'],
    lists: [],
    watches: [{ date: '2020-01-02', key: '2020-01-02:1' }],
  };
  async function applyMerge(mergePayload, mergePolicy = 'OVERWRITE') {
    const transfer = await makeJob(owner.id, 'IMPORT', 'IMPORTING');
    await db.dataTransfer.update({
      where: { id: transfer.id },
      data: { options: { mergePolicy } },
    });
    await db.importRow.create({
      data: {
        transferId: transfer.id,
        position: 0,
        payload: mergePayload,
        status: 'READY',
        mediaId: mediaIds[1],
      },
    });
    await processTransfer(db, matcher, transfer.id);
    return transfer;
  }
  async function undoMerge(transfer) {
    await db.dataTransfer.update({ where: { id: transfer.id }, data: { status: 'UNDOING' } });
    await processTransfer(db, matcher, transfer.id);
  }
  const overwrittenJob = await applyMerge(overwritePayload);
  const overwritten = await db.userMediaEntry.findUniqueOrThrow({ where: { id: previous.id } });
  assert.equal(overwritten.rating, 90);
  assert.equal(overwritten.favorite, false, 'An explicit source false replaces true');
  assert.equal(overwritten.status, 'COMPLETED');
  assert(overwritten.notes.startsWith('Imported notes'));
  assert(overwritten.notes.includes('A private imported review'));
  assert.equal(overwritten.visibility, 'PUBLIC', 'Overwrite must preserve existing visibility');
  assert.equal(
    await db.userMediaEntry.count({ where: { userId: owner.id, mediaId: mediaIds[1] } }),
    1,
  );
  assert.equal(await db.watchEvent.count({ where: { userId: owner.id, mediaId: mediaIds[1] } }), 1);
  assert.deepEqual(
    await db.review.findUniqueOrThrow({ where: { id: publishedReview.id } }),
    publishedReview,
  );

  const overwriteRepeat = await applyMerge(overwritePayload);
  assert.deepEqual(
    await db.userMediaEntry.findUniqueOrThrow({ where: { id: previous.id } }),
    overwritten,
    'Repeating an overwrite, including an appended review, must be a true no-op',
  );
  await undoMerge(overwriteRepeat);
  assert.deepEqual(
    await db.userMediaEntry.findUniqueOrThrow({ where: { id: previous.id } }),
    overwritten,
  );
  await undoMerge(overwrittenJob);
  const restored = await db.userMediaEntry.findUniqueOrThrow({ where: { id: previous.id } });
  for (const key of ['id', 'rating', 'status', 'favorite', 'notes', 'visibility'])
    assert.equal(restored[key], baseline[key], 'Undo restores overwritten ' + key);
  assert.deepEqual(
    await db.watchEvent.findUniqueOrThrow({ where: { id: originalWatch.id } }),
    originalWatch,
  );

  const missingPayload = {
    ...payload,
    status: 'PLANNING',
    favorite: false,
    notes: '',
    providedFields: [],
    reviews: [],
    lists: [],
    watches: [],
  };
  delete missingPayload.rating;
  const missingJob = await applyMerge(missingPayload);
  assert.deepEqual(
    await db.userMediaEntry.findUniqueOrThrow({ where: { id: previous.id } }),
    restored,
    'Missing fields and parser defaults must not erase existing data',
  );
  await undoMerge(missingJob);

  const legacyPayload = { ...missingPayload };
  delete legacyPayload.providedFields;
  const legacyJob = await applyMerge(legacyPayload);
  assert.deepEqual(
    await db.userMediaEntry.findUniqueOrThrow({ where: { id: previous.id } }),
    restored,
    'Older staged imports without field provenance must be conservative',
  );
  await undoMerge(legacyJob);

  await db.userMediaEntry.update({ where: { id: previous.id }, data: { rating: null, notes: '' } });
  const fillJob = await applyMerge(
    {
      ...overwritePayload,
      reviews: [],
      watches: [],
    },
    'KEEP',
  );
  const filled = await db.userMediaEntry.findUniqueOrThrow({ where: { id: previous.id } });
  assert.equal(filled.rating, 90, 'Keep still fills a missing rating');
  assert.equal(filled.notes, 'Imported notes', 'Keep still fills empty notes');
  assert.equal(filled.status, 'WATCHING');
  assert.equal(filled.favorite, true, 'Keep preserves an existing true favorite');
  await undoMerge(fillJob);

  const laterEditJob = await applyMerge({ ...overwritePayload, reviews: [] });
  await db.userMediaEntry.update({
    where: { id: previous.id },
    data: { notes: 'Edited after overwrite' },
  });
  await undoMerge(laterEditJob);
  assert.equal(
    (await db.userMediaEntry.findUniqueOrThrow({ where: { id: previous.id } })).notes,
    'Edited after overwrite',
    'Undo must preserve edits made after an overwrite',
  );

  await db.userMediaEntry.create({
    data: { userId: peer.id, mediaId: mediaIds[0], notes: 'NEVER_EXPORT_THIS_PEER_SECRET' },
  });
  await db.communityPost.count(); // Ensures the current schema includes the community module.
  const work = await db.bookWork.create({
    data: { title: 'Book fixture', authors: ['Fixture author'], subjects: [] },
  });
  bookIds.push(work.id);
  const bookList = await db.bookList.create({
    data: { ownerId: owner.id, name: 'Books in progress' },
  });
  await db.bookListItem.create({ data: { workId: work.id, listId: bookList.id } });
  await db.bookEntry.create({
    data: { workId: work.id, userId: owner.id, status: 'READING', pagesRead: 42 },
  });
  await db.bookEntry.create({
    data: { workId: work.id, userId: peer.id, notes: 'NEVER_EXPORT_THIS_PEER_BOOK' },
  });
  const exportedParty = await db.watchParty.create({
    data: { hostId: owner.id, mediaId: mediaIds[0], inviteToken: marker },
  });
  // A link guest's address belongs to the guest and never leaves with the host's export.
  await db.watchPartyInvitee.create({
    data: {
      partyId: exportedParty.id,
      name: 'Link guest',
      tokenHash: 'f'.repeat(64),
      email: 'never-export-guest@example.org',
      emailLink: 'NEVER_EXPORT_THIS_GUEST_LINK',
    },
  });
  // Tickets and costs: own entries and own debts, never what others owe each other.
  await db.watchPartyPayer.createMany({
    data: [
      { partyId: exportedParty.id, userId: owner.id, note: 'cash' },
      { partyId: exportedParty.id, userId: peer.id, note: 'NEVER_EXPORT_THIS_PEER_SECRET' },
    ],
  });
  await db.watchPartyCost.createMany({
    data: [
      { payerId: owner.id, kind: 'TICKET', amount: 1250, debtorName: 'Ute' },
      { payerId: peer.id, kind: 'EXTRA', label: 'Popcorn', amount: 850, debtorUserId: owner.id },
      {
        payerId: peer.id,
        kind: 'TICKET',
        amount: 990,
        debtorName: 'NEVER_EXPORT_THIS_PEER_SECRET',
      },
    ].map((cost) => ({ partyId: exportedParty.id, ...cost })),
  });
  const exportedCircle = await db.watchCircle.create({
    data: {
      name: 'Export circle',
      members: {
        create: [
          { userId: owner.id, role: 'OWNER', joinedAt: new Date() },
          { userId: peer.id, role: 'MEMBER', joinedAt: new Date() },
        ],
      },
    },
  });
  const ownCandidate = await db.watchCircleCandidate.create({
    data: { circleId: exportedCircle.id, mediaId: mediaIds[0], addedById: owner.id },
  });
  const peerCandidate = await db.watchCircleCandidate.create({
    data: {
      circleId: exportedCircle.id,
      mediaId: mediaIds[1],
      addedById: peer.id,
      note: 'NEVER_EXPORT_THIS_PEER_CANDIDATE',
    },
  });
  await db.watchCircleVote.createMany({
    data: [
      { candidateId: ownCandidate.id, userId: owner.id, vote: 'YES' },
      { candidateId: peerCandidate.id, userId: owner.id, vote: 'NO' },
      { candidateId: ownCandidate.id, userId: peer.id, vote: 'MAYBE' },
    ],
  });
  const exp = await makeJob(owner.id, 'EXPORT', 'QUEUED');
  await processTransfer(db, matcher, exp.id);
  const complete = await db.dataTransfer.findUniqueOrThrow({ where: { id: exp.id } });
  assert.equal(complete.status, 'COMPLETED');
  const files = unzipSync(complete.download);
  const text = strFromU8(files['taleshelf.json']);
  const exported = JSON.parse(text);
  assert.equal(exported.data.profile.id, owner.id);
  assert(!text.includes('NEVER_EXPORT_THIS_PEER_SECRET'));
  assert(!text.includes('NEVER_EXPORT_THIS_PEER_BOOK'));
  assert(!('issuer' in exported.data.profile));
  assert(!('subject' in exported.data.profile));
  for (const key of [
    'CommunityPost',
    'CommunityComment',
    'CommunitySave',
    'CommunityPollVote',
    'Review',
    'WatchEvent',
    'Episode',
    'UserImage',
    'Friendship',
  ])
    assert(Array.isArray(exported.data[key]), key);
  assert.equal(exported.data.BookListItem[0].workId, work.id);
  assert.equal(exported.data.WatchParty[0].mediaId, mediaIds[0]);
  assert(!('inviteToken' in exported.data.WatchParty[0]));
  assert.deepEqual(
    exported.data.WatchPartyCost.map((cost) => [cost.amount, cost.paidBy, cost.for]).sort(),
    [
      [1250, owner.username, 'Ute'],
      [850, peer.username, owner.username],
    ].sort(),
  );
  assert.deepEqual(
    exported.data.WatchPartyPayer.map((payer) => payer.note),
    ['cash'],
  );
  assert.equal(exported.data.WatchPartyInvitee[0].name, 'Link guest');
  assert(!('email' in exported.data.WatchPartyInvitee[0]));
  assert(!text.includes('never-export-guest@example.org'));
  assert(!text.includes('NEVER_EXPORT_THIS_GUEST_LINK'));
  assert.deepEqual(
    exported.data.WatchCircleMembership.map((row) => [row.name, row.role]),
    [['Export circle', 'OWNER']],
  );
  assert.deepEqual(
    exported.data.WatchCircleCandidate.map((row) => row.mediaId),
    [mediaIds[0]],
  );
  assert.deepEqual(exported.data.WatchCircleVote.map((row) => row.vote).sort(), ['NO', 'YES']);
  assert(!text.includes('NEVER_EXPORT_THIS_PEER_CANDIDATE'));
  const booksJob = await makeJob(owner.id, 'EXPORT', 'QUEUED', {
    format: 'archive',
    sections: ['books'],
  });
  await processTransfer(db, matcher, booksJob.id);
  const booksFiles = unzipSync(
    (await db.dataTransfer.findUniqueOrThrow({ where: { id: booksJob.id } })).download,
  );
  assert.equal(booksFiles['library.csv'], undefined);
  const selected = JSON.parse(strFromU8(booksFiles['taleshelf.json']));
  assert.deepEqual(selected.sections, ['books']);
  assert.equal(selected.data.BookEntry[0].pagesRead, 42);
  assert.deepEqual(
    selected.data.BookWork.map((book) => book.id),
    [work.id],
  );
  assert(!('profile' in selected.data));
  assert(!('UserMediaEntry' in selected.data));
  assert(!('WatchParty' in selected.data));
  assert(!('Media' in selected.data));
  // Episode-level imports (Trakt, Taleshelf archive): viewings, progress, ratings, undo.
  const show = await db.media.create({
    data: {
      type: 'TV',
      title: 'Transfer fixture show',
      originalTitle: 'Transfer fixture show',
      runtimeMinutes: 45,
      language: 'de-DE',
      region: 'DE',
      productionStatus: 'Ended',
      releaseDate: new Date('2019-01-01'),
    },
  });
  mediaIds.push(show.id);
  const season = await db.season.create({
    data: {
      mediaId: show.id,
      number: 1,
      name: 'Staffel 1',
      episodeCount: 2,
      episodesImportedAt: new Date(),
    },
  });
  const [firstEpisode, secondEpisode] = await Promise.all(
    [1, 2].map((number) =>
      db.episode.create({
        data: {
          seasonId: season.id,
          mediaId: show.id,
          number,
          title: 'Episode ' + number,
          airDate: new Date('2019-01-0' + number),
          runtimeMinutes: 50 + number,
        },
      }),
    ),
  );
  await db.userMediaEntry.create({
    data: { userId: owner.id, mediaId: show.id, status: 'PLANNING', visibility: 'PRIVATE' },
  });
  const showPayload = {
    title: 'Transfer fixture show',
    year: 2019,
    type: 'TV',
    sourceKey: marker + '-show',
    status: 'WATCHING',
    favorite: false,
    notes: '',
    providedFields: [],
    reviews: [],
    watches: [],
    lists: [],
    episodes: [
      {
        season: 1,
        number: 1,
        date: '2024-06-01',
        at: '2024-06-01T21:15:00.000Z',
        key: 'S1E1:2024-06-01:1',
      },
      { season: 1, number: 2, date: null, key: 'S1E2:undated:1' },
      { season: 1, number: 9, date: '2024-06-02', key: 'S1E9:2024-06-02:1' },
    ],
    episodeRatings: [{ season: 1, number: 1, rating: 80 }],
    seasonRatings: [{ season: 1, rating: 70 }],
  };
  const episodesJob = await makeJob(owner.id, 'IMPORT', 'IMPORTING');
  await db.importRow.create({
    data: {
      transferId: episodesJob.id,
      position: 0,
      payload: showPayload,
      status: 'READY',
      mediaId: show.id,
    },
  });
  await processTransfer(db, matcher, episodesJob.id);
  const episodeWatches = await db.watchEvent.findMany({
    where: { userId: owner.id, mediaId: show.id },
    orderBy: { watchedAt: 'asc' },
  });
  assert.equal(episodeWatches.length, 2, 'Unknown episode numbers are skipped');
  const datedEpisode = episodeWatches.find((watch) => watch.episodeId === firstEpisode.id);
  assert.equal(datedEpisode.watchedAt.toISOString(), '2024-06-01T21:15:00.000Z', 'Exact time kept');
  assert.equal(datedEpisode.runtimeMinutes, 51, 'Episode runtime is frozen');
  assert(episodeWatches.find((watch) => watch.episodeId === secondEpisode.id).backfill);
  const progressRows = await db.episodeProgress.findMany({ where: { userId: owner.id } });
  assert.equal(progressRows.length, 2);
  assert.equal(progressRows.find((row) => row.episodeId === firstEpisode.id).rating, 80);
  assert.equal(
    (await db.seasonRating.findFirstOrThrow({ where: { userId: owner.id, mediaId: show.id } }))
      .rating,
    70,
  );
  assert.equal(
    (await db.userMediaEntry.findFirstOrThrow({ where: { userId: owner.id, mediaId: show.id } }))
      .status,
    'COMPLETED',
    'Planned + all aired episodes of an ended show = completed',
  );
  const episodesAgain = await makeJob(owner.id, 'IMPORT', 'IMPORTING');
  await db.importRow.create({
    data: {
      transferId: episodesAgain.id,
      position: 0,
      payload: showPayload,
      status: 'READY',
      mediaId: show.id,
    },
  });
  await processTransfer(db, matcher, episodesAgain.id);
  assert.equal(
    await db.watchEvent.count({ where: { userId: owner.id, mediaId: show.id } }),
    2,
    'Repeated episode import is idempotent',
  );
  const traktJob = await makeJob(owner.id, 'EXPORT', 'QUEUED', {
    format: 'trakt',
    sections: ['movies', 'series', 'lists'],
  });
  await processTransfer(db, matcher, traktJob.id);
  const traktFiles = unzipSync(
    (await db.dataTransfer.findUniqueOrThrow({ where: { id: traktJob.id } })).download,
  );
  const traktHistory = JSON.parse(strFromU8(traktFiles['trakt/watched/history.json']));
  assert.deepEqual(
    traktHistory.filter((item) => item.type === 'episode').map((item) => item.episode),
    [{ season: 1, number: 1 }],
    'Trakt history lists dated episode viewings only',
  );
  const traktShows = JSON.parse(strFromU8(traktFiles['trakt/watched/watched-shows.json']));
  assert.equal(traktShows[0].seasons[0].episodes.length, 2);
  assert.equal(
    JSON.parse(strFromU8(traktFiles['trakt/ratings/ratings-seasons.json']))[0].rating,
    7,
  );
  const sheetJob = await makeJob(owner.id, 'EXPORT', 'QUEUED', {
    format: 'spreadsheet',
    sections: ['movies', 'series'],
  });
  await processTransfer(db, matcher, sheetJob.id);
  const sheetFiles = unzipSync(
    (await db.dataTransfer.findUniqueOrThrow({ where: { id: sheetJob.id } })).download,
  );
  const sheet = strFromU8(sheetFiles['library.csv']).replace(/^\uFEFF/, '');
  const sheetLines = sheet.split(/\r?\n/);
  assert(sheetLines[0].endsWith('List,Season,Episode'), 'Spreadsheet has episode columns');
  const showLines = sheetLines
    .map((line) => line.replaceAll('"', ''))
    .filter((line) => line.startsWith('Transfer fixture show,'));
  assert(
    showLines.some((line) => line.includes(',80,2024-06-01,') && line.endsWith(',1,1')),
    'Episode row carries the episode rating and day',
  );
  assert(
    showLines.some((line) => /,70,.*,1,$/.test(line)),
    'Season rating row without episode',
  );
  await db.dataTransfer.update({ where: { id: episodesJob.id }, data: { status: 'UNDOING' } });
  await processTransfer(db, matcher, episodesJob.id);
  assert.equal(await db.watchEvent.count({ where: { userId: owner.id, mediaId: show.id } }), 0);
  assert.equal(await db.episodeProgress.count({ where: { userId: owner.id } }), 0);
  assert.equal(await db.seasonRating.count({ where: { userId: owner.id } }), 0);
  assert.equal(
    (await db.userMediaEntry.findFirstOrThrow({ where: { userId: owner.id, mediaId: show.id } }))
      .status,
    'PLANNING',
    'Undo restores the planned entry',
  );
  // Inexact viewing dates survive the import ("seen in 2021").
  const inexactMovie = await db.media.create({
    data: {
      type: 'MOVIE',
      title: 'Transfer fixture inexact',
      originalTitle: 'Transfer fixture inexact',
      runtimeMinutes: 100,
      language: 'de-DE',
      region: 'DE',
      releaseDate: new Date('2010-01-01'),
    },
  });
  mediaIds.push(inexactMovie.id);
  const inexactJob = await makeJob(owner.id, 'IMPORT', 'IMPORTING');
  await db.importRow.create({
    data: {
      transferId: inexactJob.id,
      position: 0,
      payload: {
        ...payload,
        sourceKey: marker + '-inexact',
        reviews: [],
        lists: [],
        listMetadata: {},
        watches: [{ date: '2021-01-01', precision: 'YEAR', key: '2021-01-01:1' }],
      },
      status: 'READY',
      mediaId: inexactMovie.id,
    },
  });
  await processTransfer(db, matcher, inexactJob.id);
  const inexactWatch = await db.watchEvent.findFirstOrThrow({
    where: { userId: owner.id, mediaId: inexactMovie.id },
  });
  assert.equal(inexactWatch.datePrecision, 'YEAR');
  assert.equal(inexactWatch.backfill, false);
  assert.equal(inexactWatch.watchedAt.toISOString(), '2021-01-01T12:00:00.000Z');
  // Archive restore beyond titles: settings, books, social, planning; conditional undo.
  const publicPeer = await db.user.create({
    data: {
      issuer: 'https://transfer-test.invalid',
      subject: marker + '-public',
      username: 't_' + randomUUID().replaceAll('-', '').slice(0, 20),
      displayName: 'Transfer fixture public',
      visibility: 'PUBLIC',
    },
  });
  users.push(publicPeer);
  const restoreWork = await db.bookWork.create({
    data: { title: 'Restore fixture book', authors: [], subjects: [] },
  });
  bookIds.push(restoreWork.id);
  const ownerBefore = await db.user.findUniqueOrThrow({ where: { id: owner.id } });
  const extrasJob = await makeJob(owner.id, 'IMPORT', 'IMPORTING');
  await db.importRow.create({
    data: {
      transferId: extrasJob.id,
      position: 0,
      payload: { ...showPayload, sourceKey: marker + '-plan', episodes: [], status: 'PLANNING' },
      status: 'READY',
      mediaId: show.id,
    },
  });
  const extras = [
    [
      'settings',
      'SETTINGS',
      {
        accent: 'green',
        timezone: 'America/New_York',
        blindRatings: true,
        bio: 'Restored bio',
        visibility: 'PUBLIC',
      },
    ],
    ['books', 'BOOK', { workId: restoreWork.id, status: 'READING', rating: 80, pagesRead: 12 }],
    ['books', 'BOOK', { workId: randomUUID(), isbns: ['9999999999999'], status: 'COMPLETED' }],
    [
      'books',
      'BOOK_LIST',
      {
        name: 'Restored reading list',
        items: [{ workId: restoreWork.id, position: 0 }, { workId: randomUUID() }],
      },
    ],
    ['social', 'FOLLOW', { username: publicPeer.username }],
    ['social', 'FOLLOW', { username: peer.username }],
    ['social', 'BLOCK', { username: peer.username }],
    [
      'planning',
      'PLAN',
      {
        sourceKey: marker + '-plan',
        priority: 3,
        tags: ['cozy'],
        snoozedUntil: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
      },
    ],
    ['planning', 'PLAN', { sourceKey: 'missing', priority: 2 }],
    ['planning', 'SUBSCRIPTION', { providerId: 8, name: 'Fixture stream' }],
    ['planning', 'VIEW', { name: 'Restored view', version: 1, filters: { type: 'MOVIE' } }],
    ['planning', 'MUTE_GENRE', { key: 'tmdb:MOVIE:27' }],
  ];
  await db.importExtra.createMany({
    data: extras.map(([area, kind, payload], position) => ({
      transferId: extrasJob.id,
      position,
      area,
      kind,
      payload: { label: kind, ...payload },
    })),
  });
  await processTransfer(db, matcher, extrasJob.id);
  const restoredUser = await db.user.findUniqueOrThrow({ where: { id: owner.id } });
  assert.equal(restoredUser.accent, 'green');
  assert.equal(restoredUser.timezone, 'America/New_York');
  assert.equal(restoredUser.blindRatings, true);
  assert.equal(restoredUser.visibility, ownerBefore.visibility, 'Restores never change visibility');
  const statusOf = async (position) =>
    (
      await db.importExtra.findFirstOrThrow({
        where: { transferId: extrasJob.id, position },
      })
    ).status;
  assert.equal(await statusOf(2), 'SKIPPED', 'Book outside the catalog is skipped');
  assert.equal(await statusOf(5), 'SKIPPED', 'Private profiles are not followed');
  assert.equal(await statusOf(8), 'SKIPPED', 'Plans need their restored title');
  assert.equal(
    (await db.bookEntry.findFirstOrThrow({ where: { userId: owner.id, workId: restoreWork.id } }))
      .pagesRead,
    12,
  );
  const restoredList = await db.bookList.findFirstOrThrow({
    where: { ownerId: owner.id, name: 'Restored reading list' },
    include: { items: true },
  });
  assert.equal(restoredList.items.length, 1);
  assert.equal(restoredList.visibility, 'PRIVATE');
  assert.equal(
    await db.follow.count({ where: { followerId: owner.id, followingId: publicPeer.id } }),
    1,
  );
  assert.equal(await db.block.count({ where: { blockerId: owner.id, blockedId: peer.id } }), 1);
  const plannedEntry = await db.userMediaEntry.findFirstOrThrow({
    where: { userId: owner.id, mediaId: show.id },
  });
  assert.equal(plannedEntry.priority, 3);
  assert.deepEqual(plannedEntry.tags, ['cozy']);
  assert(plannedEntry.snoozedUntil);
  assert.equal(await db.streamingSubscription.count({ where: { userId: owner.id } }), 1);
  assert.equal(await db.savedLibraryView.count({ where: { userId: owner.id } }), 1);
  assert.equal(await db.forYouMute.count({ where: { userId: owner.id } }), 1);
  const extrasSummary = (await db.dataTransfer.findUniqueOrThrow({ where: { id: extrasJob.id } }))
    .summary.extras;
  assert.deepEqual(extrasSummary.books, { total: 3, applied: 2, skipped: 1, undone: 0 });
  // A later own change survives the undo of the restored value.
  await db.user.update({ where: { id: owner.id }, data: { accent: 'red' } });
  await db.dataTransfer.update({ where: { id: extrasJob.id }, data: { status: 'UNDOING' } });
  await processTransfer(db, matcher, extrasJob.id);
  const reverted = await db.user.findUniqueOrThrow({ where: { id: owner.id } });
  assert.equal(reverted.accent, 'red', 'Own later change is kept');
  assert.equal(reverted.timezone, ownerBefore.timezone);
  assert.equal(reverted.blindRatings, ownerBefore.blindRatings);
  assert.equal(
    await db.bookEntry.count({ where: { userId: owner.id, workId: restoreWork.id } }),
    0,
  );
  assert.equal(await db.bookList.count({ where: { id: restoredList.id } }), 0);
  assert.equal(await db.follow.count({ where: { followerId: owner.id } }), 0);
  assert.equal(await db.block.count({ where: { blockerId: owner.id } }), 0);
  const unplanned = await db.userMediaEntry.findFirstOrThrow({
    where: { userId: owner.id, mediaId: show.id },
  });
  assert.equal(unplanned.priority, 0);
  assert.deepEqual(unplanned.tags, []);
  assert.equal(unplanned.snoozedUntil, null);
  assert.equal(await db.streamingSubscription.count({ where: { userId: owner.id } }), 0);
  assert.equal(await db.savedLibraryView.count({ where: { userId: owner.id } }), 0);
  assert.equal(await db.forYouMute.count({ where: { userId: owner.id } }), 0);
  // Order of favourites: out of one account and into another through a real archive.
  const [sorter, target] = await Promise.all(
    ['sorter', 'target'].map((role) =>
      db.user.create({
        data: {
          issuer: 'https://transfer-test.invalid',
          subject: marker + '-' + role,
          username: 't_' + randomUUID().replaceAll('-', '').slice(0, 20),
          displayName: 'Transfer fixture ' + role,
          favoritesLayout: role === 'sorter' ? { blocks: [], ranked: true } : {},
        },
      }),
    ),
  );
  users.push(sorter, target);
  const favoriteIds = [];
  for (const name of ['third', 'first', 'second', 'own'])
    favoriteIds.push(
      (
        await db.media.create({
          data: {
            type: 'MOVIE',
            title: 'Favourite fixture ' + name,
            originalTitle: 'Favourite fixture ' + name,
            language: 'de-DE',
            region: 'DE',
          },
        })
      ).id,
    );
  mediaIds.push(...favoriteIds);
  const [third, first, second, own] = favoriteIds;
  const secondWork = await db.bookWork.create({
    data: { title: 'Restore fixture book 2', authors: [], subjects: [] },
  });
  bookIds.push(secondWork.id);
  await db.userMediaEntry.createMany({
    data: [
      { mediaId: third, favoritePosition: 3 },
      { mediaId: first, favoritePosition: 1 },
      { mediaId: second, favoritePosition: 2 },
    ].map((entry) => ({ ...entry, userId: sorter.id, status: 'COMPLETED', favorite: true })),
  });
  await db.bookEntry.createMany({
    data: [
      { workId: restoreWork.id, favoritePosition: 2 },
      { workId: secondWork.id, favoritePosition: 1 },
    ].map((entry) => ({ ...entry, userId: sorter.id, status: 'COMPLETED', favorite: true })),
  });
  const sortedExport = await makeJob(sorter.id, 'EXPORT', 'QUEUED', { format: 'archive' });
  await processTransfer(db, matcher, sortedExport.id);
  const archived = strFromU8(
    unzipSync(
      (await db.dataTransfer.findUniqueOrThrow({ where: { id: sortedExport.id } })).download,
    )['taleshelf.json'],
  );
  const parsedArchive = parseTaleshelfArchive(strToU8(archived));
  async function importSorted(mergePolicy) {
    const transfer = await makeJob(target.id, 'IMPORT', 'IMPORTING', { mergePolicy });
    await db.importRow.createMany({
      data: parsedArchive.rows.map((payload, position) => ({
        transferId: transfer.id,
        position,
        payload,
        status: 'READY',
        mediaId: favoriteIds[['third', 'first', 'second'].indexOf(payload.title.split(' ').at(-1))],
      })),
    });
    await db.importExtra.createMany({
      data: parsedArchive.extras.map((extra, position) => ({
        transferId: transfer.id,
        position,
        ...extra,
      })),
    });
    await processTransfer(db, matcher, transfer.id);
    return transfer;
  }
  const undoSorted = async (transfer) => {
    await db.dataTransfer.update({ where: { id: transfer.id }, data: { status: 'UNDOING' } });
    await processTransfer(db, matcher, transfer.id);
  };
  const films = async () =>
    (
      await db.userMediaEntry.findMany({
        where: { userId: target.id, favorite: true },
        orderBy: { favoritePosition: { sort: 'asc', nulls: 'last' } },
      })
    ).map((entry) => [entry.mediaId, entry.favoritePosition]);
  const books = async () =>
    (
      await db.bookEntry.findMany({
        where: { userId: target.id, favorite: true },
        orderBy: { favoritePosition: { sort: 'asc', nulls: 'last' } },
      })
    ).map((entry) => [entry.workId, entry.favoritePosition]);
  const sortedFilms = [
    [first, 1],
    [second, 2],
    [third, 3],
  ];
  const sortedBooks = [
    [secondWork.id, 1],
    [restoreWork.id, 2],
  ];
  const freshImport = await importSorted('KEEP');
  assert.deepEqual(await films(), sortedFilms, 'Films keep their order');
  assert.deepEqual(await books(), sortedBooks, 'Books keep their order');
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id: target.id } })).favoritesLayout.ranked,
    true,
  );
  await undoSorted(freshImport);
  assert.deepEqual(await films(), []);
  assert.deepEqual(await books(), []);
  assert.deepEqual(
    (await db.user.findUniqueOrThrow({ where: { id: target.id } })).favoritesLayout,
    {},
  );
  // Imported before the order was read: importing again fills it in and undo takes it back.
  await db.userMediaEntry.createMany({
    data: [first, second, third].map((mediaId) => ({
      mediaId,
      userId: target.id,
      status: 'COMPLETED',
      favorite: true,
    })),
  });
  await db.bookEntry.createMany({
    data: [restoreWork.id, secondWork.id].map((workId) => ({
      workId,
      userId: target.id,
      status: 'COMPLETED',
      favorite: true,
    })),
  });
  const refill = await importSorted('KEEP');
  assert.deepEqual(await films(), sortedFilms, 'A second import adds the missing order');
  assert.deepEqual(await books(), sortedBooks);
  await undoSorted(refill);
  assert.deepEqual(
    (await films()).map(([, position]) => position),
    [null, null, null],
  );
  assert.deepEqual(
    (await books()).map(([, position]) => position),
    [null, null],
  );
  // An order that exists here wins when merging; the restored favourites follow it.
  await db.userMediaEntry.create({
    data: {
      mediaId: own,
      userId: target.id,
      status: 'COMPLETED',
      favorite: true,
      favoritePosition: 1,
    },
  });
  await importSorted('KEEP');
  assert.deepEqual(await films(), [
    [own, 1],
    [first, 2],
    [second, 3],
    [third, 4],
  ]);
  const permissions =
    await db.$queryRaw`SELECT has_table_privilege('taleshelf_worker','"User"','SELECT') personal,
    has_table_privilege('taleshelf_worker','"WatchEvent"','INSERT') watches,
    has_column_privilege('taleshelf_worker','"DataTransfer"','userId','UPDATE') owner_write,
    has_function_privilege('taleshelf_worker','taleshelf_transfer_apply(uuid)','EXECUTE') capability`;
  assert.equal(permissions[0].personal, false);
  assert.equal(permissions[0].watches, false);
  assert.equal(permissions[0].owner_write, false);
  assert(permissions[0].capability);
  const expired = await makeJob(peer.id, 'EXPORT', 'QUEUED');
  await db.dataTransfer.update({ where: { id: expired.id }, data: { expiresAt: new Date(0) } });
  await assert.rejects(db.$queryRaw`SELECT taleshelf_transfer_export(${expired.id}::uuid)`);
  console.log(
    'Transfer integration checks passed: preview isolation, merging, idempotency, same-day rewatches, episode imports with ratings, inexact viewing dates, archive extras (apply and undo), order of favourites, conditional undo, complete, spreadsheet and Trakt export, expiry and restricted worker permissions.',
  );
} finally {
  await db.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } });
  await db.bookWork.deleteMany({ where: { id: { in: bookIds } } });
  await db.media.deleteMany({ where: { id: { in: mediaIds } } });
  await db.$disconnect();
}
