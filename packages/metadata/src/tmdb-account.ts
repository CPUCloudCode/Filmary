import { z } from 'zod';
import { retryAfter, TmdbError, type ProviderGate } from './rate-limit.js';

const success = z.object({ success: z.literal(true) });
const token = z.string().min(1).max(1024);
export const tmdbAccountSchema = z.object({
  id: z.number().int().positive(),
  username: z.string().min(1).max(100),
});
export const tmdbAccountPageSchema = z.object({
  page: z.number().int().positive(),
  total_pages: z.number().int().nonnegative(),
  total_results: z.number().int().nonnegative(),
  results: z.array(
    z.object({
      id: z.number().int().positive(),
      rating: z.number().min(0.5).max(10).optional(),
    }),
  ),
});
const reviewPageSchema = z.object({
  page: z.number().int().positive(),
  total_pages: z.number().int().nonnegative(),
  total_results: z.number().int().nonnegative(),
  results: z.array(
    z.object({
      id: z.string(),
      content: z.string(),
      updated_at: z.string().optional(),
      author_details: z
        .object({ username: z.string().nullable().optional() })
        .nullable()
        .optional(),
    }),
  ),
});
const accountStateSchema = z.object({
  favorite: z.boolean(),
  watchlist: z.boolean(),
  rated: z.union([z.literal(false), z.object({ value: z.number().min(0.5).max(10) })]),
});
const episodeStateSchema = accountStateSchema.pick({ rated: true });

const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({
    page: z.number().int().positive(),
    total_pages: z.number().int().nonnegative(),
    total_results: z.number().int().nonnegative(),
    results: z.array(item),
  });
export const tmdbOwnListsSchema = pageOf(
  z.object({
    id: z.union([z.number().int().positive(), z.string().min(1).max(40)]),
    name: z.string().max(500),
    description: z.string().max(5000).nullable().optional(),
    item_count: z.number().int().nonnegative().optional(),
  }),
);
export const tmdbListSchema = z.object({
  page: z.number().int().positive().optional(),
  total_pages: z.number().int().nonnegative().optional(),
  items: z.array(
    z.object({
      id: z.number().int().positive(),
      media_type: z.string().optional(),
      title: z.string().optional(),
      name: z.string().optional(),
      release_date: z.string().nullable().optional(),
      first_air_date: z.string().nullable().optional(),
    }),
  ),
});
export const tmdbRatedEpisodesSchema = pageOf(
  z.object({
    show_id: z.number().int().positive(),
    season_number: z.number().int().nonnegative(),
    episode_number: z.number().int().nonnegative(),
    rating: z.number().min(0.5).max(10),
  }),
);

/** Personal responses are never cached; errors never contain URLs, sessions or response bodies. */
export class TmdbAccountClient {
  constructor(
    private readonly accessToken: string,
    private readonly gate: ProviderGate,
  ) {}

