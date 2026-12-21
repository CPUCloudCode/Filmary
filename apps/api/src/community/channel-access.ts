import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Prisma } from '@taleshelf/database';
import type { AuthSession } from '../auth/auth.service.js';

export type CommunityViewer = Pick<AuthSession, 'userId' | 'roles'> | null;

/** App staff have an additional read grant in official communities. */
export const isStaff = (viewer: CommunityViewer) =>
  !!viewer?.roles.some(
    (role) => role === 'admin' || role === 'moderator' || role === 'community_expert',
  );

export function communityReadScope(
  userId: string | null,
  staff = false,
): Prisma.CommunityWhereInput {
  return {
    OR: [
      { access: 'OPEN' },
      ...(staff ? [{ official: true }] : []),
      ...(userId ? [{ members: { some: { userId } } }] : []),
    ],
  };
}

export const liveCommunityContent = { deletedAt: null, removedAt: null } as const;

/** A declined join request blocks a new one for a week. */
export const REQUEST_COOLDOWN_MS = 7 * 86_400_000;
const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  length: number,
) => Promise<Buffer>;
/** Join passwords are stored as salted scrypt hashes only. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 32);
  return 'scrypt$' + salt.toString('base64url') + '$' + key.toString('base64url');
}
export async function passwordMatches(password: string, stored: string | null) {
  const [scheme, salt, key] = (stored ?? '').split('$');
  if (scheme !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64url');
  const actual = await scrypt(password, Buffer.from(salt, 'base64url'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
