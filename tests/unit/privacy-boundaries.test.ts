import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { publicPrivacy } from '../../packages/contracts/src/index.js';
import { pageSecurity } from '../../packages/ui/src/csp.js';
import {
  SessionlessWrite,
  SessionWriteGuard,
} from '../../apps/api/src/auth/session-write.guard.js';
import { bookReviewVisibility } from '../../apps/api/src/books/visibility.js';
import { ratingDistribution } from '../../apps/api/src/users/public-statistics.js';

describe('write guard', () => {
  class ControllerFixture {
    optedOut() {}
    normal() {}
  }
  SessionlessWrite()(
    ControllerFixture.prototype,
    'optedOut',
    Object.getOwnPropertyDescriptor(ControllerFixture.prototype, 'optedOut')!,
  );
  const context = (method: string, handler: () => void) =>
    ({
      getHandler: () => handler,
      switchToHttp: () => ({ getRequest: () => ({ method }) }),
    }) as ExecutionContext;

  it('uses the session and CSRF check for writes unless the handler has an explicit exemption', async () => {
    const require = vi.fn(async () => {
      throw new Error('Session required');
    });
    const guard = new SessionWriteGuard({ require });
    await expect(
      guard.canActivate(context('DELETE', ControllerFixture.prototype.normal)),
    ).rejects.toThrow('Session required');
    expect(await guard.canActivate(context('GET', ControllerFixture.prototype.normal))).toBe(true);
    expect(await guard.canActivate(context('POST', ControllerFixture.prototype.optedOut))).toBe(
      true,
    );
    expect(require).toHaveBeenCalledTimes(1);
  });
});

describe('book review export audience', () => {
  const author = { visibility: 'PUBLIC', privacy: publicPrivacy } as const;
  it('uses the strictest profile, section, entry and review visibility', () => {
    expect(bookReviewVisibility(author, 'PUBLIC', 'PUBLIC')).toBe('PUBLIC');
    expect(bookReviewVisibility(author, 'PRIVATE', 'PUBLIC')).toBe('PRIVATE');
    expect(bookReviewVisibility(author, 'PUBLIC', 'FOLLOWERS')).toBe('FOLLOWERS');
    expect(bookReviewVisibility(author, 'PUBLIC')).toBe('PRIVATE');
    expect(bookReviewVisibility({ ...author, visibility: 'PRIVATE' }, 'PUBLIC', 'PUBLIC')).toBe(
      'PRIVATE',
    );
    const section = { ...author, privacy: { ...publicPrivacy, library: 'FOLLOWERS' } };
    expect(bookReviewVisibility(section, 'PUBLIC', 'PUBLIC')).toBe('FOLLOWERS');
  });
});

describe('public rating distribution', () => {
  it('counts members, rather than distinct rating values, and withholds small populations', () => {
    expect(ratingDistribution([{ rating: 100, _count: { _all: 4 } }])).toEqual({
      scored: 0,
      mean: null,
      scores: [],
    });
    const result = ratingDistribution([
      { rating: 100, _count: { _all: 2 } },
      { rating: 50, _count: { _all: 3 } },
    ]);
    expect(result).toMatchObject({ scored: 5, mean: 70 });
    expect(result.scores[9]).toEqual({ bucket: 100, count: 2 });
  });
});

describe('page security policy', () => {
  it('replaces incoming nonce headers and binds scripts to a fresh per-response nonce', () => {
    const supplied = new Headers({ 'x-taleshelf-nonce': 'supplied' });
    const first = pageSecurity(supplied, { web: true });
    const next = pageSecurity(supplied);
    const nonce = first.request.get('x-taleshelf-nonce');
    expect(nonce).toMatch(/^[a-f0-9]{32}$/);
    expect(next.request.get('x-taleshelf-nonce')).not.toBe(nonce);
    expect(first.request.get('content-security-policy')).toBe(first.policy);
    expect(first.policy.split('; ').find((directive) => directive.startsWith('script-src'))).toBe(
      `script-src 'nonce-${nonce}' 'strict-dynamic' 'self'`,
    );
  });
});
