import type { TmdbSyncSummary } from '@taleshelf/contracts';
import { persistTitle, TmdbError } from '@taleshelf/metadata';
import {
  direction,
  emptyState,
  fields,
  planAccountState,
  sameState,
  snapshotSchema,
  type AccountState,
} from './merge.js';
import { digest, reviewFingerprint, type Plan } from './plan.js';
import { countByField, countByType, emptySummary, type SyncContext } from './sync-context.js';

/** Reject unstable, duplicated or incomplete pagination before deriving any absent values. */
export async function readRemote(context: SyncContext) {
  const { client, settings, run, session } = context;
  const items = new Map<string, { type: 'MOVIE' | 'TV'; id: number; state: AccountState }>();
  for (const type of ['MOVIE', 'TV'] as const)
    for (const [category, field] of [
      ['rated', 'rating'],
      ['favorite', 'favorite'],
      ['watchlist', 'watchlist'],
    ] as const) {
      if (
        direction(settings, field) === 'OFF' &&
        !(field === 'watchlist' && direction(settings, 'rating') !== 'OFF')
      )
        continue;
      const seen = new Set<number>();
      let expected = -1;
      let pages = -1;
      for (let page = 1; ; page++) {
        await context.assertActive();
        const data = await client.page(
          run.tmdbUserId,
          session,
          category,
          type === 'MOVIE' ? 'movies' : 'tv',
          page,
        );
        if (
          data.page !== page ||
          data.total_pages > 500 ||
          (expected >= 0 && (data.total_results !== expected || data.total_pages !== pages))
        )
          throw new Error('TMDB list changed while reading');
        expected = data.total_results;
        pages = data.total_pages;
        for (const result of data.results) {
          if (seen.has(result.id)) throw new Error('TMDB repeated a paginated title');
          seen.add(result.id);
          const key = type + ':' + result.id;
          const item = items.get(key) ?? { type, id: result.id, state: emptyState() };
          if (field === 'rating') {
            if (result.rating === undefined) throw new Error('TMDB rating missing');
            item.state.rating = Math.round(result.rating * 10);
          } else item.state[field] = true;
          items.set(key, item);
        }
        if (page >= pages) break;
      }
      if (seen.size !== expected) throw new Error('TMDB incomplete list');
    }
  return items;
}

async function ownReview(context: SyncContext, type: 'MOVIE' | 'TV', id: number, username: string) {
  const seen = new Set<string>();
  let expected = -1;
  let found: { id: string; content: string; updated_at?: string } | null = null;
  for (let page = 1; ; page++) {
    await context.assertActive();
    const data = await context.client.reviews(
      type === 'MOVIE' ? 'movie' : 'tv',
      id,
      page,
      context.settings.reviewLanguage,
    );
    if (
      data.page !== page ||
      data.total_pages > 500 ||
      (expected >= 0 && expected !== data.total_results)
    )
      throw new Error('TMDB review pagination changed');
    expected = data.total_results;
    for (const review of data.results) {
      if (seen.has(review.id)) throw new Error('TMDB duplicate review page');
      seen.add(review.id);
      // Display names are not identities. Only match the username verified by this TMDB session.
      if (
        review.author_details?.username === username &&
        (!found || (review.updated_at ?? '').localeCompare(found.updated_at ?? '') > 0)
      )
        found = review;
    }
    if (page >= data.total_pages) break;
  }
  if (seen.size !== expected) throw new Error('TMDB incomplete reviews');
  return found;
}

