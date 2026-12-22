import { syncExtrasSummarySchema, type SyncExtrasSummary } from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import type { PrismaClient } from '../platform.js';

/**
 * Own lists and episode ratings, synced with Trakt or TMDB. Like the title data, both sides are
 * compared with their state after the last sync (`SyncEpisodeRating`, `SyncListLink.base`): a
 * one-sided change moves where the direction allows it, simultaneous changes follow the conflict
 * rule. Removals move only with "transfer removals"; whole lists are never deleted.
 */
export type Direction = 'OFF' | 'IMPORT' | 'EXPORT' | 'TWO_WAY';
export type Provider = 'trakt' | 'tmdb';
export interface ExtrasRules {
  episodeRatings: Direction;
  lists: Direction;
  /** First sync of an item (no baseline yet). */
  initial: 'MERGE' | 'TALESHELF' | 'REMOTE';
  conflict: 'TALESHELF' | 'REMOTE' | 'SKIP';
  removals: boolean;
}
/** Direction of a data kind: off when the kind or the whole sync is off, else override or mode. */
export function effectiveDirection(mode: string, enabled: boolean, override: string): Direction {
  if (!enabled || mode === 'OFF') return 'OFF';
  const value = override === 'INHERIT' ? mode : override;
  return ['IMPORT', 'EXPORT', 'TWO_WAY'].includes(value) ? (value as Direction) : 'OFF';
}
export const pulls = (direction: Direction) => direction === 'IMPORT' || direction === 'TWO_WAY';
export const pushes = (direction: Direction) => direction === 'EXPORT' || direction === 'TWO_WAY';

/** A rating as the provider stores it, in tenths (Trakt 10–100, TMDB 5–100). */
export interface RemoteEpisodeRating {
  show: string;
  season: number;
  episode: number;
  value: number;
}
export interface EpisodeRatingWrite {
  show: string;
  season: number;
  episode: number;
  /** Tenths; null removes the rating. */
  value: number | null;
}
export interface RemoteList {
  id: string;
  name: string;
  description: string;
  /** Movies and shows as "MOVIE:603" / "TV:1396"; other entries are left alone. */
  items: string[];
}
/** The provider refused a write (account limit, unknown list): kept as it was and reported. */
export class SyncRefused extends Error {}
export interface ExtrasAdapter {
  provider: Provider;
  /** Rating steps in tenths: 10 for whole points (Trakt), 5 for half points (TMDB). */
  precision: 5 | 10;
  episodeRatings(): Promise<RemoteEpisodeRating[]>;
  /** Returns the keys ("show:season:episode") the provider did not accept. */
  writeEpisodeRatings(rows: EpisodeRatingWrite[]): Promise<Set<string>>;
  lists(): Promise<RemoteList[]>;
  createList(name: string, description: string): Promise<string>;
  updateList(id: string, name: string, description: string): Promise<void>;
  /** Returns the keys the provider did not accept. */
  addItems(id: string, keys: string[]): Promise<Set<string>>;
  removeItems(id: string, keys: string[]): Promise<void>;
}
export interface ExtrasContext {
  db: PrismaClient;
  userId: string;
  rules: ExtrasRules;
  adapter: ExtrasAdapter;
  /** false: count what would happen (preview), write nothing. */
  apply: boolean;
  /** Taleshelf title for a TMDB id, imported from TMDB when needed; null if TMDB does not know it. */
  media(type: 'MOVIE' | 'TV', tmdb: string): Promise<string | null>;
  active(): Promise<void>;
}
export interface ExtrasResult {
  summary: SyncExtrasSummary;
  notes: string[];
}

const MAX_LISTS = 50;
const MAX_ITEMS = 2000;
const WRITE_BATCH = 100;
const episodeKey = (show: string, season: number, episode: number) =>
  show + ':' + season + ':' + episode;
const chunks = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

// ---------------------------------------------------------------------------------------------
// Planning (pure)

