import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

// Also runs via stdin in the deployed API image, using exactly its restricted app DB role.
const runtime = process.env.BOOKS_TEST_API_RUNTIME === 'true';
if (
  process.env.NODE_ENV === 'production' ||
  !['postgres', 'localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname)
)
  throw new Error('Local book fixtures only.');
const { createDatabase } = await import(
  runtime ? '@taleshelf/database' : '../packages/database/dist/index.js'
);
const contracts = await import(
  runtime ? '@taleshelf/contracts' : '../packages/contracts/dist/index.js'
);
const { Redis } = await import(
  runtime ? 'ioredis' : '../apps/api/node_modules/ioredis/built/index.js'
);
const prefix = runtime ? './dist/books/' : '../apps/api/dist/books/';
const { BookCatalogService } = await import(prefix + 'catalog.js');
const { BookLibraryService } = await import(prefix + 'library.js');
const { BookContributionsService } = await import(prefix + 'contributions.js');
const { BookReviewsService } = await import(prefix + 'reviews.js');
const { BookSocialService } = await import(prefix + 'social.js');
const { BookProviderCache, BOOK_CACHE } = await import(prefix + 'provider-cache.js');
const { BookSources } = await import(prefix + 'sources.js');
const { BookIngestService } = await import(prefix + 'ingest.js');
const db = createDatabase(process.env.DATABASE_URL);
const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
// No external source is ever contacted: only Open Library is "enabled", behind fixtures below.
const env = {
  OPEN_LIBRARY_ENABLED: true,
  OPEN_LIBRARY_CONTACT: '',
  DNB_ENABLED: false,
  GOOGLE_BOOKS_API_KEY: '',
  HARDCOVER_API_TOKEN: '',
  NYT_BOOKS_API_KEY: '',
};
const log = { warn() {} };
const cache = new BookProviderCache(db, redis, env, log);
const sources = new BookSources(cache, env, log);
const ingest = new BookIngestService(db, sources, log);
const catalog = new BookCatalogService(db, sources, ingest, redis);
const library = new BookLibraryService(db);
const contributions = new BookContributionsService(db, redis, ingest, log);
const reviews = new BookReviewsService(db);
const social = new BookSocialService(db);
const fixture = randomUUID();
const userIds = [];
const workIds = [];
const cacheKeys = [];
const coverIds = [];
const authorIds = [];
let assertions = 0;
const check = (condition) => {
  assert.ok(condition);
  assertions++;
};
async function rejects(task) {
  await assert.rejects(task);
  assertions++;
}
try {
  for (let i = 0; i < 4; i++) {
    const userId = randomUUID();
    const username = 'book_' + fixture.replaceAll('-', '').slice(0, 14) + i;
    // Let PostgreSQL supply the restricted staff columns. The library checks use shared profiles.
    await db.$executeRaw`
      INSERT INTO "User" (id, issuer, subject, username, "displayName", visibility, privacy, "updatedAt")
      VALUES (${userId}::uuid, 'https://test.invalid', ${fixture + ':' + i}, ${username},
        'Book backend fixture', 'PUBLIC', ${JSON.stringify(contracts.publicPrivacy)}::jsonb, now())
    `;
    userIds.push(userId);
  }
  const [author, reader, moderator, secondModerator] = userIds;
  const MOD = { admin: false, moderator: true };
  const ADMIN = { admin: true, moderator: false };
  const fields = {
    title: 'Book fixture ' + fixture,
    description: '',
    authors: ['Fixture author'],
    subjects: [],
    firstPublishedYear: null,
    coverId: null,
  };
  const editionFields = {
    title: 'German edition ' + fixture,
    language: 'ger',
    publishers: [],
    publishDate: null,
    pageCount: 200,
    format: null,
    coverId: null,
  };
  const submitted = await contributions.submit(
    author,
    contracts.bookContributionInput.parse({
      kind: 'CREATE',
      fields: { ...fields, series: { name: fixture, position: '1' } },
      edition: { fields: editionFields },
      reason: 'Backend test fixture',
    }),
  );
  check(submitted.status === 'PENDING');
  check((await catalog.search(contracts.bookSearchInput.parse({ q: fixture }))).items.length === 0);
  const approved = await contributions.decide(moderator, ADMIN, submitted.id, {
    action: 'APPROVE',
    reason: 'Approved test fixture',
  });
  workIds.push(approved.bookId);
  check(approved.status === 'APPROVED');
  await rejects(
    contributions.decide(moderator, ADMIN, submitted.id, {
      action: 'APPROVE',
      reason: 'Duplicate decision',
    }),
  );
  const book = await catalog.detail(approved.bookId);
  check(book.source === 'LOCAL' && book.editions.length === 1);
  const editionId = book.editions[0].id;
  const byEditionTitle = await catalog.search(
    contracts.bookSearchInput.parse({ q: editionFields.title }),
  );
  check(byEditionTitle.items[0]?.bookId === book.id);
  check(byEditionTitle.items[0]?.preferredEdition?.id === editionId);
  const seriesCharacter = {
    name: 'A character from the series',
    description: 'Original description',
    spoiler: true,
    image: 'https://covers.openlibrary.org/b/id/1-M.jpg',
  };
  const translations = {
    de: contracts.bookTranslation.parse({
      title: null,
      description: '',
      characters: [{ name: seriesCharacter.name, description: 'Übersetzte Beschreibung' }],
    }),
  };
  const other = await db.bookWork.create({
    data: {
      ...fields,
      title: 'Other ' + fixture,
      seriesName: fixture.toUpperCase(),
      characters: [seriesCharacter],
      translations,
    },
  });
  workIds.push(other.id);
  const unrelated = await db.bookWork.create({
    data: {
      ...fields,
      title: 'Unrelated ' + fixture,
      authors: ['Another writer'],
      seriesName: fixture,
      characters: [seriesCharacter],
    },
  });
  workIds.push(unrelated.id);
  check((await catalog.seriesCharacters(unrelated.id)).length === 0);
  assert.deepEqual(await catalog.seriesCharacters(book.id), [
    { bookId: other.id, title: other.title, characters: [seriesCharacter], translations },
  ]);
  const otherEdition = await db.bookEdition.create({
    data: { ...editionFields, title: 'Other edition ' + fixture, workId: other.id },
  });
  const entryInput = contracts.bookEntryInput.parse({
    revision: null,
    editionId,
    status: 'READING',
    pagesRead: 50,
    notes: 'Always private',
    visibility: 'PRIVATE',
  });
  // New entries default to public (capped by profile and library settings).
  check(contracts.bookEntryInput.parse({ revision: null }).visibility === 'PUBLIC');
  const entry = await library.save(author, book.id, entryInput);
  check(entry.visibility === 'PRIVATE' && entry.totalPages === 200 && entry.progressPercent === 25);
  await rejects(library.save(author, book.id, entryInput));
  await rejects(
    library.save(author, book.id, {
      ...entryInput,
      revision: entry.revision,
      editionId: otherEdition.id,
    }),
  );
  await rejects(
    db.bookEntry.create({ data: { userId: reader, workId: book.id, editionId: otherEdition.id } }),
  );
  await rejects(
    db.bookEntry.update({
      where: { userId_workId: { userId: author, workId: book.id } },
      data: { pagesRead: 201 },
    }),
  );
  await rejects(
    db.bookEntry.update({
      where: { userId_workId: { userId: author, workId: book.id } },
      data: { rating: 101 },
    }),
  );
  // A pure favourite has no status; without the heart the database refuses it.
  await rejects(db.bookEntry.create({ data: { userId: reader, workId: book.id, status: null } }));
  const heart = await library.setFavorite(reader, book.id, true);
  check(heart?.status === null && heart.favorite);
  const readerShelf = await library.facets(reader);
  check(readerShelf.total === 0 && readerShelf.favorites === 1);
  check(
    (await library.list(reader, contracts.bookLibraryQuery.parse({}))).items.length === 0 &&
      (await library.list(reader, contracts.bookLibraryQuery.parse({ favorite: '1' }))).items
        .length === 1,
  );
  check((await library.setFavorite(reader, book.id, false)) === null);
  check(
    !(await db.bookEntry.findUnique({
      where: { userId_workId: { userId: reader, workId: book.id } },
    })),
  );
  // Bulk status: a new entry starts with the edition and its pages, without an end date.
  const bulk = await library.bulk(
    reader,
    contracts.bookBulkInput.parse({
      bookIds: [book.id],
      status: 'COMPLETED',
      date: '2026-12-12',
      language: 'de',
    }),
  );
  check(bulk.created === 1);
  const finished = await library.own(reader, book.id);
  check(
    finished.status === 'COMPLETED' &&
      finished.edition?.id === editionId &&
      finished.pagesRead === 200 &&
      finished.completedAt === null,
  );
  check(
    (
      await library.bulk(
        reader,
        contracts.bookBulkInput.parse({
          bookIds: [book.id],
          status: 'COMPLETED',
          date: '2026-12-12',
        }),
      )
    ).unchanged === 1,
  );
  await library.remove(reader, book.id, finished.revision);
  // A whole series can be a favourite (Hardcover series id with prefix, only for series).
  const series = await db.favoriteEntity.create({
    data: { userId: reader, kind: 'BOOK_SERIES', externalId: 's55082', name: 'Fixture-Reihe' },
  });
  await rejects(
    db.favoriteEntity.create({
      data: { userId: reader, kind: 'PERSON', externalId: 's55082', name: 'Falsche Art' },
    }),
  );
  await db.favoriteEntity.delete({ where: { id: series.id } });
  await rejects(db.bookIsbn.create({ data: { isbn: '9783551354014', editionId } }));
  // Generate a valid ISBN that cannot collide with previously imported records.
  let isbn;
  for (let attempt = 0; attempt < 50; attempt++) {
    const twelve = '978' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const sum = [...twelve].reduce((n, digit, i) => n + Number(digit) * (i % 2 ? 3 : 1), 0);
    const candidate = twelve + ((10 - (sum % 10)) % 10);
    if (!(await db.bookIsbn.findUnique({ where: { isbn: candidate } }))) {
      isbn = candidate;
      break;
    }
  }
  check(!!isbn);
  await db.bookIsbn.create({ data: { isbn, editionId } });
  await rejects(db.bookIsbn.create({ data: { isbn, editionId: otherEdition.id } }));
  check(
    (await catalog.search(contracts.bookSearchInput.parse({ q: isbn }))).items[0].bookId ===
      book.id,
  );
  check(
    (await catalog.search(contracts.bookSearchInput.parse({ q: isbn, page: 2 }))).items.length ===
      0,
  );
  const results = await Promise.allSettled([
    library.save(author, book.id, { ...entryInput, revision: entry.revision, pagesRead: 60 }),
    library.save(author, book.id, { ...entryInput, revision: entry.revision, pagesRead: 70 }),
  ]);
  check(results.filter((row) => row.status === 'fulfilled').length === 1);
  const current = await library.own(author, book.id);
  const review = await reviews.save(
    author,
    book.id,
    contracts.bookReviewInput.parse({
      revision: null,
      title: 'Fixture review',
      body: 'A proper book review for backend validation. '.repeat(4),
      published: true,
      visibility: 'PUBLIC',
    }),
  );
  await rejects(reviews.detail(review.id, null));
  const publicEntry = await library.save(author, book.id, {
    ...entryInput,
    revision: current.revision,
    visibility: 'PUBLIC',
  });
  check((await reviews.detail(review.id, null)).published);
  const username = (await db.user.findUnique({ where: { id: author } })).username;
  const publicList = await library.publicLibrary(
    username,
    null,
    contracts.bookLibraryQuery.parse({}),
  );
  check(publicList.items.length === 1 && !('notes' in publicList.items[0]));
  await db.block.create({ data: { blockerId: reader, blockedId: author } });
  await rejects(reviews.detail(review.id, reader));
  await rejects(library.publicLibrary(username, reader, contracts.bookLibraryQuery.parse({})));
  await db.block.delete({
    where: { blockerId_blockedId: { blockerId: reader, blockedId: author } },
  });
  await reviews.report(reader, review.id, 'Report test fixture');
  const report = await db.bookReviewReport.findFirst({ where: { reviewId: review.id } });
  await reviews.moderate(moderator, report.id, { action: 'HIDE', reason: 'Hide backend fixture' });
  await rejects(reviews.detail(review.id, null));
  const ownReview = await reviews.own(author, book.id);
  await reviews.save(author, book.id, {
    ...contracts.bookReviewInput.parse({
      revision: ownReview.revision,
      title: 'Edited fixture review',
      body: 'Changed text that must remain hidden after moderation. '.repeat(3),
      published: true,
      visibility: 'PUBLIC',
    }),
  });
  await rejects(reviews.detail(review.id, null));
  // Accepted local fields are independent from provider snapshots.
  const edit = await contributions.submit(
    author,
    contracts.bookContributionInput.parse({
      kind: 'EDIT_WORK',
      bookId: book.id,
      baseRevision: book.revision,
      fields: { description: 'Local correction' },
      reason: 'Correct missing metadata',
    }),
  );
  await contributions.decide(moderator, ADMIN, edit.id, {
    action: 'APPROVE',
    reason: 'Verified correction',
  });
  const oldEdit = await contributions.submit(
    author,
    contracts.bookContributionInput.parse({
      kind: 'EDIT_EDITION',
      bookId: book.id,
      editionId,
      baseRevision: 1,
      fields: { pageCount: 210 },
      reason: 'Correct page count',
    }),
  );
  await db.bookEdition.update({ where: { id: editionId }, data: { revision: { increment: 1 } } });
  await rejects(
    contributions.decide(moderator, ADMIN, oldEdit.id, {
      action: 'APPROVE',
      reason: 'Stale proposal',
    }),
  );
  check((await db.bookContribution.findUnique({ where: { id: oldEdit.id } })).status === 'PENDING');
  check((await library.own(author, book.id)).totalPages === 200);
  const externalId = 'OL9' + Date.now().toString().slice(-11) + 'W';
  await db.bookWork.update({
    where: { id: book.id },
    data: { openLibraryId: externalId, metadataUpdatedAt: new Date(0) },
  });
  const fetchedAt = new Date(Date.now() - 31 * 86400000);
  const importCache = {
    gate() {
      return {
        async beforeRequest() {
          throw new Error('Unexpected upstream call');
        },
        async cooldown() {},
      };
    },
    async read(resource) {
      const value = resource.startsWith('work:')
        ? {
            title: 'Provider refresh ' + fixture,
            description: 'Provider description',
            subjects: [],
            coverId: null,
          }
        : {
            total: 1,
            items: [
              {
                workId: externalId,
                title: 'Provider refresh ' + fixture,
                authors: ['Fixture author'],
                firstPublishedYear: 2026,
                coverId: null,
                edition: null,
              },
            ],
          };
      return { value, cache: 'stale', fetchedAt };
    },
  };
  const importSources = new BookSources(importCache, env, log);
  const importCatalog = new BookCatalogService(
    db,
    importSources,
    new BookIngestService(db, importSources, log),
    redis,
  );
  const refreshed = await importCatalog.import({ workId: externalId });
  // Source data has priority: the approved description only filled a gap until a source knew it.
  check(
    refreshed.description === 'Provider description' &&
      refreshed.title === 'Provider refresh ' + fixture,
  );
  // The provider snapshot is kept as a source record next to the local correction.
  const snapshot = await db.bookSource.findFirst({
    where: { workId: book.id, provider: 'openlibrary' },
  });
  check(snapshot?.payload.work.description === 'Provider description');
  check(refreshed.provenance.fieldSources.description === 'openlibrary');
  // A moderator override makes an approved value win over the source, also after refreshes.
  const locked = await contributions.submit(
    reader,
    contracts.bookContributionInput.parse({
      kind: 'EDIT_WORK',
      bookId: book.id,
      baseRevision: refreshed.revision,
      fields: { description: 'Local correction' },
      reason: 'Source description is wrong',
    }),
  );
  check(
    (
      await contributions.decide(moderator, ADMIN, locked.id, {
        action: 'APPROVE',
        reason: 'Verified, source is wrong',
        override: true,
      })
    ).override === true,
  );
  const overridden = await catalog.detail(book.id);
  check(
    overridden.description === 'Local correction' &&
      overridden.provenance.lockedFields.includes('description'),
  );
  const stableRevision = overridden.revision;
  await importCatalog.import({ workId: externalId });
  check((await catalog.detail(book.id)).revision === stableRevision);
  // Change sets: a private draft, pull-request style review (2 moderators or 1 admin),
  // publishing by a moderator and a notice for the author.
  // Uploaded covers: tiny PNG rows; only the uploader may use an unpublished one.
  const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ownCover = await db.bookCoverUpload.create({
    data: { uploaderId: reader, mime: 'image/png', width: 600, height: 900, data: pngBytes },
  });
  const foreignCover = await db.bookCoverUpload.create({
    data: { uploaderId: author, mime: 'image/png', width: 600, height: 900, data: pngBytes },
  });
  coverIds.push(ownCover.id, foreignCover.id);
  await rejects(
    contributions.saveDraft(reader, null, {
      revision: null,
      payload: contracts.bookContributionInput.parse({
        kind: 'EDIT_BOOK',
        bookId: book.id,
        baseRevision: stableRevision,
        work: { coverUrl: '/api/books/covers/' + foreignCover.id },
        reason: 'Foreign cover',
      }),
    }),
  );
  const changeSet = (reason) =>
    contracts.bookContributionInput.parse({
      kind: 'EDIT_BOOK',
      bookId: book.id,
      baseRevision: stableRevision,
      work: {
        awards: ['Fixture Award'],
        originalTitle: 'Fixture original',
        coverUrl: '/api/books/covers/' + ownCover.id,
        translations: {
          en: { title: null, description: '', subtitle: 'English subtitle', subjects: ['Space'] },
        },
      },
      reason,
    });
  const draft = await contributions.saveDraft(reader, null, {
    revision: null,
    payload: changeSet('Adds awards from the publisher'),
  });
  check(draft.status === 'DRAFT' && draft.author.username.startsWith('book_'));
  check((await catalog.detail(book.id)).awards.length === 0);
  // One change set per book and author; drafts stay private, also towards moderators.
  await rejects(
    contributions.saveDraft(reader, null, { revision: null, payload: changeSet('Second draft') }),
  );
  await rejects(contributions.detail(moderator, MOD, draft.id));
  check((await contributions.ownChangeSet(reader, book.id)).id === draft.id);
  const pending = await contributions.submitDraft(reader, draft.id, draft.revision);
  check(pending.status === 'PENDING');
  const ticketOf = (id) =>
    db.supportTicket.findUnique({
      where: { sourceKey: 'book-proposal:' + id },
      include: { events: { select: { action: true } } },
    });
  check((await ticketOf(pending.id)).status === 'OPEN');
  await contributions.vote(secondModerator, MOD, pending.id, {
    verdict: 'APPROVE',
    comment: 'First review before changes',
    revision: pending.revision,
  });
  check((await ticketOf(pending.id)).status === 'IN_PROGRESS');
  // Authors never review their own proposal, readers cannot review at all.
  await rejects(
    contributions.vote(reader, MOD, pending.id, { verdict: 'APPROVE', comment: 'Own approval' }),
  );
  await rejects(
    contributions.vote(author, { admin: false, moderator: false }, pending.id, {
      verdict: 'APPROVE',
      comment: 'Checked against the publisher',
    }),
  );
  const sentBack = await contributions.vote(moderator, MOD, pending.id, {
    verdict: 'REQUEST_CHANGES',
    comment: 'Please name the source',
  });
  check(sentBack.item.status === 'CHANGES_REQUESTED');
  // Every submitted proposal is a support ticket that follows it (waiting while sent back).
  const ticket = await ticketOf(pending.id);
  check(
    ticket?.kind === 'SUPPORT' &&
      ticket.category === 'BOOK_PROPOSAL' &&
      ticket.targetKind === 'BOOK_PROPOSAL' &&
      ticket.targetId === pending.id &&
      ticket.requesterId === reader &&
      ticket.status === 'WAITING',
  );
  check(ticket.events.some((event) => event.action.startsWith('Änderungen angefordert')));
  const notices = (event) =>
    db.notification.count({
      where: {
        userId: reader,
        type: 'BOOK_PROPOSAL',
        proposalEvent: event,
        bookContributionId: draft.id,
      },
    });
  check((await notices('CHANGES_REQUESTED')) === 1);
  const revised = await contributions.saveDraft(reader, pending.id, {
    revision: sentBack.item.revision,
    payload: changeSet('Adds awards, source: publisher page'),
  });
  const resubmitted = await contributions.submitDraft(reader, revised.id, revised.revision);
  check(resubmitted.status === 'PENDING' && resubmitted.revision > pending.revision);
  check(resubmitted.decisionReason === null && resubmitted.approvals.moderators === 0);
  check((await ticketOf(pending.id)).status === 'OPEN');
  await rejects(
    contributions.vote(moderator, MOD, pending.id, {
      verdict: 'REQUEST_CHANGES',
      comment: 'This review was made on an earlier revision',
      revision: pending.revision,
    }),
  );
  const first = await contributions.vote(moderator, MOD, pending.id, {
    verdict: 'APPROVE',
    comment: 'Checked against the publisher',
  });
  check(!first.item.ready && first.item.approvals.moderators === 1);
  await rejects(contributions.publish(moderator, MOD, pending.id, 'Not enough approvals'));
  // The earlier "request changes" belongs to an older revision and no longer counts.
  check(first.item.reviews.some((review) => !review.current));
  const second = await contributions.vote(secondModerator, MOD, pending.id, {
    verdict: 'APPROVE',
    comment: 'Checked against the publisher',
  });
  check(second.item.ready && second.canPublish);
  const published = await contributions.publish(
    secondModerator,
    MOD,
    pending.id,
    'Two approvals, data checked',
  );
  check(published.item.status === 'APPROVED');
  check((await ticketOf(pending.id)).status === 'RESOLVED');
  const withAwards = await catalog.detail(book.id);
  check(
    withAwards.awards.includes('Fixture Award') && withAwards.originalTitle === 'Fixture original',
  );
  check(withAwards.coverUrl === '/api/books/covers/' + ownCover.id);
  check(withAwards.translations.en?.subtitle === 'English subtitle');
  check((await db.bookCoverUpload.findUnique({ where: { id: ownCover.id } })).published);
  check(!(await db.bookCoverUpload.findUnique({ where: { id: foreignCover.id } })).published);
  check((await notices('PUBLISHED')) === 1);
  const stats = (await contributions.detail(moderator, MOD, pending.id)).author;
  check(stats.contributions.approved === 2 && stats.contributions.total === 2);
  // History: published changes with reasons; the latest one can be restored once (reviewed).
  const history = await contributions.history({ workId: book.id });
  check(history.items[0].id === pending.id && history.items[0].restorable);
  check(history.items[0].publishReason === 'Two approvals, data checked');
  check(history.items[0].reviews.length === 2 && history.items[1].restorable === false);
  await rejects(
    contributions.requestRestore(
      reader,
      { admin: false, moderator: false },
      pending.id,
      'Readers cannot restore',
    ),
  );
  await rejects(contributions.requestRestore(moderator, MOD, locked.id, 'Not the latest change'));
  const restore = await contributions.requestRestore(
    moderator,
    MOD,
    pending.id,
    'Award was a hoax, undo the change',
  );
  check(restore.kind === 'RESTORE' && restore.status === 'PENDING');
  await rejects(contributions.requestRestore(moderator, MOD, pending.id, 'Second restore'));
  // A moderator never approves the own restore; an admin may (and alone is enough).
  await rejects(
    contributions.vote(moderator, MOD, restore.id, { verdict: 'APPROVE', comment: 'Own restore' }),
  );
  check((await contributions.detail(moderator, MOD, restore.id)).canReview === false);
  check((await contributions.detail(moderator, ADMIN, restore.id)).canReview === true);
  const ownAdmin = await contributions.vote(moderator, ADMIN, restore.id, {
    verdict: 'APPROVE',
    comment: 'Confirmed: award does not exist',
  });
  check(ownAdmin.item.ready && ownAdmin.item.approvals.admins === 1);
  await contributions.publish(moderator, ADMIN, restore.id, 'Restoring the previous state');
  const restoreTicket = await ticketOf(restore.id);
  check(restoreTicket?.status === 'RESOLVED' && restoreTicket.requesterId === moderator);
  check(restoreTicket.events.some((event) => event.action.startsWith('Veröffentlicht')));
  const restored = await catalog.detail(book.id);
  check(!restored.awards.includes('Fixture Award') && restored.originalTitle === null);
  check(!restored.translations.en);
  const afterRestore = await contributions.history({ workId: book.id });
  check(afterRestore.items[0].kind === 'RESTORE' && afterRestore.items[1].revertedAt !== null);
  check(afterRestore.items.every((entry) => !entry.restorable));
  // Author pages: works link by name; author edits go through the same review.
  check(restored.authorRefs.length === 1 && restored.authorRefs[0].name === 'Fixture author');
  const authorPage = restored.authorRefs[0].id;
  authorIds.push(authorPage);
  const authorEdit = await contributions.submit(
    reader,
    contracts.bookContributionInput.parse({
      kind: 'EDIT_AUTHOR',
      authorId: authorPage,
      fields: { bio: 'Fixture biography', bornYear: 1970 },
      reason: 'Biography from the publisher',
    }),
  );
  await contributions.vote(author, ADMIN, authorEdit.id, {
    verdict: 'APPROVE',
    comment: 'Biography checked',
  });
  await contributions.publish(author, ADMIN, authorEdit.id, 'Published biography');
  const page = await db.bookAuthor.findUnique({ where: { id: authorPage } });
  check(page.bio === 'Fixture biography' && page.bornYear === 1970);
  check(page.fieldSources.bio === 'local');
  const authorHistory = await contributions.history({ authorId: authorPage });
  check(authorHistory.items.length === 1 && authorHistory.items[0].restorable);
  // Durable cache and coalescing use the real DB and Redis, never Open Library.
  const resource = 'test:' + fixture;
  const key = createHash('sha256')
    .update('openlibrary:v1:' + resource)
    .digest('hex');
  cacheKeys.push(key);
  const schema = contracts.bookWorkFields.pick({ title: true });
  let requests = 0;
  const load = async () => {
    requests++;
    await new Promise((resolve) => setTimeout(resolve, 150));
    return { title: 'Cache fixture' };
  };
  const [one, two] = await Promise.all([
    cache.read(resource, schema, BOOK_CACHE.metadata, load),
    cache.read(resource, schema, BOOK_CACHE.metadata, load),
  ]);
  check(one.value.title === two.value.title && requests === 1);
  await db.bookProviderCache.update({
    where: { key },
    data: { freshUntil: new Date(Date.now() - 1000) },
  });
  const stale = await cache.read(resource, schema, BOOK_CACHE.metadata, async () => {
    requests++;
    throw new Error('Simulated outage');
  });
  check(stale.cache === 'stale' && stale.value.title === 'Cache fixture');
  await cache.read(resource, schema, BOOK_CACHE.metadata, load);
  check(requests === 2);
  // Export contains all own book data and account deletion cascades personal rows only.
  const exported = await library.export(author);
  check(
    exported.entries[0].notes === 'Always private' &&
      exported.reviews.length === 1 &&
      exported.contributions.length === 3,
  );
  const transfer = await db.dataTransfer.create({
    data: {
      userId: author,
      kind: 'EXPORT',
      filename: 'books-test.zip',
      fingerprint: fixture,
      options: {},
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  const hiddenAuthors = await db.$queryRaw`
    INSERT INTO "User" (id, issuer, subject, username, "displayName", visibility, privacy, "updatedAt")
    SELECT gen_random_uuid(), 'https://test.invalid', ${fixture} || ':private:' || n,
      'bpr_' || substr(replace(${fixture}, '-', ''), 1, 15) || n,
      'Book privacy fixture', 'PUBLIC', ${JSON.stringify(contracts.publicPrivacy)}::jsonb, now()
    FROM generate_series(1, 21) AS n
    RETURNING id`;
  userIds.push(...hiddenAuthors.map(({ id }) => id));
  await db.bookEntry.createMany({
    data: hiddenAuthors.map(({ id }) => ({
      userId: id,
      workId: book.id,
      visibility: 'PRIVATE',
      rating: 100,
    })),
  });
  await db.bookReview.createMany({
    data: hiddenAuthors.map(({ id }) => ({
      authorId: id,
      workId: book.id,
      title: 'Private review fixture',
      body: 'Private review text.'.repeat(6),
      published: true,
      publishedAt: new Date(),
      visibility: 'PRIVATE',
    })),
  });
  const outsiderPage = await reviews.list(book.id, null, 1);
  check(
    outsiderPage.nextPage === null &&
      outsiderPage.items.every(({ author }) => !author.username.startsWith('bpr_')),
  );
  const withheldStats = await social.community(book.id);
  check(
    !withheldStats.available &&
      withheldStats.readers === 0 &&
      withheldStats.scored === 0 &&
      withheldStats.reviews === 0,
  );
  await db.bookEntry.updateMany({
    where: { workId: book.id, userId: { in: hiddenAuthors.slice(0, 5).map(({ id }) => id) } },
    data: { visibility: 'PUBLIC', rating: 40 },
  });
  const publicStats = await social.community(book.id);
  check(
    publicStats.available &&
      publicStats.readers <= 9 &&
      publicStats.meanScore < 70 &&
      publicStats.reviews === 0,
  );
  await db.user.update({
    where: { id: hiddenAuthors[0].id },
    data: { privacy: { ...contracts.publicPrivacy, stats: 'PRIVATE' } },
  });
  check((await social.community(book.id)).readers < publicStats.readers);
  // The scoped worker export function is not executable by this restricted API role.
  await rejects(db.$queryRaw`SELECT taleshelf_transfer_export(${transfer.id}::uuid)`);
  await library.remove(author, book.id, publicEntry.revision);
  check((await reviews.own(author, book.id)).visibility === 'PRIVATE');
  await db.user.delete({ where: { id: author } });
  check((await db.bookEntry.count({ where: { userId: author } })) === 0);
  check((await db.bookReview.count({ where: { authorId: author } })) === 0);
  check((await db.bookContribution.count({ where: { authorId: author } })) === 0);
  check((await catalog.detail(book.id)).description === 'Local correction');
  console.log(
    `Books integration: ${assertions} assertions passed against PostgreSQL and Redis; no upstream requests.`,
  );
} catch (error) {
  console.error('Books integration failed: ' + error.name + ': ' + error.message.slice(-1600));
  console.error(
    error.stack
      ?.split('\n')
      .filter((line) => line.includes('file:'))
      .slice(0, 3)
      .join('\n'),
  );
  process.exitCode = 1;
} finally {
  await db.bookCoverUpload.deleteMany({ where: { id: { in: coverIds } } });
  await db.bookContribution.deleteMany({ where: { bookAuthorId: { in: authorIds } } });
  await db.supportTicket.deleteMany({
    where: { category: 'BOOK_PROPOSAL', requesterId: { in: userIds } },
  });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.bookEdition.deleteMany({ where: { workId: { in: workIds } } });
  await db.bookWork.deleteMany({ where: { id: { in: workIds } } });
  if (cacheKeys.length)
    await db.bookProviderCache.deleteMany({ where: { key: { in: cacheKeys } } });
  const keys = [
    ...userIds.map((id) => 'books:contributions:' + id),
    ...cacheKeys.flatMap((key) => ['books:ol:load:' + key, 'books:ol:failed:' + key]),
  ];
  if (keys.length) await redis.del(...keys);
  await Promise.all([db.$disconnect(), redis.quit()]);
}
