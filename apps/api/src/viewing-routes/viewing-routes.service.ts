import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import {
  VIEWING_ROUTE_LIMITS,
  viewingRoutes,
  type ViewingRouteCreateInput,
  type ViewingRouteDetail,
  type ViewingRouteItem,
  type ViewingRouteList,
  type ViewingRouteProposal,
  type ViewingRouteProposalList,
  type ViewingRouteStatus,
  type ViewingRouteUpdateInput,
  type ViewingRouteVerdict,
  type ViewingRoutesForTitle,
  type viewingRouteVoteInput,
} from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import { CatalogService } from '../catalog/catalog.module.js';
import { settingsOf } from '../notifications/notifications.module.js';
import { DB, type PrismaClient } from '../platform.js';
import {
  textFor,
  wordingContains,
  wordingSelect,
  type WordingRow,
} from '../public-lists/wording.js';
import { refSelect, toRef } from '../users/access.js';
import { activeRestriction, assertCanPublish } from '../users/sanctions.js';
import { routeTally } from './rules.js';
import { editorialItems, fillRoutes, routeOf, routeWording } from './steps.js';

const PAGE = 12;
const QUEUE_PAGE = 20;
/** Routes of each kind on the page of a title. */
const ON_TITLE = 12;
const OPEN: ViewingRouteStatus[] = ['PENDING', 'CHANGES_REQUESTED'];
/** Statuses a route only reaches by having been published. */
const SUCCESSOR: ViewingRouteStatus[] = ['APPROVED', 'SUPERSEDED', 'ARCHIVED'];
const NOT_FOUND = 'Sichtungsroute nicht gefunden.';
const OUTDATED =
  'Die Route, die dieser Vorschlag ersetzt, hat sich inzwischen geändert. Bitte Änderungen anfordern, damit der Vorschlag auf der aktuellen Fassung aufbaut.';

const include = {
  author: { select: refSelect },
  reviews: { include: { reviewer: { select: refSelect } }, orderBy: { createdAt: 'asc' } },
} as const satisfies Prisma.ViewingRouteInclude;
type Row = Prisma.ViewingRouteGetPayload<{ include: { author: (typeof include)['author'] } }>;
type FullRow = Prisma.ViewingRouteGetPayload<{ include: typeof include }>;
type Tx = Prisma.TransactionClient;
export interface Viewer {
  userId: string;
  admin: boolean;
  moderator: boolean;
}
const reviews = (viewer: Viewer | null) => !!viewer && (viewer.admin || viewer.moderator);
const routeId = (value: string) => {
  if (!z.uuid().safeParse(value).success) throw new NotFoundException(NOT_FOUND);
  return value;
};

const columns = ({
  goal,
  language,
  texts,
  steps,
}: Pick<ViewingRouteCreateInput, 'goal' | 'language' | 'texts' | 'steps'>) => ({
  language,
  texts,
  steps,
  goalId: goal.mediaId,
  goalSeason: goal.season,
  goalNotes: goal.notes,
});

