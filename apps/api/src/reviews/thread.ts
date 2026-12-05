/** Keep redacted ancestors as anonymous tombstones only when a visible descendant needs them. */
export function threadContext(
  rows: { id: string; parentId: string | null }[],
  readable: Set<string>,
) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const included = new Set<string>();
  for (const id of readable) {
    let current: string | null = id;
    while (current && !included.has(current)) {
      included.add(current);
      current = byId.get(current)?.parentId ?? null;
    }
  }
  const replies = new Map<string, number>();
  for (const row of rows)
    if (included.has(row.id) && row.parentId)
      replies.set(row.parentId, (replies.get(row.parentId) ?? 0) + 1);
  return { included, replies };
}
