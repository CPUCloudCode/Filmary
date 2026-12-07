/**
 * Trakt API client for the account connection: reads for imports and the sync, and the batch
 * writes of the sync (history, ratings, watchlist, favourites) when a direction allows them.
 * Responses are reduced to the fields the transfer parser understands before they are stored.
 * Sign-in uses PKCE (S256): Trakt apps get no client secret by default. A secret is only sent
 * when the instance has one configured.
 */
export const TRAKT = {
  authorize: 'https://auth.trakt.tv/oauth/authorize',
  token: 'https://auth.trakt.tv/oauth/token',
  revoke: 'https://auth.trakt.tv/oauth/revoke',
  api: 'https://api.trakt.tv',
} as const;
/** Access tokens live seven days when Trakt does not say otherwise. */
const DEFAULT_LIFETIME = 7 * 86400;
/** Pages per paginated endpoint; Trakt sends at most a few hundred items per page. */
const MAX_PAGES = 400;
const MAX_LISTS = 100;

export class TraktAuthError extends Error {}
/** HTTP 420: the Trakt account reached a limit of its plan (e.g. watchlist size without VIP). */
export class TraktLimitError extends Error {}
/** Trakt allows one write per second and account. */
const WRITE_GAP = 1100;
/** Items per write request. */
export const WRITE_BATCH = 100;

export interface TraktTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
}
type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export interface TraktClientConfig {
  id: string;
  /** Optional; PKCE apps have none. */
  secret?: string;
}
const credentials = (client: TraktClientConfig) => ({
  client_id: client.id,
  ...(client.secret ? { client_secret: client.secret } : {}),
});

/** Code exchange (with `code_verifier`) or refresh. Refresh tokens are single-use. */
export async function traktToken(
  client: TraktClientConfig,
  body: Record<string, string>,
  fetcher: typeof fetch = fetch,
): Promise<TraktTokens> {
  const response = await fetcher(TRAKT.token, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'Filmary' },
    body: JSON.stringify({ ...body, ...credentials(client) }),
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 400 || response.status === 401)
    throw new TraktAuthError('Trakt hat die Anmeldung abgelehnt.');
  if (!response.ok)
    throw new Error('Trakt-Anmeldung fehlgeschlagen (HTTP ' + response.status + ')');
  const data = (await response.json()) as Json;
  if (typeof data.access_token !== 'string' || typeof data.refresh_token !== 'string')
    throw new Error('Unerwartete Antwort von Trakt.');
  const seconds = typeof data.expires_in === 'number' ? data.expires_in : DEFAULT_LIFETIME;
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: new Date(Date.now() + seconds * 1000),
  };
}

export async function traktRevoke(
  client: TraktClientConfig,
  token: string,
  fetcher: typeof fetch = fetch,
) {
  await fetcher(TRAKT.revoke, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'Filmary' },
    body: JSON.stringify({ token, ...credentials(client) }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => undefined);
}

const ids = (value: unknown) => {
  const source = isObject(value) && isObject(value.ids) ? value.ids : {};
  return {
    ...(typeof source.tmdb === 'number' ? { tmdb: source.tmdb } : {}),
    ...(typeof source.imdb === 'string' ? { imdb: source.imdb } : {}),
    ...(typeof source.slug === 'string' ? { slug: source.slug } : {}),
  };
};
const media = (value: unknown) =>
  isObject(value)
    ? {
        title: typeof value.title === 'string' ? value.title : '',
        year: typeof value.year === 'number' ? value.year : null,
        ids: ids(value),
      }
    : undefined;
const episodeRef = (value: unknown) =>
  isObject(value) ? { season: value.season, number: value.number } : undefined;
/** Keeps what the parser reads: item type, title references and the given fields. */
function slim(row: unknown, fields: string[]): Json | null {
  if (!isObject(row)) return null;
  const out: Json = {};
  for (const field of fields) if (row[field] !== undefined) out[field] = row[field];
  if (typeof row.type === 'string') out.type = row.type;
  if (row.movie) out.movie = media(row.movie);
  if (row.show) out.show = media(row.show);
  if (row.episode) out.episode = episodeRef(row.episode);
  if (isObject(row.season)) out.season = { number: row.season.number };
  return out;
}

