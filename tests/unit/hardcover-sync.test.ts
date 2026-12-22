import { describe, expect, it, vi } from 'vitest';
import { HardcoverService } from '../../apps/api/src/books/hardcover.js';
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
