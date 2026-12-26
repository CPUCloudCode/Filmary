import { createHash } from 'node:crypto';
import { z } from 'zod';
import { decrypt, encrypt } from './sealed.js';

/**
 * The sign-in page shows the picture of whoever continues there (second factor, confirming the
 * password). Keycloak only knows the name that was typed, and a Taleshelf handle may belong to
 * someone else. So the browser keeps a sealed note of its last sign-in, and a picture is only
 * handed out for exactly that name: nobody learns from another device whether an account exists.
 *
 * The picture is a convenience, not a necessity, so the note is only kept for people who chose to
 * stay signed in and no longer than such a sign-in can last.
 */
export const KNOWN_DEVICE_SECONDS = 90 * 86_400;

const note = z.object({ purpose: z.literal('avatar'), user: z.uuid(), names: z.array(z.string()) });

/** SHA-256 of a sign-in name as the sign-in page sends it; names never appear in a URL. */
export const loginNameHash = (name: string) =>
  createHash('sha256').update(name.trim().toLowerCase()).digest('hex');

/** `names`: everything the person may type, i.e. user name and e-mail address. */
export function rememberDevice(user: string, names: unknown[], key: string) {
  const known = names.filter((name): name is string => typeof name === 'string' && !!name.trim());
  return encrypt(JSON.stringify({ purpose: 'avatar', user, names: known.map(loginNameHash) }), key);
}

/** The account whose picture may be shown for this name on this device, otherwise null. */
export function knownDeviceUser(cookie: unknown, nameHash: unknown, key: string) {
  if (typeof cookie !== 'string' || typeof nameHash !== 'string') return null;
  try {
    const { user, names } = note.parse(JSON.parse(decrypt(cookie, key)));
    return names.includes(nameHash) ? user : null;
  } catch {
    // Damaged, forged or sealed with a former key.
    return null;
  }
}
