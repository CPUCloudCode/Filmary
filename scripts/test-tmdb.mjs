import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { createDatabase } from '../packages/database/dist/index.js';

if (
  process.env.NODE_ENV === 'production' ||
  !['postgres', 'localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname)
)
  throw new Error('Local TMDB database fixtures only.');
const db = createDatabase(process.env.DATABASE_URL);
const marker = randomUUID();
const users = [];
try {
  for (let i = 0; i < 2; i++)
    users.push(
      await db.user.create({
        data: {
          issuer: 'https://test.invalid',
          subject: marker + '-' + i,
          username: 'tmdb_' + marker.replaceAll('-', '').slice(0, 16) + i,
          displayName: 'TMDB database fixture',
        },
      }),
    );
  let tmdbId;
  do {
    tmdbId = randomInt(1900000000, 2000000000);
  } while (
    (await db.$queryRaw`SELECT 1 FROM "TmdbConnection" WHERE "tmdbUserId" = ${tmdbId}`).length
  );
  const owner = users[0].id;
  const other = users[1].id;
  await db.$executeRaw`INSERT INTO "TmdbConnection" ("userId", "tmdbUserId", username, "sessionToken")
    VALUES (${owner}::uuid, ${tmdbId}, 'fixture', 'test-encrypted-session')`;
  await assert.rejects(
    db.$executeRaw`INSERT INTO "TmdbConnection" ("userId", "tmdbUserId", username, "sessionToken")
    VALUES (${other}::uuid, ${tmdbId}, 'fixture', 'test-encrypted-session')`,
    'One TMDB account cannot belong to two Taleshelf users',
  );
  await assert.rejects(
    db.$executeRaw`UPDATE "TmdbConnection" SET mode = 'INVALID' WHERE "userId" = ${owner}::uuid`,
  );
  const [permissions] = await db.$queryRaw`SELECT
    has_table_privilege('taleshelf_app', '"TmdbConnection"', 'SELECT,INSERT,UPDATE,DELETE') AS app,
    has_table_privilege('taleshelf_worker', '"TmdbConnection"', 'SELECT') AS worker`;
  assert.equal(permissions.app, true);
  assert.equal(permissions.worker, false);
  const [privateTables] = await db.$queryRaw`SELECT
    has_table_privilege('taleshelf_worker', '"TmdbSyncRun"', 'SELECT') AS runs,
    has_table_privilege('taleshelf_worker', '"TmdbSyncTask"', 'SELECT') AS tasks`;
  assert.equal(privateTables.runs, false);
  assert.equal(privateTables.tasks, false);
  const run = await db.tmdbSyncRun.create({
    data: { userId: owner, tmdbUserId: tmdbId, settings: {}, status: 'PREVIEW' },
  });
  await assert.rejects(
    db.tmdbSyncRun.create({
      data: { userId: owner, tmdbUserId: tmdbId, settings: {}, status: 'PREVIEW' },
    }),
    'Only one active preview/run per account',
  );
  const task = await db.tmdbSyncTask.create({
    data: { runId: run.id, type: 'MOVIE', externalId: '11', title: 'Fixture', plan: {} },
  });
  const job = await db.dataTransfer.create({
    data: {
      userId: owner,
      kind: 'EXPORT',
      status: 'QUEUED',
      filename: 'tmdb-fixture.json',
      fingerprint: marker,
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const [exported] = await db.$queryRaw`SELECT taleshelf_transfer_export(${job.id}::uuid) AS data`;
  assert.equal(exported.data.TmdbPreferences.username, 'fixture');
  assert.equal(exported.data.TmdbPreferences.mode, 'IMPORT');
  assert.equal('sessionToken' in exported.data.TmdbPreferences, false);
  assert.equal(JSON.stringify(exported.data).includes('test-encrypted-session'), false);
  const media = await db.media.findFirst({ select: { id: true } });
  if (media)
    await db.$executeRaw`INSERT INTO "TmdbSyncItem" ("userId", "mediaId", snapshot)
    VALUES (${owner}::uuid, ${media.id}::uuid, '{}'::jsonb)`;
  await db.user.delete({ where: { id: owner } });
  assert.equal(await db.tmdbSyncRun.count({ where: { id: run.id } }), 0);
  assert.equal(await db.tmdbSyncTask.count({ where: { id: task.id } }), 0);
  assert.equal(
    (await db.$queryRaw`SELECT 1 FROM "TmdbConnection" WHERE "userId" = ${owner}::uuid`).length,
    0,
  );
  assert.equal(
    (await db.$queryRaw`SELECT 1 FROM "TmdbSyncItem" WHERE "userId" = ${owner}::uuid`).length,
    0,
  );
  console.log(
    'TMDB database checks passed: uniqueness, settings constraints, roles, secret-free export, deletion cascades.',
  );
} finally {
  await db.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } });
  await db.$disconnect();
}
