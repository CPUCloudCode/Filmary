import { describe, expect, it, vi } from 'vitest';
import { visibleReviews } from '../../apps/api/src/reviews/access.js';
import {
  publicPrivacy,
  reviewInput,
  reviewCommentInput,
  reviewReportInput,
  type Visibility,
} from '../../packages/contracts/src/index.js';
import type { PrismaClient } from '../../apps/api/src/platform.js';

const row = (overrides = {}) => ({
  id: 'review',
  authorId: 'owner',
  mediaId: 'film',
  visibility: 'PUBLIC' as Visibility,
  published: true,
  hiddenAt: null as Date | null,
  author: { id: 'owner', visibility: 'PUBLIC' as Visibility, privacy: publicPrivacy },
  ...overrides,
});
function database({ friend = false, block = false, entry = 'PUBLIC' as Visibility | null } = {}) {
  return {
    userMediaEntry: {
      findMany: vi.fn(async () =>
        entry ? [{ userId: 'owner', mediaId: 'film', visibility: entry }] : [],
      ),
    },
    block: {
      findMany: vi.fn(async () => (block ? [{ blockerId: 'owner', blockedId: 'viewer' }] : [])),
    },
    friendship: {
      findMany: vi.fn(async () =>
        friend ? [{ requesterId: 'viewer', recipientId: 'owner' }] : [],
      ),
    },
  } as unknown as PrismaClient;
}
describe('review access across every entry point', () => {
  it('allows public reviews with and without a library entry', async () => {
    expect(await visibleReviews(database(), null, [row()])).toHaveLength(1);
    expect(await visibleReviews(database({ entry: null }), null, [row()])).toHaveLength(1);
  });
  it('keeps drafts and moderated content for the author alone', async () => {
    for (const review of [row({ published: false }), row({ hiddenAt: new Date() })]) {
      expect(await visibleReviews(database(), 'viewer', [review])).toEqual([]);
      expect(await visibleReviews(database(), 'owner', [review])).toEqual([review]);
    }
  });
  it('requires accepted friendship, never just following', async () => {
    const review = row({ visibility: 'FOLLOWERS' });
    expect(await visibleReviews(database(), 'viewer', [review])).toEqual([]);
    expect(await visibleReviews(database({ friend: true }), 'viewer', [review])).toEqual([review]);
  });
  it('applies private profile, library, title and review restrictions independently', async () => {
    const variants = [
      row({ visibility: 'PRIVATE' }),
      row({ author: { ...row().author, visibility: 'PRIVATE' } }),
      row({ author: { ...row().author, privacy: { ...publicPrivacy, library: 'PRIVATE' } } }),
    ];
    for (const review of variants) {
      expect(await visibleReviews(database({ friend: true }), 'viewer', [review])).toEqual([]);
      expect(await visibleReviews(database(), 'owner', [review])).toEqual([review]);
    }
    expect(
      await visibleReviews(database({ friend: true, entry: 'PRIVATE' }), 'viewer', [row()]),
    ).toEqual([]);
    expect(await visibleReviews(database({ entry: 'FOLLOWERS' }), 'viewer', [row()])).toEqual([]);
    expect(
      await visibleReviews(database({ friend: true, entry: 'FOLLOWERS' }), 'viewer', [row()]),
    ).toHaveLength(1);
  });
  it('blocks in either direction override public visibility and friendship', async () => {
    expect(
      await visibleReviews(database({ block: true, friend: true }), 'viewer', [row()]),
    ).toEqual([]);
  });
  it('fails closed on malformed privacy and keeps distinct reviews by the same author', async () => {
    expect(
      await visibleReviews(database(), 'viewer', [
        row({ author: { ...row().author, privacy: {} } }),
      ]),
    ).toEqual([]);
    expect(
      await visibleReviews(database(), null, [row(), row({ id: 'second', mediaId: 'show' })]),
    ).toHaveLength(2);
  });
});
describe('review contracts', () => {
  const valid = { title: 'A considered opinion', body: 'A'.repeat(80), published: true };
  it('starts public without changing explicit privacy, validates publication length, and allows drafts', () => {
    expect(reviewInput.parse(valid).visibility).toBe('PUBLIC');
    expect(reviewInput.parse({ ...valid, visibility: 'PRIVATE' }).visibility).toBe('PRIVATE');
    expect(reviewInput.safeParse({ ...valid, body: 'x'.repeat(79) }).success).toBe(false);
    expect(reviewInput.safeParse({ ...valid, body: 'draft', published: false }).success).toBe(true);
    expect(reviewInput.safeParse({ ...valid, body: ' '.repeat(100) }).success).toBe(false);
    expect(reviewInput.safeParse({ ...valid, title: 'x'.repeat(121) }).success).toBe(false);
    expect(reviewInput.safeParse({ ...valid, body: 'x'.repeat(12001) }).success).toBe(false);
    expect(reviewInput.safeParse({ ...valid, authorId: 'another-user' }).success).toBe(false);
  });
  it('bounds comments and reports and rejects forged moderation or author fields', () => {
    expect(reviewCommentInput.safeParse({ body: 'hello', spoiler: true }).success).toBe(true);
    expect(reviewCommentInput.safeParse({ body: 'x'.repeat(2001) }).success).toBe(false);
    expect(reviewCommentInput.safeParse({ body: ' ', authorId: 'other' }).success).toBe(false);
    expect(reviewReportInput.safeParse({ reason: 'Spoiler without warning' }).success).toBe(true);
    expect(reviewReportInput.safeParse({ reason: 'spam' }).success).toBe(false);
    expect(
      reviewReportInput.safeParse({ reason: 'valid reason', status: 'ACTIONED' }).success,
    ).toBe(false);
  });
});
