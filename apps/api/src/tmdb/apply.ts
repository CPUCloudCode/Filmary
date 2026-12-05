import type { Prisma } from '@filmary/database';
import { TmdbError } from '@filmary/metadata';
import {
  fields,
  emptyState,
  remoteRating,
  sameState,
  direction,
  type AccountState,
  type Snapshot,
} from './merge.js';
import { digest, reviewFingerprint, planSchema, progressSchema, type Plan } from './plan.js';
import type { SyncContext } from './sync-context.js';

type Task = Prisma.TmdbSyncTaskGetPayload<object>;
export class StalePlan extends Error {
  constructor(readonly reason = 'CHANGED_AFTER_PREVIEW') {
    super(reason);
  }
}
const localState = (
  row: { rating: number | null; favorite: boolean; status: string | null } | null,
): AccountState => ({
  rating: row?.rating ?? null,
  favorite: row?.favorite ?? false,
  watchlist: row?.status === 'PLANNING',
});
async function checkLocal(context: SyncContext, plan: Plan) {
  const row = await context.db.userMediaEntry.findUnique({
    where: { userId_mediaId: { userId: context.run.userId, mediaId: plan.mediaId } },
  });
  if (
    (row?.id ?? null) !== plan.entryId ||
    (row?.updatedAt.toISOString() ?? null) !== plan.entryAt ||
    !sameState(localState(row), plan.local)
  )
    throw new StalePlan();
  if (plan.review) {
    const review = await context.db.review.findUnique({
      where: { authorId_mediaId: { authorId: context.run.userId, mediaId: plan.mediaId } },
    });
    if (
      (review?.id ?? null) !== plan.review.localId ||
      (review?.updatedAt.toISOString() ?? null) !== plan.review.localAt ||
      (review && (review.published || review.hiddenAt || review.visibility !== 'PRIVATE'))
    )
      throw new StalePlan('REVIEW_EDITED');
  }
  return row;
}

