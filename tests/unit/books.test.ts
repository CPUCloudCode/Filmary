import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bookContributionInput,
  bookEntryInput,
  bookReviewInput,
  bookWorkFields,
  canonicalIsbn,
  publicPrivacy,
} from '../../packages/contracts/src/index.js';
import {
  normalizeBookQuery,
  OpenLibraryProvider,
  openLibraryCoverUrl,
} from '../../packages/metadata/src/open-library.js';
import { OpenLibraryError } from '../../packages/metadata/dist/index.js';
import { BOOK_CACHE, BookProviderCache } from '../../apps/api/src/books/provider-cache.js';
import { BookReviewsService } from '../../apps/api/src/books/reviews.js';

afterEach(() => vi.useRealTimers());
describe('book contracts and identities', () => {
  it('validates ISBN checksums and collapses ISBN-10 and ISBN-13 into one identity', () => {
    expect(canonicalIsbn('3-551-35401-4')).toBe('9783551354013');
    expect(canonicalIsbn('9783551354013')).toBe('9783551354013');
    expect(canonicalIsbn('080442957X')).toBe('9780804429573');
    for (const value of [
      '9783551354014',
      '355135401X',
      '978355135401',
      '1234567890128',
      'https://example.test',
    ])
      expect(canonicalIsbn(value)).toBeNull();
  });
  it('starts reading entries public and reviews private, with explicit optimistic concurrency', () => {
    // Entries are public by default (capped by profile and library settings); reviews stay drafts.
    expect(bookEntryInput.parse({ revision: null }).visibility).toBe('PUBLIC');
    expect(bookReviewInput.parse({ revision: null, title: 'Test', body: 'Draft' }).visibility).toBe(
      'PRIVATE',
    );
    expect(bookEntryInput.safeParse({}).success).toBe(false);
    expect(
      bookEntryInput.safeParse({ revision: null, pagesRead: 50, totalPages: 40 }).success,
    ).toBe(false);
    expect(
      bookEntryInput.safeParse({
        revision: 1,
        status: 'COMPLETED',
        startedAt: '2026-11-12',
        completedAt: '2026-11-11',
      }).success,
    ).toBe(false);
    expect(bookEntryInput.safeParse({ revision: null, startedAt: '2026-02-30' }).success).toBe(
      false,
    );
    expect(
      bookReviewInput.safeParse({
        revision: null,
        title: 'Test',
        body: 'Too short',
        published: true,
      }).success,
    ).toBe(false);
    expect(bookEntryInput.safeParse({ revision: null, userId: 'someone-else' }).success).toBe(
      false,
    );
  });
  it('only accepts bounded metadata patches and internal cover IDs', () => {
    const edit = {
      kind: 'EDIT_WORK',
      bookId: '11111111-1111-4111-8111-111111111111',
      baseRevision: 1,
      reason: 'Correct the title',
      fields: { title: 'Corrected title' },
    };
    expect(bookContributionInput.safeParse(edit).success).toBe(true);
    expect(bookContributionInput.safeParse({ ...edit, fields: {} }).success).toBe(false);
    expect(
      bookContributionInput.safeParse({ ...edit, fields: { coverUrl: 'http://localhost/admin' } })
        .success,
    ).toBe(false);
    expect(bookContributionInput.safeParse({ ...edit, status: 'APPROVED' }).success).toBe(false);
  });
});
describe('Open Library adapter', () => {
  const gate = () => ({ beforeRequest: vi.fn(async () => {}), cooldown: vi.fn(async () => {}) });
  it('uses a fixed host, small projections, language preference and no Solr query operators', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          numFound: 1,
          docs: [
            {
              key: '/works/OL82563W',
              title: 'Harry Potter',
              author_name: ['J. K. Rowling'],
              cover_i: 123,
              editions: {
                docs: [
                  {
                    key: '/books/OL47682314M',
                    title: 'Harry Potter und der Stein der Weisen',
                    cover_i: 456,
                  },
                ],
              },
            },
          ],
        }),
      ),
    );
    const limiter = gate();
    const result = await new OpenLibraryProvider(limiter, 'books@example.test').search(
      '  Harry:Potter * ',
      1,
      'de',
    );
    const [url, init] = fetcher.mock.calls[0]!;
    expect(new URL(String(url)).origin).toBe('https://openlibrary.org');
    expect(new URL(String(url)).searchParams.get('q')).toBe('harry potter');
    expect(new URL(String(url)).searchParams.get('lang')).toBe('de');
    expect(new URL(String(url)).searchParams.get('limit')).toBe('20');
    expect(init?.headers).toMatchObject({
      'User-Agent': 'TaleShelf/0.1 book-lookup (books@example.test)',
    });
    expect(limiter.beforeRequest).toHaveBeenCalledOnce();
    expect(result.items[0]?.edition?.id).toBe('OL47682314M');
    expect(openLibraryCoverUrl(456)).toBe(
      'https://covers.openlibrary.org/b/id/456-L.jpg?default=false',
    );
    expect(openLibraryCoverUrl(-1)).toBeNull();
    expect(normalizeBookQuery('  QUALITYLAND  ')).toBe('qualityland');
  });
  it('validates external identifiers before any network access', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch');
    await expect(new OpenLibraryProvider(gate()).work('../../admin')).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('normalizes editions, ignores invalid ISBNs and checks returned identities', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          key: '/books/OL22742954M',
          title: 'Harry Potter',
          works: [{ key: '/works/OL82563W' }],
          number_of_pages: 334,
          isbn_10: ['3551354014', 'bad'],
          isbn_13: ['9783551354013'],
          languages: [{ key: '/languages/ger' }],
          covers: [-1, 123],
        }),
      ),
    );
    const result = await new OpenLibraryProvider(gate()).edition('OL22742954M');
    expect(result.isbns).toEqual(['9783551354013']);
    expect(result.fields).toMatchObject({ pageCount: 334, language: 'ger', coverId: 123 });
    vi.mocked(globalThis.fetch).mockResolvedValue(
      new Response(
        JSON.stringify({
          key: '/books/OL22742954M',
          title: 'Other',
          works: [{ key: '/works/OL82563W' }],
        }),
      ),
    );
    await expect(new OpenLibraryProvider(gate()).edition('OL99M')).rejects.toThrow('WRONG_EDITION');
  });
  it('backs off on 429 without retry storms and bounds response sizes', async () => {
    const limiter = gate();
    const fetcher = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 429, headers: { 'retry-after': '120' } }));
    await expect(new OpenLibraryProvider(limiter).work('OL82563W')).rejects.toThrow('429');
    expect(limiter.cooldown).toHaveBeenCalledWith(120000);
    expect(fetcher).toHaveBeenCalledOnce();
    fetcher.mockResolvedValue(new Response('{}', { headers: { 'content-length': '2000001' } }));
    await expect(new OpenLibraryProvider(gate()).work('OL82563W')).rejects.toThrow('TOO_LARGE');
  });
});