export interface RatingBaseline {
  local: number | null;
  remote: number | null;
  direction: string;
}
export type RatingDecision =
  | { action: 'NONE'; baseline: { local: number | null; remote: number | null } | null }
  | {
      action: 'PUSH';
      value: number | null;
      baseline: { local: number | null; remote: number | null };
    }
  | {
      action: 'PULL';
      value: number | null;
      baseline: { local: number | null; remote: number | null };
    }
  | { action: 'CONFLICT' }
  | { action: 'NOT_SEEN' };

/** Taleshelf score (1–100) in the provider's precision (tenths). */
export const roundRating = (value: number, precision: number) =>
  Math.min(100, Math.max(precision, Math.round(value / precision) * precision));

/**
 * One episode: Taleshelf score `local` (1–100), provider score `remote` (tenths) and the baseline.
 * A baseline written under another direction is ignored, so only additions move after a change.
 * `baseline: null` in a NONE decision removes the stored baseline (nothing on either side).
 */
export function planEpisodeRating(
  input: {
    local: number | null;
    remote: number | null;
    seen: boolean;
    baseline: RatingBaseline | null;
  },
  rules: ExtrasRules,
  precision: number,
): RatingDecision {
  const { local, remote, seen } = input;
  const direction = rules.episodeRatings;
  const base = input.baseline?.direction === direction ? input.baseline : null;
  const same =
    local === null ? remote === null : remote !== null && roundRating(local, precision) === remote;
  if (same) return { action: 'NONE', baseline: local === null ? null : { local, remote } };
  const localChanged = base ? base.local !== local : local !== null;
  const remoteChanged = base ? base.remote !== remote : remote !== null;
  let winner: 'LOCAL' | 'REMOTE' | null = null;
  if (localChanged && !remoteChanged) winner = 'LOCAL';
  else if (remoteChanged && !localChanged) winner = 'REMOTE';
  else if (localChanged && remoteChanged) {
    const policy = !base && rules.initial !== 'MERGE' ? rules.initial : rules.conflict;
    if (policy === 'TALESHELF') winner = 'LOCAL';
    else if (policy === 'REMOTE') winner = 'REMOTE';
    else return { action: 'CONFLICT' };
  }
  const keep = { action: 'NONE' as const, baseline: { local, remote } };
  if (winner === 'LOCAL') {
    if (!pushes(direction) || (local === null && !rules.removals)) return keep;
    const value = local === null ? null : roundRating(local, precision);
    return { action: 'PUSH', value, baseline: { local, remote: value } };
  }
  if (winner === 'REMOTE') {
    if (!pulls(direction) || (remote === null && !rules.removals)) return keep;
    if (remote !== null && !seen) return { action: 'NOT_SEEN' };
    return { action: 'PULL', value: remote, baseline: { local: remote, remote } };
  }
  return keep;
}

export type ItemBase = Record<string, [boolean, boolean]>;
export interface ListItemPlan {
  /** Titles to add to / remove from the Taleshelf list. */
  pullAdd: string[];
  pullRemove: string[];
  /** Titles to add to / remove from the remote list. */
  pushAdd: string[];
  pushRemove: string[];
  conflicts: string[];
  /** Baseline after the planned writes succeeded. */
  next: ItemBase;
}

/** Set comparison of one paired list; `base` is empty for a new pairing (adds only). */
export function planListItems(
  local: Set<string>,
  remote: Set<string>,
  base: ItemBase,
  rules: ExtrasRules,
  fresh: boolean,
): ListItemPlan {
  const plan: ListItemPlan = {
    pullAdd: [],
    pullRemove: [],
    pushAdd: [],
    pushRemove: [],
    conflicts: [],
    next: {},
  };
  const direction = rules.lists;
  const keys = new Set([...Object.keys(base), ...local, ...remote]);
  for (const key of keys) {
    const l = local.has(key);
    const r = remote.has(key);
    const [bl, br] = base[key] ?? [false, false];
    if (l === r) {
      if (l) plan.next[key] = [true, true];
      continue;
    }
    const localChanged = l !== bl;
    const remoteChanged = r !== br;
    let winner: 'LOCAL' | 'REMOTE' | null = null;
    if (localChanged && !remoteChanged) winner = 'LOCAL';
    else if (remoteChanged && !localChanged) winner = 'REMOTE';
    else if (localChanged && remoteChanged) {
      const policy = fresh && rules.initial !== 'MERGE' ? rules.initial : rules.conflict;
      winner = policy === 'TALESHELF' ? 'LOCAL' : policy === 'REMOTE' ? 'REMOTE' : null;
      if (!winner) {
        plan.conflicts.push(key);
        if (base[key]) plan.next[key] = base[key];
        continue;
      }
    }
    if (winner === 'LOCAL' && pushes(direction) && (l || rules.removals)) {
      (l ? plan.pushAdd : plan.pushRemove).push(key);
      if (l) plan.next[key] = [true, true];
    } else if (winner === 'REMOTE' && pulls(direction) && (r || rules.removals)) {
      (r ? plan.pullAdd : plan.pullRemove).push(key);
      if (r) plan.next[key] = [true, true];
    } else plan.next[key] = [l, r];
  }
  return plan;
}

