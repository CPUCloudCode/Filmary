/**
 * Sets the shared password of the closed alpha: stores its hash as BETA_PASSWORD_HASH in
 * .env.production. The password itself is asked for with hidden input (or read from stdin) and is
 * neither shown nor saved. A new password locks every device again.
 *
 *   node scripts/beta-password.mjs                 # asks twice
 *   node scripts/beta-password.mjs < password.txt  # first line
 *
 * Apply: restart api (see docs/DEPLOYMENT.md, "Closed alpha").
 */
import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MINIMUM = 10;
const MAXIMUM = 200;
const file =
  process.env.TALESHELF_ENV_FILE ?? fileURLToPath(new URL('../.env.production', import.meta.url));

function hidden(question) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    process.stderr.write(question);
    input.setRawMode(true);
    input.setEncoding('utf8');
    input.resume();
    let value = '';
    const finish = (action) => {
      input.setRawMode(false);
      input.pause();
      input.off('data', onData);
      process.stderr.write('\n');
      action();
    };
    const onData = (text) => {
      for (const char of text) {
        if (char === '\r' || char === '\n') return finish(() => resolve(value));
        if (char === '\u0003') return finish(() => reject(new Error('Cancelled.')));
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    input.on('data', onData);
  });
}

async function readPassword() {
  if (!process.stdin.isTTY) return readFileSync(0, 'utf8').split(/\r?\n/)[0].trim();
  const first = (await hidden('New alpha password: ')).trim();
  if (first !== (await hidden('Repeat: ')).trim()) throw new Error('The entries differ.');
  return first;
}

try {
  if (!existsSync(file)) throw new Error('Environment file not found: ' + file);
  const password = await readPassword();
  if (password.length < MINIMUM || password.length > MAXIMUM)
    throw new Error(`The password needs ${MINIMUM} to ${MAXIMUM} characters.`);
  const salt = randomBytes(16);
  const hash = `scrypt.${salt.toString('base64url')}.${scryptSync(password, salt, 32).toString('base64url')}`;
  const source = readFileSync(file, 'utf8');
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const line = 'BETA_PASSWORD_HASH=' + hash;
  let written = false;
  const lines = source.split(/\r?\n/).flatMap((entry) => {
    // Up to 0.23 the gate had a user name (HTTP basic auth).
    if (/^BETA_USER=/.test(entry)) return [];
    if (!/^BETA_PASSWORD_HASH=/.test(entry)) return [entry];
    if (written) return [];
    written = true;
    return [line];
  });
  if (!written) lines.splice(lines.at(-1) === '' ? -1 : lines.length, 0, line);
  // Written next to the file and swapped in, so an interruption never leaves half a file.
  writeFileSync(file + '.new', lines.join(eol), { mode: 0o600 });
  renameSync(file + '.new', file);
  console.log('Saved BETA_PASSWORD_HASH. Restart the API to apply it.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Failed.');
  process.exitCode = 1;
}
