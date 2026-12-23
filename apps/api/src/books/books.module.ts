import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Module,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  bookContributionInput,
  bookContributionQuery,
  bookDecisionInput,
  bookProposalVoteInput,
  bookPublishInput,
  bookRestoreInput,
  bookDraftInput,
  bookEntryInput,
  bookBulkInput,
  bookShelfBulkInput,
  bookFavoriteInput,
  bookImportInput,
  bookFavoriteOrder,
  bookLibraryQuery,
  bookPageInput,
  bookReportInput,
  bookReviewInput,
  bookReviewModerationInput,
  bookRevisionInput,
  bookSearchInput,
  bookTrendingInput,
  bookGoalInput,
  bookListInput,
  bookListItemInput,
  bookMergePair,
  bookMergeInput,
  hardcoverSettingsInput,
} from '@taleshelf/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { BookCatalogService } from './catalog.js';
import { BookProviderCache } from './provider-cache.js';
import { BookContributionsService } from './contributions.js';
import { BookLibraryService } from './library.js';
import { BookReviewsService } from './reviews.js';
import { BookIngestService } from './ingest.js';
import { BookSources } from './sources.js';
import { BookSocialService } from './social.js';
import { BookListsService } from './lists.js';
import { BookGoalsService } from './goals.js';
import { HardcoverService } from './hardcover.js';
import { BookCoversController } from './covers.js';
import { BookAuthorsController, BookAuthorsService } from './authors.js';
import { MediaSourcesController, MediaSourcesService } from './media-sources.js';
import { BookDuplicateMerge } from './merge-duplicates.js';
import { BookDuplicateScan } from './duplicate-scan.js';

const isModerator = (roles: string[]) =>
  roles.some((role) => role === 'admin' || role === 'moderator');
