/** How well a name matches: exact, prefix, word start, anywhere. Lower is better. */
export function matchRank(term: string, ...names: (string | null | undefined)[]) {
  const needle = term.toLowerCase();
  let best = 4;
  for (const name of names) {
    if (!name) continue;
    const value = name.toLowerCase();
    if (value === needle) return 0;
    if (value.startsWith(needle)) best = Math.min(best, 1);
    else if (value.split(/[\s\-_.:/]+/).some((word) => word.startsWith(needle)))
      best = Math.min(best, 2);
    else if (value.includes(needle)) best = Math.min(best, 3);
  }
  return best;
}
/** Stable sort by rank; the incoming order breaks ties. */
export function ranked<T>(items: T[], rank: (item: T) => number) {
  return items
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.item);
}
