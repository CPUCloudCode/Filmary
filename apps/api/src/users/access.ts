import {
  communityAccentOf,
  criteriaSettingsOf,
  privacySettings,
  publicPrivacy,
  interestsOf,
  statsLayoutOf,
  favoritesLayoutOf,
  shelfStyleOf,
  privacySections,
  type PrivacySection,
  type Visibility,
  type UserAccent,
  type Profile,
  type UserRef,
} from '@taleshelf/contracts';
import type { PrismaClient } from '../platform.js';

type ImageRow = { kind: 'AVATAR' | 'BANNER'; version: string };
export const imageSelect = { images: { select: { kind: true, version: true } } } as const;
export const refSelect = {
  id: true,
  username: true,
  displayName: true,
  accent: true,
  visibility: true,
  privacy: true,
  bio: true,
  ...imageSelect,
} as const;
export type RefRecord = {
  id: string;
  username: string;
  displayName: string;
  accent: string;
  visibility: 'PRIVATE' | 'FOLLOWERS' | 'PUBLIC';
  images?: ImageRow[];
};
/** Versioned same-origin URL so browsers may cache images until they change. */
/**
 * Image responses are cached as immutable. Raise this when their headers change (r2: the
 * support host may embed them, Cross-Origin-Resource-Policy same-site), so browsers do not
 * keep using an older cached answer.
 */
const imageRevision = 'r2';
export function imageUrl(userId: string, images: ImageRow[] | undefined, kind: ImageRow['kind']) {
  const row = images?.find((image) => image.kind === kind);
  return row
    ? '/api/users/' +
        userId +
        '/images/' +
        kind.toLowerCase() +
        '?v=' +
        row.version +
        '&' +
        imageRevision
    : null;
}
/** Stored profile colour: a palette name or an own #rrggbb colour, otherwise the default. */
export function accentOf(value: string): UserAccent {
  return communityAccentOf(value);
}
export function toRef(user: RefRecord): UserRef {
  return {
    username: user.username,
    displayName: user.displayName,
    avatarUrl: imageUrl(user.id, user.images, 'AVATAR'),
    accent: accentOf(user.accent),
  };
}
export function toProfile(
  user: RefRecord & {
    bio: string;
    scoreFormat: Profile['scoreFormat'];
    timezone: string;
    createdAt: Date;
    privacy: unknown;
    quickAdd: boolean;
    blindRatings: boolean;
    criteriaAutoScore: boolean;
    criteriaSettings: unknown;
    criteriaShare: boolean;
    criteriaVisibility: Visibility;
    notesVisibility: Visibility;
    episodeShield: boolean;
    strictSpoilers: boolean;
    statsLayout: unknown;
    favoritesLayout: unknown;
    shelfStyle: string;
    onboardedAt: Date | null;
    interests: unknown;
  },
): Profile {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    visibility: user.visibility,
    privacy: privacyOf(user.privacy),
    quickAdd: user.quickAdd,
    blindRatings: user.blindRatings,
    criteriaAutoScore: user.criteriaAutoScore,
    criteriaSettings: criteriaSettingsOf(user.criteriaSettings),
    criteriaShare: user.criteriaShare,
    criteriaVisibility: user.criteriaVisibility,
    notesVisibility: user.notesVisibility,
    episodeShield: user.episodeShield,
    strictSpoilers: user.strictSpoilers,
    statsLayout: statsLayoutOf(user.statsLayout),
    favoritesLayout: favoritesLayoutOf(user.favoritesLayout),
    shelfStyle: shelfStyleOf(user.shelfStyle),
    accent: accentOf(user.accent),
    scoreFormat: user.scoreFormat,
    timezone: user.timezone,
    avatarUrl: imageUrl(user.id, user.images, 'AVATAR'),
    bannerUrl: imageUrl(user.id, user.images, 'BANNER'),
    onboarded: user.onboardedAt !== null,
    interests: interestsOf(user.interests),
    createdAt: user.createdAt.toISOString(),
  };
}
/**
 * Visibility rules shared by profiles, lists, stats and the feed:
 * - oneself always; nobody across a block (either direction)
 * - PUBLIC: everyone, including signed-out visitors
 * - FOLLOWERS: accepted friends only; following never grants access
 * - PRIVATE: only the owner
 */
