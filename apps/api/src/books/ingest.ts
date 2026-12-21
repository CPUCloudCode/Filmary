import {
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  bookEditionFields,
  bookSourceRecord,
  bookWorkFields,
  mergeEdition,
  mergeWork,
  recordIsbns,
  type BookProvider,
  type BookSourceRecord,
  type BookSourceRef,
} from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import { DB, LOG, type Logger, type PrismaClient } from '../platform.js';
import { BOOK_STORAGE, BookSources, type SourceAnswer } from './sources.js';
import { linkAuthors } from './author-links.js';
import { editionColumns, workColumns } from './serialization.js';

type Tx = Prisma.TransactionClient;
export type BookSeed =
  | { workId: string; editionId?: string }
  | { isbn: string }
  | { refs: BookSourceRef[]; isbn?: string };
/** Edition values beyond bare ISBNs: search hits list ISBNs without describing an edition. */
const describesEdition = (record: BookSourceRecord) =>
  !!record.edition &&
  Object.entries(record.edition).some(
    ([key, value]) =>
      key !== 'isbns' && value !== null && value !== '' && !(Array.isArray(value) && !value.length),
  );
/** jsonb reorders object keys, so values are compared with sorted keys. */
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, stable(item)]),
    );
  return value;
}
const same = (a: unknown, b: unknown) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));
/** One record per source id (the last answer wins). */
function unique(records: BookSourceRecord[]) {
  const byId = new Map<string, BookSourceRecord>();
  for (const record of records) byId.set(record.provider + ':' + record.externalId, record);
  return [...byId.values()];
}

/**
 * Turns source answers into catalog rows. Identity is resolved conservatively: an existing source
 * link, the source's work identity, the Open Library work or a known ISBN. Ingest never merges
 * across works (clear duplicates are merged later by BookDuplicateScan); conflicting ISBNs stay
 * with their current edition.
 */
