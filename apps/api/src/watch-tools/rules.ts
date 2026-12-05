/** Compare stable season/episode positions, not the number of watched episodes. */
export function laterEpisode(
  source: { season: number; number: number },
  target: { season: number; number: number },
) {
  return (
    target.season > source.season ||
    (target.season === source.season && target.number > source.number)
  );
}

/** Never mutate shared/cached catalogue objects while applying a personal viewing preference. */
export function redactRatings(
  value: unknown,
  rated: ReadonlySet<string>,
  episodeRated: ReadonlySet<string>,
  context?: string,
): unknown {
  if (Array.isArray(value))
    return value.map((item) => redactRatings(item, rated, episodeRated, context));
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype)
    return value;
  const row = value as Record<string, unknown>;
  const media = row.media as Record<string, unknown> | undefined;
  const id =
    typeof row.mediaId === 'string'
      ? row.mediaId
      : typeof media?.id === 'string'
        ? media.id
        : row.type && typeof row.id === 'string'
          ? row.id
          : row.type && (typeof row.tmdbId === 'number' || typeof row.tmdbId === 'string')
            ? row.type + ':' + row.tmdbId
            : context;
  const isEpisode =
    typeof row.id === 'string' && typeof row.number === 'number' && 'communityRating' in row;
  const hidden = isEpisode ? !episodeRated.has(row.id as string) : !id || !rated.has(id);
  return Object.fromEntries(
    Object.entries(row).map(([key, item]) => {
      if (
        hidden &&
        (['communityRating', 'voteCount'].includes(key) ||
          (!!id && ['meanScore', 'weightedScore'].includes(key)))
      )
        return [key, null];
      if (hidden && !!id && key === 'scores') return [key, []];
      return [key, redactRatings(item, rated, episodeRated, id)];
    }),
  );
}