type CacheRow = {
  key: string;
  payload: unknown;
  negative: boolean;
  freshUntil: Date;
  staleUntil: Date;
  updatedAt: Date;
};
function cacheFixture() {
  const rows = new Map<string, CacheRow>();
  const values = new Map<string, { value: string; expires: number }>();
  const get = (key: string) => {
    const row = values.get(key);
    if (!row || row.expires <= Date.now()) {
      values.delete(key);
      return null;
    }
    return row.value;
  };
  const redis = {
    get: vi.fn(async (key: string) => get(key)),
    set: vi.fn(async (key: string, value: string, unit: string, ttl: number, nx?: string) => {
      if (nx === 'NX' && get(key)) return null;
      values.set(key, { value, expires: Date.now() + ttl * (unit === 'EX' ? 1000 : 1) });
      return 'OK';
    }),
    eval: vi.fn(async (script: string, _count: number, ...args: (string | number)[]) => {
      const [key, second, third] = args as [string, string, number];
      if (script.includes("'PTTL',KEYS[2]")) {
        if (get(second)) return values.get(second)!.expires - Date.now();
        if (get(key)) return values.get(key)!.expires - Date.now();
        values.set(key, { value: '1', expires: Date.now() + 1250 });
        return 0;
      }
      if (script.includes("'GET',KEYS[1]")) {
        if (get(key) === second) values.delete(key);
        return 1;
      }
      values.set(key, { value: '1', expires: Date.now() + Number(second ?? third) });
      return 1;
    }),
  };
  const db = {
    bookProviderCache: {
      findUnique: vi.fn(
        async ({ where }: { where: { key: string } }) => rows.get(where.key) ?? null,
      ),
      upsert: vi.fn(async ({ where, create }: { where: { key: string }; create: CacheRow }) => {
        rows.set(where.key, create);
        return create;
      }),
    },
  };
  const service = () =>
    new BookProviderCache(
      db as never,
      redis as never,
      { OPEN_LIBRARY_ENABLED: true } as never,
      { warn: vi.fn() } as never,
    );
  return { rows, redis, service };
}
describe('durable book cache and shared provider gate', () => {
  const schema = bookWorkFields.pick({ title: true });
  it('survives service restarts and never refetches a fresh response', async () => {
    const f = cacheFixture();
    const load = vi.fn(async () => ({ title: 'Cached' }));
    await f.service().read('work:OL1W', schema, BOOK_CACHE.metadata, load);
    expect(await f.service().read('work:OL1W', schema, BOOK_CACHE.metadata, load)).toMatchObject({
      value: { title: 'Cached' },
      cache: 'fresh',
    });
    expect(load).toHaveBeenCalledOnce();
  });
  it('serves stale on upstream failure and suppresses repeat failures for a minute', async () => {
    vi.useFakeTimers();
    const f = cacheFixture();
    await f
      .service()
      .read('work:OL1W', schema, BOOK_CACHE.metadata, async () => ({ title: 'Still available' }));
    await vi.advanceTimersByTimeAsync(31 * 86400000);
    const load = vi.fn(async () => {
      throw new Error('Upstream down');
    });
    expect((await f.service().read('work:OL1W', schema, BOOK_CACHE.metadata, load)).cache).toBe(
      'stale',
    );
    expect((await f.service().read('work:OL1W', schema, BOOK_CACHE.metadata, load)).value).toEqual({
      title: 'Still available',
    });
    expect(load).toHaveBeenCalledOnce();
  });
  it('negative-caches 404, but never turns a server failure into a missing book', async () => {
    const f = cacheFixture();
    const absent = vi.fn(async (): Promise<{ title: string }> => {
      throw new OpenLibraryError(404);
    });
    expect(
      (await f.service().read('work:OL2W', schema, BOOK_CACHE.metadata, absent)).value,
    ).toBeNull();
    await f.service().read('work:OL2W', schema, BOOK_CACHE.metadata, absent);
    expect(absent).toHaveBeenCalledOnce();
    await expect(
      f.service().read('work:OL3W', schema, BOOK_CACHE.metadata, async () => {
        throw new OpenLibraryError(500);
      }),
    ).rejects.toThrow('nicht verfügbar');
    expect(f.rows.size).toBe(1);
  });
  it('coalesces simultaneous misses across instances', async () => {
    vi.useFakeTimers();
    const f = cacheFixture();
    let finish!: (value: { title: string }) => void;
    const load = vi.fn(
      () =>
        new Promise<{ title: string }>((resolve) => {
          finish = resolve;
        }),
    );
    const first = f.service().read('work:OL1W', schema, BOOK_CACHE.metadata, load);
    await vi.advanceTimersByTimeAsync(0);
    const second = f.service().read('work:OL1W', schema, BOOK_CACHE.metadata, load);
    await vi.advanceTimersByTimeAsync(0);
    finish({ title: 'One request' });
    await first;
    await vi.advanceTimersByTimeAsync(100);
    expect((await second).value).toEqual({ title: 'One request' });
    expect(load).toHaveBeenCalledOnce();
  });
  it('fails closed without Redis and enforces a shared 1.25 second slot', async () => {
    const unavailable = cacheFixture();
    unavailable.redis.get.mockRejectedValue(new Error('Redis down'));
    const load = vi.fn(async () => ({ title: 'Never fetched' }));
    await expect(
      unavailable.service().read('work:OL1W', schema, BOOK_CACHE.metadata, load),
    ).rejects.toThrow('nicht verfügbar');
    expect(load).not.toHaveBeenCalled();
    vi.useFakeTimers();
    const f = cacheFixture();
    await f.service().gate().beforeRequest();
    let sent = false;
    const next = f
      .service()
      .gate()
      .beforeRequest()
      .then(() => {
        sent = true;
      });
    await vi.advanceTimersByTimeAsync(1249);
    expect(sent).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await next;
    expect(sent).toBe(true);
    await f.service().gate().cooldown(60000);
    await expect(f.service().gate().beforeRequest()).rejects.toThrow('BUSY');
  });
});