@Injectable()
export class ViewingRoutesService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  /* ───────────── Reading ───────────── */

  private async items(rows: Row[], userId: string | null, language: string) {
    const routes = await fillRoutes(
      this.db,
      rows.map((row) => routeOf(row, language)),
      userId,
      language,
    );
    return rows.map((row, index): ViewingRouteItem => {
      const text = textFor(row, language);
      return {
        id: row.id,
        official: false,
        title: text.title,
        description: text.description,
        sourceUrl: text.sourceUrl,
        textLanguage: text.language,
        version: row.version,
        publishedAt: row.publishedAt?.toISOString() ?? null,
        author: row.author ? toRef(row.author) : null,
        ...routes[index]!,
      };
    });
  }
  /** Published routes: the editorial ones first, then those of members, newest first. */
  async list(
    page: number,
    q: string,
    userId: string | null,
    language: string,
  ): Promise<ViewingRouteList> {
    const needle = q.toLocaleLowerCase();
    const [editorial, rows] = await Promise.all([
      page === 1
        ? editorialItems(
            this.db,
            this.catalog,
            viewingRoutes.filter((route) => route.title.toLocaleLowerCase().includes(needle)),
            userId,
            language,
          )
        : [],
      this.db.viewingRoute.findMany({
        where: { status: 'APPROVED', ...(q ? wordingContains(q) : {}) },
        orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * PAGE,
        take: PAGE + 1,
        include: { author: include.author },
      }),
    ]);
    return {
      items: [...editorial, ...(await this.items(rows.slice(0, PAGE), userId, language))],
      nextPage: rows.length > PAGE ? page + 1 : null,
    };
  }
  /** Published routes that lead to a title, and those that pass it on the way elsewhere. */
  async forTitle(
    id: string,
    userId: string | null,
    language: string,
  ): Promise<ViewingRoutesForTitle> {
    const mediaId = z.uuid().safeParse(id).data;
    if (!mediaId) throw new NotFoundException('Titel nicht gefunden.');
    const [reference, leading, passing] = await Promise.all([
      this.db.externalReference.findFirst({
        where: { mediaId, provider: 'tmdb' },
        select: { type: true, externalId: true },
      }),
      this.db.viewingRoute.findMany({
        where: { status: 'APPROVED', goalId: mediaId },
        orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
        take: ON_TITLE,
        include: { author: include.author },
      }),
      this.db.viewingRoute.findMany({
        where: {
          status: 'APPROVED',
          goalId: { not: mediaId },
          steps: { array_contains: [{ mediaId }] },
        },
        orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
        take: ON_TITLE,
        select: { id: true, ...wordingSelect },
      }),
    ]);
    const names = (tmdbId: string, type: string) =>
      tmdbId === reference?.externalId && type === reference.type;
    const toHere = viewingRoutes.filter(({ goal }) => names(goal.tmdbId, goal.type));
    const past = viewingRoutes.filter(
      (route) =>
        !toHere.includes(route) &&
        route.steps.some(({ tmdbId, kind }) => names(tmdbId, kind === 'movie' ? 'MOVIE' : 'TV')),
    );
    return {
      leading: [
        ...(await editorialItems(this.db, this.catalog, toHere, userId, language)),
        ...(await this.items(leading, userId, language)),
      ],
      passing: [
        ...past.map((route) => ({ id: route.id, title: route.title, textLanguage: 'en' as const })),
        ...passing.map((row) => {
          const text = textFor(row, language);
          return { id: row.id, title: text.title, textLanguage: text.language };
        }),
      ],
    };
  }
  /** Own proposals of a member, or the review queue (oldest first). */
  async proposals(
    page: number,
    language: string,
    authorId?: string,
  ): Promise<ViewingRouteProposalList> {
    const rows = await this.db.viewingRoute.findMany({
      where: authorId ? { authorId } : { status: 'PENDING' },
      orderBy: authorId
        ? [{ createdAt: 'desc' }, { id: 'asc' }]
        : [{ submittedAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * QUEUE_PAGE,
      take: QUEUE_PAGE + 1,
      include,
    });
    return {
      items: rows.slice(0, QUEUE_PAGE).map((row): ViewingRouteProposal => ({
        id: row.id,
        title: textFor(row, language).title,
        status: row.status as ViewingRouteStatus,
        steps: (row.steps as unknown[]).length,
        author: row.author ? toRef(row.author) : null,
        change: row.replacesId !== null,
        approvals: routeTally(row, row.reviews).approvals,
        decisionReason: row.decisionReason,
        submittedAt: row.submittedAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      nextPage: rows.length > QUEUE_PAGE ? page + 1 : null,
    };
  }
  /** Published routes are public; proposals and what moderation took down are not. */
  async detail(id: string, viewer: Viewer | null, language: string): Promise<ViewingRouteDetail> {
    const editorial = viewingRoutes.find((route) => route.id === id);
    if (editorial) {
      const [route] = await editorialItems(
        this.db,
        this.catalog,
        [editorial],
        viewer?.userId ?? null,
        language,
      );
      return {
        route: route!,
        wording: null,
        status: 'APPROVED',
        revision: 1,
        decisionReason: '',
        replaces: null,
        outdated: false,
        replacedBy: null,
        reviews: [],
        approvals: { admins: 0, moderators: 0 },
        mine: false,
        canEdit: false,
        canReview: false,
        canArchive: false,
        canPropose: false,
      };
    }
    const row: FullRow | null = await this.db.viewingRoute.findUnique({
      where: { id: routeId(id) },
      include,
    });
    const mine = !!row && !!viewer && row.authorId === viewer.userId;
    const inside = mine || reviews(viewer);
    if (!row || (!inside && row.status !== 'APPROVED' && row.status !== 'SUPERSEDED'))
      throw new NotFoundException(NOT_FOUND);
    const [previous, successor] = await Promise.all([
      row.replacesId
        ? this.db.viewingRoute.findUnique({
            where: { id: row.replacesId },
            include: { author: include.author },
          })
        : null,
      row.status === 'SUPERSEDED' ? this.current(this.db, row.id) : null,
    ]);
    // An archived predecessor stays internal.
    const shown = previous && (inside || previous.status !== 'ARCHIVED') ? [row, previous] : [row];
    const [route, replaces] = await this.items(shown, viewer?.userId ?? null, language);
    const status = row.status as ViewingRouteStatus;
    const open = OPEN.includes(status);
    return {
      route: route!,
      wording: routeWording(row),
      status,
      revision: row.revision,
      decisionReason: inside ? row.decisionReason : '',
      replaces: replaces && previous ? { ...replaces, wording: routeWording(previous) } : null,
      outdated: open && !!previous && previous.status !== 'APPROVED',
      replacedBy: successor && { id: successor.id, title: textFor(successor, language).title },
      reviews: inside
        ? row.reviews.map((review) => ({
            reviewer: toRef(review.reviewer),
            role: review.admin ? 'ADMIN' : 'MODERATOR',
            verdict: review.verdict as ViewingRouteVerdict,
            comment: review.comment,
            createdAt: review.createdAt.toISOString(),
            current: review.revision === row.revision,
          }))
        : [],
      approvals: inside ? routeTally(row, row.reviews).approvals : { admins: 0, moderators: 0 },
      mine,
      canEdit: mine && open,
      canReview: status === 'PENDING' && reviews(viewer) && (!mine || !!viewer?.admin),
      canArchive: status === 'APPROVED' && reviews(viewer),
      canPropose: status === 'APPROVED' && !!viewer,
    };
  }
  /** The approved route at the end of a chain of versions, if there still is one. */
  private async current(db: Tx, id: string) {
    let next: string | null = id;
    for (let hop = 0; next && hop < 100; hop++) {
      const row: ({ id: string; status: string } & WordingRow) | null =
        await db.viewingRoute.findFirst({
          where: { replacesId: next, status: { in: SUCCESSOR } },
          select: { id: true, status: true, ...wordingSelect },
        });
      if (row?.status === 'APPROVED') return row;
      next = row?.status === 'SUPERSEDED' ? row.id : null;
    }
    return null;
  }

  /* ───────────── Proposing ───────────── */

  /** Goal and steps name titles, seasons and episodes the catalog knows. */
  private async check(input: Pick<ViewingRouteCreateInput, 'goal' | 'steps'>) {
    const { goal } = input;
    const ids = [...new Set([goal, ...input.steps].map(({ mediaId }) => mediaId))];
    const media = new Map(
      (
        await this.db.media.findMany({
          where: { id: { in: ids } },
          select: { id: true, title: true, type: true },
        })
      ).map((row) => [row.id, row]),
    );
    const target = media.get(goal.mediaId);
    if (!target || (target.type === 'MOVIE' && goal.season !== null))
      throw new BadRequestException(
        'Das Ziel passt nicht zum Katalog. Bitte den Titel neu auswählen.',
      );
    if (goal.season !== null) {
      // A season that is only announced has no episodes yet, but routes may already lead to it.
      await this.catalog.ensureSeason(goal.mediaId, goal.season);
      if (!(await this.db.season.count({ where: { mediaId: goal.mediaId, number: goal.season } })))
        throw new BadRequestException(
          'Für „' + target.title + '“ gibt es im Katalog keine Staffel ' + goal.season + '.',
        );
    }
    const seasons = new Map<string, { mediaId: string; season: number; title: string }>();
    for (const step of input.steps) {
      const title = media.get(step.mediaId);
      if (!title || (title.type === 'MOVIE') !== (step.kind === 'movie'))
        throw new BadRequestException(
          'Ein Schritt passt nicht zum Katalog. Bitte den Titel neu auswählen.',
        );
      if (step.kind === 'season' || step.kind === 'episode')
        seasons.set(step.mediaId + ':' + step.season, {
          mediaId: step.mediaId,
          season: step.season,
          title: title.title,
        });
    }
    // One after the other: a long route must not burst through the TMDB budget.
    const known = new Map<string, Set<number>>();
    for (const [key, { mediaId, season, title }] of seasons) {
      await this.catalog.ensureSeason(mediaId, season);
      const episodes = await this.db.episode.findMany({
        where: { season: { mediaId, number: season } },
        select: { number: true },
      });
      if (!episodes.length)
        throw new BadRequestException(
          'Für „' + title + '“, Staffel ' + season + ' gibt es keine Folgen im Katalog.',
        );
      known.set(key, new Set(episodes.map(({ number }) => number)));
    }
    for (const step of input.steps)
      if (
        step.kind === 'episode' &&
        !known.get(step.mediaId + ':' + step.season)!.has(step.episode)
      )
        throw new BadRequestException(
          '„' +
            media.get(step.mediaId)!.title +
            '“: Folge ' +
            step.episode +
            ' gibt es in Staffel ' +
            step.season +
            ' nicht.',
        );
  }
  async create(userId: string, input: ViewingRouteCreateInput) {
    await assertCanPublish(this.db, userId);
    await this.check(input);
    const { replacesId, ...content } = input;
    return this.db.$transaction(async (tx) => {
      // Serializes the submissions of one member, so the limits hold.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      const [open, recent, replaced] = await Promise.all([
        tx.viewingRoute.count({ where: { authorId: userId, status: { in: OPEN } } }),
        tx.viewingRoute.count({
          where: { authorId: userId, createdAt: { gt: new Date(Date.now() - 86_400_000) } },
        }),
        replacesId ? tx.viewingRoute.findUnique({ where: { id: replacesId } }) : null,
      ]);
      if (open >= VIEWING_ROUTE_LIMITS.open)
        throw new HttpException(
          'Du hast schon ' + VIEWING_ROUTE_LIMITS.open + ' offene Routenvorschläge.',
          429,
        );
      if (recent >= VIEWING_ROUTE_LIMITS.perDay)
        throw new HttpException(
          'Maximal ' + VIEWING_ROUTE_LIMITS.perDay + ' Routenvorschläge pro Tag.',
          429,
        );
      if (replacesId && replaced?.status !== 'APPROVED')
        throw new ConflictException('Diese Route gibt es so nicht mehr. Bitte neu laden.');
      const { id } = await tx.viewingRoute.create({
        data: {
          ...columns(content),
          authorId: userId,
          replacesId,
          version: (replaced?.version ?? 0) + 1,
        },
        select: { id: true },
      });
      return { id };
    });
  }
  /** Saving is a new revision: earlier approvals no longer count. */
  async update(userId: string, id: string, input: ViewingRouteUpdateInput) {
    await assertCanPublish(this.db, userId);
    await this.check(input);
    const { revision, ...content } = input;
    await this.db.$transaction(async (tx) => {
      const row = await this.lock(tx, id);
      if (!row || row.authorId !== userId) throw new NotFoundException(NOT_FOUND);
      if (!OPEN.includes(row.status as ViewingRouteStatus))
        throw new ConflictException('Dieser Vorschlag ist schon abgeschlossen.');
      if (row.revision !== revision)
        throw new ConflictException('Der Vorschlag wurde inzwischen geändert. Bitte neu laden.');
      // Follows the route it builds on; without a published version left it stands on its own.
      let base = row.replacesId
        ? await tx.viewingRoute.findUnique({ where: { id: row.replacesId } })
        : null;
      if (base && base.status !== 'APPROVED') {
        const next = await this.current(tx, base.id);
        base = next && (await tx.viewingRoute.findUnique({ where: { id: next.id } }));
      }
      await tx.viewingRoute.update({
        where: { id },
        data: {
          ...columns(content),
          replacesId: base?.id ?? null,
          version: (base?.version ?? 0) + 1,
          status: 'PENDING',
          revision: { increment: 1 },
          decisionReason: '',
          ...(row.status === 'CHANGES_REQUESTED' ? { submittedAt: new Date() } : {}),
        },
      });
    });
    return { id };
  }
  async withdraw(userId: string, id: string) {
    const result = await this.db.viewingRoute.updateMany({
      where: { id: routeId(id), authorId: userId, status: { in: OPEN } },
      data: { status: 'WITHDRAWN' },
    });
    if (!result.count) throw new NotFoundException('Offener Vorschlag nicht gefunden.');
  }

  /* ───────────── Moderation ───────────── */

  private async lock(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM "ViewingRoute" WHERE id = ${routeId(id)}::uuid FOR UPDATE`;
    return tx.viewingRoute.findUnique({ where: { id } });
  }
  private async notice(
    tx: Tx,
    route: { id: string; authorId: string | null },
    actorId: string,
    event: 'PUBLISHED' | 'CHANGES_REQUESTED' | 'REJECTED' | 'ARCHIVED',
  ) {
    if (!route.authorId || route.authorId === actorId) return;
    const recipient = await tx.user.findUnique({
      where: { id: route.authorId },
      select: { notificationSettings: true },
    });
    if (!recipient || !settingsOf(recipient.notificationSettings).ROUTE_PROPOSAL.app) return;
    await tx.notification.create({
      data: {
        userId: route.authorId,
        actorId,
        type: 'ROUTE_PROPOSAL',
        routeId: route.id,
        proposalEvent: event,
      },
    });
  }
  async vote(viewer: Viewer, id: string, input: z.infer<typeof viewingRouteVoteInput>) {
    await this.db.$transaction(async (tx) => {
      const row = await this.lock(tx, id);
      if (!row) throw new NotFoundException(NOT_FOUND);
      if (row.status !== 'PENDING')
        throw new ConflictException('Der Vorschlag ist gerade nicht in Prüfung.');
      if (row.authorId === viewer.userId && !viewer.admin)
        throw new ForbiddenException('Eigene Vorschläge prüfen andere.');
      if (row.revision !== input.revision)
        throw new ConflictException('Der Vorschlag wurde inzwischen geändert. Bitte neu laden.');
      const review = { verdict: input.verdict, comment: input.comment, admin: viewer.admin };
      const key = { routeId: id, reviewerId: viewer.userId, revision: row.revision };
      await tx.viewingRouteReview.upsert({
        where: { routeId_reviewerId_revision: key },
        create: { ...key, ...review },
        update: { ...review, createdAt: new Date() },
      });
      const tally = routeTally(
        row,
        await tx.viewingRouteReview.findMany({ where: { routeId: id } }),
      );
      if (input.verdict === 'REQUEST_CHANGES') {
        await tx.viewingRoute.update({
          where: { id },
          data: { status: 'CHANGES_REQUESTED', decisionReason: input.comment },
        });
        await this.notice(tx, row, viewer.userId, 'CHANGES_REQUESTED');
      } else if (input.verdict === 'REJECT' && tally.rejected) {
        await tx.viewingRoute.update({
          where: { id },
          data: { status: 'REJECTED', decisionReason: input.comment },
        });
        await this.notice(tx, row, viewer.userId, 'REJECTED');
      } else if (input.verdict === 'APPROVE') {
        if (row.replacesId && (await this.lock(tx, row.replacesId))?.status !== 'APPROVED')
          throw new ConflictException(OUTDATED);
        if (tally.approved) await this.publish(tx, row, viewer.userId);
      }
      await tx.auditEvent.create({
        data: {
          userId: viewer.userId,
          action: 'routes.review-' + input.verdict.toLowerCase() + ':' + id,
        },
      });
    });
  }
  /** The caller holds the locks of the proposal and of the route it replaces. */
  private async publish(
    tx: Tx,
    row: { id: string; authorId: string | null; replacesId: string | null },
    actorId: string,
  ) {
    if (row.authorId && (await activeRestriction(tx, row.authorId, 'MUTE')))
      throw new ConflictException(
        'Das Konto, von dem der Vorschlag stammt, darf gerade nichts veröffentlichen.',
      );
    if (row.replacesId)
      await tx.viewingRoute.update({
        where: { id: row.replacesId },
        data: { status: 'SUPERSEDED' },
      });
    await tx.viewingRoute.update({
      where: { id: row.id },
      data: { status: 'APPROVED', publishedAt: new Date(), decisionReason: '' },
    });
    await this.notice(tx, row, actorId, 'PUBLISHED');
  }
  async archive(viewer: Viewer, id: string, reason: string) {
    await this.db.$transaction(async (tx) => {
      const row = await this.lock(tx, id);
      if (!row) throw new NotFoundException(NOT_FOUND);
      if (row.status !== 'APPROVED')
        throw new ConflictException('Diese Route ist nicht veröffentlicht.');
      await tx.viewingRoute.update({
        where: { id },
        data: { status: 'ARCHIVED', decisionReason: reason },
      });
      await this.notice(tx, row, viewer.userId, 'ARCHIVED');
      await tx.auditEvent.create({
        data: { userId: viewer.userId, action: 'routes.archive:' + id },
      });
    });
  }
}
