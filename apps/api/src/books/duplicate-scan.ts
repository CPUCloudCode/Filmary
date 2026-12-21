import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { BookDuplicateCandidate } from '@taleshelf/contracts';
import { CACHE, DB, LOG, type Logger, type PrismaClient } from '../platform.js';
import { BookDuplicateMerge } from './merge-duplicates.js';

/** Hours between two scans; the first one runs a few minutes after start. */
const SCAN_HOURS = 6;
const FIRST_SCAN_MS = 10 * 60_000;
/** Pairs looked at per scan and per moderator listing. */
const SCAN_PAIRS = 100;
const LIST_PAIRS = 20;
const LOCK = 'books:duplicate-scan';
const AUTO_REASON = 'Automatisch zusammengeführt: gleicher Titel, gleiche Autorinnen und Autoren.';

type Row = {
  a: string;
  b: string;
  exact: boolean;
};
type Work = {
  id: string;
  title: string;
  authors: string[];
  firstPublishedYear: number | null;
  openLibraryId: string | null;
  createdAt: Date;
  _count: { entries: number; reviews: number; listItems: number };
};

/**
 * Automatic duplicate merging for books. Two works count as the same book only when title and
 * subtitle, the set of authors and (where both are known) year and series position agree, and at
 * most one of them is an Open Library work. Such a pair is merged with the same checks as a manual
 * merge; any conflict (both on one shelf, edit history at the duplicate, …) leaves it for an admin.
 * Pairs that only agree up to a colon in the title are never merged automatically, only listed.
 */
@Injectable()
export class BookDuplicateScan implements OnModuleInit, OnModuleDestroy {
  private timers: ReturnType<typeof setTimeout>[] = [];
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(LOG) private readonly log: Logger,
    @Inject(BookDuplicateMerge) private readonly merge: BookDuplicateMerge,
  ) {}
  onModuleInit() {
    const scan = () =>
      void this.scan().catch((error: unknown) =>
        this.log.warn({ errorType: (error as Error).name }, 'Book duplicate scan deferred'),
      );
    const first = setTimeout(scan, FIRST_SCAN_MS);
    const every = setInterval(scan, SCAN_HOURS * 3_600_000);
    first.unref();
    every.unref();
    this.timers = [first, every];
  }
  onModuleDestroy() {
    for (const timer of this.timers) clearTimeout(timer);
  }

  /** Candidate pairs: exact ones first; loose ones (title up to a colon) only when asked. */
  private pairs(loose: boolean, limit: number) {
    return this.db.$queryRaw<Row[]>`
      WITH norm AS (
        SELECT id, "openLibraryId", "firstPublishedYear", "seriesPosition",
          regexp_replace(lower(title || coalesce(' ' || subtitle, '')), '[^[:alnum:]]+', '', 'g') AS exact,
          regexp_replace(lower(split_part(split_part(title, ':', 1), '(', 1)), '[^[:alnum:]]+', '', 'g') AS loose,
          (SELECT string_agg(n, '|' ORDER BY n) FROM (
            SELECT DISTINCT regexp_replace(lower(a), '[^[:alnum:]]+', '', 'g') AS n FROM unnest(authors) a
          ) names WHERE n <> '') AS people
        FROM "BookWork"
      )
      SELECT a.id AS a, b.id AS b, a.exact = b.exact AS exact
      FROM norm a JOIN norm b
        ON a.people = b.people AND a.id < b.id
        AND (a.exact = b.exact OR (${loose} AND a.loose = b.loose AND length(a.loose) >= 3))
      WHERE length(a.exact) >= 2
        AND (a."openLibraryId" IS NULL OR b."openLibraryId" IS NULL)
        AND (a."firstPublishedYear" IS NULL OR b."firstPublishedYear" IS NULL
          OR abs(a."firstPublishedYear" - b."firstPublishedYear") <= 1)
        AND (a."seriesPosition" IS NULL OR b."seriesPosition" IS NULL
          OR a."seriesPosition" = b."seriesPosition")
      ORDER BY (a.exact = b.exact) DESC, a.id, b.id
      LIMIT ${limit}`;
  }

  /** The work that stays: the Open Library one, else the more used, else the older one. */
  private async order(row: Row) {
    const works = await this.db.bookWork.findMany({
      where: { id: { in: [row.a, row.b] } },
      select: {
        id: true,
        title: true,
        authors: true,
        firstPublishedYear: true,
        openLibraryId: true,
        createdAt: true,
        _count: { select: { entries: true, reviews: true, listItems: true } },
      },
    });
    if (works.length !== 2) return null;
    const use = (work: Work) => work._count.entries + work._count.reviews + work._count.listItems;
    const [target, source] = [...works].sort(
      (x, y) =>
        Number(!!y.openLibraryId) - Number(!!x.openLibraryId) ||
        use(y) - use(x) ||
        x.createdAt.getTime() - y.createdAt.getTime(),
    ) as [Work, Work];
    return { source, target };
  }

  /** Merges the clear cases; returns how many pairs were merged. */
  async scan() {
    if ((await this.redis.set(LOCK, '1', 'EX', 1800, 'NX')) !== 'OK') return 0;
    let merged = 0;
    try {
      const gone = new Set<string>();
      for (const row of await this.pairs(false, SCAN_PAIRS)) {
        if (gone.has(row.a) || gone.has(row.b)) continue;
        const pair = await this.order(row);
        if (!pair) continue;
        const preview = await this.merge.preview({
          sourceId: pair.source.id,
          targetId: pair.target.id,
        });
        if (preview.conflicts.length) continue;
        try {
          await this.merge.apply(null, {
            sourceId: pair.source.id,
            targetId: pair.target.id,
            sourceRevision: preview.source.revision,
            targetRevision: preview.target.revision,
            reason: AUTO_REASON,
          });
          gone.add(pair.source.id);
          merged++;
        } catch (error) {
          // Changed in between or a new conflict: the next scan looks again.
          this.log.warn({ errorType: (error as Error).name }, 'Book duplicate not merged');
        }
      }
      if (merged) this.log.info({ merged }, 'Book duplicates merged');
    } finally {
      await this.redis.del(LOCK);
    }
    return merged;
  }

  /** For admins: pairs that look alike, with the reasons they are not merged automatically. */
  async candidates(): Promise<BookDuplicateCandidate[]> {
    const out: BookDuplicateCandidate[] = [];
    for (const row of await this.pairs(true, LIST_PAIRS)) {
      const pair = await this.order(row);
      if (!pair) continue;
      const preview = await this.merge.preview({
        sourceId: pair.source.id,
        targetId: pair.target.id,
      });
      const card = (work: Work) => ({
        id: work.id,
        title: work.title,
        authors: work.authors,
        year: work.firstPublishedYear,
      });
      out.push({
        source: card(pair.source),
        target: card(pair.target),
        exact: row.exact,
        conflicts: row.exact
          ? preview.conflicts
          : [...preview.conflicts, 'Die Titel stimmen nur bis zum Doppelpunkt überein.'],
      });
    }
    return out;
  }
}
