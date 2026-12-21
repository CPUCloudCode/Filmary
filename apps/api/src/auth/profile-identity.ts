const reservedUsernames = new Set([
  'admin',
  'api',
  'auth',
  'support',
  'taleshelf',
  'filmary',
  'settings',
  'moderator',
]);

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
  let username = nickname
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (username && !/^[a-z]/.test(username)) username = 'u_' + username;
  if (username && username.length < 3) username = 'u_' + username;
  username = username.slice(0, 24).replace(/_+$/g, '');
  if (!username || reservedUsernames.has(username)) username = fallbackUsername;
  const firstName = typeof givenName === 'string' ? givenName.trim() : '';
  return { username, displayName: (firstName || nickname || 'Filmfreund').slice(0, 60) };
}
/** Only an address the identity provider verified is used for notification e-mails. */
export function verifiedEmail(email: unknown, verified: unknown) {
  if (verified !== true || typeof email !== 'string') return null;
  const value = email.trim().toLowerCase();
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}
