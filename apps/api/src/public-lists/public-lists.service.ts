import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import {
  PUBLISHED_LIST_COMMUNITY,
  PUBLISHED_LIST_LIMITS,
  interestsOf,
  publishedListEntryKey,
  publishedListTagsFrom,
  sameWording,
  type PublishedListCreateInput,
  type PublishedListDetail,
  type PublishedListEntryInput,
  type PublishedListHome,
  type PublishedListKind,
  type PublishedListPage,
  type PublishedListProposalDetail,
  type PublishedListProposalPage,
  type PublishedListProposalStatus,
  type PublishedListProposalSummary,
  type PublishedListPublication,
  type PublishedListSubmitResult,
  type PublishedListSummary,
  type PublishedListTag,
  type PublishedListTagCount,
  type PublishedListTitlePage,
  type PublishedListUpdateInput,
  type WordingTexts,
  type PublishedListVersion,
  type Wording,
  type QuickList,
  type ViewingRouteVerdict,
  type publishedListQuery,
  type publishedListTagQuery,
  type publishedListTitleQuery,
  type publishedListVoteInput,
} from '@taleshelf/contracts';
import { Prisma } from '@taleshelf/database';
import { CatalogService } from '../catalog/catalog.module.js';
import { CommunityService } from '../community/community.service.js';
import { buildProfile } from '../for-you/scoring.js';
import { settingsOf } from '../notifications/notifications.module.js';
import { DB, type PrismaClient } from '../platform.js';
import { matchRank, ranked } from '../search/rank.js';
import { refSelect, toRef } from '../users/access.js';
import { activeRestriction, assertCanPublish } from '../users/sanctions.js';
import { routeTally } from '../viewing-routes/rules.js';
import type { Viewer } from '../viewing-routes/viewing-routes.service.js';
import { syncListTicket } from './proposal-tickets.js';
import { listTaste, rankLists } from './ranking.js';
import { entriesOf, similarTitles } from './rules.js';
import { listEntries, listNumbers, loadCards, loadTitles, pickTitles } from './titles.js';
import { textFor, wordingContains, wordingOf, wordingSelect, type WordingRow } from './wording.js';

const PAGE = 24;
const QUEUE_PAGE = 20;
const COVERS = 5;
/** Lists on the home page, and how many of each group are considered for it. */
const HOME = 6;
const HOME_POOL = 60;
const HOME_KNOWN = 20;
const OPEN: PublishedListProposalStatus[] = ['PENDING', 'CHANGES_REQUESTED'];
const NOT_FOUND = 'Liste nicht gefunden.';
const PROPOSAL_NOT_FOUND = 'Vorschlag nicht gefunden.';
const STALE = 'Die Liste wurde inzwischen geändert. Bitte neu laden.';
const OUTDATED =
  'Die veröffentlichte Liste hat sich inzwischen geändert. Bitte Änderungen anfordern, damit der Vorschlag auf der aktuellen Fassung aufbaut.';
const TAKEN = 'Eine offizielle Liste mit diesem Namen gibt es schon.';

type Tx = Prisma.TransactionClient;
/** Published and not removed by the moderation of its discussion. */
const live = {
  status: 'PUBLISHED',
  post: { removedAt: null, deletedAt: null },
} satisfies Prisma.PublicListWhereInput;
const listInclude = {
  author: { select: refSelect },
  post: { select: { score: true, commentCount: true, removedAt: true, deletedAt: true } },
  items: { orderBy: [{ position: 'asc' }, { id: 'asc' }], take: COVERS },
} as const satisfies Prisma.PublicListInclude;
type ListRow = Prisma.PublicListGetPayload<{ include: typeof listInclude }>;
const proposalInclude = {
  author: { select: refSelect },
  reviews: { include: { reviewer: { select: refSelect } }, orderBy: { createdAt: 'asc' } },
} as const satisfies Prisma.PublicListProposalInclude;
type ProposalRow = Prisma.PublicListProposalGetPayload<{ include: typeof proposalInclude }>;

const isStaff = (viewer: Viewer | null) => !!viewer && (viewer.admin || viewer.moderator);
const uuid = (value: string, message = NOT_FOUND) => {
  if (!z.uuid().safeParse(value).success) throw new NotFoundException(message);
  return value;
};
const entryOf = (item: { mediaId: string | null; workId: string | null }) =>
  (item.mediaId
    ? { kind: 'media', id: item.mediaId }
    : { kind: 'book', id: item.workId! }) as PublishedListEntryInput;
const titlesOf = ({ texts }: Pick<Wording, 'texts'>) =>
  Object.values(texts).flatMap((item) => (item ? [item.title] : []));
const sameEntries = (a: PublishedListEntryInput[], b: PublishedListEntryInput[]) =>
  a.length === b.length &&
  a.every((entry, index) => publishedListEntryKey(entry) === publishedListEntryKey(b[index]!));

