#!/usr/bin/env node
/**
 * Runs the Tauri CLI with values from apps/native.app.json (name, id, shell version), so a rename
 * before the first release stays a one-file change.
 *
 *   node scripts/run.mjs build            production origin, signed updater artifacts
 *   node scripts/run.mjs build --local    local stack (http://localhost:4180), "Taleshelf Local"
 *   node scripts/run.mjs build --store    no self-updater (Microsoft Store builds)
 *   node scripts/run.mjs dev --local
 *
 * Signing the updater artifacts needs TAURI_SIGNING_PRIVATE_KEY (+ _PASSWORD) in the environment
 * (GitHub secret in CI). Locally, TALESHELF_UPDATER_KEY may name the key file instead; its password
 * is read from the same path with the extension .password. Without a key the build skips the
 * updater artifacts and says so. See docs/APPS.md.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(here, '../..');
const app = JSON.parse(readFileSync(join(root, 'apps/native.app.json'), 'utf8'));
const [command = 'build', ...rest] = process.argv.slice(2);
const local = rest.includes('--local');
const store = rest.includes('--store');
const passthrough = rest.filter((arg) => arg !== '--local' && arg !== '--store');

const origin = local ? app.devOrigin : app.productionOrigin;
const env = { ...process.env, TALESHELF_APP_ORIGIN: origin };
// rustup installs cargo outside PATH unless the shell profile was updated.
const cargoBin = join(homedir(), '.cargo', 'bin');
const pathKey = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
if (existsSync(cargoBin)) env[pathKey] = cargoBin + delimiter + (env[pathKey] ?? '');
if (!env.TAURI_SIGNING_PRIVATE_KEY && env.TALESHELF_UPDATER_KEY) {
  const key = resolve(env.TALESHELF_UPDATER_KEY);
  env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(key, 'utf8').trim();
  const password = key.replace(/\.key$/, '') + '.password';
  if (existsSync(password)) env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = readFileSync(password, 'utf8');
}
const signed = Boolean(env.TAURI_SIGNING_PRIVATE_KEY) && !store;
if (command === 'build' && !signed && !store)
  console.warn('No updater key: building without updater artifacts (docs/APPS.md, Updates).');
const node = process.execPath;
const offline = spawnSync(node, [join(root, 'scripts/native-offline.mjs'), join(here, 'dist')], {
  stdio: 'inherit',
  env,
});
if (offline.status) process.exit(offline.status);

// Overlay from the central app config (Tauri merges --config files in order).
mkdirSync(join(here, 'dist'), { recursive: true });
const overlay = join(here, 'dist', 'tauri.app.conf.json');
writeFileSync(
  overlay,
  JSON.stringify({
    productName: app.name,
    version: app.shellVersion,
    identifier: app.appId,
    plugins: { 'deep-link': { desktop: { schemes: [app.scheme] } } },
    ...(signed ? {} : { bundle: { createUpdaterArtifacts: false } }),
  }),
);
const args = [command, '--config', overlay];
if (local) args.push('--config', join(here, 'src-tauri/tauri.local.conf.json'));
if (store) args.push('--no-bundle', '--', '--no-default-features');
args.push(...passthrough);
const result = spawnSync('pnpm', ['exec', 'tauri', ...args], {
  cwd: here,
  stdio: 'inherit',
  env,
  shell: process.platform === 'win32',
});
process.exit(result.status ?? 1);
