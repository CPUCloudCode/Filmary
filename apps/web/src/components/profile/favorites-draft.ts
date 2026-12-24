/** What was moved or taken out while editing favourites; nothing of it is saved yet. */
export interface FavoritesDraft {
  /** Keys of a section in their new order. */
  order: Record<string, string[]>;
  /** Keys taken out of a section. */
  removed: Record<string, string[]>;
}
export const emptyFavoritesDraft: FavoritesDraft = { order: {}, removed: {} };

/**
 * A section as the draft shows it. The draft holds keys only, so favourites that arrive from the
 * server meanwhile stay visible (at the end), and ones that are gone there do not come back.
 */
export function draftSection<T>(
  draft: FavoritesDraft,
  section: string,
  items: T[],
  keyOf: (item: T) => string,
) {
  const out = new Set(draft.removed[section]);
  const removed = items.filter((item) => out.has(keyOf(item)));
  const kept = items.filter((item) => !out.has(keyOf(item)));
  const order = draft.order[section];
  const place = new Map(order?.map((key, index) => [key, index]));
  const last = place.size;
  const shown = order
    ? [...kept].sort((a, b) => (place.get(keyOf(a)) ?? last) - (place.get(keyOf(b)) ?? last))
    : kept;
  return { shown, removed, moved: shown.some((item, index) => item !== kept[index]) };
}
