import {
  HttpException,
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { Prisma } from '@taleshelf/database';
import {
  bookSearchInput,
  transferOptions,
  type BookImportCandidate,
  type BookImportPayload,
  type TransferSummary,
} from '@taleshelf/contracts';
import { BookCatalogService } from '../books/catalog.js';
import { CACHE, DB, LOG, type Logger, type PrismaClient } from '../platform.js';
import { acquireLease } from '../sync/redis-lease.js';
import { parseGoodreads, goodreadsTitle, sameGoodreadsBook } from './goodreads-parse.js';
import { applyGoodreadsBook, undoGoodreadsBook } from './goodreads-library.js';

const active = ['QUEUED', 'MATCHING', 'IMPORTING', 'UNDOING'];
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
type Job = Prisma.DataTransferGetPayload<object>;
type Tx = Prisma.TransactionClient;

/** Book transfers use the same persistent preview and checkpoints as film transfers. Catalog
 * resolution and personal book operations run in the API, which owns both services. */
@Injectable()
export class GoodreadsTransfers implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private stopping = false;
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(LOG) private readonly log: Logger,
    @Inject(BookCatalogService) private readonly catalog: BookCatalogService,
  ) {}
  onModuleInit() {
    this.timer = setInterval(
      () => void this.sweep().catch(() => this.log.warn('Goodreads import sweep deferred')),
      3000,
    );
    this.timer.unref();
  }
  onModuleDestroy() {
    this.stopping = true;
    clearInterval(this.timer);
  }

  private async sweep() {
    if (this.running || this.stopping) return;
    this.running = true;
    try {
      const job = await this.db.dataTransfer.findFirst({
        where: {
          kind: 'IMPORT',
          status: { in: active },
          expiresAt: { gt: new Date() },
          options: { path: ['source'], equals: 'goodreads' },
        },
        orderBy: { updatedAt: 'asc' },
      });
      if (!job) return;
      const lease = await acquireLease(this.redis, 'goodreads:transfer:' + job.id);
      if (!lease) return;
      try {
        if (job.status === 'QUEUED') {
          if (!job.upload) throw new Error('Quelldatei fehlt.');
          const parsed = parseGoodreads(job.upload);
          await this.commit(job, async (tx) => {
            await tx.importRow.createMany({
              data: parsed.rows.map((payload, position) => ({
                transferId: job.id,
                position,
                payload: json(payload),
              })),
            });
            await tx.dataTransfer.update({ where: { id: job.id }, data: { status: 'MATCHING' } });
            await this.summary(tx, job, parsed.warnings);
          });
          return;
        }
        const matching = job.status === 'MATCHING';
        const undo = job.status === 'UNDOING';
        for (let batch = 0; batch < 16 && !this.stopping && (await lease.owned()); batch++) {
          const row = await this.db.importRow.findFirst({
            where: {
              transferId: job.id,
              status: matching ? 'PENDING' : undo ? 'APPLIED' : 'READY',
            },
            orderBy: { position: undo ? 'desc' : 'asc' },
          });
          if (!row) {
            await this.commit(job, async (tx) => {
              await tx.dataTransfer.update({
                where: { id: job.id },
                data: {
                  status: matching ? 'PREVIEW' : undo ? 'UNDONE' : 'COMPLETED',
                  ...(!matching ? { upload: null } : {}),
                },
              });
              await this.summary(tx, job);
            });
            break;
          }
          const payload = row.payload as unknown as BookImportPayload;
          const outcome = matching
            ? await this.match(payload, transferOptions.parse(job.options))
            : null;
          if (!(await lease.owned())) break;
          if (
            !(await this.commit(job, async (tx) => {
              const current = await tx.importRow.findUniqueOrThrow({ where: { id: row.id } });
              if (current.status !== row.status) return;
              if (outcome) {
                await tx.importRow.update({ where: { id: row.id }, data: outcome });
              } else if (undo) {
                const message = await undoGoodreadsBook(
                  tx,
                  job.userId,
                  row.changes as unknown as Parameters<typeof undoGoodreadsBook>[2],
                );
                await tx.importRow.update({
                  where: { id: row.id },
                  data: { status: 'UNDONE', message },
                });
              } else {
                // Two editions of the same work can occur in an export. Never overwrite an earlier row of this job.
                const previous = await tx.importRow.findFirst({
                  where: {
                    transferId: job.id,
                    status: 'APPLIED',
                    payload: { path: ['workId'], equals: payload.workId! },
                  },
                  select: { id: true },
                });
                const result = previous
                  ? {
                      changes: null,
                      message: 'Dieses Werk wurde in diesem Import bereits übernommen.',
                    }
                  : await applyGoodreadsBook(
                      tx,
                      job.userId,
                      payload,
                      transferOptions.parse(job.options),
                    );
                await tx.importRow.update({
                  where: { id: row.id },
                  data: {
                    status: result.changes ? 'APPLIED' : 'SKIPPED',
                    message: result.message,
                    ...(result.changes ? { changes: json(result.changes) } : {}),
                  },
                });
              }
              await this.summary(tx, job);
            }))
          )
            break;
        }
      } catch (error) {
        this.log.warn(
          { errorType: error instanceof Error ? error.name : 'Unknown' },
          'Goodreads transfer interrupted',
        );
        if (await lease.owned())
          await this.db.dataTransfer.updateMany({
            where: { id: job.id, status: job.status },
            data: {
              status: 'FAILED',
              summary: {
                ...((
                  await this.db.dataTransfer.findUnique({
                    where: { id: job.id },
                    select: { summary: true },
                  })
                )?.summary as object),
                resume: job.status,
              },
              error:
                job.status === 'QUEUED' && error instanceof Error
                  ? error.message.slice(0, 1200)
                  : 'Buchimport unterbrochen. Offene Bücher können erneut versucht werden.',
            },
          });
      } finally {
        await lease.release();
      }
    } finally {
      this.running = false;
    }
  }

  private async commit(job: Job, action: (tx: Tx) => Promise<void>) {
    return this.db.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM "DataTransfer" WHERE id=${job.id}::uuid AND status=${job.status} AND "expiresAt">now() FOR UPDATE`;
        if (!locked.length) return false;
        await action(tx);
        return true;
      },
      { isolationLevel: 'Serializable', timeout: 30000 },
    );
  }
  private async summary(tx: Tx, job: Job, warnings?: string[]) {
    const counts = await tx.importRow.groupBy({
      by: ['status'],
      where: { transferId: job.id },
      _count: true,
    });
    const count = (status: string) => counts.find((row) => row.status === status)?._count ?? 0;
    const total = counts.reduce((sum, row) => sum + row._count, 0);
    const summary: TransferSummary = {
      total,
      ready: count('READY'),
      review: count('REVIEW'),
      skipped: count('SKIPPED'),
      applied: count('APPLIED'),
      processed: total - count('PENDING'),
      warnings: warnings ?? (job.summary as unknown as TransferSummary).warnings ?? [],
    };
    await tx.dataTransfer.update({ where: { id: job.id }, data: { summary: json(summary) } });
  }

  private async match(
    payload: BookImportPayload,
    options: ReturnType<typeof transferOptions.parse>,
  ) {
    const language = options.language?.slice(0, 2) ?? 'de';
    const candidates: BookImportCandidate[] = [];
    const { choice, ...source } = payload;
    const resolved = async (id: string, preferred?: string | null, isbn?: string) => {
      const work = await this.db.bookWork.findUnique({
        where: { id },
        select: { id: true, title: true, subtitle: true, authors: true, firstPublishedYear: true },
      });
      if (!work) return null;
      const edition = await this.db.bookIsbn.findFirst({
        where: { isbn: { in: isbn ? [isbn] : source.isbns }, edition: { workId: id } },
        select: { editionId: true },
      });
      const editionId =
        edition?.editionId ??
        (preferred && (await this.db.bookEdition.count({ where: { id: preferred, workId: id } }))
          ? preferred
          : null);
      const match: BookImportCandidate = {
        bookId: id,
        title: work.title,
        subtitle: work.subtitle,
        authors: work.authors,
        firstPublishedYear: work.firstPublishedYear,
        seed: null,
        preferredEdition: null,
      };
      return {
        status: 'READY',
        payload: json({ ...source, workId: id, editionId }),
        candidates: json(
          [match, ...candidates.filter((candidate) => candidate.bookId !== id)].slice(0, 20),
        ),
        message: null,
      };
    };
    const importCandidate = async (candidate: BookImportCandidate) => {
      const id =
        candidate.bookId ??
        (candidate.seed ? (await this.catalog.import(candidate.seed)).id : null);
      return id ? resolved(id, candidate.preferredEdition?.id) : null;
    };
    let unavailable = false;
    const attempt = async <T>(action: () => Promise<T>): Promise<T | null> => {
      try {
        return await action();
      } catch (error) {
        if (error instanceof HttpException && [400, 404, 429, 503].includes(error.getStatus())) {
          unavailable ||= [429, 503].includes(error.getStatus());
          return null;
        }
        throw error;
      }
    };
    if (choice) {
      const result = await attempt(async () =>
        'candidate' in choice
          ? importCandidate(choice.candidate)
          : 'workId' in choice
            ? resolved(choice.workId)
            : resolved((await this.catalog.import({ isbn: choice.isbn })).id, null, choice.isbn),
      );
      if (result) return result;
    } else if (source.isbns.length === 1) {
      const isbn = source.isbns[0]!;
      const result = await attempt(async () =>
        resolved((await this.catalog.import({ isbn })).id, null, isbn),
      );
      if (result) return result;
    }
    const title = goodreadsTitle(source.title) || source.title;
    const query = bookSearchInput.parse({
      q: (title.length < 2 ? `${title} ${source.author}` : title).slice(0, 120),
      language,
      source: 'local',
    });
    const local = await attempt(() => this.catalog.search(query));
    candidates.push(...(local?.items ?? []));
    const searchExternal = async (q: string) => {
      const external = await attempt(() =>
        this.catalog.search({ ...query, q, source: 'external' }, language === 'de'),
      );
      if (!external) return;
      unavailable ||= external.providers.some((provider) => provider.state === 'unavailable');
      for (const candidate of external.items) {
        const duplicate = candidates.some((item) =>
          candidate.bookId
            ? item.bookId === candidate.bookId
            : candidate.seed?.refs.some((ref) =>
                item.seed?.refs.some(
                  (other) => ref.provider === other.provider && ref.externalId === other.externalId,
                ),
              ),
        );
        if (!duplicate) candidates.push(candidate);
      }
    };
    await searchExternal(`${title} ${source.author}`.slice(0, 120));
    if (
      !candidates.some((candidate) => sameGoodreadsBook(source, candidate)) &&
      query.q !== `${title} ${source.author}`.slice(0, 120)
    )
      await searchExternal(query.q);
    const exact = candidates.filter((candidate) => sameGoodreadsBook(source, candidate));
    if (!choice && exact.length === 1 && source.isbns.length < 2) {
      const result = await attempt(() => importCandidate(exact[0]!));
      if (result) return result;
    }
    return {
      status: 'REVIEW',
      payload: json({ ...source, workId: undefined, editionId: undefined }),
      candidates: json(
        [...exact, ...candidates.filter((candidate) => !exact.includes(candidate))].slice(0, 20),
      ),
      message: unavailable
        ? 'Buchquellen teilweise nicht erreichbar. Bitte Zuordnung prüfen oder erneut versuchen.'
        : 'Keine eindeutige Buchzuordnung. Bitte Buch auswählen oder ISBN eingeben.',
    };
  }
}