export async function visibleTo<T extends { id: string; visibility: RefRecord['visibility'] }>(
  db: PrismaClient,
  viewerId: string | null,
  users: T[],
): Promise<T[]> {
  const others = users.filter((user) => user.id !== viewerId);
  if (!others.length || !viewerId)
    return users.filter(
      (user) => user.id === viewerId || (!viewerId && user.visibility === 'PUBLIC'),
    );
  const ids = others.map((user) => user.id);
  const [blocks, friendships] = await Promise.all([
    db.block.findMany({
      where: {
        OR: [
          { blockerId: viewerId, blockedId: { in: ids } },
          { blockedId: viewerId, blockerId: { in: ids } },
        ],
      },
      select: { blockerId: true, blockedId: true },
    }),
    db.friendship.findMany({
      where: {
        acceptedAt: { not: null },
        OR: [
          { requesterId: viewerId, recipientId: { in: ids } },
          { recipientId: viewerId, requesterId: { in: ids } },
        ],
      },
      select: { requesterId: true, recipientId: true },
    }),
  ]);
  const blocked = new Set(
    blocks.map((row) => (row.blockerId === viewerId ? row.blockedId : row.blockerId)),
  );
  const trusted = new Set(
    friendships.map((row) => (row.requesterId === viewerId ? row.recipientId : row.requesterId)),
  );
  return users.filter(
    (user) =>
      user.id === viewerId ||
      (!blocked.has(user.id) &&
        (user.visibility === 'PUBLIC' ||
          (user.visibility === 'FOLLOWERS' && trusted.has(user.id)))),
  );
}
export const friendshipKey = (a: string, b: string) => [a, b].sort().join(':');
/**
 * Companions by username, as user ids in the given order. Only accepted, unblocked friends
 * qualify; null when anyone else is among them, so a username cannot reach strangers.
 */
export async function companionIds(
  db: PrismaClient,
  userId: string,
  usernames: string[],
): Promise<string[] | null> {
  if (!usernames.length) return [];
  const users = await db.user.findMany({
    where: { username: { in: usernames } },
    select: { id: true, username: true },
  });
  const allowed = new Set(await friendIdsAmong(db, userId, usernames));
  const byName = new Map(users.map((user) => [user.username, user.id]));
  const ids = usernames.map((username) => byName.get(username));
  return ids.every((id) => id && allowed.has(id)) ? (ids as string[]) : null;
}
/** Ids of accepted, unblocked friends of `userId` among the usernames. */
export async function friendIdsAmong(db: PrismaClient, userId: string, usernames: string[]) {
  if (!usernames.length) return [];
  const users = await db.user.findMany({
    where: { username: { in: usernames }, id: { not: userId } },
    select: { id: true },
  });
  const ids = users.map((user) => user.id);
  const [friendships, blocks] = await Promise.all([
    db.friendship.findMany({
      where: {
        pairKey: { in: ids.map((id) => friendshipKey(userId, id)) },
        acceptedAt: { not: null },
      },
      select: { pairKey: true },
    }),
    db.block.findMany({
      where: {
        OR: [
          { blockerId: userId, blockedId: { in: ids } },
          { blockedId: userId, blockerId: { in: ids } },
        ],
      },
      select: { blockerId: true, blockedId: true },
    }),
  ]);
  const accepted = new Set(friendships.map((row) => row.pairKey));
  const blocked = new Set(blocks.flatMap((row) => [row.blockerId, row.blockedId]));
  return ids.filter((id) => accepted.has(friendshipKey(userId, id)) && !blocked.has(id));
}
export function privacyOf(value: unknown) {
  const parsed = privacySettings.safeParse(value);
  return parsed.success
    ? parsed.data
    : ({
        ...publicPrivacy,
        ...Object.fromEntries(privacySections.map((section) => [section, 'PRIVATE'])),
      } as Profile['privacy']);
}
/** The most restrictive choice wins: profile, section, then individual title. */
export function restrictVisibility(...values: Visibility[]): Visibility {
  return values.includes('PRIVATE')
    ? 'PRIVATE'
    : values.includes('FOLLOWERS')
      ? 'FOLLOWERS'
      : 'PUBLIC';
}
export async function sectionAccess(
  db: PrismaClient,
  viewerId: string | null,
  user: { id: string; visibility: Visibility; privacy: unknown },
) {
  const privacy = privacyOf(user.privacy);
  const candidates = privacySections.map((section) => ({
    id: user.id,
    visibility: restrictVisibility(user.visibility, privacy[section]),
    section,
  }));
  const allowed = new Set((await visibleTo(db, viewerId, candidates)).map((item) => item.section));
  return Object.fromEntries(
    privacySections.map((section) => [section, allowed.has(section)]),
  ) as Record<PrivacySection, boolean>;
}
export async function entryAudience(
  db: PrismaClient,
  viewerId: string | null,
  ownerId: string,
): Promise<Visibility[]> {
  if (viewerId === ownerId) return ['PUBLIC', 'FOLLOWERS', 'PRIVATE'];
  return (await canView(db, viewerId, { id: ownerId, visibility: 'FOLLOWERS' }))
    ? ['PUBLIC', 'FOLLOWERS']
    : ['PUBLIC'];
}
export async function canView(
  db: PrismaClient,
  viewerId: string | null,
  user: { id: string; visibility: RefRecord['visibility'] },
) {
  return (await visibleTo(db, viewerId, [user])).length === 1;
}
