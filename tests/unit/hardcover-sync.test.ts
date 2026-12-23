import { describe, expect, it, vi } from 'vitest';
import { HardcoverService, privacyFrom } from '../../apps/api/src/books/hardcover.js';
import {
  HardcoverAuthError,
  HardcoverRateLimit,
} from '../../apps/api/src/books/hardcover-client.js';
import { hardcoverDecision, hardcoverDirection } from '../../apps/api/src/books/hardcover-state.js';
import { hardcoverSettingsInput } from '../../packages/contracts/src/books.js';
import { digest } from '../../apps/api/src/tmdb/plan.js';

describe('Hardcover merge', () => {
  const baseline = { local: 4, remote: 4, direction: 'TWO_WAY' as const };

  it('keeps competing changes until an explicit policy selects a side', () => {
    expect(hardcoverDecision(3, 5, undefined, 'TWO_WAY', 'SKIP')).toBe('CONFLICT');
    expect(hardcoverDecision(3, 5, baseline, 'TWO_WAY', 'SKIP')).toBe('CONFLICT');
    expect(hardcoverDecision(3, 5, baseline, 'TWO_WAY', 'HARDCOVER')).toBe('PULL');
    expect(hardcoverDecision(3, 5, baseline, 'TWO_WAY', 'TALESHELF')).toBe('PUSH');
    expect(hardcoverDecision(4, 5, baseline, 'TWO_WAY', 'TALESHELF')).toBe('PULL');
    expect(hardcoverDecision(3, 4, baseline, 'TWO_WAY', 'HARDCOVER')).toBe('PUSH');
  });

  it('requires removal consent, and preserves both the global and per-field off switches', () => {
    expect(hardcoverDecision(null, 4, baseline, 'TWO_WAY', 'SKIP')).toBe('KEEP');
    expect(hardcoverDecision(null, 4, baseline, 'TWO_WAY', 'SKIP', true)).toBe('PUSH');
    expect(hardcoverDecision(4, null, baseline, 'TWO_WAY', 'SKIP', true)).toBe('PULL');
    expect(hardcoverDecision(4, null, baseline, 'EXPORT', 'SKIP', true)).toBe('PUSH');
    const settings = hardcoverSettingsInput.parse({
      mode: 'IMPORT',
      schedule: 'MANUAL',
      syncReviews: true,
      syncLists: true,
      syncGoals: true,
      syncFollows: false,
      showBadge: false,
      ratingsDirection: 'EXPORT',
      followsDirection: 'TWO_WAY',
    });
    expect(hardcoverDirection(settings, 'ratings')).toBe('EXPORT');
    expect(hardcoverDirection(settings, 'library')).toBe('IMPORT');
    expect(hardcoverDirection(settings, 'follows')).toBe('OFF');
    expect(hardcoverDirection({ ...settings, mode: 'OFF' }, 'ratings')).toBe('OFF');
  });
});

