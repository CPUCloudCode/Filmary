import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Prisma, PrismaClient } from '@taleshelf/database';
import { TmdbProvider, TmdbError, tmdbGate } from '@taleshelf/metadata';
import {
  exportOptions,
  transferOptions,
  type ImportPayload,
  type TransferSummary,
} from '@taleshelf/contracts';
import { parseUpload } from './parse.js';
import { ImportMatcher } from './match.js';
import { matchNetflix } from './netflix-match.js';
import { exportArchive, type ExportSnapshot } from './export.js';

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export async function updateSummary(db: PrismaClient, transferId: string, warnings?: string[]) {
  const counts = await db.importRow.groupBy({
    by: ['status'],
    where: { transferId },
    _count: true,
  });
  const count = (status: string) => counts.find((row) => row.status === status)?._count ?? 0;
  const job = await db.dataTransfer.findUniqueOrThrow({
    where: { id: transferId },
    select: { summary: true },
  });
  const extraCounts = await db.importExtra.groupBy({
    by: ['area', 'status'],
    where: { transferId },
    _count: true,
  });
  const extras: NonNullable<TransferSummary['extras']> = {};
  for (const row of extraCounts) {
    const area = (extras[row.area as keyof typeof extras] ??= {
      total: 0,
      applied: 0,
      skipped: 0,
      undone: 0,
    });
    area.total += row._count;
    if (row.status === 'APPLIED') area.applied += row._count;
    if (row.status === 'SKIPPED') area.skipped += row._count;
    if (row.status === 'UNDONE') area.undone += row._count;
  }
  const summary: TransferSummary = {
    total: counts.reduce((sum, row) => sum + row._count, 0),
    ready: count('READY'),
    review: count('REVIEW'),
    skipped: count('SKIPPED'),
    applied: count('APPLIED'),
    processed: counts.reduce((sum, row) => sum + (row.status === 'PENDING' ? 0 : row._count), 0),
    warnings: warnings ?? (job.summary as unknown as TransferSummary).warnings ?? [],
    ...(extraCounts.length ? { extras } : {}),
  };
  await db.dataTransfer.update({ where: { id: transferId }, data: { summary: json(summary) } });
}
export async function processTransfer(
  db: PrismaClient,
  instanceMatcher: ImportMatcher,
  id: string,
) {
  let job = await db.dataTransfer.findUnique({ where: { id } });
  if (!job || job.expiresAt <= new Date()) return;
  if (job.kind === 'IMPORT' && transferOptions.parse(job.options).source === 'goodreads') return;
  const matcher = instanceMatcher.forLanguage(
    job.kind === 'IMPORT' ? transferOptions.parse(job.options).language : undefined,
  );
  if (job.kind === 'EXPORT' && job.status === 'QUEUED') {
    const options = exportOptions.parse(job.options);
    const result = await db.$transaction(
      (tx) =>
        tx.$queryRaw<
          { data: ExportSnapshot }[]
        >`SELECT taleshelf_transfer_export(${id}::uuid) AS data`,
      { isolationLevel: 'RepeatableRead', timeout: 60000 },
    );
    const download = exportArchive(result[0]!.data, options);
    await db.dataTransfer.updateMany({
      where: { id, status: 'QUEUED' },
      data: { status: 'COMPLETED', download: new Uint8Array(download) },
    });
    return;
  }
  if (job.kind !== 'IMPORT') return;
  if (job.status === 'QUEUED') {
    if (!job.upload) throw new Error('Quelldatei fehlt.');
    const parsed = await parseUpload(job.upload, job.filename, transferOptions.parse(job.options));
    await db.$transaction(async (tx) => {
      const claimed = await tx.dataTransfer.updateMany({
        where: { id, status: 'QUEUED' },
        data: { status: 'MATCHING' },
      });
      if (!claimed.count) return;
      await tx.importRow.createMany({
        data: parsed.rows.map((payload, position) => ({
          transferId: id,
          position,
          payload: json(payload),
        })),
      });
      if (parsed.extras?.length)
        await tx.importExtra.createMany({
          data: parsed.extras.map((extra, position) => ({
            transferId: id,
            position,
            area: extra.area,
            kind: extra.kind,
            payload: json(extra.payload),
          })),
        });
    });
    await updateSummary(db, id, parsed.warnings);
  }
  job = await db.dataTransfer.findUniqueOrThrow({ where: { id } });
  if (job.status === 'MATCHING') {
    let batch = 0;
    for (;;) {
      if (batch++ >= 32) return;
      if (
        !(await db.dataTransfer.findFirst({
          where: { id, status: 'MATCHING', expiresAt: { gt: new Date() } },
          select: { id: true },
        }))
      )
        return;
      const row = await db.importRow.findFirst({
        where: { transferId: id, status: 'PENDING' },
        orderBy: { position: 'asc' },
      });
      if (!row) break;
      try {
        const source = row.payload as unknown as ImportPayload;
        if (source.skipLogged || source.episodeTitles || source.alternative) {
          // Netflix: episodes by title, no years, nothing already logged twice.
          const outcome = await matchNetflix(db, matcher, row.id, source);
          await db.importRow.update({
            where: { id: row.id },
            data: {
              status: outcome.status,
              payload: json(outcome.payload),
              mediaId: outcome.mediaId,
              candidates: json(outcome.candidates),
              message: outcome.message,
            },
          });
          await updateSummary(db, id);
          continue;
        }
        const result = await matcher.match(row.payload as unknown as ImportPayload);
        const matched = result.mediaId
          ? await db.media.findUniqueOrThrow({
              where: { id: result.mediaId },
              include: { references: { where: { provider: 'tmdb' } } },
            })
          : null;
        const matchId = matched?.references[0]?.externalId;
        const payload = row.payload as unknown as ImportPayload;
        const missing =
          result.mediaId && matchId && payload.type === 'TV'
            ? await matcher.ensureEpisodes(result.mediaId, matchId, payload)
            : 0;
        await db.importRow.update({
          where: { id: row.id },
          data: {
            status: result.mediaId ? 'READY' : 'REVIEW',
            ...(matchId ? { payload: json({ ...(row.payload as object), tmdbId: matchId }) } : {}),
            mediaId: result.mediaId,
            candidates: json(
              matched && matchId
                ? [
                    {
                      tmdbId: matchId,
                      title:
                        result.candidates.find((c) => c.tmdbId === matchId)?.title || matched.title,
                      year: matched.releaseDate?.getUTCFullYear() ?? null,
                    },
                    ...result.candidates.filter((c) => c.tmdbId !== matchId),
                  ]
                : result.candidates,
            ),
            message: result.mediaId
              ? missing
                ? `${missing} Episoden sind bei TMDB unter dieser Staffel/Nummer nicht bekannt und werden übersprungen.`
                : null
              : 'Keine eindeutige Zuordnung. Bitte TMDB-Titel auswählen.',
          },
        });
      } catch (error) {
        if (error instanceof TmdbError && error.status === 404)
          await db.importRow.update({
            where: { id: row.id },
            data: { status: 'REVIEW', message: 'Externe ID wurde bei TMDB nicht gefunden.' },
          });
        else throw error;
      }
      await updateSummary(db, id);
    }
    await updateSummary(db, id);
    if (transferOptions.parse(job.options).autoConfirm) {
      // Scheduled syncs: apply what matched, skip what needs a decision (undo stays possible).
      await db.$transaction(async (tx) => {
        await tx.importRow.updateMany({
          where: { transferId: id, status: { in: ['PENDING', 'REVIEW'] } },
          data: {
            status: 'SKIPPED',
            message: 'Beim automatischen Abgleich nicht eindeutig zugeordnet.',
          },
        });
        const ready = await tx.importRow.count({ where: { transferId: id, status: 'READY' } });
        await tx.dataTransfer.updateMany({
          where: { id, status: 'MATCHING' },
          data: ready ? { status: 'IMPORTING' } : { status: 'COMPLETED', upload: null },
        });
      });
      await updateSummary(db, id);
      if (await db.dataTransfer.count({ where: { id, status: 'IMPORTING' } }))
        await processTransfer(db, matcher, id);
      return;
    }
    await db.dataTransfer.updateMany({
      where: { id, status: 'MATCHING' },
      data: { status: 'PREVIEW' },
    });
  } else if (job.status === 'IMPORTING' || job.status === 'UNDOING') {
    const undo = job.status === 'UNDOING';
    const state = job.status;
    // Restored extras may refer to restored titles: apply them after, undo them before the rows.
    const extras = async () => {
      for (;;) {
        if (
          !(await db.dataTransfer.findFirst({
            where: { id, status: state, expiresAt: { gt: new Date() } },
            select: { id: true },
          }))
        )
          return false;
        const extra = await db.importExtra.findFirst({
          where: { transferId: id, status: undo ? 'APPLIED' : 'PENDING' },
          orderBy: { position: undo ? 'desc' : 'asc' },
          select: { id: true },
        });
        if (!extra) return true;
        if (undo) await db.$queryRaw`SELECT taleshelf_transfer_undo_extra(${extra.id}::uuid)::text`;
        else await db.$queryRaw`SELECT taleshelf_transfer_apply_extra(${extra.id}::uuid)::text`;
        await updateSummary(db, id);
      }
    };
    if (undo && !(await extras())) return;
    for (;;) {
      if (
        !(await db.dataTransfer.findFirst({
          where: { id, status: job.status, expiresAt: { gt: new Date() } },
          select: { id: true },
        }))
      )
        return;
      const row = await db.importRow.findFirst({
        where: { transferId: id, status: undo ? 'APPLIED' : 'READY' },
        orderBy: { position: undo ? 'desc' : 'asc' },
      });
      if (!row) break;
      if (undo) await db.$queryRaw`SELECT taleshelf_transfer_undo(${row.id}::uuid)::text`;
      else await db.$queryRaw`SELECT taleshelf_transfer_apply(${row.id}::uuid)::text`;
      await updateSummary(db, id);
    }
    if (!undo && !(await extras())) return;
    await db.dataTransfer.updateMany({
      where: { id, status: job.status },
      data: { status: undo ? 'UNDONE' : 'COMPLETED', upload: null },
    });
  }
}