/** `extras`: what the list and episode rating step would change (counted beforehand). */
export async function prepareRun(
  context: SyncContext,
  username: string,
  extras?: TmdbSyncSummary['extras'],
) {
  const { db, run, settings } = context;
  await context.assertActive();
  // Preparation has no personal-data writes; after a restart rebuild a fresh, consistent preview.
  await db.tmdbSyncTask.deleteMany({ where: { runId: run.id } });
  const items = await readRemote(context);
  const snapshots = await db.tmdbSyncItem.findMany({
    where: { userId: run.userId },
    include: { media: { select: { references: true } } },
  });
  const entries = await db.userMediaEntry.findMany({
    where: { userId: run.userId },
    include: { media: { select: { references: true } } },
  });
  const byMedia = new Map(entries.map((row) => [row.mediaId, row]));
  const previous = new Map(
    snapshots.map((row) => [row.mediaId, snapshotSchema.safeParse(row.snapshot)]),
  );
  for (const item of [...snapshots, ...entries]) {
    const ref = item.media.references.find((ref) => ref.provider === 'tmdb');
    if (ref && !items.has(ref.type + ':' + ref.externalId))
      items.set(ref.type + ':' + ref.externalId, {
        type: ref.type,
        id: Number(ref.externalId),
        state: emptyState(),
      });
  }
  const summary = emptySummary();
  if (extras) summary.extras = extras;
  // What the account holds on TMDB; titles known only in TaleShelf carry an empty state.
  for (const item of items.values()) {
    if (item.state.rating !== null) summary.remote!.rating++;
    if (item.state.favorite) summary.remote!.favorite++;
    if (item.state.watchlist) summary.remote!.watchlist++;
  }
  let count = 0;
  let unavailableCount = 0;
  for (const item of items.values()) {
    await context.assertActive();
    const reference = await db.externalReference.findUnique({
      where: {
        provider_type_externalId: {
          provider: 'tmdb',
          type: item.type,
          externalId: String(item.id),
        },
      },
      include: { media: { select: { id: true, title: true } } },
    });
    let media = reference?.media;
    if (!media) {
      try {
        media = await persistTitle(
          db,
          item.type,
          await context.provider.detail(item.type, String(item.id)),
          context.language,
          context.region,
        );
      } catch (error) {
        if (error instanceof TmdbError && error.status === 404) {
          summary.skipped++;
          unavailableCount++;
          continue;
        }
        throw error;
      }
    }
    const entry = byMedia.get(media.id);
    const parsed = previous.get(media.id);
    const baseline = parsed?.success ? parsed.data : null;
    const local: AccountState = {
      rating: entry?.rating ?? null,
      favorite: entry?.favorite ?? false,
      watchlist: entry?.status === 'PLANNING',
    };
    const merged = planAccountState(
      local,
      item.state,
      baseline,
      settings,
      !!entry?.status && entry.status !== 'PLANNING',
    );
    const plan: Plan = {
      mediaId: media.id,
      entryId: entry?.id ?? null,
      entryAt: entry?.updatedAt.toISOString() ?? null,
      local,
      remote: item.state,
      ...merged,
      protectedStatus: !!entry?.status && entry.status !== 'PLANNING',
      previous: baseline,
      review: null,
      reason: null,
    };
    if (settings.importReviews) {
      const remote = await ownReview(context, item.type, item.id, username);
      if (remote) {
        const existing = await db.review.findUnique({
          where: { authorId_mediaId: { authorId: run.userId, mediaId: media.id } },
        });
        const canUpdate =
          settings.updateReviewDrafts &&
          existing &&
          !existing.published &&
          !existing.hiddenAt &&
          existing.visibility === 'PRIVATE' &&
          baseline?.review?.sourceId === remote.id &&
          baseline.review.hash === reviewFingerprint(existing);
        if (
          ((!existing && !baseline?.review) || canUpdate) &&
          (!existing || existing.body !== remote.content)
        ) {
          if (remote.content.length > 12000 || !remote.content.trim()) {
            plan.reason = 'REVIEW_LENGTH';
            summary.skipped++;
          } else
            plan.review = {
              sourceId: remote.id,
              title: media.title.slice(0, 120),
              body: remote.content,
              localId: existing?.id ?? null,
              localAt: existing?.updatedAt.toISOString() ?? null,
              hash: digest(remote.content),
            };
        }
      }
    }
    const changed = !sameState(local, plan.next);
    if (plan.conflicts.length) summary.conflicts++;
    else {
      if (
        changed &&
        !entry &&
        fields.some((field) => plan.next[field] !== null && plan.next[field] !== false)
      )
        countByType(summary, item.type, 'imported');
      else if (changed) countByType(summary, item.type, 'updated');
      if (Object.keys(plan.push).length) countByType(summary, item.type, 'pushed');
      countByField(summary, plan);
      if (plan.review) summary.reviews++;
      if (
        fields.some(
          (field) =>
            (local[field] !== null &&
              local[field] !== false &&
              (plan.next[field] === null || plan.next[field] === false)) ||
            (field in plan.push && (plan.push[field] === null || plan.push[field] === false)),
        )
      )
        summary.removals++;
      if (!changed && !Object.keys(plan.push).length && !plan.review) summary.unchanged++;
    }
    if (
      !changed &&
      !Object.keys(plan.push).length &&
      !plan.review &&
      !plan.conflicts.length &&
      !plan.reason
    )
      plan.reason = 'UNCHANGED';
    await context.assertActive();
    await db.tmdbSyncTask.create({
      data: {
        runId: run.id,
        type: item.type,
        externalId: String(item.id),
        title: media.title,
        plan,
        status: plan.conflicts.length ? 'CONFLICT' : 'PENDING',
      },
    });
    if (++count % 25 === 0)
      await db.tmdbSyncRun.updateMany({
        where: { id: run.id, status: 'PREPARING' },
        data: { summary: { ...summary } },
      });
  }
  await context.assertActive();
  await db.tmdbSyncRun.updateMany({
    where: { id: run.id, status: 'PREPARING' },
    data: {
      status: run.automatic ? 'RUNNING' : 'PREVIEW',
      summary: { ...summary },
      error: null,
      preparedAt: new Date(),
      unavailableCount,
    },
  });
}
