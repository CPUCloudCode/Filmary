#!/usr/bin/env node
/**
 * Runs Gradle in android/ with a JDK 21 (Capacitor 8 compiles with Java 21) and the Android SDK.
 * Order: TALESHELF_JAVA_HOME, a portable JDK under <repo>/.local/tools/jdk-21*, then JAVA_HOME.
 * Nothing machine-specific is committed (see docs/APPS.md).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const android = resolve(here, '../android');
const findUp = (start, name) => {
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, name))) return join(dir, name);
    if (dirname(dir) === dir) return null;
  }
};
const tools = findUp(here, '.local/tools');
const portable =
  tools &&
  readdirSync(tools)
    .filter((name) => name.startsWith('jdk-21'))
    .map((name) => join(tools, name))[0];
const java = process.env.TALESHELF_JAVA_HOME || portable || process.env.JAVA_HOME;
const sdk =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  (process.platform === 'win32'
    ? join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk')
    : join(homedir(), process.platform === 'darwin' ? 'Library/Android/sdk' : 'Android/Sdk'));
if (!java) throw new Error('No JDK 21 found: set TALESHELF_JAVA_HOME (see docs/APPS.md).');
const gradlew = join(android, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
const result = spawnSync(gradlew, process.argv.slice(2), {
  cwd: android,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, JAVA_HOME: java, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk },
});
if (result.error) console.error('Gradle did not start: ' + result.error.message);
process.exit(result.status ?? 1);
