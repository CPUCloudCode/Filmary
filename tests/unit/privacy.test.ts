import { describe, expect, it, vi } from 'vitest';
import {
  entryAudience,
  friendshipKey,
  privacyOf,
  restrictVisibility,
  sectionAccess,
  visibleTo,
} from '../../apps/api/src/users/access.js';
import {
  preferencesInput,
  publicPrivacy,
  type Visibility,
} from '../../packages/contracts/src/index.js';
import type { PrismaClient } from '../../apps/api/src/platform.js';

function database({ friend = false, block = false } = {}) {
  return {
    block: {
      findMany: vi.fn(async () => (block ? [{ blockerId: 'viewer', blockedId: 'owner' }] : [])),
    },
    friendship: {
      findMany: vi.fn(async () =>
        friend ? [{ requesterId: 'owner', recipientId: 'viewer' }] : [],
      ),
    },
  } as unknown as PrismaClient;
}
describe('privacy access', () => {
  const users: { id: string; visibility: Visibility }[] = [
    { id: 'owner', visibility: 'PUBLIC' },
    { id: 'friend', visibility: 'FOLLOWERS' },
    { id: 'private', visibility: 'PRIVATE' },
  ];
  it('allows anonymous visitors public profiles only and always permits self access', async () => {
    expect(await visibleTo(database(), null, users)).toEqual([users[0]]);
    expect(await visibleTo(database(), 'private', users)).toEqual([users[0], users[2]]);
  });
  it('does not turn following or a pending request into permission', async () => {
    const db = database();
    expect(await visibleTo(db, 'viewer', [{ id: 'owner', visibility: 'FOLLOWERS' }])).toEqual([]);
    expect(db.friendship.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ acceptedAt: { not: null } }) }),
    );
  });
  it('allows accepted friends but applies a block before all other permissions', async () => {
    expect(await entryAudience(database({ friend: true }), 'viewer', 'owner')).toEqual([
      'PUBLIC',
      'FOLLOWERS',
    ]);
    expect(
      await visibleTo(database({ friend: true, block: true }), 'viewer', [
        { id: 'owner', visibility: 'PUBLIC' },
      ]),
    ).toEqual([]);
    expect(
      await visibleTo(database({ friend: true }), 'viewer', [
        { id: 'owner', visibility: 'PRIVATE' },
      ]),
    ).toEqual([]);
  });
  it('applies section settings independently, capped by the profile visibility', async () => {
    const owner = {
      id: 'owner',
      visibility: 'PUBLIC' as const,
      privacy: { ...publicPrivacy, stats: 'FOLLOWERS', activity: 'PRIVATE' },
    };
    expect(await sectionAccess(database(), null, owner)).toMatchObject({
      library: true,
      stats: false,
      activity: false,
    });
    expect(await sectionAccess(database({ friend: true }), 'viewer', owner)).toMatchObject({
      library: true,
      stats: true,
      activity: false,
    });
    expect(
      Object.values(
        await sectionAccess(database(), null, { ...owner, visibility: 'PRIVATE' }),
      ).every((value) => !value),
    ).toBe(true);
    expect(Object.values(await sectionAccess(database(), 'owner', owner)).every(Boolean)).toBe(
      true,
    );
  });
  it('never includes private titles for friends and fails closed on malformed settings', async () => {
    expect(await entryAudience(database(), null, 'owner')).toEqual(['PUBLIC']);
    expect(await entryAudience(database(), 'owner', 'owner')).toContain('PRIVATE');
    expect(
      Object.values(privacyOf({ stats: 'PUBLIC' })).every((value) => value === 'PRIVATE'),
    ).toBe(true);
    expect(restrictVisibility('PUBLIC', 'FOLLOWERS', 'PRIVATE')).toBe('PRIVATE');
  });
  it('uses the same friendship key in both directions and validates all settings', () => {
    expect(friendshipKey('b', 'a')).toBe(friendshipKey('a', 'b'));
    expect(preferencesInput.safeParse({ privacy: publicPrivacy, quickAdd: false }).success).toBe(
      true,
    );
    expect(
      preferencesInput.safeParse({ privacy: { ...publicPrivacy, stats: 'EVERYBODY' } }).success,
    ).toBe(false);
    expect(preferencesInput.safeParse({ quickAdd: 'true' }).success).toBe(false);
  });
});
