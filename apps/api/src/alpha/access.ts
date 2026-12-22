import { createHmac, hkdfSync, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { alphaHashPattern } from '@taleshelf/config';

/**
 * Closed alpha: one shared password opens app, sign-in and support for a device. This file holds
 * the pure parts (hash, signed cookie, addresses); gate.ts serves the page and the check that the
 * gateway asks before every locked request.
 */
const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  length: number,
) => Promise<Buffer>;

/** Counterpart of scripts/beta-password.mjs, which writes the hash. */
export async function alphaPasswordMatches(password: string, stored: string) {
  if (!alphaHashPattern.test(stored)) return false;
  const [, salt = '', key = ''] = stored.split('.');
  const expected = Buffer.from(key, 'base64url');
  const actual = await scrypt(password, Buffer.from(salt, 'base64url'), expected.length);
  return timingSafeEqual(actual, expected);
}

/** How long a device stays unlocked; a new password locks every device again at once. */
export const ALPHA_ACCESS_SECONDS = 180 * 86_400;

/** The signing key depends on the password hash, so changing the password voids all cookies. */
export function alphaKey(sessionKey: string, passwordHash: string) {
  return Buffer.from(
    hkdfSync('sha256', Buffer.from(sessionKey, 'hex'), passwordHash, 'taleshelf-alpha-access', 32),
  );
}
const signature = (key: Buffer, expires: string) =>
  createHmac('sha256', key)
    .update('v1.' + expires)
    .digest();

export function issueAlphaAccess(key: Buffer, now = Date.now()) {
  const expires = String(Math.floor(now / 1000) + ALPHA_ACCESS_SECONDS);
  return `v1.${expires}.${signature(key, expires).toString('base64url')}`;
}
export function alphaAccessValid(key: Buffer, token: unknown, now = Date.now()) {
  const match =
    typeof token === 'string' ? /^v1\.(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(token) : null;
  if (!match) return false;
  const actual = Buffer.from(match[2]!, 'base64url');
  const expected = signature(key, match[1]!);
  return (
    actual.length === expected.length &&
    timingSafeEqual(actual, expected) &&
    Number(match[1]) * 1000 > now
  );
}

/**
 * Closest common parent of the public hosts (taleshelf.app for app, auth. and support.), so one
 * entry opens all three. Undefined keeps the cookie on the app host (localhost, IP addresses).
 */
export function alphaCookieDomain(origins: string[]) {
  const hosts = origins.map((origin) => new URL(origin).hostname);
  if (hosts.some((host) => /^[\d.]+$|:/.test(host))) return undefined;
  const [first = [], ...rest] = hosts.map((host) => host.split('.').reverse());
  let shared = 0;
  while (shared < first.length && rest.every((labels) => labels[shared] === first[shared]))
    shared++;
  return shared >= 2 ? first.slice(0, shared).reverse().join('.') : undefined;
}

/** Where to go after unlocking: only our own public addresses, never back to the gate itself. */
export function alphaReturnUrl(value: unknown, origins: string[]) {
  const home = origins[0] + '/';
  if (typeof value !== 'string' || value.length > 4000) return home;
  try {
    const url = new URL(value, home);
    if (!origins.includes(url.origin) || url.username || url.password) return home;
    if (url.origin === origins[0] && /^\/alpha(?:\/|$)/.test(url.pathname)) return home;
    return url.href;
  } catch {
    return home;
  }
}