/** Name or description: a one-sided change moves where allowed; otherwise both stay. */
export function planText(
  local: string,
  remote: string,
  baseLocal: string,
  baseRemote: string,
  direction: Direction,
) {
  if (local === remote) return { pull: null, push: null };
  const localChanged = local !== baseLocal;
  const remoteChanged = remote !== baseRemote;
  if (localChanged && !remoteChanged && pushes(direction)) return { pull: null, push: local };
  if (remoteChanged && !localChanged && pulls(direction)) return { pull: remote, push: null };
  return { pull: null, push: null };
}

const normalizedName = (name: string) => name.trim().toLocaleLowerCase('de').replace(/\s+/g, ' ');
const itemBase = (value: unknown): ItemBase => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: ItemBase = {};
  for (const [key, pair] of Object.entries(value as Record<string, unknown>))
    if (
      /^(MOVIE|TV):[1-9][0-9]{0,9}$/.test(key) &&
      Array.isArray(pair) &&
      typeof pair[0] === 'boolean' &&
      typeof pair[1] === 'boolean'
    )
      result[key] = [pair[0], pair[1]];
  return result;
};
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

// ---------------------------------------------------------------------------------------------
// Running

export async function syncExtras(context: ExtrasContext): Promise<ExtrasResult> {
  const summary = syncExtrasSummarySchema.parse({});
  const notes: string[] = [];
  if (context.rules.episodeRatings !== 'OFF') await episodeRatings(context, summary, notes);
  if (context.rules.lists !== 'OFF') await lists(context, summary, notes);
  return { summary, notes: [...new Set(notes)] };
}

export const hasExtras = (rules: ExtrasRules) =>
  rules.episodeRatings !== 'OFF' || rules.lists !== 'OFF';

type EpisodeRow = {
  key: string;
  show: string;
  season: number;
  episode: number;
  episodeId: string | null;
  local: number | null;
  seen: boolean;
  remote: number | null;
  baseline: RatingBaseline | null;
};

