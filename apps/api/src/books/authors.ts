import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  authorKey,
  bookAuthorFields,
  bookSearchInput,
  type BookAuthorCatalog,
  type BookAuthorDetail,
  type BookAuthorFields,
  type BookSearchResult,
} from '@taleshelf/contracts';
import { DB, LOG, type Logger, type PrismaClient } from '../platform.js';
import { BookCatalogService, seriesSummary } from './catalog.js';
import { workCard } from './serialization.js';
import { rematerializeAuthor, type AuthorRow } from './author-links.js';
import { BookSources } from './sources.js';

const REFRESH = 30 * 86_400_000;
const authorId = z.uuid();
@Injectable()
export class BookAuthorsService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(BookSources) private readonly sources: BookSources,
    @Inject(BookCatalogService) private readonly catalog: BookCatalogService,
    @Inject(LOG) private readonly log: Logger,
  ) {}
  private async row(id: string) {
    if (!authorId.safeParse(id).success) throw new NotFoundException('Autor:in nicht gefunden.');
    const row = await this.db.bookAuthor.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Autor:in nicht gefunden.');
    return row;
  }
  /** Hardcover data at most every 30 days per author; nothing is guessed when it is unknown. */
  private async refresh(row: AuthorRow): Promise<AuthorRow> {
    if (!this.sources.enabled('hardcover')) return row;
    if (row.fetchedAt && Date.now() - row.fetchedAt.getTime() < REFRESH) return row;
    const answer = await this.sources.hardcoverAuthor(row.name);
    if (answer.state === 'unavailable') return row;
    const found = answer.value;
    // A Hardcover author already linked to another page is not taken twice.
    const taken =
      found &&
      (await this.db.bookAuthor.count({
        where: { hardcoverId: found.hardcoverId, id: { not: row.id } },
      }));
    try {
      await this.db.$transaction(async (tx) => {
        await tx.bookAuthor.update({
          where: { id: row.id },
          data: {
            fetchedAt: new Date(),
            ...(found && !taken
              ? {
                  hardcoverId: found.hardcoverId,
                  slug: found.slug,
                  sourceData: {
                    bio: found.bio,
                    photoUrl: found.photoUrl,
                    bornYear: found.bornYear,
                    diedYear: found.diedYear,
                    location: found.location,
                  },
                }
              : {}),
          },
        });
        await rematerializeAuthor(tx, row.id);
      });
    } catch (error) {
      this.log.warn({ error: String(error), author: row.id }, 'Author refresh failed');
    }
    return (await this.db.bookAuthor.findUnique({ where: { id: row.id } })) ?? row;
  }
  async detail(id: string): Promise<BookAuthorDetail> {
    const row = await this.refresh(await this.row(id));
    const [links, last] = await Promise.all([
      this.db.bookWorkAuthor.findMany({
        where: { authorId: row.id },
        include: { work: true },
        take: 200,
      }),
      this.db.bookContribution.findFirst({
        where: { bookAuthorId: row.id, status: 'APPROVED' },
        orderBy: { resolvedAt: 'desc' },
        select: { resolvedAt: true },
      }),
    ]);
    const parsed = bookAuthorFields.safeParse({
      bio: row.bio,
      photoUrl: row.photoUrl,
      bornYear: row.bornYear,
      diedYear: row.diedYear,
      location: row.location,
      website: row.website,
      translations: row.translations,
    });
    const fields: BookAuthorFields = parsed.success
      ? parsed.data
      : {
          bio: row.bio,
          photoUrl: null,
          bornYear: row.bornYear,
          diedYear: row.diedYear,
          location: row.location,
          website: null,
          translations: {},
        };
    return {
      id: row.id,
      name: row.name,
      ...fields,
      revision: row.revision,
      fieldSources: row.fieldSources as BookAuthorDetail['fieldSources'],
      lockedFields: row.lockedFields,
      hardcoverUrl: row.slug ? 'https://hardcover.app/authors/' + row.slug : null,
      works: links
        .map((link) => workCard(link.work))
        .sort(
          (a, b) =>
            (a.firstPublishedYear ?? 9999) - (b.firstPublishedYear ?? 9999) ||
            a.title.localeCompare(b.title),
        ),
      lastChangedAt: last?.resolvedAt?.toISOString() ?? null,
      fetchedAt: row.fetchedAt?.toISOString() ?? null,
    };
  }
  /**
   * The author's books and series at Hardcover (primary authorship). Books TaleShelf stores link to
   * their page; the others open and import on click (by ISBN where known).
   */
  async hardcoverCatalog(id: string, language: string): Promise<BookAuthorCatalog> {
    const row = await this.refresh(await this.row(id));
    if (!row.hardcoverId) return { available: false, books: [], series: [] };
    const [books, series] = await Promise.all([
      this.sources.hardcoverAuthorBooks(row.hardcoverId),
      this.sources.hardcoverAuthorSeries(row.hardcoverId),
    ]);
    const items = books.value ? await this.catalog.recordItems(books.value.records, language) : [];
    const summaries = await Promise.all(
      (series.value ?? []).map(async (entry) =>
        seriesSummary(
          entry,
          await this.catalog.recordItems(
            entry.books.slice(0, 8).map((book) => book.record),
            language,
          ),
        ),
      ),
    );
    return { available: !!(books.value || series.value), books: items, series: summaries };
  }
  /**
   * Books of this author at the sources: an external search by name, limited to hits whose
   * author matches exactly. Opening or adding one imports it (by ISBN where known) and links it.
   */
  async candidates(id: string, page: number): Promise<BookSearchResult> {
    const row = await this.row(id);
    if (row.name.trim().length < 2) throw new BadRequestException('Name zu kurz für die Suche.');
    const result = await this.catalog.search(
      bookSearchInput.parse({ q: row.name.slice(0, 120), source: 'external', page }),
    );
    const linked = new Set(
      (
        await this.db.bookWorkAuthor.findMany({
          where: { authorId: row.id },
          select: { workId: true },
        })
      ).map((item) => item.workId),
    );
    return {
      ...result,
      items: result.items.filter(
        (item) =>
          item.authors.some((name) => authorKey(name) === row.nameKey) &&
          !(item.bookId && linked.has(item.bookId)),
      ),
    };
  }
}

@ApiTags('Books')
@Controller('books/authors')
export class BookAuthorsController {
  constructor(@Inject(BookAuthorsService) private readonly authors: BookAuthorsService) {}
  @Get(':id')
  @ApiOperation({ summary: 'Author page: data (Hardcover or community) and linked works' })
  detail(@Param('id') id: string) {
    return this.authors.detail(id);
  }
  @Get(':id/hardcover')
  @ApiOperation({ summary: 'Books and series of this author at Hardcover (cached)' })
  hardcover(@Param('id') id: string, @Query('language') language?: string) {
    return this.authors.hardcoverCatalog(
      id,
      ['de', 'en', 'fr', 'es', 'it'].includes(language ?? '') ? language! : 'de',
    );
  }
  @Get(':id/candidates')
  @ApiOperation({ summary: 'Books of this author at the sources that are not linked yet' })
  candidates(@Param('id') id: string, @Query('page') page?: string) {
    const value = Number(page ?? 1);
    return this.authors.candidates(
      id,
      Number.isInteger(value) && value > 0 && value <= 20 ? value : 1,
    );
  }
}