@Injectable()
export class PublicListsService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CommunityService) private readonly forum: CommunityService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  /** Unique indexes back the checks below when two people act at the same moment. */
  private async write<T>(run: (tx: Tx) => Promise<T>) {
    try {
      return await this.db.$transaction(run, { timeout: 15_000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException(
          'Diese Liste ist schon veröffentlicht oder in Prüfung. Bitte neu laden.',
        );
      throw error;
    }
  }
  private async community(db: Tx = this.db) {
    const row = await db.community.findFirst({
      where: { slug: PUBLISHED_LIST_COMMUNITY, official: true },
      select: { id: true },
    });
    if (!row) throw new ServiceUnavailableException('Listen sind gerade nicht verfügbar.');
    return row.id;
  }

  /* ───────────── Reading ───────────── */

  private async summaries(
    rows: ListRow[],
    userId: string | null,
    language: string,
  ): Promise<PublishedListSummary[]> {
    const [numbers, titles, saves] = await Promise.all([
      listNumbers(
        this.db,
        rows.map((row) => row.id),
        userId,
      ),
      loadTitles(
        this.db,
        rows.flatMap((row) => row.items.map(entryOf)),
        language,
      ),
      userId
        ? this.db.publicListSave.findMany({
            where: { userId, listId: { in: rows.map((row) => row.id) } },
            select: { listId: true },
          })
        : [],
    ]);
    const saved = new Set(saves.map((save) => save.listId));
    return rows.map((row) => {
      const text = textFor(row, language);
      const own = numbers.get(row.id) ?? { movies: 0, shows: 0, books: 0, progress: null };
      return {
        id: row.id,
        kind: row.kind as PublishedListKind,
        title: text.title,
        description: text.description,
        textLanguage: text.language,
        ranked: row.ranked,
        tags: publishedListTagsFrom(row.tags),
        count: own.movies + own.shows + own.books,
        counts: { movies: own.movies, shows: own.shows, books: own.books },
        covers: pickTitles(row.items.map(entryOf), titles),
        author: row.author ? toRef(row.author) : null,
        score: row.post?.score ?? 0,
        commentCount: row.post?.commentCount ?? 0,
        changedAt: row.changedAt.toISOString(),
        progress: own.progress,
        saved: saved.has(row.id),
      };
    });
  }
  /** Without lists of people who are blocked in either direction. */
  private async readable(userId: string | null): Promise<Prisma.PublicListWhereInput> {
    const hidden = [...(await this.forum.hiddenFor(userId))];
    return hidden.length ? { OR: [{ authorId: null }, { authorId: { notIn: hidden } }] } : {};
  }
  async list(
    { kind, sort, page, q, tags }: z.infer<typeof publishedListQuery>,
    userId: string | null,
    language: string,
  ): Promise<PublishedListPage> {
    const rows = await this.db.publicList.findMany({
      where: {
        ...live,
        kind,
        tags: { hasEvery: tags },
        AND: [await this.readable(userId), q ? wordingContains(q) : {}],
      },
      orderBy: [
        ...(sort === 'popular'
          ? [{ post: { score: 'desc' as const } }, { post: { commentCount: 'desc' as const } }]
          : []),
        { publishedAt: 'desc' },
        { id: 'asc' },
      ],
      skip: (page - 1) * PAGE,
      take: PAGE + 1,
      include: listInclude,
    });
    return {
      items: await this.summaries(rows.slice(0, PAGE), userId, language),
      nextPage: rows.length > PAGE ? page + 1 : null,
    };
  }
  /** Lists that contain a title: the most votes first, official ones ahead of others with as many. */
  async forTitle(
    { media, book, page, limit }: z.infer<typeof publishedListTitleQuery>,
    userId: string | null,
    language: string,
  ): Promise<PublishedListTitlePage> {
    const where = {
      ...live,
      items: { some: media ? { mediaId: media } : { workId: book! } },
      AND: [await this.readable(userId)],
    };
    const [total, rows] = await Promise.all([
      this.db.publicList.count({ where }),
      this.db.publicList.findMany({
        where,
        orderBy: [
          { post: { score: 'desc' } },
          { kind: 'desc' },
          { publishedAt: 'desc' },
          { id: 'asc' },
        ],
        skip: (page - 1) * limit,
        take: limit,
        include: listInclude,
      }),
    ]);
    return {
      items: await this.summaries(rows, userId, language),
      nextPage: page * limit < total ? page + 1 : null,
      total,
    };
  }
  /** Tags of the matching lists: what the chosen `tags` can still be combined with. */
  async tags(
    { kind, q, tags }: z.infer<typeof publishedListTagQuery>,
    userId: string | null,
  ): Promise<PublishedListTagCount[]> {
    const rows = await this.db.publicList.findMany({
      where: {
        ...live,
        kind,
        tags: tags.length ? { hasEvery: tags } : { isEmpty: false },
        AND: [await this.readable(userId), q ? wordingContains(q) : {}],
      },
      select: { tags: true },
      take: 5000,
    });
    const counts = new Map<PublishedListTag, number>();
    for (const tag of rows.flatMap((row) => publishedListTagsFrom(row.tags)))
      if (!tags.includes(tag)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }
  /** Saved lists, the latest first. A list that was taken down is left out. */
  async saved(userId: string, page: number, language: string): Promise<PublishedListPage> {
    const saves = await this.db.publicListSave.findMany({
      where: { userId, list: { ...live, AND: [await this.readable(userId)] } },
      orderBy: [{ createdAt: 'desc' }, { listId: 'asc' }],
      skip: (page - 1) * PAGE,
      take: PAGE + 1,
      select: { list: { include: listInclude } },
    });
    return {
      items: await this.summaries(
        saves.slice(0, PAGE).map((save) => save.list),
        userId,
        language,
      ),
      nextPage: saves.length > PAGE ? page + 1 : null,
    };
  }
  /** Idempotent, so a double tap or a retry changes nothing. */
  async save(userId: string, id: string, saved: boolean) {
    const listId = uuid(id);
    if (!saved) {
      await this.db.publicListSave.deleteMany({ where: { userId, listId } });
      return;
    }
    const list = await this.db.publicList.findFirst({
      where: { id: listId, ...live, AND: [await this.readable(userId)] },
      select: { id: true },
    });
    if (!list) throw new NotFoundException(NOT_FOUND);
    if ((await this.db.publicListSave.count({ where: { userId } })) >= PUBLISHED_LIST_LIMITS.saved)
      throw new BadRequestException(
        'Du kannst höchstens ' + PUBLISHED_LIST_LIMITS.saved + ' Listen speichern.',
      );
    await this.db.publicListSave.createMany({ data: { userId, listId }, skipDuplicates: true });
  }
  /**
   * Lists for the own home page: saved ones and official ones, ordered by progress, taste and
   * votes. The taste comes from the same profile as "For you".
   */
  async home(userId: string, language: string): Promise<PublishedListHome> {
    const where = { ...live, AND: [await this.readable(userId)] };
    const [saves, popular, known, entries, account, reading] = await Promise.all([
      this.db.publicListSave.findMany({
        where: { userId, list: where },
        orderBy: { createdAt: 'desc' },
        take: HOME_POOL,
        select: { listId: true },
      }),
      this.db.publicList.findMany({
        where: { ...where, kind: 'OFFICIAL' },
        orderBy: [{ post: { score: 'desc' } }, { publishedAt: 'desc' }, { id: 'asc' }],
        take: HOME_POOL,
        select: { id: true },
      }),
      // Official lists with the most own titles, however few votes they have.
      this.db.$queryRaw<{ id: string }[]>`
        SELECT l."id" FROM "PublicList" l JOIN "PublicListItem" i ON i."listId" = l."id"
        WHERE l."kind" = 'OFFICIAL' AND l."status" = 'PUBLISHED' AND (
          EXISTS (SELECT 1 FROM "UserMediaEntry" e
            WHERE e."userId" = ${userId}::uuid AND e."mediaId" = i."mediaId")
          OR EXISTS (SELECT 1 FROM "BookEntry" b
            WHERE b."userId" = ${userId}::uuid AND b."workId" = i."workId"))
        GROUP BY l."id" ORDER BY count(*) DESC, l."id" LIMIT ${HOME_KNOWN}`,
      this.db.userMediaEntry.findMany({
        where: { userId },
        select: {
          mediaId: true,
          status: true,
          rating: true,
          favorite: true,
          priority: true,
          media: { select: { genres: { select: { genreId: true } } } },
        },
      }),
      this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { interests: true } }),
      this.db.bookEntry.findFirst({ where: { userId }, select: { workId: true } }),
    ]);
    const saved = new Set(saves.map((save) => save.listId));
    const ids = [...new Set([...saved, ...[...popular, ...known].map((list) => list.id)])];
    const [rows, numbers, genres] = await Promise.all([
      this.db.publicList.findMany({ where: { ...where, id: { in: ids } }, include: listInclude }),
      listNumbers(this.db, ids, userId),
      this.db.$queryRaw<{ listId: string; genreId: string; titles: number }[]>`
        SELECT i."listId", g."genreId", count(*)::int AS "titles"
        FROM "PublicListItem" i JOIN "MediaGenre" g ON g."mediaId" = i."mediaId"
        WHERE i."listId" = ANY (${ids}::uuid[]) GROUP BY i."listId", g."genreId"`,
    ]);
    const { themes } = buildProfile(
      entries.map(({ media, ...entry }) => ({
        ...entry,
        title: '',
        genres: media.genres.map((genre) => genre.genreId),
        directors: [],
      })),
      interestsOf(account.interests).genres,
    );
    const genresOf = new Map<string, typeof genres>();
    for (const row of genres) genresOf.set(row.listId, [...(genresOf.get(row.listId) ?? []), row]);
    const chosen = rankLists(
      rows.flatMap((row) => {
        const own = numbers.get(row.id);
        if (!own?.progress) return [];
        const media = own.movies + own.shows;
        return [
          {
            id: row.id,
            saved: saved.has(row.id),
            count: media + own.books,
            progress: own.progress,
            taste: listTaste(themes, genresOf.get(row.id) ?? [], {
              media,
              books: own.books,
              reads: !!reading,
            }),
            score: row.post?.score ?? 0,
          },
        ];
      }),
      HOME,
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const lists = await this.summaries(
      chosen.map(({ id }) => byId.get(id)!),
      userId,
      language,
    );
    return { items: lists.map((list, index) => ({ ...list, reason: chosen[index]!.reason })) };
  }
  /** Lists for the quick search: a hit in the name counts more than one in the description. */
  async quick(
    q: string,
    userId: string | null,
    language: string,
    take: number,
  ): Promise<QuickList[]> {
    const rows = await this.db.publicList.findMany({
      where: { ...live, AND: [await this.readable(userId), wordingContains(q)] },
      orderBy: [{ post: { score: 'desc' } }, { publishedAt: 'desc' }, { id: 'asc' }],
      take: 60,
      include: {
        author: { select: refSelect },
        items: { orderBy: [{ position: 'asc' }, { id: 'asc' }], take: 1 },
        _count: { select: { items: true } },
      },
    });
    const best = ranked(
      rows,
      (row) => matchRank(q, ...titlesOf(wordingOf(row))) * 2 + (row.kind === 'OFFICIAL' ? 0 : 1),
    ).slice(0, take);
    const covers = await loadTitles(
      this.db,
      best.flatMap((row) => row.items.map(entryOf)),
      language,
    );
    return best.map((row) => {
      const text = textFor(row, language);
      return {
        id: row.id,
        title: text.title,
        textLanguage: text.language,
        official: row.kind === 'OFFICIAL',
        author: row.author ? toRef(row.author).displayName : null,
        count: row._count.items,
        cover: pickTitles(row.items.map(entryOf), covers)[0] ?? null,
      };
    });
  }
  async detail(id: string, viewer: Viewer | null, language: string): Promise<PublishedListDetail> {
    const row = await this.db.publicList.findUnique({
      where: { id: uuid(id) },
      include: listInclude,
    });
    if (!row) throw new NotFoundException(NOT_FOUND);
    const userId = viewer?.userId ?? null;
    const mine = !!userId && row.authorId === userId;
    const published =
      row.status === 'PUBLISHED' && !!row.post && !row.post.removedAt && !row.post.deletedAt;
    // What was taken down stays visible to its author and moderation.
    if (!published && !mine && !isStaff(viewer)) throw new NotFoundException(NOT_FOUND);
    if (row.authorId && (await this.forum.hiddenFor(userId)).has(row.authorId))
      throw new NotFoundException(NOT_FOUND);
    const [[summary], entries, vote, open] = await Promise.all([
      this.summaries([row], userId, language),
      listEntries(this.db, id, userId),
      userId && row.postId
        ? this.db.communityPostVote.findUnique({
            where: { postId_userId: { postId: row.postId, userId } },
            select: { value: true },
          })
        : null,
      userId
        ? this.db.publicListProposal.findFirst({
            where: { listId: id, authorId: userId, status: { in: OPEN } },
            select: { id: true },
          })
        : null,
    ]);
    const titles = await loadCards(
      this.db,
      entries.map(({ entry }) => entry),
      language,
      await this.catalog.genreLookup(language),
    );
    return {
      ...summary!,
      status: published ? 'PUBLISHED' : 'ARCHIVED',
      ...wordingOf(row),
      sourceUrl: textFor(row, language).sourceUrl,
      version: row.version,
      publishedAt: row.publishedAt.toISOString(),
      items: entries.flatMap(({ entry, state }) => {
        const title = titles.get(publishedListEntryKey(entry));
        return title ? [{ ...title, state: userId ? state : null }] : [];
      }),
      postId: published ? row.postId : null,
      myVote: (vote?.value ?? 0) as -1 | 0 | 1,
      mine,
      openProposalId: open?.id ?? null,
      canPropose: published && !!viewer && (row.kind === 'OFFICIAL' || mine),
      canPromote: published && mine && row.kind === 'COMMUNITY',
      canArchive: published && isStaff(viewer),
    };
  }
  async similar(titles: string[], language: string) {
    const lists = await this.db.publicList.findMany({
      where: { ...live, kind: 'OFFICIAL' },
      select: { id: true, ...wordingSelect },
      take: 5000,
    });
    return similarTitles(
      titles,
      lists.map((list) => ({ ...list, titles: titlesOf(wordingOf(list)) })),
    ).map((list) => ({ id: list.id, title: textFor(list, language).title }));
  }
  /** Where an own film/series or book list stands. */
  async publication(
    userId: string,
    source: { kind: 'media' | 'book'; id: string },
  ): Promise<PublishedListPublication> {
    const own = await this.ownList(this.db, userId, source);
    const where = this.sourceKey(source);
    const [list, proposal, promoted] = await Promise.all([
      this.db.publicList.findFirst({
        where: { ...where, status: 'PUBLISHED' },
        select: {
          id: true,
          items: { orderBy: [{ position: 'asc' }, { id: 'asc' }] },
        },
      }),
      this.db.publicListProposal.findFirst({
        where: { ...where, authorId: userId, status: { in: OPEN } },
        select: { id: true },
      }),
      // An official list belongs to nobody; only the approved proposal knows the own list.
      this.db.publicListProposal.findFirst({
        where: { ...where, authorId: userId, promotion: true, status: 'APPROVED', list: live },
        orderBy: { decidedAt: 'desc' },
        select: { listId: true },
      }),
    ]);
    return {
      listId: list?.id ?? promoted?.listId ?? null,
      proposalId: proposal?.id ?? null,
      official: !list && !!promoted,
      changed: !!list && !sameEntries(list.items.map(entryOf), own),
    };
  }
  private sourceKey(source: { kind: 'media' | 'book'; id: string }) {
    return source.kind === 'media' ? { customListId: source.id } : { bookListId: source.id };
  }
  /** Titles of an own list, in the order it shows them. Only its owner publishes a shared list. */
  private async ownList(
    db: Tx,
    userId: string,
    source: { kind: 'media' | 'book'; id: string },
  ): Promise<PublishedListEntryInput[]> {
    if (source.kind === 'media') {
      const list = await db.customList.findFirst({
        where: { id: uuid(source.id), userId },
        select: { items: { orderBy: { position: 'asc' }, select: { mediaId: true } } },
      });
      if (!list) throw new NotFoundException(NOT_FOUND);
      return list.items.map((item) => ({ kind: 'media', id: item.mediaId }));
    }
    const list = await db.bookList.findFirst({
      where: { id: uuid(source.id), ownerId: userId },
      select: {
        items: { orderBy: [{ position: 'asc' }, { addedAt: 'asc' }], select: { workId: true } },
      },
    });
    if (!list) throw new NotFoundException(NOT_FOUND);
    return list.items.map((item) => ({ kind: 'book', id: item.workId }));
  }

  private proposalSummary(row: ProposalRow, language: string): PublishedListProposalSummary {
    return {
      id: row.id,
      kind: row.kind as PublishedListKind,
      title: textFor(row, language).title,
      status: row.status as PublishedListProposalStatus,
      count: entriesOf(row.items).length,
      author: row.author ? toRef(row.author) : null,
      listId: row.listId,
      change: row.baseVersion !== null,
      promotion: row.promotion,
      approvals: routeTally(row, row.reviews).approvals,
      decisionReason: row.decisionReason,
      submittedAt: row.submittedAt.toISOString(),
    };
  }
  /** Own proposals of a member, or the review queue (oldest first). */
  async proposals(
    page: number,
    language: string,
    authorId?: string,
  ): Promise<PublishedListProposalPage> {
    const rows = await this.db.publicListProposal.findMany({
      where: authorId ? { authorId } : { status: 'PENDING' },
      orderBy: authorId
        ? [{ createdAt: 'desc' }, { id: 'asc' }]
        : [{ submittedAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * QUEUE_PAGE,
      take: QUEUE_PAGE + 1,
      include: proposalInclude,
    });
    return {
      items: rows.slice(0, QUEUE_PAGE).map((row) => this.proposalSummary(row, language)),
      nextPage: rows.length > QUEUE_PAGE ? page + 1 : null,
    };
  }
  /** For its author and moderation only. */
  async proposal(
    id: string,
    viewer: Viewer,
    language: string,
  ): Promise<PublishedListProposalDetail> {
    const row = await this.db.publicListProposal.findUnique({
      where: { id: uuid(id, PROPOSAL_NOT_FOUND) },
      include: {
        ...proposalInclude,
        list: { include: { items: { orderBy: [{ position: 'asc' }, { id: 'asc' }] } } },
      },
    });
    const mine = row?.authorId === viewer.userId;
    if (!row || (!mine && !isStaff(viewer))) throw new NotFoundException(PROPOSAL_NOT_FOUND);
    const summary = this.proposalSummary(row, language);
    const open = OPEN.includes(summary.status);
    const entries = entriesOf(row.items);
    // Compared with what is published now; a decided proposal only shows its own content.
    const list = open ? row.list : null;
    const published = list?.items.map(entryOf) ?? [];
    const titles = await loadTitles(this.db, [...entries, ...published], language);
    const version = (
      source: WordingRow & { ranked: boolean; tags: string[] },
      items: PublishedListEntryInput[],
    ): PublishedListVersion => ({
      ...wordingOf(source),
      ranked: source.ranked,
      tags: publishedListTagsFrom(source.tags),
      items: pickTitles(items, titles),
    });
    return {
      ...summary,
      content: version(row, entries),
      reason: row.reason,
      revision: row.revision,
      current: list && version(list, published),
      outdated: !!list && (list.status !== 'PUBLISHED' || list.version !== row.baseVersion),
      archived: summary.status === 'APPROVED' && row.list?.status === 'ARCHIVED',
      similar:
        open && row.kind === 'OFFICIAL'
          ? (await this.similar(titlesOf(wordingOf(row)), language)).filter(
              (item) => item.id !== row.listId,
            )
          : [],
      reviews: row.reviews.map((review) => ({
        reviewer: toRef(review.reviewer),
        role: review.admin ? 'ADMIN' : 'MODERATOR',
        verdict: review.verdict as ViewingRouteVerdict,
        comment: review.comment,
        createdAt: review.createdAt.toISOString(),
        current: review.revision === row.revision,
      })),
      mine,
      canEdit: mine && open,
      canReview: summary.status === 'PENDING' && isStaff(viewer) && (!mine || viewer.admin),
    };
  }

  /* ───────────── Submitting ───────────── */

  private async assertAllowed(userId: string) {
    await assertCanPublish(this.db, userId);
    await this.forum.assertNotBanned(await this.community(), userId);
  }
  private async assertKnown(entries: PublishedListEntryInput[]) {
    const ids = (kind: string) =>
      entries.filter((entry) => entry.kind === kind).map((entry) => entry.id);
    const [media, books] = [ids('media'), ids('book')];
    const [mediaCount, bookCount] = await Promise.all([
      media.length ? this.db.media.count({ where: { id: { in: media } } }) : 0,
      books.length ? this.db.bookWork.count({ where: { id: { in: books } } }) : 0,
    ]);
    if (mediaCount !== media.length || bookCount !== books.length)
      throw new BadRequestException(
        'Ein Titel ist nicht im Katalog. Bitte entferne ihn und wähle ihn neu aus.',
      );
  }
  /** No other official list has one of these names, in whatever language. */
  private async assertTitlesFree(db: Tx, texts: WordingTexts, exceptId: string | null) {
    const titles = titlesOf({ texts });
    const taken = await db.$queryRaw<unknown[]>`
      SELECT 1 FROM "PublicList" list, jsonb_each(list.texts) entry
      WHERE list.kind = 'OFFICIAL' AND list.status = 'PUBLISHED'
        AND list.id IS DISTINCT FROM ${exceptId}::uuid
        AND lower(entry.value->>'title') IN
          (SELECT lower(title) FROM unnest(${titles}::text[]) title)
      LIMIT 1`;
    if (taken.length) throw new ConflictException(TAKEN);
  }
  private async lockList(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM "PublicList" WHERE id = ${uuid(id)}::uuid FOR UPDATE`;
    return tx.publicList.findUnique({
      where: { id },
      include: { post: { select: { removedAt: true, deletedAt: true } } },
    });
  }
  private async lockProposal(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM "PublicListProposal"
      WHERE id = ${uuid(id, PROPOSAL_NOT_FOUND)}::uuid FOR UPDATE`;
    return tx.publicListProposal.findUnique({ where: { id } });
  }
  private async setItems(tx: Tx, listId: string, entries: PublishedListEntryInput[]) {
    await tx.publicListItem.deleteMany({ where: { listId } });
    await tx.publicListItem.createMany({
      data: entries.map((entry, position) => ({
        listId,
        position,
        ...(entry.kind === 'media' ? { mediaId: entry.id } : { workId: entry.id }),
      })),
    });
  }
  /**
   * Submits a new list or a new version. The author of a published list changes titles, order
   * and tags directly; everything with new texts or translations, and everything about official lists, is reviewed.
   * An official version of an own published list asks for that list to become official.
   */
  async submit(
    userId: string,
    input: PublishedListCreateInput,
  ): Promise<PublishedListSubmitResult> {
    await this.assertAllowed(userId);
    await this.assertKnown(input.items);
    const { base, source, kind, items, reason, ...content } = input;
    let promotion = false;
    if (base) {
      const list = await this.db.publicList.findFirst({ where: { id: base.listId, ...live } });
      // Only its author changes the list of a member or asks for it to become official.
      if (!list || (list.kind === 'COMMUNITY' ? list.authorId !== userId : kind !== 'OFFICIAL'))
        throw new NotFoundException(NOT_FOUND);
      promotion = list.kind === 'COMMUNITY' && kind === 'OFFICIAL';
      if (kind === 'COMMUNITY' && sameWording(wordingOf(list), content)) {
        await this.forum.limit(userId, 'list', PUBLISHED_LIST_LIMITS.updatesPerDay, 86_400);
        await this.updateOwn(userId, base, items, { ranked: content.ranked, tags: content.tags });
        return { proposalId: null, listId: base.listId };
      }
    }
    const id = await this.write(async (tx) => {
      // Serializes the submissions of one member, so the limits hold.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      const list = base ? await this.lockList(tx, base.listId) : null;
      if (base && list?.version !== base.version) throw new ConflictException(STALE);
      if (source) await this.ownList(tx, userId, source);
      const [open, recent, same] = await Promise.all([
        tx.publicListProposal.count({ where: { authorId: userId, status: { in: OPEN } } }),
        tx.publicListProposal.count({
          where: { authorId: userId, createdAt: { gt: new Date(Date.now() - 86_400_000) } },
        }),
        base
          ? tx.publicListProposal.count({
              where: { authorId: userId, listId: base.listId, status: { in: OPEN } },
            })
          : 0,
      ]);
      if (same)
        throw new ConflictException('Zu dieser Liste ist schon ein Vorschlag von dir offen.');
      if (open >= PUBLISHED_LIST_LIMITS.open)
        throw new HttpException(
          'Du hast schon ' + PUBLISHED_LIST_LIMITS.open + ' offene Listenvorschläge.',
          429,
        );
      if (recent >= PUBLISHED_LIST_LIMITS.perDay)
        throw new HttpException(
          'Maximal ' + PUBLISHED_LIST_LIMITS.perDay + ' Listenvorschläge pro Tag.',
          429,
        );
      if (kind === 'OFFICIAL') await this.assertTitlesFree(tx, content.texts, base?.listId ?? null);
      const proposal = await tx.publicListProposal.create({
        data: {
          ...content,
          kind,
          items,
          reason,
          authorId: userId,
          listId: base?.listId ?? null,
          baseVersion: list?.version ?? null,
          promotion,
          ...(source ? this.sourceKey(source) : {}),
          ...(promotion && list
            ? { customListId: list.customListId, bookListId: list.bookListId }
            : {}),
        },
        select: { id: true },
      });
      await syncListTicket(tx, proposal.id, { actorId: userId, action: 'Vorschlag eingereicht' });
      return proposal.id;
    });
    return { proposalId: id, listId: null };
  }
  private async updateOwn(
    userId: string,
    base: { listId: string; version: number },
    items: PublishedListEntryInput[],
    more: { ranked: boolean; tags: PublishedListTag[] },
  ) {
    await this.write(async (tx) => {
      const list = await this.lockList(tx, base.listId);
      if (list?.authorId !== userId || list.status !== 'PUBLISHED')
        throw new NotFoundException(NOT_FOUND);
      if (list.version !== base.version) throw new ConflictException(STALE);
      // An open proposal builds on this version and would be outdated at once.
      if (
        await tx.publicListProposal.count({
          where: { listId: list.id, authorId: userId, status: { in: OPEN } },
        })
      )
        throw new ConflictException('Zu dieser Liste ist schon ein Vorschlag von dir offen.');
      await this.setItems(tx, list.id, items);
      await tx.publicList.update({
        where: { id: list.id },
        data: { ...more, version: { increment: 1 }, changedAt: new Date() },
      });
    });
  }
  /** Saving is a new revision: earlier approvals no longer count. */
  async update(userId: string, id: string, input: PublishedListUpdateInput) {
    await this.assertAllowed(userId);
    await this.assertKnown(input.items);
    const { revision, items, ...content } = input;
    await this.write(async (tx) => {
      const row = await this.lockProposal(tx, id);
      if (!row || row.authorId !== userId) throw new NotFoundException(PROPOSAL_NOT_FOUND);
      if (!OPEN.includes(row.status as PublishedListProposalStatus))
        throw new ConflictException('Dieser Vorschlag ist schon abgeschlossen.');
      if (row.revision !== revision)
        throw new ConflictException('Der Vorschlag wurde inzwischen geändert. Bitte neu laden.');
      const list = row.listId ? await this.lockList(tx, row.listId) : null;
      if (row.listId && list?.status !== 'PUBLISHED')
        throw new ConflictException('Die Liste ist nicht mehr veröffentlicht.');
      if (row.kind === 'OFFICIAL') await this.assertTitlesFree(tx, content.texts, row.listId);
      await tx.publicListProposal.update({
        where: { id },
        data: {
          ...content,
          items,
          baseVersion: list?.version ?? null,
          status: 'PENDING',
          revision: { increment: 1 },
          decisionReason: '',
          ...(row.status === 'CHANGES_REQUESTED' ? { submittedAt: new Date() } : {}),
        },
      });
      await syncListTicket(tx, id, { actorId: userId, action: 'Vorschlag überarbeitet' });
    });
    return { id };
  }
  async withdrawProposal(userId: string, id: string) {
    await this.write(async (tx) => {
      const row = await this.lockProposal(tx, id);
      if (row?.authorId !== userId || !OPEN.includes(row.status as PublishedListProposalStatus))
        throw new NotFoundException('Offener Vorschlag nicht gefunden.');
      await tx.publicListProposal.update({
        where: { id },
        data: { status: 'WITHDRAWN', decidedAt: new Date() },
      });
      await syncListTicket(tx, id, { actorId: userId, action: 'Vorschlag zurückgezogen' });
    });
  }

  /* ───────────── Moderation ───────────── */

  private async notice(
    tx: Tx,
    proposal: { id: string; authorId: string | null },
    actorId: string,
    event: 'PUBLISHED' | 'CHANGES_REQUESTED' | 'REJECTED' | 'ARCHIVED',
  ) {
    if (!proposal.authorId || proposal.authorId === actorId) return;
    const recipient = await tx.user.findUnique({
      where: { id: proposal.authorId },
      select: { notificationSettings: true },
    });
    if (!recipient || !settingsOf(recipient.notificationSettings).LIST_PROPOSAL.app) return;
    await tx.notification.create({
      data: {
        userId: proposal.authorId,
        actorId,
        type: 'LIST_PROPOSAL',
        listProposalId: proposal.id,
        proposalEvent: event,
      },
    });
  }
  async vote(viewer: Viewer, id: string, input: z.infer<typeof publishedListVoteInput>) {
    await this.write(async (tx) => {
      const row = await this.lockProposal(tx, id);
      if (!row) throw new NotFoundException(PROPOSAL_NOT_FOUND);
      if (row.status !== 'PENDING')
        throw new ConflictException('Der Vorschlag ist gerade nicht in Prüfung.');
      if (row.authorId === viewer.userId && !viewer.admin)
        throw new ForbiddenException('Eigene Vorschläge prüfen andere.');
      if (row.revision !== input.revision)
        throw new ConflictException('Der Vorschlag wurde inzwischen geändert. Bitte neu laden.');
      const review = { verdict: input.verdict, comment: input.comment, admin: viewer.admin };
      const key = { proposalId: id, reviewerId: viewer.userId, revision: row.revision };
      await tx.publicListReview.upsert({
        where: { proposalId_reviewerId_revision: key },
        create: { ...key, ...review },
        update: { ...review, createdAt: new Date() },
      });
      const tally = routeTally(
        row,
        await tx.publicListReview.findMany({ where: { proposalId: id } }),
      );
      const decide = (status: PublishedListProposalStatus) =>
        tx.publicListProposal.update({
          where: { id },
          data: {
            status,
            decisionReason: input.comment,
            ...(status === 'REJECTED' ? { decidedAt: new Date() } : {}),
          },
        });
      let action = {
        APPROVE: 'Zustimmung',
        REQUEST_CHANGES: 'Änderungen angefordert',
        REJECT: 'Ablehnung',
      }[input.verdict];
      if (input.verdict === 'REQUEST_CHANGES') {
        await decide('CHANGES_REQUESTED');
        await this.notice(tx, row, viewer.userId, 'CHANGES_REQUESTED');
      } else if (input.verdict === 'REJECT' && tally.rejected) {
        await decide('REJECTED');
        await this.notice(tx, row, viewer.userId, 'REJECTED');
        action = 'Vorschlag abgelehnt';
      } else if (input.verdict === 'APPROVE') {
        const list = row.listId ? await this.lockList(tx, row.listId) : null;
        if (row.listId && (list?.status !== 'PUBLISHED' || list.version !== row.baseVersion))
          throw new ConflictException(OUTDATED);
        // Nobody but its author gives a list away.
        if (row.promotion && (list?.kind !== 'COMMUNITY' || list.authorId !== row.authorId))
          throw new ConflictException(OUTDATED);
        if (tally.approved) {
          await this.publish(tx, row, viewer.userId);
          action = 'Vorschlag veröffentlicht';
        }
      }
      await syncListTicket(tx, id, {
        actorId: viewer.userId,
        action: input.comment ? action + ': ' + input.comment : action,
      });
      await tx.auditEvent.create({
        data: {
          userId: viewer.userId,
          action: 'lists.review-' + input.verdict.toLowerCase() + ':' + id,
        },
      });
    });
  }
  /** The caller holds the locks of the proposal and of the list it changes. */
  private async publish(tx: Tx, row: Prisma.PublicListProposalGetPayload<object>, actorId: string) {
    if (row.authorId && (await activeRestriction(tx, row.authorId, 'MUTE')))
      throw new ConflictException(
        'Das Konto, von dem der Vorschlag stammt, darf gerade nichts veröffentlichen.',
      );
    const { language, texts } = wordingOf(row);
    if (row.kind === 'OFFICIAL') await this.assertTitlesFree(tx, texts, row.listId);
    const known = await loadTitles(tx, entriesOf(row.items), 'en');
    const entries = entriesOf(row.items).filter((entry) => known.has(publishedListEntryKey(entry)));
    if (entries.length < PUBLISHED_LIST_LIMITS.minItems)
      throw new ConflictException('Zu viele Titel dieser Liste gibt es nicht mehr im Katalog.');
    const content = { language, texts, ranked: row.ranked, tags: row.tags };
    // The thread shows the texts of the list to each reader; stored is the English version.
    const english = textFor(row, 'en');
    const post = { title: english.title, body: english.description };
    const authorId = row.kind === 'COMMUNITY' ? row.authorId : null;
    let listId = row.listId;
    if (listId) {
      const list = await tx.publicList.update({
        where: { id: listId },
        data: {
          ...content,
          version: { increment: 1 },
          changedAt: new Date(),
          // From now on it belongs to nobody. Address, votes, comments and saves stay.
          ...(row.promotion
            ? { kind: 'OFFICIAL', authorId: null, customListId: null, bookListId: null }
            : {}),
        },
      });
      if (list.postId)
        await tx.communityPost.update({
          where: { id: list.postId },
          data: { ...post, ...(row.promotion ? { authorId: null } : {}) },
        });
    } else {
      const communityId = await this.community(tx);
      const list = await tx.publicList.create({
        data: {
          ...content,
          kind: row.kind,
          author: authorId ? { connect: { id: authorId } } : undefined,
          customList: row.customListId ? { connect: { id: row.customListId } } : undefined,
          bookList: row.bookListId ? { connect: { id: row.bookListId } } : undefined,
          post: { create: { ...post, communityId, authorId } },
        },
        select: { id: true },
      });
      await tx.community.update({
        where: { id: communityId },
        data: { postCount: { increment: 1 } },
      });
      listId = list.id;
    }
    await this.setItems(tx, listId, entries);
    await tx.publicListProposal.update({
      where: { id: row.id },
      data: { status: 'APPROVED', listId, decidedAt: new Date(), decisionReason: '' },
    });
    await this.notice(tx, row, actorId, 'PUBLISHED');
  }
  /**
   * Takes a list down: moderation with a reason, or its author. The discussion goes with it, and
   * so do open proposals for the list.
   */
  async archive(viewer: Viewer, id: string, reason: string | null) {
    await this.write(async (tx) => {
      const list = await this.lockList(tx, id);
      const own = reason === null;
      if (!list || (own && list.authorId !== viewer.userId)) throw new NotFoundException(NOT_FOUND);
      if (list.status !== 'PUBLISHED')
        throw new ConflictException('Diese Liste ist nicht veröffentlicht.');
      const now = new Date();
      await tx.publicList.update({ where: { id }, data: { status: 'ARCHIVED' } });
      if (list.postId) {
        await tx.communityPost.update({
          where: { id: list.postId },
          data: own ? { deletedAt: now, body: '', pinnedAt: null } : { removedAt: now },
        });
        if (list.post && !list.post.removedAt && !list.post.deletedAt)
          await tx.community.update({
            where: { id: await this.community(tx) },
            data: { postCount: { decrement: 1 } },
          });
      }
      const open = await tx.publicListProposal.findMany({
        where: { listId: id, status: { in: OPEN } },
        select: { id: true },
      });
      for (const proposal of open) {
        await tx.publicListProposal.update({
          where: { id: proposal.id },
          data: {
            status: own ? 'WITHDRAWN' : 'REJECTED',
            decisionReason: reason ?? '',
            decidedAt: now,
          },
        });
        await syncListTicket(tx, proposal.id, {
          actorId: viewer.userId,
          action: 'Liste nicht mehr veröffentlicht',
        });
      }
      if (!own && list.authorId) {
        const last = await tx.publicListProposal.findFirst({
          where: { listId: id, authorId: list.authorId, status: 'APPROVED' },
          orderBy: { decidedAt: 'desc' },
          select: { id: true, authorId: true },
        });
        if (last) {
          await tx.publicListProposal.update({
            where: { id: last.id },
            data: { decisionReason: reason },
          });
          await this.notice(tx, last, viewer.userId, 'ARCHIVED');
        }
      }
      await tx.auditEvent.create({
        data: {
          userId: viewer.userId,
          action: 'lists.' + (own ? 'withdraw' : 'archive') + ':' + id,
        },
      });
    });
  }
}