@Injectable()
export class BookIngestService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(BookSources) private readonly sources: BookSources,
    @Inject(LOG) private readonly log: Logger,
  ) {}
  onModuleInit() {
    this.timer = setInterval(() => {
      void this.expire().catch(() => this.log.warn('Book source expiry deferred'));
    }, 3600000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  /**
   * Collects the records of a seed, plus ISBN lookups at every other active source. With `defer`
   * the lookups are left out (as `isbns`) once the seed itself found something: an import then
   * stores the main source's data at once and completes it in the background.
   */
  async collect(seed: BookSeed, extraIsbns: string[] = [], defer = false) {
    const answers: SourceAnswer<BookSourceRecord>[] = [];
    if ('workId' in seed)
      answers.push(await this.sources.openLibraryWork(seed.workId, seed.editionId ?? null));
    else if ('refs' in seed)
      answers.push(
        ...(await Promise.all(
          seed.refs.map((ref) => this.sources.record(ref.provider, ref.externalId)),
        )),
      );
    const found = () => answers.flatMap((answer) => (answer.value ? [answer.value] : []));
    answers.push(...(await this.hardcoverEditions(found())));
    // Cross-lookups: one primary ISBN (plus explicitly requested ones) at all remaining sources.
    const primary =
      ('isbn' in seed && seed.isbn) ||
      found().find(describesEdition)?.edition?.isbns[0] ||
      recordIsbns(found())[0];
    // Hardcover names its most-read German edition; its ISBN brings that edition (and DNB data).
    const german = found().flatMap((record) =>
      record.provider === 'hardcover' && record.related?.germanIsbn
        ? [record.related.germanIsbn]
        : [],
    );
    const isbns = [
      ...new Set([primary, ...extraIsbns, ...german].filter((isbn): isbn is string => !!isbn)),
    ];
    const deferred = defer && found().length > 0;
    if (!deferred) answers.push(...(await this.crossLookups(found(), isbns)));
    return {
      records: unique(found()),
      unavailable: answers.some((answer) => answer.state === 'unavailable'),
      isbns: deferred ? isbns : [],
    };
  }
  /** ISBN lookups at every active source that does not already describe that edition. */
  private async crossLookups(known: BookSourceRecord[], isbns: string[]) {
    const answers: SourceAnswer<BookSourceRecord>[] = [];
    for (const isbn of isbns) {
      const found = [
        ...known,
        ...answers.flatMap((answer) => (answer.value ? [answer.value] : [])),
      ];
      const providers = new Set(
        found
          .filter((record) => record.edition?.isbns.includes(isbn) && describesEdition(record))
          .map((record) => record.provider),
      );
      answers.push(
        ...(await Promise.all(
          this.sources
            .active()
            .filter((provider) => !providers.has(provider))
            .map((provider) => this.sources.isbn(provider, isbn)),
        )),
      );
    }
    return answers;
  }
  /**
   * Background completion of an import: the other sources' data for the main ISBNs (e.g. the DNB
   * record of the German edition). One completion at a time per process keeps the source gates
   * free for readers; failures only cost the extra data until the next sync.
   */
  private completion: Promise<void> = Promise.resolve();
  private complete(workId: string, known: BookSourceRecord[], isbns: string[]) {
    this.completion = this.completion
      .then(async () => {
        const answers = await this.crossLookups(known, isbns);
        const records = unique(answers.flatMap((answer) => (answer.value ? [answer.value] : [])));
        if (records.length) await this.store(records, workId);
      })
      .catch((error: unknown) =>
        this.log.warn({ workId, error: String(error) }, 'Book import completion deferred'),
      );
  }
  /**
   * Hardcover books bring their edition list (up to 40, most-read first) as edition records of
   * the same work. The book record notes how many, so older imports can be completed once.
   */
  private async hardcoverEditions(
    records: BookSourceRecord[],
    /** A source sync asks again even when the snapshot already counted the editions. */
    always = false,
  ): Promise<SourceAnswer<BookSourceRecord>[]> {
    const books = records.filter(
      (record) =>
        record.provider === 'hardcover' &&
        record.externalId.startsWith('b') &&
        (always || record.related?.editions === undefined),
    );
    const lists = await Promise.all(
      books.map(async (book) => {
        const answer = await this.sources.hardcoverEditions(book.externalId);
        const editions = answer.value?.records ?? [];
        if (answer.value) book.related = { ...book.related, editions: editions.length };
        return editions.map((edition) => ({
          state: answer.state,
          fetchedAt: answer.fetchedAt,
          value: {
            ...edition,
            // The list carries no book fields: the edition belongs to this book's work.
            work: book.work,
            workExternalId: book.workExternalId,
            url: book.url,
          },
        }));
      }),
    );
    return lists.flat() as SourceAnswer<BookSourceRecord>[];
  }
  /**
   * Import: collect, then store. Returns the work ID. The main source's data (Hardcover book with
   * its editions) is stored right away; lookups of its ISBNs at the other sources, which pace
   * their requests and took most of the time, complete the book in the background.
   */
  async importSeed(seed: BookSeed): Promise<string> {
    const { records, unavailable, isbns } = await this.collect(seed, [], true);
    if (!records.length) {
      if (unavailable)
        throw new ServiceUnavailableException(
          'Die Buchquellen sind gerade nicht erreichbar. Bitte später erneut versuchen.',
        );
      throw new NotFoundException('Dieses Buch ist in keiner Quelle zu finden.');
    }
    const id = await this.store(records, null, 'isbn' in seed ? seed.isbn : undefined);
    if (isbns.length) this.complete(id, records, isbns);
    return id;
  }
  /**
   * Re-asks every linked source and looks the work's ISBNs up at sources that do not know it yet,
   * then recomputes the merged metadata. Reading a book page never does this implicitly.
   */
  async sync(workId: string) {
    const work = await this.db.bookWork.findUnique({
      where: { id: workId },
      include: {
        sources: { select: { provider: true, externalId: true } },
        editions: {
          select: { openLibraryId: true, isbns: { select: { isbn: true }, take: 1 } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 3,
        },
      },
    });
    if (!work) throw new NotFoundException('Buch nicht gefunden.');
    const refs: BookSourceRef[] = work.sources
      .filter((source) => this.sources.enabled(source.provider as BookProvider))
      .map((source) => ({
        provider: source.provider as BookProvider,
        externalId: source.externalId,
      }));
    if (work.openLibraryId && !refs.some((ref) => ref.provider === 'openlibrary'))
      refs.push({
        provider: 'openlibrary',
        externalId:
          work.editions.find((edition) => edition.openLibraryId)?.openLibraryId ??
          work.openLibraryId,
      });
    // Hardcover editions come with their book's edition list; only the book itself is asked.
    const hardcoverBook = refs.some(
      (ref) => ref.provider === 'hardcover' && ref.externalId.startsWith('b'),
    );
    const asked = refs.filter(
      (ref) => !(hardcoverBook && ref.provider === 'hardcover' && ref.externalId.startsWith('e')),
    );
    // Cross-lookups stay bounded: the first three editions with one ISBN each (see the query).
    const isbns = work.editions.flatMap((edition) => edition.isbns.map((item) => item.isbn));
    const answers = await Promise.all(
      asked.slice(0, 8).map((ref) => this.sources.record(ref.provider, ref.externalId)),
    );
    answers.push(
      ...(await this.hardcoverEditions(
        answers.flatMap((answer) => (answer.value ? [answer.value] : [])),
        true,
      )),
    );
    const collected = await this.collect({ refs: [] }, isbns);
    const records = [
      ...answers.flatMap((answer) => (answer.value ? [answer.value] : [])),
      ...collected.records,
    ];
    await this.store(records, workId);
    await this.db.bookWork.update({ where: { id: workId }, data: { sourcesSyncedAt: new Date() } });
  }
  /** Stores records under one work (found, given or new) and rematerializes it. */
  async store(records: BookSourceRecord[], targetWorkId: string | null, seedIsbn?: string) {
    const valid = records.flatMap((record) => {
      const parsed = bookSourceRecord.safeParse(record);
      return parsed.success ? [parsed.data] : [];
    });
    if (!valid.length) throw new NotFoundException('Dieses Buch ist in keiner Quelle zu finden.');
    const isbns = recordIsbns(valid);
    const locks = [
      ...isbns.map((isbn) => 'book:isbn:' + isbn),
      ...valid.map(
        (record) =>
          'book:src:' + record.provider + ':' + (record.workExternalId ?? record.externalId),
      ),
    ].sort();
    return this.db.$transaction(
      async (tx) => {
        for (const key of [...new Set(locks)])
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
        const workId = targetWorkId ?? (await this.findWork(tx, valid, seedIsbn));
        const id = workId ?? (await this.createWork(tx, valid));
        const work = (await tx.bookWork.findUnique({ where: { id } }))!;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'book:' + (work.openLibraryId ?? 'local:' + id)}, 0))`;
        const olWork = valid.find((record) => record.provider === 'openlibrary')?.workExternalId;
        if (olWork && !work.openLibraryId)
          if (!(await tx.bookWork.findUnique({ where: { openLibraryId: olWork } })))
            await tx.bookWork.update({ where: { id }, data: { openLibraryId: olWork } });
        const fetchedAt = new Date();
        for (const record of valid) {
          const existing = await tx.bookSource.findUnique({
            where: {
              provider_externalId: { provider: record.provider, externalId: record.externalId },
            },
          });
          // A source already linked to another work stays there: no silent re-assignment.
          if (existing && existing.workId !== id) continue;
          const editionId = describesEdition(record)
            ? await this.editionFor(tx, id, record, existing?.editionId ?? null)
            : (existing?.editionId ?? null);
          const expires = BOOK_STORAGE[record.provider].expires;
          const data = {
            workExternalId: record.workExternalId,
            workId: id,
            editionId,
            payload: record as unknown as Prisma.InputJsonValue,
            fetchedAt,
            expiresAt: expires ? new Date(fetchedAt.getTime() + expires) : null,
          };
          if (existing) await tx.bookSource.update({ where: { id: existing.id }, data });
          else
            await tx.bookSource.create({
              data: { provider: record.provider, externalId: record.externalId, ...data },
            });
        }
        await this.rematerialize(tx, id);
        return id;
      },
      { timeout: 20000 },
    );
  }
  private async findWork(tx: Tx, records: BookSourceRecord[], seedIsbn?: string) {
    const linked = await tx.bookSource.findFirst({
      where: {
        OR: records.map((record) => ({ provider: record.provider, externalId: record.externalId })),
      },
      select: { workId: true },
    });
    if (linked) return linked.workId;
    const workRefs = records.filter((record) => record.workExternalId);
    if (workRefs.length) {
      const byWork = await tx.bookSource.findFirst({
        where: {
          OR: workRefs.map((record) => ({
            provider: record.provider,
            workExternalId: record.workExternalId,
          })),
        },
        select: { workId: true },
      });
      if (byWork) return byWork.workId;
    }
    const olWork = records.find((record) => record.provider === 'openlibrary')?.workExternalId;
    if (olWork) {
      const legacy = await tx.bookWork.findUnique({
        where: { openLibraryId: olWork },
        select: { id: true },
      });
      if (legacy) return legacy.id;
    }
    const isbns = [
      ...new Set([seedIsbn, ...recordIsbns(records)].filter((isbn): isbn is string => !!isbn)),
    ];
    if (isbns.length) {
      const known = await tx.bookIsbn.findFirst({
        where: { isbn: { in: isbns } },
        select: { edition: { select: { workId: true } } },
      });
      if (known) return known.edition.workId;
    }
    return null;
  }
  private async createWork(tx: Tx, records: BookSourceRecord[]) {
    const merged = mergeWork(records);
    const olWork = records.find((record) => record.provider === 'openlibrary')?.workExternalId;
    const taken = olWork
      ? await tx.bookWork.findUnique({ where: { openLibraryId: olWork } })
      : null;
    const work = await tx.bookWork.create({
      data: {
        ...workColumns(merged.fields),
        openLibraryId: olWork && !taken ? olWork : null,
        fieldSources: merged.sources,
      },
    });
    return work.id;
  }
  /** The edition a describing record belongs to: by ISBN, Open Library edition or a new one. */
  private async editionFor(
    tx: Tx,
    workId: string,
    record: BookSourceRecord,
    current: string | null,
  ) {
    const isbns = record.edition!.isbns;
    const owners = await tx.bookIsbn.findMany({
      where: { isbn: { in: isbns } },
      select: { isbn: true, edition: { select: { id: true, workId: true } } },
    });
    if (owners.some((owner) => owner.edition.workId !== workId)) {
      this.log.warn({ provider: record.provider }, 'Book source ISBN belongs to another work');
      return current;
    }
    const olEdition =
      record.provider === 'openlibrary' && /M$/.test(record.externalId) ? record.externalId : null;
    let editionId = current ?? owners[0]?.edition.id ?? null;
    if (!editionId && olEdition) {
      const legacy = await tx.bookEdition.findUnique({ where: { openLibraryId: olEdition } });
      if (legacy && legacy.workId !== workId) return null;
      editionId = legacy?.id ?? null;
    }
    if (!editionId) {
      const fields = mergeEdition([record], {}, record.edition!.title ?? record.work.title ?? '?');
      editionId = (
        await tx.bookEdition.create({
          data: {
            workId,
            openLibraryId: olEdition,
            ...editionColumns(fields.fields),
            fieldSources: fields.sources,
          },
        })
      ).id;
    } else if (olEdition) {
      const edition = await tx.bookEdition.findUnique({ where: { id: editionId } });
      if (
        edition &&
        !edition.openLibraryId &&
        !(await tx.bookEdition.findUnique({ where: { openLibraryId: olEdition } }))
      )
        await tx.bookEdition.update({
          where: { id: editionId },
          data: { openLibraryId: olEdition },
        });
    }
    for (const isbn of isbns)
      if (!owners.some((owner) => owner.isbn === isbn))
        await tx.bookIsbn.create({ data: { isbn, editionId } });
    return editionId;
  }
  /**
   * Recomputes materialized columns from all valid source snapshots and approved local fields.
   * The revision only changes when a visible value changes, so open proposals stay valid.
   */
  async rematerialize(tx: Tx, workId: string) {
    const work = await tx.bookWork.findUnique({ where: { id: workId } });
    if (!work) throw new NotFoundException('Buch nicht gefunden.');
    const rows = await tx.bookSource.findMany({ where: { workId }, orderBy: { createdAt: 'asc' } });
    const now = Date.now();
    const usable = rows.flatMap((row) => {
      if (row.expiresAt && row.expiresAt.getTime() <= now) return [];
      const parsed = bookSourceRecord.safeParse(row.payload);
      return parsed.success ? [{ row, record: parsed.data }] : [];
    });
    const records = usable.map((item) => item.record);
    // Works imported before 0.14 only have their Open Library snapshot in providerData.
    if (!records.some((record) => record.provider === 'openlibrary') && work.openLibraryId) {
      const legacy = bookWorkFields.partial().safeParse(work.providerData);
      if (legacy.success && Object.keys(legacy.data).length)
        records.push({
          provider: 'openlibrary',
          externalId: work.openLibraryId,
          workExternalId: work.openLibraryId,
          url: null,
          work: legacy.data,
          edition: null,
        });
    }
    const local = bookWorkFields.partial().safeParse(work.localFields);
    const merged = mergeWork(records, local.success ? local.data : {}, work.lockedFields);
    const columns = workColumns(merged.fields);
    const changed =
      Object.entries(columns).some(([key, value]) => {
        const before = (work as Record<string, unknown>)[key];
        return typeof value === 'bigint' || typeof before === 'bigint'
          ? String(value) !== String(before)
          : !same(value ?? null, before ?? null);
      }) || !same(merged.sources, work.fieldSources);
    const latest = usable.reduce<Date | null>(
      (max, item) => (!max || item.row.fetchedAt > max ? item.row.fetchedAt : max),
      work.metadataUpdatedAt,
    );
    if (changed || latest?.getTime() !== work.metadataUpdatedAt?.getTime())
      await tx.bookWork.update({
        where: { id: workId },
        data: {
          ...columns,
          fieldSources: merged.sources,
          metadataUpdatedAt: latest,
          ...(changed ? { revision: { increment: 1 } } : {}),
        },
      });
    // Author pages follow the shown author names.
    await linkAuthors(tx, workId, merged.fields.authors);
    const editions = await tx.bookEdition.findMany({ where: { workId } });
    for (const edition of editions) {
      const own = usable
        .filter((item) => item.row.editionId === edition.id)
        .map((item) => item.record);
      if (!own.some((record) => record.provider === 'openlibrary') && edition.openLibraryId) {
        const legacy = bookEditionFields.partial().safeParse(edition.providerData);
        if (legacy.success && Object.keys(legacy.data).length)
          own.push({
            provider: 'openlibrary',
            externalId: edition.openLibraryId,
            workExternalId: null,
            url: null,
            work: {},
            edition: { ...legacy.data, isbns: [] },
          });
      }
      const editionLocal = bookEditionFields.partial().safeParse(edition.localFields);
      const result = mergeEdition(
        own,
        editionLocal.success ? editionLocal.data : {},
        edition.title || merged.fields.title,
        edition.lockedFields,
      );
      const next = editionColumns(result.fields);
      const differs =
        Object.entries(next).some(([key, value]) => {
          const before = (edition as Record<string, unknown>)[key];
          return typeof value === 'bigint' || typeof before === 'bigint'
            ? String(value) !== String(before)
            : !same(value ?? null, before ?? null);
        }) || !same(result.sources, edition.fieldSources);
      if (differs)
        await tx.bookEdition.update({
          where: { id: edition.id },
          data: { ...next, fieldSources: result.sources, revision: { increment: 1 } },
        });
    }
  }
  /** Licence-bound snapshots (Google Books) are emptied after expiry; the link stays for a sync. */
  async expire() {
    const rows = await this.db.bookSource.findMany({
      where: { expiresAt: { lt: new Date() } },
      select: { id: true, workId: true, provider: true, externalId: true, workExternalId: true },
      take: 200,
    });
    if (!rows.length) return;
    for (const workId of new Set(rows.map((row) => row.workId)))
      await this.db.$transaction(async (tx) => {
        for (const row of rows.filter((item) => item.workId === workId))
          await tx.bookSource.update({
            where: { id: row.id },
            data: {
              payload: {
                provider: row.provider,
                externalId: row.externalId,
                workExternalId: row.workExternalId,
                url: null,
                work: {},
                edition: null,
              },
              expiresAt: null,
            },
          });
        await this.rematerialize(tx, workId);
      });
  }
}