/** Every acknowledged external write is durable. A retry first reads TMDB to reconcile an unknown outcome. */
export async function applyTask(context: SyncContext, task: Task) {
  const { db, run, client, session } = context;
  const plan = planSchema.parse(task.plan);
  const progress = progressSchema.parse(task.progress);
  const saveProgress = async () => {
    await context.assertActive(true);
    await db.tmdbSyncTask.update({ where: { id: task.id }, data: { progress: { ...progress } } });
  };
  const type = task.type === 'MOVIE' ? 'movie' : 'tv';
  const id = Number(task.externalId);
  if (plan.review) {
    await context.assertActive();
    let source: Awaited<ReturnType<typeof client.reviewDetails>>;
    try {
      source = await client.reviewDetails(plan.review.sourceId);
    } catch (error) {
      if (error instanceof TmdbError && error.status === 404) throw new StalePlan('REVIEW_EDITED');
      throw error;
    }
    if (
      source.id !== plan.review.sourceId ||
      source.media_id !== id ||
      source.media_type !== type ||
      source.author_details.username !== context.username ||
      digest(source.content) !== plan.review.hash
    )
      throw new StalePlan('REVIEW_EDITED');
  }
  const changed = !sameState(plan.local, plan.next);
  const outgoing = Object.keys(plan.push).length > 0;
  const remote =
    changed || outgoing || progress.restoreWatchlist !== undefined
      ? await client.state(type, id, session)
      : { ...plan.remote };
  const desired: AccountState = {
    ...plan.remote,
    ...plan.push,
    rating: 'rating' in plan.push ? remoteRating(plan.push.rating ?? null) : plan.remote.rating,
  };
  // A rating write can implicitly remove watchlist membership. Persist its restoration intent first.
  const hasRatingWrite = 'rating' in plan.push && plan.push.rating !== null;
  const relevant = new Set([...plan.tracked, ...(hasRatingWrite ? (['watchlist'] as const) : [])]);
  const repairPending = async () => {
    if (
      !hasRatingWrite ||
      !progress.restoreWatchlist ||
      progress.acknowledged.includes('watchlist')
    )
      return;
    await context.assertActive(true);
    const current = await client.state(type, id, session);
    if (!current.watchlist && current.rating === desired.rating) {
      await context.assertActive(true);
      await client.set(run.tmdbUserId, session, type, id, 'watchlist', true);
      progress.acknowledged.push('watchlist');
      await saveProgress();
    }
  };
  if (hasRatingWrite && progress.restoreWatchlist === undefined) {
    progress.restoreWatchlist = desired.watchlist;
    await saveProgress();
  }
  for (const field of fields) {
    if (!relevant.has(field)) continue;
    if (progress.acknowledged.includes(field)) {
      if (remote[field] !== desired[field]) throw new StalePlan();
    } else {
      const canBeOurUnacknowledgedWrite =
        task.attempts > 0 && field in plan.push && remote[field] === desired[field];
      const canBeRatingSideEffect =
        task.attempts > 0 && hasRatingWrite && field === 'watchlist' && !remote.watchlist;
      if (
        remote[field] !== plan.remote[field] &&
        !canBeOurUnacknowledgedWrite &&
        !canBeRatingSideEffect
      )
        throw new StalePlan();
    }
  }
  try {
    await checkLocal(context, plan);
  } catch (error) {
    // Finish only our pending side-effect repair before abandoning a concurrently edited title.
    if (
      task.attempts > 0 &&
      hasRatingWrite &&
      progress.restoreWatchlist &&
      !remote.watchlist &&
      !progress.acknowledged.includes('watchlist')
    ) {
      await context.assertActive();
      await client.set(run.tmdbUserId, session, type, id, 'watchlist', true);
      progress.acknowledged.push('watchlist');
      await saveProgress();
    }
    throw error;
  }
  try {
    for (const field of ['rating', 'favorite', 'watchlist'] as const) {
      const restore = field === 'watchlist' && progress.restoreWatchlist !== undefined;
      if (!(field in plan.push) && !restore) continue;
      if (progress.acknowledged.includes(field)) continue;
      const value = field === 'watchlist' && restore ? progress.restoreWatchlist! : desired[field];
      // Even a failed network call may have reached TMDB: writing absolute values makes retry idempotent.
      if (
        remote[field] !== value ||
        (field === 'watchlist' && hasRatingWrite && task.attempts === 0)
      ) {
        await context.assertActive();
        await checkLocal(context, plan);
        await client.set(
          run.tmdbUserId,
          session,
          type,
          id,
          field,
          field === 'rating' ? (value === null ? null : Number(value) / 10) : value,
        );
        Object.assign(remote, { [field]: value });
        if (field === 'rating' && hasRatingWrite) remote.watchlist = false;
      }
      progress.acknowledged.push(field);
      await saveProgress();
    }
  } catch (error) {
    await repairPending().catch(() => undefined);
    throw error;
  }
  // Transactional CAS: local edits, review drafts, baseline and completed task are committed together.
  await context.assertActive();
  await db.$transaction(async (tx) => {
    await context.assertActive();
    const current = await tx.userMediaEntry.findUnique({
      where: { userId_mediaId: { userId: run.userId, mediaId: plan.mediaId } },
    });
    if (
      (current?.id ?? null) !== plan.entryId ||
      (current?.updatedAt.toISOString() ?? null) !== plan.entryAt ||
      !sameState(localState(current), plan.local)
    )
      throw new StalePlan();
    if (changed) {
      const status =
        current?.status && current.status !== 'PLANNING'
          ? current.status
          : plan.next.watchlist
            ? 'PLANNING'
            : null;
      if (current) {
        const result = await tx.userMediaEntry.updateMany({
          where: {
            id: current.id,
            updatedAt: current.updatedAt,
            rating: current.rating,
            favorite: current.favorite,
            status: current.status,
          },
          data: { rating: plan.next.rating, favorite: plan.next.favorite, status },
        });
        if (result.count !== 1) throw new StalePlan();
      } else if (plan.next.rating !== null || plan.next.favorite || plan.next.watchlist) {
        await tx.userMediaEntry.create({
          data: {
            userId: run.userId,
            mediaId: plan.mediaId,
            rating: plan.next.rating,
            favorite: plan.next.favorite,
            status,
            visibility: 'PRIVATE',
          },
        });
      }
    }
    const snapshot: Snapshot = plan.previous
      ? structuredClone(plan.previous)
      : { local: emptyState(), remote: emptyState(), tracked: [] };
    for (const field of plan.tracked) {
      Object.assign(snapshot.local, { [field]: plan.next[field] });
      Object.assign(snapshot.remote, { [field]: remote[field] });
      const mode = direction(context.settings, field);
      if (mode !== 'OFF') snapshot.directions = { ...snapshot.directions, [field]: mode };
    }
    snapshot.tracked = [...new Set([...(snapshot.tracked ?? fields), ...plan.tracked])];
    if (plan.review) {
      const review = await tx.review.findUnique({
        where: { authorId_mediaId: { authorId: run.userId, mediaId: plan.mediaId } },
      });
      if (
        (review?.id ?? null) !== plan.review.localId ||
        (review?.updatedAt.toISOString() ?? null) !== plan.review.localAt ||
        (review && (review.published || review.hiddenAt || review.visibility !== 'PRIVATE'))
      )
        throw new StalePlan('REVIEW_EDITED');
      if (review) {
        const result = await tx.review.updateMany({
          where: {
            id: review.id,
            updatedAt: review.updatedAt,
            body: review.body,
            published: false,
            visibility: 'PRIVATE',
            hiddenAt: null,
          },
          data: { body: plan.review.body },
        });
        if (result.count !== 1) throw new StalePlan('REVIEW_EDITED');
      } else
        await tx.review.create({
          data: {
            authorId: run.userId,
            mediaId: plan.mediaId,
            title: plan.review.title,
            body: plan.review.body,
            spoiler: true,
            visibility: 'PRIVATE',
            published: false,
          },
        });
      const imported = await tx.review.findUniqueOrThrow({
        where: { authorId_mediaId: { authorId: run.userId, mediaId: plan.mediaId } },
      });
      snapshot.review = { sourceId: plan.review.sourceId, hash: reviewFingerprint(imported) };
    }
    await tx.tmdbSyncItem.upsert({
      where: { userId_mediaId: { userId: run.userId, mediaId: plan.mediaId } },
      create: { userId: run.userId, mediaId: plan.mediaId, snapshot },
      update: { snapshot },
    });
    await context.assertActive();
    await tx.tmdbSyncTask.update({
      where: { id: task.id },
      data: { status: 'APPLIED', progress: { ...progress }, error: plan.reason },
    });
  });
}
