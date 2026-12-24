import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  QUICK_SEARCH_LIMITS,
  bookLanguage,
  channelIcon,
  communityAccentOf,
  quickSearchQuery,
  quickSearchUsesTmdb,
  type QuickBook,
  type QuickCommunity,
  type QuickMember,
  type QuickSearch,
  type QuickSearchScope,
} from '@taleshelf/contracts';
import { DB, type PrismaClient } from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { BooksModule } from '../books/books.module.js';
import { BookCatalogService } from '../books/catalog.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { requestLanguage, requestLocale } from '../i18n.js';
import { PublicListsModule } from '../public-lists/public-lists.module.js';
import { PublicListsService } from '../public-lists/public-lists.service.js';
import { refSelect, toRef, visibleTo } from '../users/access.js';
import { verifiedUserIds } from '../verification/badges.js';
import { matchRank, ranked } from './rank.js';

@Injectable()
export class QuickSearchService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(BookCatalogService) private readonly books: BookCatalogService,
    @Inject(PublicListsService) private readonly lists: PublicListsService,
  ) {}

  /** Visible, unblocked members whose handle or name matches; never private profiles. */
  private async members(q: string, viewerId: string | null, take: number) {
    const handle = q.toLowerCase().replace(/^@/, '');
    const name = q.replace(/^@/, '');
    const base = { visibility: { not: 'PRIVATE' as const } };
    const select = refSelect;
    // Prefix matches separately, so an exact handle is never pushed out by many partial ones.
    const [prefix, partial] = await Promise.all([
      this.db.user.findMany({
        where: {
          ...base,
          OR: [
            { username: { startsWith: handle } },
            { displayName: { startsWith: name, mode: 'insensitive' } },
          ],
        },
        orderBy: { username: 'asc' },
        take: 30,
        select,
      }),
      this.db.user.findMany({
        where: {
          ...base,
          OR: [
            { username: { contains: handle } },
            { displayName: { contains: name, mode: 'insensitive' } },
          ],
        },
        orderBy: { username: 'asc' },
        take: 30,
        select,
      }),
    ]);
    const unique = [...new Map([...prefix, ...partial].map((user) => [user.id, user])).values()];
    // Same rule as the member search: friends-only profiles are findable, blocks hide both ways.
    const visible = (
      await visibleTo(
        this.db,
        viewerId,
        unique.map((user) => ({ ...user, visibility: 'PUBLIC' as const })),
      )
    ).filter((user) => user.id !== viewerId);
    const top = ranked(visible, (user) => matchRank(handle, user.username, user.displayName)).slice(
      0,
      take,
    );
    const verified = await verifiedUserIds(
      this.db,
      top.map((user) => user.id),
    );
    return top.map((user): QuickMember => ({ ...toRef(user), verified: verified.has(user.id) }));
  }

  /** Communities by name, handle or tag; the directory lists every community, so do we. */
  private async communities(q: string, take: number): Promise<QuickCommunity[]> {
    const term = q.toLowerCase().replace(/^c\//, '');
    const select = {
      slug: true,
      name: true,
      memberCount: true,
      official: true,
      icon: true,
      accent: true,
      tags: true,
      image: { select: { version: true } },
    } as const;
    const order = [{ official: 'desc' as const }, { memberCount: 'desc' as const }];
    const [prefix, partial] = await Promise.all([
      this.db.community.findMany({
        where: {
          OR: [
            { slug: { startsWith: term } },
            { name: { startsWith: term, mode: 'insensitive' } },
            { tags: { has: term.replace(/^#/, '') } },
          ],
        },
        orderBy: order,
        take: 20,
        select,
      }),
      this.db.community.findMany({
        where: {
          OR: [{ slug: { contains: term } }, { name: { contains: term, mode: 'insensitive' } }],
        },
        orderBy: order,
        take: 20,
        select,
      }),
    ]);
    const unique = [...new Map([...prefix, ...partial].map((row) => [row.slug, row])).values()];
    return ranked(unique, (row) =>
      row.tags.includes(term.replace(/^#/, ''))
        ? Math.min(2, matchRank(term, row.slug, row.name))
        : matchRank(term, row.slug, row.name),
    )
      .slice(0, take)
      .map((row) => ({
        slug: row.slug,
        name: row.name,
        memberCount: row.memberCount,
        official: row.official,
        icon: channelIcon.catch('clapperboard').parse(row.icon),
        accent: communityAccentOf(row.accent),
        image: row.image
          ? '/api/community/channels/' + row.slug + '/image?v=' + row.image.version
          : null,
      }));
  }

  /** Only the Taleshelf book catalog: external book sources have daily quotas. */
  private async bookResults(q: string, locale: string, take: number): Promise<QuickBook[]> {
    const result = await this.books.search({
      q,
      source: 'local',
      language: bookLanguage.catch('de').parse(locale),
      page: 1,
    });
    return ranked(
      result.items.filter((item) => item.bookId),
      (item) =>
        Math.min(
          matchRank(q, item.preferredEdition?.title, item.title),
          matchRank(q, ...item.authors) + 1,
        ),
    )
      .slice(0, take)
      .map((item) => ({
        id: item.bookId!,
        title: item.preferredEdition?.title ?? item.title,
        author: item.authors[0] ?? null,
        year: item.firstPublishedYear ?? null,
        coverUrl: item.preferredEdition?.coverUrl ?? item.coverUrl ?? null,
      }));
  }

  async search(
    query: unknown,
    viewerId: string | null,
    language: string,
    locale: string,
  ): Promise<QuickSearch> {
    const parsed = quickSearchQuery.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Bitte mindestens zwei Zeichen eingeben.');
    const { q, scope } = parsed.data;
    const want = (group: Exclude<QuickSearchScope, 'all'>) => scope === 'all' || scope === group;
    const limit = (group: keyof (typeof QUICK_SEARCH_LIMITS)['all']) =>
      scope === 'all' ? QUICK_SEARCH_LIMITS.all[group] : QUICK_SEARCH_LIMITS.scoped;
    // Each group fails on its own: a TMDB outage still leaves the others.
    const [tmdb, books, lists, members, communities] = await Promise.allSettled([
      quickSearchUsesTmdb(scope) ? this.catalog.quickSearch(q, language) : Promise.resolve(null),
      want('books') ? this.bookResults(q, locale, limit('books')) : Promise.resolve([]),
      want('lists') ? this.lists.quick(q, viewerId, language, limit('lists')) : Promise.resolve([]),
      want('members') ? this.members(q, viewerId, limit('members')) : Promise.resolve([]),
      want('communities') ? this.communities(q, limit('communities')) : Promise.resolve([]),
    ]);
    const titles = tmdb.status === 'fulfilled' ? tmdb.value : null;
    const people =
      titles && want('people')
        ? titles.people
            // The preview leaves out obscure namesakes; the people scope lists everyone.
            .filter((person) => scope === 'people' || person.notable)
            .slice(0, limit('people'))
            .map(({ notable: _notable, ...person }) => person)
        : [];
    return {
      q,
      scope,
      tmdb:
        tmdb.status === 'rejected'
          ? 'unavailable'
          : titles === null
            ? 'skipped'
            : titles.configured
              ? 'ok'
              : 'unconfigured',
      titles: titles && want('titles') ? titles.titles.slice(0, limit('titles')) : [],
      people,
      lead: titles?.lead === 'people' && people.length ? 'people' : 'titles',
      books: books.status === 'fulfilled' ? books.value : [],
      lists: lists.status === 'fulfilled' ? lists.value : [],
      members: members.status === 'fulfilled' ? members.value : [],
      communities: communities.status === 'fulfilled' ? communities.value : [],
    };
  }
}

@ApiTags('Search')
@Controller('search')
class QuickSearchController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(QuickSearchService) private readonly quick: QuickSearchService,
  ) {}
  @Get('quick')
  @ApiOperation({
    summary:
      'Quick search: films, series and people (one cached TMDB search), books, lists, members',
  })
  @ApiQuery({ name: 'q', required: true })
  @ApiQuery({ name: 'scope', required: false })
  async search(@Req() req: Request, @Query() query: unknown): Promise<QuickSearch> {
    const session = await this.auth.session(req);
    return this.quick.search(
      query,
      session?.userId ?? null,
      requestLanguage(req),
      requestLocale(req),
    );
  }
}

@Module({
  imports: [AuthModule, CatalogModule, BooksModule, PublicListsModule],
  controllers: [QuickSearchController],
  providers: [QuickSearchService],
})
export class QuickSearchModule {}
