import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDatabase } from '../packages/database/dist/index.js';
import { processTransfer } from '../apps/worker/dist/transfers/worker.js';
import { unzipSync, strFromU8 } from '../apps/worker/node_modules/fflate/esm/index.mjs';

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
  const matcher = { match: async () => ({ mediaId: mediaIds[0], candidates: [] }) };
  const job = await makeJob(owner.id);
  const row = await db.importRow.create({
    data: { transferId: job.id, position: 0, payload, status: 'READY', mediaId: mediaIds[0] },
  });
  await db.$queryRaw`SELECT filmary_transfer_apply(${row.id}::uuid)::text`;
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
  await db.watchParty.create({
    data: { hostId: owner.id, mediaId: mediaIds[0], inviteToken: marker },
  });
  const exp = await makeJob(owner.id, 'EXPORT', 'QUEUED');
  await processTransfer(db, matcher, exp.id);
  const complete = await db.dataTransfer.findUniqueOrThrow({ where: { id: exp.id } });
  assert.equal(complete.status, 'COMPLETED');
  const files = unzipSync(complete.download);
  const text = strFromU8(files['filmary.json']);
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
  const booksJob = await makeJob(owner.id, 'EXPORT', 'QUEUED', {
    format: 'archive',
    sections: ['books'],
  });
  await processTransfer(db, matcher, booksJob.id);
  const booksFiles = unzipSync(
    (await db.dataTransfer.findUniqueOrThrow({ where: { id: booksJob.id } })).download,
  );
  assert.equal(booksFiles['library.csv'], undefined);
  const selected = JSON.parse(strFromU8(booksFiles['filmary.json']));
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
  const permissions =
    await db.$queryRaw`SELECT has_table_privilege('filmary_worker','"User"','SELECT') personal,
    has_table_privilege('filmary_worker','"WatchEvent"','INSERT') watches,
    has_column_privilege('filmary_worker','"DataTransfer"','userId','UPDATE') owner_write,
    has_function_privilege('filmary_worker','filmary_transfer_apply(uuid)','EXECUTE') capability`;
  assert.equal(permissions[0].personal, false);
  assert.equal(permissions[0].watches, false);
  assert.equal(permissions[0].owner_write, false);
  assert(permissions[0].capability);
  const expired = await makeJob(peer.id, 'EXPORT', 'QUEUED');
  await db.dataTransfer.update({ where: { id: expired.id }, data: { expiresAt: new Date(0) } });
  await assert.rejects(db.$queryRaw`SELECT filmary_transfer_export(${expired.id}::uuid)`);
  console.log(
    'Transfer integration checks passed: preview isolation, merging, idempotency, same-day rewatches, conditional undo, complete export, expiry and restricted worker permissions.',
  );
} finally {
  await db.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } });
  await db.bookWork.deleteMany({ where: { id: { in: bookIds } } });
  await db.media.deleteMany({ where: { id: { in: mediaIds } } });
  await db.$disconnect();
}