async function episodeRatings(context: ExtrasContext, summary: SyncExtrasSummary, notes: string[]) {
  const { db, userId, adapter, rules } = context;
  const provider = adapter.provider;
  const remote = new Map<string, RemoteEpisodeRating>();
  for (const row of await adapter.episodeRatings())
    if (row.season > 0 && row.episode > 0)
      remote.set(episodeKey(row.show, row.season, row.episode), row);
  await context.active();
  const tmdbRef = {
    where: { provider: 'tmdb', type: 'TV' as const },
    select: { externalId: true },
  };
  const episodeSelect = {
    id: true,
    number: true,
    season: { select: { number: true } },
    media: { select: { references: tmdbRef } },
  } as const;
  const [rated, baselines] = await Promise.all([
    db.episodeProgress.findMany({
      where: { userId, rating: { not: null } },
      select: { rating: true, episode: { select: episodeSelect } },
    }),
    db.syncEpisodeRating.findMany({
      where: { userId, provider },
      select: { local: true, remote: true, direction: true, episode: { select: episodeSelect } },
    }),
  ]);
  const rows = new Map<string, EpisodeRow>();
  const keyOf = (episode: (typeof rated)[number]['episode']) => {
    const refs = episode.media.references;
    if (refs.length !== 1 || episode.season.number < 1) return null;
    return {
      key: episodeKey(refs[0]!.externalId, episode.season.number, episode.number),
      show: refs[0]!.externalId,
      season: episode.season.number,
      episode: episode.number,
    };
  };
  const row = (id: { key: string; show: string; season: number; episode: number }) => {
    let entry = rows.get(id.key);
    if (!entry) {
      entry = {
        ...id,
        episodeId: null,
        local: null,
        seen: false,
        remote: remote.get(id.key)?.value ?? null,
        baseline: null,
      };
      rows.set(id.key, entry);
    }
    return entry;
  };
  for (const progress of rated) {
    const id = keyOf(progress.episode);
    if (!id) continue;
    Object.assign(row(id), { episodeId: progress.episode.id, local: progress.rating, seen: true });
  }
  for (const base of baselines) {
    const id = keyOf(base.episode);
    if (!id) continue;
    const entry = row(id);
    entry.episodeId = base.episode.id;
    entry.baseline = { local: base.local, remote: base.remote, direction: base.direction };
  }
  // Remote ratings of episodes Taleshelf has but where no rated progress was read above.
  const missing = [...remote.entries()].filter(([key]) => !rows.get(key)?.episodeId);
  const shows = [...new Set(missing.map(([, item]) => item.show))];
  for (const page of chunks(shows, 200)) {
    const episodes = await db.episode.findMany({
      where: {
        season: { number: { gt: 0 } },
        media: { references: { some: { provider: 'tmdb', type: 'TV', externalId: { in: page } } } },
      },
      select: episodeSelect,
    });
    const known = new Map<string, string>();
    for (const episode of episodes) {
      const id = keyOf(episode);
      if (id) known.set(id.key, episode.id);
    }
    const seen = new Set(
      (
        await db.episodeProgress.findMany({
          where: { userId, episodeId: { in: [...known.values()] } },
          select: { episodeId: true },
        })
      ).map((progress) => progress.episodeId),
    );
    for (const [key, item] of missing) {
      if (!page.includes(item.show)) continue;
      const episodeId = known.get(key) ?? null;
      const entry = row({ key, show: item.show, season: item.season, episode: item.episode });
      entry.episodeId = episodeId;
      entry.seen = !!episodeId && seen.has(episodeId);
    }
  }
  await context.active();

  const pushes: { row: EpisodeRow; decision: Extract<RatingDecision, { action: 'PUSH' }> }[] = [];
  const pullsDone: { row: EpisodeRow; decision: Extract<RatingDecision, { action: 'PULL' }> }[] =
    [];
  const keep: {
    row: EpisodeRow;
    baseline: { local: number | null; remote: number | null } | null;
  }[] = [];
  for (const entry of rows.values()) {
    const decision = planEpisodeRating(entry, rules, adapter.precision);
    if (decision.action === 'CONFLICT') summary.episodeRatingConflicts++;
    else if (decision.action === 'NOT_SEEN') summary.episodeRatingsSkipped++;
    else if (decision.action === 'PUSH') {
      pushes.push({ row: entry, decision });
      if (decision.value === null) summary.episodeRatingsRemoved++;
      else summary.episodeRatingsOut++;
    } else if (decision.action === 'PULL') {
      if (!entry.episodeId) {
        summary.episodeRatingsSkipped++;
        continue;
      }
      pullsDone.push({ row: entry, decision });
      if (decision.value === null) summary.episodeRatingsRemoved++;
      else summary.episodeRatingsIn++;
    } else {
      // Unchanged baselines are not written again.
      const stored = entry.baseline;
      const unchanged = decision.baseline
        ? stored?.direction === rules.episodeRatings &&
          stored.local === decision.baseline.local &&
          stored.remote === decision.baseline.remote
        : !stored;
      if (!unchanged) keep.push({ row: entry, baseline: decision.baseline });
    }
  }
  if (!context.apply) return;

  const saved: {
    row: EpisodeRow;
    baseline: { local: number | null; remote: number | null } | null;
  }[] = [...keep];
  for (const batch of chunks(pushes, WRITE_BATCH)) {
    await context.active();
    let rejected: Set<string>;
    try {
      rejected = await adapter.writeEpisodeRatings(
        batch.map(({ row: entry, decision }) => ({
          show: entry.show,
          season: entry.season,
          episode: entry.episode,
          value: decision.value,
        })),
      );
    } catch (error) {
      if (!(error instanceof SyncRefused)) throw error;
      notes.push(error.message);
      rejected = new Set(batch.map(({ row: entry }) => entry.key));
    }
    for (const item of batch) {
      if (rejected.has(item.row.key)) {
        summary.episodeRatingsSkipped++;
        if (item.decision.value === null) summary.episodeRatingsRemoved--;
        else summary.episodeRatingsOut--;
      } else saved.push({ row: item.row, baseline: item.decision.baseline });
    }
  }
  for (const batch of chunks(pullsDone, WRITE_BATCH)) {
    await context.active();
    for (const { row: entry, decision } of batch) {
      // Only if the Taleshelf score is still the one compared above (no edit in between).
      const changed = await db.episodeProgress.updateMany({
        where: { userId, episodeId: entry.episodeId!, rating: entry.local },
        data: { rating: decision.value },
      });
      if (changed.count) saved.push({ row: entry, baseline: decision.baseline });
      else {
        summary.episodeRatingsSkipped++;
        if (decision.value === null) summary.episodeRatingsRemoved--;
        else summary.episodeRatingsIn--;
      }
    }
  }
  const direction = rules.episodeRatings;
  for (const batch of chunks(
    saved.filter(({ row: entry }) => entry.episodeId),
    200,
  )) {
    await context.active();
    await db.$transaction(
      batch.map(({ row: entry, baseline }) =>
        baseline
          ? db.syncEpisodeRating.upsert({
              where: {
                userId_provider_episodeId: { userId, provider, episodeId: entry.episodeId! },
              },
              create: { userId, provider, episodeId: entry.episodeId!, ...baseline, direction },
              update: { ...baseline, direction },
            })
          : db.syncEpisodeRating.deleteMany({
              where: { userId, provider, episodeId: entry.episodeId! },
            }),
      ),
    );
  }
}