/** Reads one Trakt account with a valid access token. */
export class TraktUserClient {
  private lastWrite = 0;
  constructor(
    private readonly clientId: string,
    private readonly token: string,
    private readonly fetcher: typeof fetch = fetch,
    /** Replaceable in tests. */
    private readonly sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  private async request(path: string, body?: unknown): Promise<{ data: unknown; pages: number }> {
    for (let attempt = 0; ; attempt++) {
      if (body !== undefined) {
        const wait = this.lastWrite + WRITE_GAP - Date.now();
        if (wait > 0) await this.sleep(wait);
        this.lastWrite = Date.now();
      }
      const response = await this.fetcher(TRAKT.api + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Filmary',
          'trakt-api-version': '2',
          'trakt-api-key': this.clientId,
          authorization: 'Bearer ' + this.token,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(30000),
      });
      if (response.status === 429 && attempt < 3) {
        const wait = Math.min(Number(response.headers.get('retry-after')) || 2, 20);
        await this.sleep(wait * 1000);
        continue;
      }
      if (response.status === 401 || response.status === 403)
        throw new TraktAuthError('Die Trakt-Verbindung ist abgelaufen.');
      if (response.status === 420)
        throw new TraktLimitError(
          'Trakt-Kontolimit erreicht (z. B. Größe der Merkliste ohne Trakt VIP).',
        );
      if (response.status === 404 && body === undefined) return { data: [], pages: 1 };
      if (!response.ok) throw new Error('Trakt antwortet nicht (HTTP ' + response.status + ')');
      return {
        data: await response.json(),
        pages: Number(response.headers.get('x-pagination-page-count')) || 1,
      };
    }
  }
  /** Batch write (sync endpoints); answers with added/existing/not_found counts. */
  async write(path: string, body: unknown) {
    const { data } = await this.request(path, body);
    return isObject(data) ? data : {};
  }
  /** Plays since `startAt` (all when null), newest first, each with the item it refers to. */
  history(startAt: Date | null) {
    return this.all(
      '/sync/history' + (startAt ? '?start_at=' + encodeURIComponent(startAt.toISOString()) : ''),
      ['id', 'watched_at', 'action'],
    );
  }
  /** Ratings, watchlist or favourites of movies and shows (the state compared by the sync). */
  async state(kind: 'ratings' | 'watchlist' | 'favorites') {
    const fields = kind === 'ratings' ? ['rating', 'rated_at'] : ['listed_at'];
    return [
      ...(await this.all('/sync/' + kind + '/movies', fields)),
      ...(await this.all('/sync/' + kind + '/shows', fields)),
    ];
  }

  private async all(path: string, fields: string[]) {
    const rows: Json[] = [];
    const join = path.includes('?') ? '&' : '?';
    for (let page = 1, pages = 1; page <= pages && page <= MAX_PAGES; page++) {
      const result = await this.request(path + join + 'page=' + page + '&limit=1000');
      pages = result.pages;
      if (!Array.isArray(result.data)) break;
      for (const row of result.data) {
        const item = slim(row, fields);
        if (item) rows.push(item);
      }
    }
    return rows;
  }

  async me() {
    const { data } = await this.request('/users/settings');
    const user = isObject(data) && isObject(data.user) ? data.user : {};
    const userIds = isObject(user.ids) ? user.ids : {};
    const id =
      typeof userIds.uuid === 'string'
        ? userIds.uuid
        : typeof userIds.slug === 'string'
          ? userIds.slug
          : '';
    const username = typeof user.username === 'string' ? user.username : '';
    if (!id || !username) throw new Error('Trakt-Profil konnte nicht gelesen werden.');
    return { id: id.slice(0, 64), username: username.slice(0, 100) };
  }

  /** Everything the file import understands, in the shapes of the official Trakt export. */
  async snapshot() {
    const rawLists = (await this.request('/users/me/lists')).data;
    const lists = Array.isArray(rawLists) ? rawLists.filter(isObject).slice(0, MAX_LISTS) : [];
    const result: Record<string, Json[]> = {
      history: await this.all('/sync/history', ['id', 'watched_at', 'action']),
      'watched-movies': await this.all('/sync/watched/movies', ['plays', 'last_watched_at']),
      'watched-shows': await this.all('/sync/watched/shows', [
        'plays',
        'last_watched_at',
        'seasons',
      ]),
      ratings: await this.all('/sync/ratings', ['rating', 'rated_at']),
      watchlist: await this.all('/sync/watchlist', ['listed_at', 'rank', 'notes']),
      favorites: await this.all('/sync/favorites', ['listed_at', 'rank', 'notes']),
      dropped: await this.all('/users/hidden/dropped', ['hidden_at']),
      comments: (await this.all('/users/me/comments/reviews/all', ['comment'])).map((row) => {
        const comment = isObject(row.comment) ? row.comment : {};
        return {
          ...row,
          comment: {
            comment: comment.comment,
            review: comment.review,
            spoiler: comment.spoiler,
            created_at: comment.created_at,
          },
        };
      }),
      lists: lists.map((list) => ({
        name: list.name,
        description: list.description ?? '',
        item_count: list.item_count ?? 0,
        ids: { slug: isObject(list.ids) ? list.ids.slug : '' },
      })),
    };
    for (const list of lists) {
      const id = isObject(list.ids) ? list.ids.trakt : null;
      const slug = isObject(list.ids) && typeof list.ids.slug === 'string' ? list.ids.slug : '';
      if (typeof id !== 'number' || !slug) continue;
      result['trakt-list-' + slug] = await this.all('/users/me/lists/' + id + '/items', [
        'listed_at',
        'rank',
        'notes',
      ]);
    }
    return result;
  }
}
