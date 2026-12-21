import type { EpisodeMark } from '@taleshelf/contracts';

/** One regular episode of a series from the viewer's point of view, in viewing order. */
export type SeenEpisode = { season: number; episode: number; watched: boolean };

/** Furthest episode seen without a gap before it; skipped episodes count as unseen. */
export function furthestSeen(episodes: SeenEpisode[]): EpisodeMark | null {
  let last: EpisodeMark | null = null;
  for (const item of episodes) {
    if (!item.watched) break;
    last = { season: item.season, episode: item.episode };
  }
  return last;
}

/**
 * Whether the viewer may see content that presupposes `mark`. Completed series clear
 * everything. Otherwise the episode must be known and it and every regular episode before it
 * watched; a season up to the mark without imported episodes keeps the content hidden, so
 * missing metadata never counts as "seen".
 */
export function clearsMark(
  episodes: SeenEpisode[],
  unimportedSeasons: number[],
  mark: EpisodeMark,
  completed: boolean,
): boolean {
  if (completed) return true;
  if (unimportedSeasons.some((season) => season <= mark.season)) return false;
  const index = episodes.findIndex(
    (item) => item.season === mark.season && item.episode === mark.episode,
  );
  if (index < 0) return false;
  return episodes.slice(0, index + 1).every((item) => item.watched);
}

/** Episode order: negative when `a` comes before `b`. */
export function compareMarks(a: EpisodeMark, b: EpisodeMark) {
  return a.season - b.season || a.episode - b.episode;
}

/** A comment's own episode requirement on one series (both parts or none). */
export type CommentMarkRow = {
  id: string;
  parentId: string | null;
  mediaId: string | null;
  season: number | null;
  episode: number | null;
};

/**
 * Effective requirements per comment: its own mark plus those of every comment above it, since a
 * reply to a spoiler usually spoils as well. Per series only the furthest episode counts.
 * Comments without any mark in their chain are left out.
 */
type CommentMark = { mediaId: string; until: EpisodeMark };

export function inheritedMarks(rows: CommentMarkRow[]) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const result = new Map<string, CommentMark[]>();
  const resolve = (row: CommentMarkRow, seen: Set<string>): CommentMark[] => {
    const cached = result.get(row.id);
    if (cached) return cached;
    const parent = row.parentId ? byId.get(row.parentId) : undefined;
    // A broken or cyclic chain stops instead of looping.
    const inherited: CommentMark[] =
      parent && !seen.has(parent.id) ? resolve(parent, new Set(seen).add(parent.id)) : [];
    const marks = new Map(inherited.map((item) => [item.mediaId, item.until]));
    if (row.mediaId && row.season !== null && row.episode !== null) {
      const own = { season: row.season, episode: row.episode };
      const current = marks.get(row.mediaId);
      if (!current || compareMarks(own, current) > 0) marks.set(row.mediaId, own);
    }
    const list = [...marks].map(([mediaId, until]) => ({ mediaId, until }));
    result.set(row.id, list);
    return list;
  };
  for (const row of rows) resolve(row, new Set([row.id]));
  for (const [id, list] of result) if (!list.length) result.delete(id);
  return result;
}