type LocalList = {
  id: string;
  name: string;
  description: string;
  items: Map<string, string>;
};
type LinkRow = Awaited<ReturnType<PrismaClient['syncListLink']['findMany']>>[number];

async function lists(context: ExtrasContext, summary: SyncExtrasSummary, notes: string[]) {
  const { db, userId, adapter, rules } = context;
  const provider = adapter.provider;
  const direction = rules.lists;
  const remoteLists = await adapter.lists();
  await context.active();
  const [localRows, links] = await Promise.all([
    db.customList.findMany({
      where: { userId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        name: true,
        description: true,
        items: {
          orderBy: { position: 'asc' },
          select: {
            mediaId: true,
            media: {
              select: {
                type: true,
                references: {
                  where: { provider: 'tmdb' },
                  select: { type: true, externalId: true },
                },
              },
            },
          },
        },
      },
    }),
    db.syncListLink.findMany({ where: { userId, provider } }),
  ]);
  const local = new Map<string, LocalList>();
  for (const list of localRows) {
    const items = new Map<string, string>();
    for (const item of list.items) {
      const ref = item.media.references.find((r) => r.type === item.media.type);
      if (ref) items.set(item.media.type + ':' + ref.externalId, item.mediaId);
    }
    local.set(list.id, { id: list.id, name: list.name, description: list.description, items });
  }
  const remote = new Map(remoteLists.map((list) => [list.id, list]));
  const linkedLocal = new Set(links.flatMap((link) => (link.listId ? [link.listId] : [])));
  const linkedRemote = new Set(links.map((link) => link.remoteId));

  type Pair = {
    link: LinkRow | null;
    local: LocalList | null;
    remote: RemoteList | null;
    fresh: boolean;
  };
  const pairs: Pair[] = [];
  for (const link of links) {
    const there = remote.get(link.remoteId) ?? null;
    const here = link.listId ? (local.get(link.listId) ?? null) : null;
    if (!there || !here) {
      // One side is gone: the pairing ends, the other list stays as it is.
      if (!context.apply) continue;
      if (!there && !here) await db.syncListLink.delete({ where: { id: link.id } });
      else if (!there && !link.remoteGone)
        await db.syncListLink.update({ where: { id: link.id }, data: { remoteGone: true } });
      continue;
    }
    pairs.push({ link, local: here, remote: there, fresh: link.direction !== direction });
  }
  // Unpaired lists with the same name are paired; the rest is created on the other side.
  const freeLocal = [...local.values()].filter((list) => !linkedLocal.has(list.id));
  for (const list of remoteLists) {
    if (linkedRemote.has(list.id)) continue;
    const index = freeLocal.findIndex(
      (own) => normalizedName(own.name) === normalizedName(list.name),
    );
    if (index >= 0) {
      pairs.push({ link: null, local: freeLocal[index]!, remote: list, fresh: true });
      freeLocal.splice(index, 1);
    } else if (pulls(direction)) pairs.push({ link: null, local: null, remote: list, fresh: true });
  }
  if (pushes(direction))
    for (const list of freeLocal)
      pairs.push({ link: null, local: list, remote: null, fresh: true });

  let listCount = local.size;
  for (const pair of pairs) {
    await context.active();
    const remoteList = pair.remote;
    let localList = pair.local;
    let remoteId = remoteList?.id ?? null;
    // Create the missing side.
    if (!localList) {
      if (listCount >= MAX_LISTS) {
        summary.listItemsSkipped += remoteList!.items.length;
        notes.push(
          'Taleshelf erlaubt höchstens ' + MAX_LISTS + ' Listen; weitere wurden nicht angelegt.',
        );
        continue;
      }
      summary.listsCreatedHere++;
      listCount++;
      if (context.apply) {
        const created = await db.customList.create({
          data: {
            userId,
            name: remoteList!.name.trim().slice(0, 100) || 'Liste',
            description: remoteList!.description.slice(0, 500),
            visibility: 'PRIVATE',
            position: listCount - 1,
          },
          select: { id: true, name: true, description: true },
        });
        localList = { ...created, items: new Map() };
      } else
        localList = {
          id: '',
          name: remoteList!.name,
          description: remoteList!.description,
          items: new Map(),
        };
    }
    if (!remoteId) {
      summary.listsCreatedThere++;
      if (context.apply) {
        try {
          remoteId = await adapter.createList(localList.name, localList.description);
        } catch (error) {
          if (!(error instanceof SyncRefused)) throw error;
          summary.listsCreatedThere--;
          summary.listItemsSkipped += localList.items.size;
          notes.push(error.message);
          continue;
        }
      }
    }
    summary.listsPaired++;
    const base = pair.fresh ? {} : itemBase(pair.link?.base);
    const plan = planListItems(
      new Set(localList.items.keys()),
      new Set(remoteList?.items ?? []),
      base,
      rules,
      pair.fresh && !pair.link,
    );
    summary.listItemsIn += plan.pullAdd.length;
    summary.listItemsOut += plan.pushAdd.length;
    summary.listItemsRemoved += plan.pullRemove.length + plan.pushRemove.length;
    summary.listConflicts += plan.conflicts.length;
    // Names and descriptions of existing pairings follow one-sided changes.
    const name = pair.link
      ? planText(
          localList.name,
          remoteList!.name,
          pair.link.localName,
          pair.link.remoteName,
          direction,
        )
      : { pull: null, push: null };
    const description = pair.link
      ? planText(
          localList.description,
          remoteList!.description,
          pair.link.localDescription,
          pair.link.remoteDescription,
          direction,
        )
      : { pull: null, push: null };
    if (!context.apply) continue;

    const next = { ...plan.next };
    // A refused rename keeps the old baseline, so the next run tries again instead of pulling.
    let textRefused = false;
    const undo = (keys: string[]) => {
      for (const key of keys) {
        if (base[key]) next[key] = base[key];
        else delete next[key];
      }
    };
    if (name.push !== null || description.push !== null) {
      try {
        await adapter.updateList(
          remoteId!,
          name.push ?? remoteList!.name,
          description.push ?? remoteList!.description,
        );
      } catch (error) {
        if (!(error instanceof SyncRefused)) throw error;
        notes.push(error.message);
        textRefused = true;
      }
    }
    if (name.pull !== null || description.pull !== null)
      await db.customList.update({
        where: { id: localList.id },
        data: {
          ...(name.pull !== null ? { name: name.pull.trim().slice(0, 100) || localList.name } : {}),
          ...(description.pull !== null ? { description: description.pull.slice(0, 500) } : {}),
        },
      });
    for (const batch of chunks(plan.pushAdd, WRITE_BATCH)) {
      await context.active();
      try {
        const rejected = await adapter.addItems(remoteId!, batch);
        summary.listItemsOut -= rejected.size;
        summary.listItemsSkipped += rejected.size;
        undo([...rejected]);
      } catch (error) {
        if (!(error instanceof SyncRefused)) throw error;
        notes.push(error.message);
        summary.listItemsOut -= batch.length;
        summary.listItemsSkipped += batch.length;
        undo(batch);
      }
    }
    for (const batch of chunks(plan.pushRemove, WRITE_BATCH)) {
      await context.active();
      try {
        await adapter.removeItems(remoteId!, batch);
      } catch (error) {
        if (!(error instanceof SyncRefused)) throw error;
        notes.push(error.message);
        summary.listItemsRemoved -= batch.length;
        undo(batch);
      }
    }
    if (plan.pullRemove.length) {
      const mediaIds = plan.pullRemove.flatMap((key) => {
        const id = localList.items.get(key);
        return id ? [id] : [];
      });
      await db.customListItem.deleteMany({
        where: { listId: localList.id, mediaId: { in: mediaIds } },
      });
    }
    if (plan.pullAdd.length) {
      let count = await db.customListItem.count({ where: { listId: localList.id } });
      for (const key of plan.pullAdd) {
        await context.active();
        const [type, tmdb] = key.split(':') as ['MOVIE' | 'TV', string];
        const mediaId = count < MAX_ITEMS ? await context.media(type, tmdb) : null;
        if (!mediaId) {
          summary.listItemsIn--;
          summary.listItemsSkipped++;
          undo([key]);
          continue;
        }
        const added = await appendItem(db, localList.id, mediaId);
        if (added) count++;
      }
    }
    if (
      plan.pullAdd.length ||
      plan.pullRemove.length ||
      name.pull !== null ||
      description.pull !== null
    )
      await db.customList.update({ where: { id: localList.id }, data: { updatedAt: new Date() } });
    const finalName = name.pull ?? name.push ?? localList.name;
    const finalRemoteName = name.push ?? remoteList?.name ?? localList.name;
    const finalDescription = description.pull ?? description.push ?? localList.description;
    const finalRemoteDescription =
      description.push ?? remoteList?.description ?? localList.description;
    const kept = textRefused && pair.link;
    const data = {
      listId: localList.id,
      direction,
      remoteGone: false,
      localName: (kept && name.push !== null ? pair.link!.localName : finalName).slice(0, 100),
      remoteName: (kept && name.push !== null ? pair.link!.remoteName : finalRemoteName).slice(
        0,
        100,
      ),
      localDescription: (kept && description.push !== null
        ? pair.link!.localDescription
        : finalDescription
      ).slice(0, 500),
      remoteDescription: (kept && description.push !== null
        ? pair.link!.remoteDescription
        : finalRemoteDescription
      ).slice(0, 500),
      base: json(next),
    };
    if (pair.link) await db.syncListLink.update({ where: { id: pair.link.id }, data });
    else await db.syncListLink.create({ data: { ...data, userId, provider, remoteId: remoteId! } });
  }
}

/** Appends a title at the end of a list; false when it is already there. */
async function appendItem(db: PrismaClient, listId: string, mediaId: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const max = await db.customListItem.aggregate({ where: { listId }, _max: { position: true } });
    try {
      await db.customListItem.create({
        data: { listId, mediaId, position: (max._max.position ?? -1) + 1 },
      });
      return true;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== 'P2002' || attempt === 2) {
        if (code === 'P2002') return false;
        throw error;
      }
      const exists = await db.customListItem.findUnique({
        where: { listId_mediaId: { listId, mediaId } },
        select: { listId: true },
      });
      if (exists) return false;
    }
  }
  return false;
}
