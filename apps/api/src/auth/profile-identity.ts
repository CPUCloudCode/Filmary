const reservedUsernames = new Set([
  'admin',
  'api',
  'auth',
  'support',
  'taleshelf',
  'filmary',
  'settings',
  'moderator',
  'me',
]);
export const isReservedUsername = (username: string) => reservedUsernames.has(username);

const HANDLE_MAX = 24;
const FALLBACK_NAME = 'Filmfreund';

/** Letters, digits and underscores of a name; may be empty, too short or start with a digit. */
function slug(name: string) {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
}
const cut = (handle: string, max = HANDLE_MAX) => handle.slice(0, max).replace(/_+$/g, '');

/** Derive initial public profile fields; never expose legacy email-as-username values. */
export function initialProfileIdentity(
  preferredUsername: unknown,
  givenName: unknown,
  fallbackUsername: string,
) {
  const nickname =
    typeof preferredUsername === 'string' && !preferredUsername.includes('@')
      ? preferredUsername.trim()
      : '';
  let username = slug(nickname);
  if (username && !/^[a-z]/.test(username)) username = 'u_' + username;
  if (username && username.length < 3) username = 'u_' + username;
  username = cut(username);
  if (!username || reservedUsernames.has(username)) username = fallbackUsername;
  const firstName = typeof givenName === 'string' ? givenName.trim() : '';
  return { username, displayName: (firstName || nickname || FALLBACK_NAME).slice(0, 60) };
}
/** `viewer_<16 hex>`: made up at the first sign-in because there was no usable name. */
export const isPlaceholderUsername = (username: string) => /^viewer_[0-9a-f]{16}$/.test(username);
/**
 * A wanted name that was taken gets eight hex digits appended (see `AuthService.provision`).
 * Someone may have chosen such an ending (`max_19901224`), so this only justifies suggestions.
 */
export const mayHaveSuffix = (username: string) => /_[0-9a-f]{8}$/.test(username);
/** Handles worth offering for a display name, best first; availability is checked separately. */
export function usernameCandidates(displayName: string, digits: readonly number[]) {
  if (displayName === FALLBACK_NAME) return [];
  const whole = slug(displayName).replace(/^[^a-z]+/, '');
  const first = whole.split('_')[0] ?? '';
  if (!first) return [];
  const list = [
    first,
    whole,
    cut(first, 18) + '_films',
    cut(first, 18) + '_reads',
    ...digits.map((value) => cut(first, 20) + value),
  ].map((handle) => cut(handle));
  return [...new Set(list)].filter(
    (handle) => /^[a-z][a-z0-9_]{2,23}$/.test(handle) && !reservedUsernames.has(handle),
  );
}
/** Only an address the identity provider verified is used for notification e-mails. */
export function verifiedEmail(email: unknown, verified: unknown) {
  if (verified !== true || typeof email !== 'string') return null;
  const value = email.trim().toLowerCase();
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}