const rolesOf = (roles: string[]) => ({
  admin: roles.includes('admin'),
  moderator: roles.includes('moderator'),
});
const uiLanguage = (value?: string) =>
  ['de', 'en', 'fr', 'es', 'it'].includes(value ?? '') ? value! : 'de';
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException(result.error.issues[0]?.message ?? 'Ungültige Angaben.');
  return result.data;
}
@ApiTags('Books')
@ApiCookieAuth()
@Controller('books')
export class BooksController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(BookCatalogService) private readonly catalog: BookCatalogService,
    @Inject(BookLibraryService) private readonly library: BookLibraryService,
    @Inject(BookContributionsService) private readonly contributions: BookContributionsService,
    @Inject(BookReviewsService) private readonly reviews: BookReviewsService,
    @Inject(BookSocialService) private readonly social: BookSocialService,
    @Inject(BookListsService) private readonly lists: BookListsService,
    @Inject(BookGoalsService) private readonly goals: BookGoalsService,
    @Inject(HardcoverService) private readonly hardcover: HardcoverService,
  ) {}
  /* Hardcover account connection */
  @Get('hardcover') async hardcoverInfo(@Req() req: Request) {
    return this.hardcover.info((await this.auth.require(req)).userId);
  }
  @Get('hardcover/connect')
  @ApiOperation({ summary: 'Starts the Hardcover OAuth flow (PKCE) and redirects to Hardcover' })
  async hardcoverConnect(@Req() req: Request, @Res() res: Response) {
    const session = await this.auth.session(req);
    if (!session)
      return res.redirect(
        '/api/auth/login?' + new URLSearchParams({ returnTo: '/settings?section=connections' }),
      );
    return res.redirect(await this.hardcover.start(session.userId));
  }
  @Get('hardcover/callback')
  @ApiOperation({ summary: 'OAuth redirect target registered at Hardcover' })
  async hardcoverCallback(@Req() req: Request, @Res() res: Response) {
    const session = await this.auth.session(req);
    return res.redirect(
      await this.hardcover.callback(session?.userId ?? null, req.query as Record<string, unknown>),
    );
  }
  @Put('hardcover') async hardcoverSettings(@Req() req: Request, @Body() body: unknown) {
    return this.hardcover.settings(
      (await this.auth.require(req)).userId,
      parse(hardcoverSettingsInput, body),
    );
  }
  @Post('hardcover/sync') @HttpCode(202) async hardcoverSync(@Req() req: Request) {
    return this.hardcover.requestSync((await this.auth.require(req)).userId);
  }
  @Delete('hardcover') @HttpCode(204) async hardcoverDisconnect(@Req() req: Request) {
    await this.hardcover.disconnect((await this.auth.require(req)).userId);
  }
  /* Book lists */
  @Get('lists') async ownLists(@Req() req: Request) {
    const userId = (await this.auth.require(req)).userId;
    return this.lists.lists(userId, userId);
  }
  @Post('lists') async createList(@Req() req: Request, @Body() body: unknown) {
    return this.lists.create((await this.auth.require(req)).userId, parse(bookListInput, body));
  }
  @Get('lists/:id') async list(@Req() req: Request, @Param('id') id: string) {
    return this.lists.detail(id, (await this.auth.session(req))?.userId ?? null);
  }
  @Put('lists/:id') async updateList(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.lists.update((await this.auth.require(req)).userId, id, parse(bookListInput, body));
  }
  @Delete('lists/:id') @HttpCode(204) async deleteList(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    await this.lists.remove((await this.auth.require(req)).userId, id);
  }
  @Put('lists/:id/books/:bookId') async addToList(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('bookId') bookId: string,
    @Body() body: unknown,
  ) {
    return this.lists.put(
      (await this.auth.require(req)).userId,
      id,
      bookId,
      parse(bookListItemInput, body ?? {}),
    );
  }
  @Delete('lists/:id/books/:bookId') @HttpCode(204) async removeFromList(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('bookId') bookId: string,
  ) {
    await this.lists.pull((await this.auth.require(req)).userId, id, bookId);
  }
  @Get('users/:handle/lists') async publicLists(
    @Req() req: Request,
    @Param('handle') handle: string,
  ) {
    return this.lists.publicLists(handle, (await this.auth.session(req))?.userId ?? null);
  }
  /* Reading goals */
  @Get('goals') async ownGoals(@Req() req: Request) {
    const userId = (await this.auth.require(req)).userId;
    return this.goals.list(userId, userId);
  }
  @Post('goals') async createGoal(@Req() req: Request, @Body() body: unknown) {
    return this.goals.create((await this.auth.require(req)).userId, parse(bookGoalInput, body));
  }
  @Put('goals/:id') async updateGoal(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.goals.update((await this.auth.require(req)).userId, id, parse(bookGoalInput, body));
  }
  @Delete('goals/:id') @HttpCode(204) async deleteGoal(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    await this.goals.remove((await this.auth.require(req)).userId, id);
  }
  @Get('users/:handle/goals') async publicGoals(
    @Req() req: Request,
    @Param('handle') handle: string,
  ) {
    return this.goals.publicList(handle, (await this.auth.session(req))?.userId ?? null);
  }
  /* Shelf counts */
  @Get('library/facets') async ownFacets(@Req() req: Request) {
    return this.library.facets((await this.auth.require(req)).userId);
  }
  @Get('users/:handle/library/facets') async publicFacets(
    @Req() req: Request,
    @Param('handle') handle: string,
  ) {
    return this.library.publicFacets(handle, (await this.auth.session(req))?.userId ?? null);
  }
  @Get('providers')
  @ApiOperation({ summary: 'Book sources with their state, licence and missing configuration' })
  providers() {
    return this.catalog.providers();
  }
  @Get('bestsellers')
  @ApiOperation({ summary: 'Cached New York Times bestseller lists (needs NYT_BOOKS_API_KEY)' })
  bestsellers() {
    return this.catalog.bestsellers();
  }
  @Get('resolve/:provider/:externalId')
  @ApiOperation({
    summary:
      'Open an external book (provider ref or provider "isbn"); imports it on first visit, like films',
  })
  async resolve(
    @Req() req: Request,
    @Param('provider') provider: string,
    @Param('externalId') externalId: string,
    @Query('isbn') isbn?: string,
  ) {
    const seed = parse(
      bookImportInput,
      provider === 'isbn'
        ? { isbn: externalId }
        : { refs: [{ provider, externalId }], ...(isbn ? { isbn } : {}) },
    );
    const session = await this.auth.session(req);
    return this.catalog.resolve(seed, session?.userId ?? 'ip:' + req.ip);
  }
  @Get('series/:id')
  @ApiOperation({
    summary: 'A Hardcover series in reading order (cached), linked to Taleshelf books',
  })
  series(@Param('id') id: string, @Query('language') language?: string) {
    return this.catalog.series(id, uiLanguage(language));
  }
  @Get('trending')
  @ApiOperation({ summary: 'Books Hardcover readers finished most in a period (cached)' })
  trending(@Query() query: unknown, @Query('language') language?: string) {
    const { period } = parse(bookTrendingInput, { period: (query as { period?: string }).period });
    return this.catalog.trending(
      period,
      ['de', 'en', 'fr', 'es', 'it'].includes(language ?? '') ? language! : 'de',
    );
  }
  @Get('search')
  @ApiOperation({
    summary:
      'Search local books, or explicitly search all external sources (merged, cached, rate-limited)',
  })
  async search(@Query() query: unknown, @Req() req: Request) {
    const input = parse(bookSearchInput, query);
    return this.catalog.search(input, await this.germanReader(req, input.language));
  }
  /**
   * Whether the DNB joins the search: the account's chosen country is Germany; without a chosen
   * country (or signed out) a German interface stands in for it.
   */
  private async germanReader(req: Request, language: string) {
    const session = await this.auth.session(req).catch(() => null);
    const user = session
      ? await this.catalog.db.user.findUnique({
          where: { id: session.userId },
          select: { streamingRegion: true },
        })
      : null;
    return user?.streamingRegion ? user.streamingRegion === 'DE' : language === 'de';
  }
  @Post('import')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Import an external hit (source refs), an ISBN or an Open Library work/edition; idempotent',
  })
  async import(@Req() req: Request, @Body() body: unknown) {
    await this.auth.require(req);
    return this.catalog.import(parse(bookImportInput, body));
  }
  @Get('library') async ownLibrary(@Req() req: Request, @Query() query: unknown) {
    return this.library.list((await this.auth.require(req)).userId, parse(bookLibraryQuery, query));
  }
  @Put(':id/favorite')
  @ApiOperation({
    summary: 'Favourite on or off, independent of the shelf (a pure favourite has no status)',
  })
  async favorite(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    return this.library.setFavorite(
      (await this.auth.require(req)).userId,
      id,
      parse(bookFavoriteInput, body).favorite,
    );
  }
  @Get('library/index')
  @ApiOperation({ summary: 'Own entries in brief: status, favourite, revision per book' })
  async libraryIndex(@Req() req: Request) {
    return this.library.index((await this.auth.require(req)).userId);
  }
  @Post('library/bulk')
  @HttpCode(200)
  @ApiOperation({
    summary: 'One status for up to 100 known books (series, quick actions); default edition',
  })
  async bulk(@Req() req: Request, @Body() body: unknown) {
    return this.library.bulk((await this.auth.require(req)).userId, parse(bookBulkInput, body));
  }
  @Post('library/bulk-edit')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'One action (status, visibility, list, remove) for up to 200 own entries; others are skipped',
  })
  async bulkEdit(@Req() req: Request, @Body() body: unknown) {
    return this.library.bulkEdit(
      (await this.auth.require(req)).userId,
      parse(bookShelfBulkInput, body),
    );
  }
  @Put('library/favorites/order')
  @HttpCode(204)
  @ApiOperation({ summary: 'Own order of favourite books; earlier work ids come first' })
  async orderFavorites(@Req() req: Request, @Body() body: unknown) {
    await this.library.orderFavorites(
      (await this.auth.require(req)).userId,
      parse(bookFavoriteOrder, body).workIds,
    );
  }
  @Get('export') async export(@Req() req: Request) {
    return this.library.export((await this.auth.require(req)).userId);
  }
  @Get('users/:handle/library') async publicLibrary(
    @Req() req: Request,
    @Param('handle') handle: string,
    @Query() query: unknown,
  ) {
    return this.library.publicLibrary(
      handle,
      (await this.auth.session(req))?.userId ?? null,
      parse(bookLibraryQuery, query),
    );
  }
  @Post('contributions') async submit(@Req() req: Request, @Body() body: unknown) {
    return this.contributions.submit(
      (await this.auth.require(req)).userId,
      parse(bookContributionInput, body),
    );
  }
  @Post('contributions/drafts') async createDraft(@Req() req: Request, @Body() body: unknown) {
    return this.contributions.saveDraft(
      (await this.auth.require(req)).userId,
      null,
      parse(bookDraftInput, body),
    );
  }
  @Get('contributions/mine') async ownContributions(@Req() req: Request, @Query() query: unknown) {
    const input = parse(bookContributionQuery, query);
    return this.contributions.list(input.page, (await this.auth.require(req)).userId, input.status);
  }
  @Get('contributions/:id') async contribution(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    return this.contributions.get(session.userId, id, isModerator(session.roles));
  }
  @Get('contributions/:id/review')
  @ApiOperation({ summary: 'Own change set with reviews and approvals (author view)' })
  async ownProposal(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    return this.contributions.detail(session.userId, rolesOf(session.roles), id);
  }
  @Put('contributions/:id') async saveDraft(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.contributions.saveDraft(
      (await this.auth.require(req)).userId,
      id,
      parse(bookDraftInput, body),
    );
  }
  @Post('contributions/:id/submit') @HttpCode(200) async submitDraft(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.contributions.submitDraft(
      (await this.auth.require(req)).userId,
      id,
      parse(bookRevisionInput, body).revision,
    );
  }
  @Delete('contributions/:id') @HttpCode(204) async withdraw(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    await this.contributions.withdraw((await this.auth.require(req)).userId, id);
  }
  @Get('reviews/:id') async review(@Req() req: Request, @Param('id') id: string) {
    return this.reviews.detail(id, (await this.auth.session(req))?.userId ?? null);
  }
  @Post('reviews/:id/reports') @HttpCode(204) async report(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.reviews.report(
      (await this.auth.require(req)).userId,
      id,
      parse(bookReportInput, body).reason,
    );
  }
  @Post(':id/sync')
  @HttpCode(200)
  @ApiOperation({ summary: 'Re-ask linked sources and look up ISBNs at the other sources' })
  async sync(@Req() req: Request, @Param('id') id: string) {
    const session = await this.auth.require(req);
    return this.catalog.sync(id, session.userId, isModerator(session.roles));
  }
  @Get('authors/:id/history')
  @ApiOperation({ summary: 'Published changes of an author page with their reasons' })
  authorHistory(@Param('id') id: string) {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Ungültige ID.');
    return this.contributions.history({ authorId: id });
  }
  @Get(':id/history')
  @ApiOperation({ summary: 'Published changes of a book with their reasons' })
  history(@Param('id') id: string) {
    return this.contributions.history({ workId: id });
  }
  @Get(':id/draft')
  @ApiOperation({ summary: 'Own change set of this book (draft, sent back or in review), or null' })
  async ownChangeSet(@Req() req: Request, @Param('id') id: string) {
    return {
      item: await this.contributions.ownChangeSet((await this.auth.require(req)).userId, id),
    };
  }
  @Get(':id/lists')
  @ApiOperation({ summary: 'Own book lists with a flag whether this book is on them' })
  async membership(@Req() req: Request, @Param('id') id: string) {
    return this.lists.membership((await this.auth.require(req)).userId, id);
  }
  @Get(':id/community')
  @ApiOperation({ summary: 'Anonymous Taleshelf figures for a book (from five people on)' })
  community(@Param('id') id: string) {
    return this.social.community(id);
  }
  @Get(':id/friends')
  @ApiOperation({ summary: 'Confirmed friends with this book on their shelf, as far as visible' })
  async friends(@Req() req: Request, @Param('id') id: string) {
    return this.social.friends((await this.auth.require(req)).userId, id);
  }
  @Get(':id/similar')
  @ApiOperation({ summary: 'Books Hardcover readers find similar (cached)' })
  similar(@Param('id') id: string, @Query('language') language?: string) {
    return this.catalog.similar(id, uiLanguage(language));
  }
  @Get(':id/related')
  @ApiOperation({ summary: 'Catalog books of the same series and by the same first author' })
  related(@Param('id') id: string) {
    return this.social.related(id);
  }
  @Get(':id/series-characters')
  @ApiOperation({ summary: 'Reusable catalog characters from other volumes of the same series' })
  async seriesCharacters(@Req() req: Request, @Param('id') id: string) {
    await this.auth.require(req);
    return this.catalog.seriesCharacters(id);
  }
  @Get(':id/library') async entry(@Req() req: Request, @Param('id') id: string) {
    return this.library.own((await this.auth.require(req)).userId, id);
  }
  @Put(':id/library') async saveEntry(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.library.save(
      (await this.auth.require(req)).userId,
      id,
      parse(bookEntryInput, body),
    );
  }
  @Delete(':id/library') @HttpCode(204) async removeEntry(
    @Req() req: Request,
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    await this.library.remove(
      (await this.auth.require(req)).userId,
      id,
      parse(bookRevisionInput, query).revision,
    );
  }
  @Get(':id/reviews') async reviewList(
    @Req() req: Request,
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    return this.reviews.list(
      id,
      (await this.auth.session(req))?.userId ?? null,
      parse(bookPageInput, query).page,
    );
  }
  @Get(':id/review') async ownReview(@Req() req: Request, @Param('id') id: string) {
    return this.reviews.own((await this.auth.require(req)).userId, id);
  }
  @Put(':id/review') async saveReview(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.reviews.save(
      (await this.auth.require(req)).userId,
      id,
      parse(bookReviewInput, body),
    );
  }
  @Delete(':id/review') @HttpCode(204) async removeReview(
    @Req() req: Request,
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    await this.reviews.remove(
      (await this.auth.require(req)).userId,
      id,
      parse(bookRevisionInput, query).revision,
    );
  }
  @Get(':id')
  @ApiOperation({ summary: 'Read persisted book details; never fetches upstream' })
  detail(@Param('id') id: string, @Query() query: unknown) {
    return this.catalog.detail(id, parse(bookPageInput, query).page);
  }
}
@ApiTags('Book moderation')
@ApiCookieAuth()
@Controller('moderation/books')
export class BookModerationController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(BookContributionsService) private readonly contributions: BookContributionsService,
    @Inject(BookReviewsService) private readonly reviews: BookReviewsService,
    @Inject(BookDuplicateMerge) private readonly duplicateMerge: BookDuplicateMerge,
    @Inject(BookDuplicateScan) private readonly duplicateScan: BookDuplicateScan,
  ) {}
  private async moderator(req: Request) {
    const session = await this.auth.require(req);
    if (!isModerator(session.roles)) throw new ForbiddenException('Moderationsrolle erforderlich.');
    return session;
  }
  @Get('duplicates') async previewDuplicate(@Req() req: Request, @Query() query: unknown) {
    const session = await this.moderator(req);
    if (!session.roles.includes('admin')) throw new ForbiddenException();
    return this.duplicateMerge.preview(parse(bookMergePair, query));
  }
  /** Admins: pairs that look alike and why they were not merged automatically. */
  @Get('duplicates/candidates') async duplicateCandidates(@Req() req: Request) {
    const session = await this.moderator(req);
    if (!session.roles.includes('admin')) throw new ForbiddenException();
    return { items: await this.duplicateScan.candidates() };
  }
  /** Admins: run the automatic merge of clear duplicates now. */
  @Post('duplicates/scan') @HttpCode(200) async scanDuplicates(@Req() req: Request) {
    const session = await this.moderator(req);
    if (!session.roles.includes('admin')) throw new ForbiddenException();
    return { merged: await this.duplicateScan.scan() };
  }
  @Post('duplicates') @HttpCode(200) async mergeDuplicate(
    @Req() req: Request,
    @Body() body: unknown,
  ) {
    const session = await this.moderator(req);
    if (!session.roles.includes('admin')) throw new ForbiddenException();
    return this.duplicateMerge.apply(session.userId, parse(bookMergeInput, body));
  }
  @Get('contributions') async queue(@Req() req: Request, @Query() query: unknown) {
    await this.moderator(req);
    const input = parse(bookContributionQuery, query);
    return this.contributions.list(input.page, undefined, input.status);
  }
  @Get('contributions/:id')
  @ApiOperation({ summary: 'Change set with reviews, approvals and author profile' })
  async proposal(@Req() req: Request, @Param('id') id: string) {
    const session = await this.moderator(req);
    return this.contributions.detail(session.userId, rolesOf(session.roles), id);
  }
  @Post('contributions/:id/reviews')
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve, request changes or reject the current revision' })
  async review(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.moderator(req);
    return this.contributions.vote(
      session.userId,
      rolesOf(session.roles),
      id,
      parse(bookProposalVoteInput, body),
    );
  }
  @Post('contributions/:id/publish')
  @HttpCode(200)
  @ApiOperation({ summary: 'Publish once two moderators or one admin approved' })
  async publish(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.moderator(req);
    const input = parse(bookPublishInput, body);
    return this.contributions.publish(
      session.userId,
      rolesOf(session.roles),
      id,
      input.reason,
      false,
      input.revision,
    );
  }
  @Post('contributions/:id/restore')
  @ApiOperation({
    summary: 'Ask to restore the state before the latest published change (reviewed like others)',
  })
  async restore(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const session = await this.moderator(req);
    return this.contributions.requestRestore(
      session.userId,
      rolesOf(session.roles),
      id,
      parse(bookRestoreInput, body).reason,
    );
  }
  @Post('contributions/:id/decision') @HttpCode(200) async decide(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const session = await this.moderator(req);
    return this.contributions.decide(
      session.userId,
      rolesOf(session.roles),
      id,
      parse(bookDecisionInput, body),
    );
  }
  @Get('reports') async reports(@Req() req: Request, @Query() query: unknown) {
    await this.moderator(req);
    return this.reviews.reports(parse(bookPageInput, query).page);
  }
  @Post('reports/:id/decision') @HttpCode(204) async moderate(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.reviews.moderate(
      (await this.moderator(req)).userId,
      id,
      parse(bookReviewModerationInput, body),
    );
  }
}
@Module({
  imports: [AuthModule],
  controllers: [
    BookCoversController,
    BookAuthorsController,
    BooksController,
    BookModerationController,
    MediaSourcesController,
  ],
  providers: [
    BookProviderCache,
    BookSources,
    BookIngestService,
    BookCatalogService,
    BookLibraryService,
    BookContributionsService,
    BookReviewsService,
    BookSocialService,
    BookListsService,
    BookGoalsService,
    HardcoverService,
    BookAuthorsService,
    MediaSourcesService,
    BookDuplicateMerge,
    BookDuplicateScan,
  ],
  exports: [HardcoverService, BookCatalogService],
})
export class BooksModule {}
