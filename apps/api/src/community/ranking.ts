import type { ForumCommentSort, ForumWindow } from '@taleshelf/contracts';

/**
 * Reddit-style "hot": votes count logarithmically, age linearly, so a fresh thread with a few
 * votes can pass an older one with many. 45 000 s ≈ 12.5 h per order of magnitude.
 */
export function hotScore(score: number, createdAt: Date) {
  const order = Math.log10(Math.max(Math.abs(score), 1));
  const sign = score > 0 ? 1 : score < 0 ? -1 : 0;
  return sign * order + (createdAt.getTime() / 1000 - 1_735_689_600) / 45_000;
}

/** Lower bound of the Wilson interval: ranks by confidence, not by raw difference. */
export function wilson(upvotes: number, downvotes: number) {
  const n = upvotes + downvotes;
  if (n === 0) return 0;
  const z = 1.281551565545; // 80 % confidence, as used for comment ranking on large forums
  const p = upvotes / n;
  return (
    (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) /
    (1 + (z * z) / n)
  );
}

const DAY = 86_400_000;
export function windowStart(window: ForumWindow, now = Date.now()): Date | null {
  const days = { day: 1, week: 7, month: 30, year: 365, all: 0 }[window];
  return days ? new Date(now - days * DAY) : null;
}

type TreeRow = {
  id: string;
  parentId: string | null;
  score: number;
  upvotes: number;
  createdAt: Date;
};
/**
 * Depth-first display order: every reply directly follows its parent, siblings sorted by the
 * chosen order. Cutting the list at any point therefore never orphans a reply.
 */
export function threadOrder<T extends TreeRow>(rows: T[], sort: ForumCommentSort): T[] {
  const children = new Map<string | null, T[]>();
  const ids = new Set(rows.map((row) => row.id));
  for (const row of rows) {
    // A reply whose parent is missing is shown at the top level rather than dropped.
    const parent = row.parentId && ids.has(row.parentId) ? row.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), row]);
  }
  const compare = (a: T, b: T) => {
    if (sort === 'new') return b.createdAt.getTime() - a.createdAt.getTime();
    if (sort === 'old') return a.createdAt.getTime() - b.createdAt.getTime();
    const downA = Math.max(0, a.upvotes - a.score);
    const downB = Math.max(0, b.upvotes - b.score);
    return (
      wilson(b.upvotes, downB) - wilson(a.upvotes, downA) ||
      b.score - a.score ||
      a.createdAt.getTime() - b.createdAt.getTime()
    );
  };
  const out: T[] = [];
  // Iterative DFS: "limitless" nesting must not exhaust the call stack.
  const stack = [...(children.get(null) ?? [])].sort(compare).reverse();
  const seen = new Set<string>();
  while (stack.length) {
    const row = stack.pop()!;
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
    const replies = [...(children.get(row.id) ?? [])].sort(compare);
    for (let index = replies.length - 1; index >= 0; index--) stack.push(replies[index]!);
  }
  return out;
}

/**
 * Removed, deleted or hidden comments stay only as placeholders where a readable reply needs
 * them for context; empty branches disappear.
 */
export function keepForContext(
  rows: { id: string; parentId: string | null }[],
  readable: Set<string>,
) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const keep = new Set<string>();
  for (const id of readable) {
    let current: string | null = id;
    while (current && !keep.has(current)) {
      keep.add(current);
      current = byId.get(current)?.parentId ?? null;
    }
  }
  return keep;
}

/** Plain-text preview: markdown syntax, links and spoilers stripped, whitespace collapsed. */
export function excerpt(body: string, length = 260) {
  const text = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\|\|[\s\S]*?\|\|/g, '▒▒▒')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/(^|\s)(#{1,3}|>|[-*+]|\d+[.)])\s+/g, '$1')
    .replace(/[*_~`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > length ? text.slice(0, length - 1).trimEnd() + '…' : text;
}

/**
 * Handles mentioned as @name, outside code. Lower-cased, unique, at most `max`; an e-mail address
 * or a path segment (a@b, /@x) is not a mention.
 */
export function mentionsIn(text: string, max = 10) {
  const plain = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const found = new Set<string>();
  for (const match of plain.matchAll(/(?<![\w@/.])@([a-zA-Z][a-zA-Z0-9_]{2,23})(?![\w@])/g)) {
    found.add(match[1]!.toLowerCase());
    if (found.size >= max) break;
  }
  return [...found];
}
/** Maximum number of pinned threads in a community. */
export const PINNED_MAX = 3;
