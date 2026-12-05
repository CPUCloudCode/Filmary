import { describe, expect, it } from 'vitest';
import { threadContext } from '../../apps/api/src/reviews/thread.js';
import {
  reviewListInput,
  reviewQueryKey,
  commentListInput,
  commentQueryKey,
} from '../../apps/api/src/reviews/query.js';
import { reviewPreview } from '../../apps/api/src/reviews/preview.js';
import {
  libraryInput,
  reviewInput,
  reviewCommentInput,
  scoreFilterBounds,
  scoreToScale,
} from '../../packages/contracts/src/index.js';

describe('thread privacy and ancestry', () => {
  const rows = [
    { id: 'root', parentId: null },
    { id: 'hidden', parentId: 'root' },
    { id: 'child', parentId: 'hidden' },
    { id: 'leaf', parentId: 'child' },
    { id: 'invisible-root', parentId: null },
    { id: 'invisible-child', parentId: 'invisible-root' },
  ];
  it('keeps anonymous ancestor positions while omitting entirely invisible branches', () => {
    const result = threadContext(rows, new Set(['root', 'child', 'leaf']));
    expect([...result.included].sort()).toEqual(['child', 'hidden', 'leaf', 'root']);
    expect(result.replies.get('root')).toBe(1);
    expect(result.replies.get('hidden')).toBe(1);
    expect(result.replies.get('invisible-root')).toBeUndefined();
  });
  it('supports deep threads without recursive server traversal or a depth cap', () => {
    const deep = Array.from({ length: 1500 }, (_, i) => ({
      id: String(i),
      parentId: i ? String(i - 1) : null,
    }));
    expect(threadContext(deep, new Set(['1499'])).included.size).toBe(1500);
  });
});
describe('review ranking and shared scoring', () => {
  it('bounds overview excerpts without breaking Unicode and marks full texts for lazy loading', () => {
    expect(reviewPreview('Short review')).toEqual({ body: 'Short review', bodyTruncated: false });
    const body = '🎬'.repeat(601);
    const preview = reviewPreview(body);
    expect(preview.body).toBe('🎬'.repeat(600));
    expect(preview.bodyTruncated).toBe(true);
    expect(reviewPreview('x'.repeat(600)).bodyTruncated).toBe(false);
  });
  it('binds comment cursors to their thread, order and viewer while allowing explicit larger pages', () => {
    const query = commentListInput.parse({ limit: 1 });
    expect(query.sort).toBe('likes');
    expect(commentListInput.safeParse({ limit: 31 }).success).toBe(false);
    expect(commentListInput.safeParse({ sort: 'unsafe' }).success).toBe(false);
    const key = commentQueryKey('review', query, 'viewer');
    expect(key).toBe(
      commentQueryKey('review', { ...query, limit: 10, cursor: 'ignored' }, 'viewer'),
    );
    expect(key).not.toBe(commentQueryKey('other', query, 'viewer'));
    expect(key).not.toBe(commentQueryKey('review', { ...query, parentId: 'parent' }, 'viewer'));
    expect(key).not.toBe(commentQueryKey('review', { ...query, sort: 'newest' }, 'viewer'));
    expect(key).not.toBe(commentQueryKey('review', query, 'other'));
  });
  it('defaults to likes, validates ranges and binds cursors to the filters and viewer', () => {
    const query = reviewListInput.parse({});
    expect(query.sort).toBe('likes');
    expect(reviewListInput.safeParse({ minScore: 90, maxScore: 80 }).success).toBe(false);
    expect(reviewListInput.safeParse({ sort: 'unsafe SQL' }).success).toBe(false);
    expect(reviewQueryKey(query, 'a')).not.toBe(reviewQueryKey({ ...query, sort: 'newest' }, 'a'));
    expect(reviewQueryKey(query, 'a')).not.toBe(reviewQueryKey(query, 'b'));
    expect(reviewQueryKey(query, 'a')).toBe(reviewQueryKey({ ...query, cursor: 'ignored' }, 'a'));
  });
  it('uses the same score in a review and supports ratings without inventing list status', () => {
    expect(libraryInput.safeParse({ status: null, rating: 87 }).success).toBe(true);
    expect(libraryInput.safeParse({ status: null, rating: null, favorite: false }).success).toBe(
      false,
    );
    const input = { title: 'My review', body: 'A'.repeat(80), published: true };
    expect(reviewInput.parse(input).rating).toBeUndefined();
    expect(reviewInput.parse({ ...input, rating: 87 }).rating).toBe(87);
    expect(reviewInput.safeParse({ ...input, rating: 101 }).success).toBe(false);
    expect(reviewCommentInput.safeParse({ body: 'reply', parentId: 'not-a-uuid' }).success).toBe(
      false,
    );
  });
  it('includes scores that round to the chosen displayed rating on every scale', () => {
    for (const format of [
      'POINT_100',
      'POINT_10',
      'POINT_10_DECIMAL',
      'POINT_5',
      'POINT_5_DECIMAL',
    ] as const) {
      const displayed = scoreToScale(87, format);
      const bounds = scoreFilterBounds(displayed, displayed, format)!;
      expect(bounds.minScore).toBeLessThanOrEqual(87);
      expect(bounds.maxScore).toBeGreaterThanOrEqual(87);
      for (let score = bounds.minScore; score <= bounds.maxScore; score++)
        expect(scoreToScale(score, format)).toBe(displayed);
    }
    expect(scoreFilterBounds(5, 2, 'POINT_5')).toBeNull();
  });
});
