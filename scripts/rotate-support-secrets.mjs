import { randomBytes } from 'node:crypto';
import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

// Replaces the four secrets of the support service in an env file with fresh random values.
// Prints names only, never a value: node scripts/rotate-support-secrets.mjs .env.production
// The running services need the follow-up steps in docs/OPERATIONS.md (Renewing support secrets).
const names = [
  'SUPPORT_OIDC_CLIENT_SECRET',
  'SUPPORT_SESSION_ENCRYPTION_KEY',
  'SUPPORT_DB_PASSWORD',
  'SUPPORT_REDIS_PASSWORD',
];
const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/rotate-support-secrets.mjs <env file>');
  process.exit(1);
}
let content = readFileSync(file, 'utf8');
for (const name of names) {
  const pattern = new RegExp('^' + name + '=[^\\r\\n]*', 'gm');
  if (content.match(pattern)?.length !== 1) {
    console.error(name + ' must occur exactly once in ' + file + '. Nothing was changed.');
    process.exit(1);
  }
  content = content.replace(pattern, () => name + '=' + randomBytes(32).toString('hex'));
}
// Write next to the file and swap, so an interruption never leaves a half-written configuration.
const temporary = file + '.new';
writeFileSync(temporary, content, { mode: 0o600, flag: 'wx' });
renameSync(temporary, file);
chmodSync(file, 0o600);
console.log('Renewed in ' + file + ': ' + names.join(', '));