export async function startTransfers(
  db: PrismaClient,
  connection: Redis,
  log: Logger,
  config: {
    TMDB_ACCESS_TOKEN: string;
    TMDB_LANGUAGE: string;
    TMDB_REGION: string;
    TMDB_REQUESTS_PER_SECOND: number;
    TMDB_MAX_CONCURRENT: number;
  },
) {
  const queue = new Queue<{ id: string }>('data-transfers', { connection });
  await queue.setGlobalConcurrency(1);
  const matcher = new ImportMatcher(
    db,
    connection,
    new TmdbProvider(
      config.TMDB_ACCESS_TOKEN,
      config.TMDB_LANGUAGE,
      config.TMDB_REGION,
      tmdbGate(connection, {
        bulk: true,
        perSecond: config.TMDB_REQUESTS_PER_SECOND,
        concurrent: config.TMDB_MAX_CONCURRENT,
      }),
    ),
    config.TMDB_LANGUAGE,
    config.TMDB_REGION,
  );
  const worker = new Worker<{ id: string }>(
    'data-transfers',
    async (job) => {
      try {
        await processTransfer(db, matcher, job.data.id);
      } catch (error) {
        if (job.attemptsMade + 1 >= 4) {
          const current = await db.dataTransfer.findUnique({ where: { id: job.data.id } });
          if (current && ['QUEUED', 'MATCHING', 'IMPORTING', 'UNDOING'].includes(current.status))
            await db.dataTransfer.update({
              where: { id: current.id },
              data: {
                status: 'FAILED',
                summary: { ...(current.summary as object), resume: current.status },
                error:
                  error instanceof TmdbError
                    ? 'TMDB ist vorübergehend nicht verfügbar (' +
                      error.status +
                      '). Fortsetzen versucht die offenen Titel erneut.'
                    : current.status === 'QUEUED' && error instanceof Error
                      ? error.message.slice(0, 1200)
                      : 'Verarbeitung unterbrochen. Offene Titel können erneut versucht werden.',
              },
            });
        }
        throw error;
      }
    },
    { connection, concurrency: 1 },
  );
  worker.on('failed', (job, error) =>
    log.warn(
      {
        jobId: job?.id,
        errorType: error.name,
        // Prisma error code and model (e.g. P2025 on Media), never row data.
        errorCode: (error as { code?: unknown }).code,
        model: (error as { meta?: { modelName?: unknown } }).meta?.modelName,
        errorMessage: error.message.split('\n').filter(Boolean).at(-1)?.slice(0, 300),
      },
      'Data transfer attempt failed',
    ),
  );
  worker.on('error', (error) => log.error({ errorType: error.name }, 'Data transfer worker error'));
  // Durable outbox: Redis loss or a crash between API commit and queue.add loses no job.
  let scanning = false;
  async function sweep() {
    if (scanning) return;
    scanning = true;
    try {
      await db.dataTransfer.deleteMany({ where: { expiresAt: { lte: new Date() } } });
      const pending = await db.$queryRaw<{ id: string }[]>`SELECT id FROM "DataTransfer"
        WHERE status IN ('QUEUED','MATCHING','IMPORTING','UNDOING') AND "expiresAt">now()
        AND options->>'source' IS DISTINCT FROM 'goodreads' ORDER BY "createdAt" LIMIT 100`;
      for (const transfer of pending)
        await queue.add('transfer', transfer, {
          jobId: transfer.id,
          attempts: 4,
          backoff: { type: 'exponential', delay: 10000 },
          removeOnComplete: true,
          removeOnFail: true,
        });
    } catch (error) {
      log.warn(
        { errorType: error instanceof Error ? error.name : 'Unknown' },
        'Data transfer sweep failed',
      );
    } finally {
      scanning = false;
    }
  }
  await sweep();
  const timer = setInterval(() => void sweep(), 10000);
  return {
    healthy: () => worker.isRunning() && !worker.isPaused(),
    async close() {
      clearInterval(timer);
      await worker.close();
      await queue.close();
    },
  };
}