describe('Hardcover review removal', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const reviewId = '22222222-2222-4222-8222-222222222222';
  const workId = '33333333-3333-4333-8333-333333333333';
  const body = 'My original review';

  function fixture(remoteBody = body, exported = true) {
    const db = {
      bookReview: { findUnique: vi.fn(async () => null), count: vi.fn(async () => 0) },
      $executeRaw: vi.fn(async () => 1),
    };
    const service = new HardcoverService(
      db as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const row = {
      ...hardcoverSettingsInput.parse({
        mode: 'TWO_WAY',
        schedule: 'MANUAL',
        syncReviews: true,
        syncRemovals: true,
        syncLists: false,
        syncGoals: false,
        syncFollows: false,
        showBadge: false,
      }),
      generation: userId,
      userId,
      hardcoverUserId: 7,
    };
    const entry = {
      workId,
      hardcoverReviewSnapshot: {
        localId: reviewId,
        localVersion: null,
        remoteVersion: digest(JSON.stringify([body, false])),
        exported,
        manualExport: false,
      },
    };
    const item = {
      id: 8,
      has_review: true,
      review_markdown: remoteBody,
      review_has_spoilers: false,
    };
    const client = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ user_books: [item] })
        .mockResolvedValueOnce({ update_user_book: { id: 8, error: null } })
        .mockResolvedValueOnce({
          user_books: [{ ...item, has_review: false, review_markdown: '' }],
        }),
    };
    const summary = { conflicts: 0, reviews: 0, skipped: 0, partial: false };
    return {
      client,
      db,
      summary,
      run: () =>
        service['syncReview'](
          row as never,
          client as never,
          entry as never,
          item as never,
          summary as never,
        ),
    };
  }

  it('only removes a previously confirmed, still identical export and retains the tombstone', async () => {
    const { run, client, db, summary } = fixture();
    await run();
    expect(client.query).toHaveBeenCalledTimes(3);
    expect(client.query.mock.calls[1]?.[1]).toMatchObject({
      id: 8,
      object: { review_markdown: '' },
    });
    expect(db.$executeRaw).toHaveBeenCalledOnce();
    expect(summary.reviews).toBe(1);
  });

  it('retains independently authored and concurrently edited remote reviews', async () => {
    const changed = fixture('New remote version');
    await changed.run();
    expect(changed.summary.conflicts).toBe(1);
    expect(changed.client.query).not.toHaveBeenCalled();
    const imported = fixture(body, false);
    await imported.run();
    expect(imported.client.query).not.toHaveBeenCalled();
    expect(imported.db.bookReview.findUnique).toHaveBeenCalledOnce();
  });
});

describe('Hardcover visibility of new books', () => {
  const row = { userId: '11111111-1111-4111-8111-111111111111', hardcoverUserId: 7 };
  function ask(query: ReturnType<typeof vi.fn>, mute: object | null = null) {
    const db = { userSanction: { findMany: vi.fn(async () => (mute ? [mute] : [])) } };
    const service = new HardcoverService(
      db as never,
      {} as never,
      {} as never,
      { warn: vi.fn() } as never,
      {} as never,
    );
    return service['importedVisibility'](row as never, { query } as never, [1, 2, 3, 4]);
  }

  it('maps the three settings and keeps anything else private', () => {
    expect([1, 2, 3, 0, 9, null, undefined].map((value) => privacyFrom(value))).toEqual([
      'PUBLIC',
      'FOLLOWERS',
      'PRIVATE',
      'PRIVATE',
      'PRIVATE',
      'PRIVATE',
      'PRIVATE',
    ]);
  });

  it('asks once for a whole page', async () => {
    const query = vi.fn(async () => ({
      user_books: [
        { id: 1, privacy_setting_id: 1 },
        { id: 2, privacy_setting_id: 2 },
        { id: 3, privacy_setting_id: null },
      ],
    }));
    const result = await ask(query);
    expect(query).toHaveBeenCalledOnce();
    expect([...result]).toEqual([
      [1, 'PUBLIC'],
      [2, 'FOLLOWERS'],
      [3, 'PRIVATE'],
    ]);
  });

  it('publishes nothing when the answer fails or the account is restricted', async () => {
    const failed = vi.fn(async () => {
      throw new Error('HARDCOVER_200:field not found');
    });
    expect((await ask(failed)).size).toBe(0);
    const query = vi.fn();
    expect((await ask(query, { kind: 'MUTE', reason: 'Spam', endsAt: null })).size).toBe(0);
    expect(query).not.toHaveBeenCalled();
  });

  it('leaves expired connections and rate limits to the sync', async () => {
    for (const error of [new HardcoverAuthError('unauthorized'), new HardcoverRateLimit('429')])
      await expect(
        ask(
          vi.fn(async () => {
            throw error;
          }),
        ),
      ).rejects.toBe(error);
  });
});