  async request(
    path: string,
    method = 'GET',
    body?: object,
    params: Record<string, string> = {},
  ): Promise<unknown> {
    const url = new URL('https://api.themoviedb.org/3/' + path);
    url.search = new URLSearchParams(params).toString();
    const attempts = method === 'GET' ? 3 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const release = await this.gate.beforeRequest();
      let failure: TmdbError;
      try {
        const response = await fetch(url, {
          method,
          headers: {
            Authorization: 'Bearer ' + this.accessToken,
            accept: 'application/json',
            ...(body ? { 'content-type': 'application/json' } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) {
          await response.body?.cancel();
          if (response.status === 429)
            await this.gate.cooldown(
              Math.max(1000, retryAfter(response.headers.get('retry-after'))),
            );
          throw new TmdbError(response.status);
        }
        const data: unknown = await response.json();
        if (data && typeof data === 'object' && 'success' in data && data.success === false)
          throw new TmdbError(400);
        return data;
      } catch (error) {
        failure = error instanceof TmdbError ? error : new TmdbError(503);
      } finally {
        await release?.();
      }
      if (attempt === attempts - 1 || (failure.status !== 429 && failure.status < 500))
        throw failure;
      // Mutations are reconciled by the durable outbox instead of blindly replaying requests.
      if (failure.status !== 429)
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
    throw new TmdbError(503);
  }
  async createToken() {
    return z
      .object({ success: z.literal(true), request_token: token })
      .parse(await this.request('authentication/token/new')).request_token;
  }
  async createSession(requestToken: string) {
    return z
      .object({ success: z.literal(true), session_id: token })
      .parse(
        await this.request('authentication/session/new', 'POST', { request_token: requestToken }),
      ).session_id;
  }
  async revoke(session: string) {
    success.parse(await this.request('authentication/session', 'DELETE', { session_id: session }));
  }
  async me(session: string) {
    return tmdbAccountSchema.parse(
      await this.request('account', 'GET', undefined, { session_id: session }),
    );
  }
  async state(type: 'movie' | 'tv', id: number, session: string) {
    const data = accountStateSchema.parse(
      await this.request(`${type}/${id}/account_states`, 'GET', undefined, { session_id: session }),
    );
    return {
      rating: data.rated === false ? null : Math.round(data.rated.value * 10),
      favorite: data.favorite,
      watchlist: data.watchlist,
    };
  }
  async reviews(type: 'movie' | 'tv', id: number, page: number, language: string) {
    return reviewPageSchema.parse(
      await this.request(`${type}/${id}/reviews`, 'GET', undefined, {
        page: String(page),
        language,
      }),
    );
  }
  async reviewDetails(id: string) {
    return z
      .object({
        id: z.string(),
        content: z.string(),
        media_id: z.number().int().positive(),
        media_type: z.enum(['movie', 'tv']),
        author_details: z.object({ username: z.string().nullable().optional() }),
      })
      .parse(await this.request('review/' + encodeURIComponent(id)));
  }
  async page(
    accountId: number,
    session: string,
    category: string,
    type: 'movies' | 'tv',
    page: number,
  ) {
    return tmdbAccountPageSchema.parse(
      await this.request(`account/${accountId}/${category}/${type}`, 'GET', undefined, {
        session_id: session,
        page: String(page),
        sort_by: 'created_at.asc',
      }),
    );
  }
  /** Own lists of the account (v3, read-only for TaleShelf). */
  async lists(accountId: number, session: string, page: number) {
    return tmdbOwnListsSchema.parse(
      await this.request(`account/${accountId}/lists`, 'GET', undefined, {
        session_id: session,
        page: String(page),
      }),
    );
  }
  async list(listId: number | string, session: string, page: number) {
    return tmdbListSchema.parse(
      await this.request(`list/${encodeURIComponent(String(listId))}`, 'GET', undefined, {
        session_id: session,
        page: String(page),
      }),
    );
  }
  async ratedEpisodes(accountId: number, session: string, page: number) {
    return tmdbRatedEpisodesSchema.parse(
      await this.request(`account/${accountId}/rated/tv/episodes`, 'GET', undefined, {
        session_id: session,
        page: String(page),
        sort_by: 'created_at.asc',
      }),
    );
  }
  async episodeRating(session: string, series: number, season: number, episode: number) {
    const data = episodeStateSchema.parse(
      await this.request(
        `tv/${series}/season/${season}/episode/${episode}/account_states`,
        'GET',
        undefined,
        { session_id: session },
      ),
    );
    return data.rated ? data.rated.value : null;
  }
  async deleteEpisodeRating(session: string, series: number, season: number, episode: number) {
    success.parse(
      await this.request(
        `tv/${series}/season/${season}/episode/${episode}/rating`,
        'DELETE',
        undefined,
        { session_id: session },
      ),
    );
  }
  /** v3 session for a v4 user access token (used once to confirm which account approved). */
  async sessionFromV4(accessToken: string) {
    return z.object({ success: z.literal(true), session_id: token }).parse(
      await this.request('authentication/session/convert/4', 'POST', {
        access_token: accessToken,
      }),
    ).session_id;
  }
  async writeEpisodeRating(
    session: string,
    series: number,
    season: number,
    episode: number,
    value: number,
  ) {
    success.parse(
      await this.request(
        `tv/${series}/season/${season}/episode/${episode}/rating`,
        'POST',
        { value },
        { session_id: session },
      ),
    );
  }
  async set(
    accountId: number,
    session: string,
    type: 'movie' | 'tv',
    id: number,
    field: 'rating' | 'favorite' | 'watchlist',
    value: number | boolean | null,
  ) {
    const params = { session_id: session };
    if (field === 'rating') {
      success.parse(
        await this.request(
          `${type}/${id}/rating`,
          value === null ? 'DELETE' : 'POST',
          value === null ? undefined : { value },
          params,
        ),
      );
    } else {
      success.parse(
        await this.request(
          `account/${accountId}/${field}`,
          'POST',
          { media_type: type, media_id: id, [field]: value },
          params,
        ),
      );
    }
  }
}

const v4ListPage = z.object({
  page: z.number().int().positive(),
  total_pages: z.number().int().nonnegative(),
  total_results: z.number().int().nonnegative(),
  results: z.array(
    z.object({
      id: z.number().int().positive(),
      name: z.string().max(500),
      description: z.string().max(5000).nullable().optional(),
    }),
  ),
});
const v4ListDetails = z.object({
  page: z.number().int().positive(),
  total_pages: z.number().int().nonnegative(),
  results: z.array(
    z.object({ id: z.number().int().positive(), media_type: z.string().optional() }),
  ),
});
const v4ItemResults = z.object({
  results: z
    .array(z.object({ media_type: z.string(), media_id: z.number().int(), success: z.boolean() }))
    .default([]),
});
export type TmdbListItem = { media_type: 'movie' | 'tv'; media_id: number };

/**
 * TMDB v4: user approval for writing own lists, and the lists themselves. Approval requests use
 * the application token; list calls use the approved user access token.
 */
export class TmdbListClient {
  constructor(
    private readonly applicationToken: string,
    private readonly gate: ProviderGate,
  ) {}

  private async request(
    path: string,
    token: string,
    method = 'GET',
    body?: object,
    params: Record<string, string> = {},
  ): Promise<unknown> {
    const url = new URL('https://api.themoviedb.org/4/' + path);
    url.search = new URLSearchParams(params).toString();
    const attempts = method === 'GET' ? 3 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const release = await this.gate.beforeRequest();
      let failure: TmdbError;
      try {
        const response = await fetch(url, {
          method,
          headers: {
            Authorization: 'Bearer ' + token,
            accept: 'application/json',
            ...(body ? { 'content-type': 'application/json;charset=utf-8' } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) {
          await response.body?.cancel();
          if (response.status === 429)
            await this.gate.cooldown(
              Math.max(1000, retryAfter(response.headers.get('retry-after'))),
            );
          throw new TmdbError(response.status);
        }
        const data: unknown = await response.json();
        if (data && typeof data === 'object' && 'success' in data && data.success === false)
          throw new TmdbError(400);
        return data;
      } catch (error) {
        failure = error instanceof TmdbError ? error : new TmdbError(503);
      } finally {
        await release?.();
      }
      if (attempt === attempts - 1 || (failure.status !== 429 && failure.status < 500))
        throw failure;
      if (failure.status !== 429)
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
    throw new TmdbError(503);
  }
  /** Request token whose approval page sends the person back to `redirectTo`. */
  async requestToken(redirectTo: string) {
    return z.object({ request_token: token }).parse(
      await this.request('auth/request_token', this.applicationToken, 'POST', {
        redirect_to: redirectTo,
      }),
    ).request_token;
  }
  async accessToken(requestToken: string) {
    return z.object({ access_token: token, account_id: z.string().min(1).max(40) }).parse(
      await this.request('auth/access_token', this.applicationToken, 'POST', {
        request_token: requestToken,
      }),
    );
  }
  async logout(accessToken: string) {
    await this.request('auth/access_token', this.applicationToken, 'DELETE', {
      access_token: accessToken,
    });
  }
  lists(accountId: string, userToken: string, page: number) {
    return this.request(
      `account/${encodeURIComponent(accountId)}/lists`,
      userToken,
      'GET',
      undefined,
      {
        page: String(page),
      },
    ).then((data) => v4ListPage.parse(data));
  }
  items(listId: string, userToken: string, page: number) {
    return this.request(`list/${encodeURIComponent(listId)}`, userToken, 'GET', undefined, {
      page: String(page),
    }).then((data) => v4ListDetails.parse(data));
  }
  async create(userToken: string, name: string, description: string, language: string) {
    return String(
      z.object({ id: z.number().int().positive() }).parse(
        await this.request('list', userToken, 'POST', {
          name,
          description,
          iso_639_1: language,
          public: false,
        }),
      ).id,
    );
  }
  async update(userToken: string, listId: string, name: string, description: string) {
    await this.request(`list/${encodeURIComponent(listId)}`, userToken, 'PUT', {
      name,
      description,
    });
  }
  /** Returns the items TMDB did not accept. */
  async addItems(userToken: string, listId: string, items: TmdbListItem[]) {
    const data = v4ItemResults.parse(
      await this.request(`list/${encodeURIComponent(listId)}/items`, userToken, 'POST', { items }),
    );
    return data.results.filter((row) => !row.success);
  }
  async removeItems(userToken: string, listId: string, items: TmdbListItem[]) {
    v4ItemResults.parse(
      await this.request(`list/${encodeURIComponent(listId)}/items`, userToken, 'DELETE', {
        items,
      }),
    );
  }
}