describe('book review visibility', () => {
  const authorId = '11111111-1111-4111-8111-111111111111';
  const viewer = '22222222-2222-4222-8222-222222222222';
  const reviewId = '33333333-3333-4333-8333-333333333333';
  function fixture() {
    const row = {
      id: reviewId,
      workId: '44444444-4444-4444-8444-444444444444',
      authorId,
      title: 'Review',
      body: 'Book review',
      visibility: 'PUBLIC',
      published: true,
      hiddenAt: null as Date | null,
      publishedAt: new Date(),
      updatedAt: new Date(),
      revision: 1,
      spoiler: false,
      author: {
        id: authorId,
        username: 'reader',
        displayName: 'Reader',
        visibility: 'PUBLIC',
        privacy: publicPrivacy,
        accent: 'violet',
        images: [],
      },
    };
    const entry = { userId: authorId, workId: row.workId, rating: 75, visibility: 'PRIVATE' };
    const db = {
      bookReview: { findUnique: vi.fn(async () => row) },
      bookEntry: { findMany: vi.fn(async () => [entry]) },
      block: { findMany: vi.fn(async () => [] as { blockerId: string; blockedId: string }[]) },
      friendship: {
        findMany: vi.fn(async () => [] as { requesterId: string; recipientId: string }[]),
      },
    };
    return { row, entry, db, service: new BookReviewsService(db as never) };
  }
  it('does not expose a public review of a private library title', async () => {
    const f = fixture();
    await expect(f.service.detail(reviewId, null)).rejects.toThrow('nicht gefunden');
    expect((await f.service.detail(reviewId, authorId)).rating).toBe(75);
    f.entry.visibility = 'PUBLIC';
    expect((await f.service.detail(reviewId, null)).title).toBe('Review');
    f.row.author.visibility = 'PRIVATE';
    await expect(f.service.detail(reviewId, null)).rejects.toThrow('nicht gefunden');
  });
  it('honors accepted friends and blocks in either direction', async () => {
    const f = fixture();
    f.entry.visibility = 'FOLLOWERS';
    await expect(f.service.detail(reviewId, viewer)).rejects.toThrow('nicht gefunden');
    f.db.friendship.findMany.mockResolvedValue([{ requesterId: viewer, recipientId: authorId }]);
    expect((await f.service.detail(reviewId, viewer)).title).toBe('Review');
    f.db.block.findMany.mockResolvedValue([{ blockerId: authorId, blockedId: viewer }]);
    await expect(f.service.detail(reviewId, viewer)).rejects.toThrow('nicht gefunden');
  });
  it('keeps moderated reviews hidden from everyone except their author', async () => {
    const f = fixture();
    f.entry.visibility = 'PUBLIC';
    f.row.hiddenAt = new Date();
    await expect(f.service.detail(reviewId, null)).rejects.toThrow('nicht gefunden');
    expect((await f.service.detail(reviewId, authorId)).hidden).toBe(true);
  });
});
