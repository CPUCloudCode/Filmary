#!/usr/bin/env node
/**
 * Builds the iOS shell without a signature (macOS with Xcode only):
 *
 *   node scripts/ios.mjs <output.ipa>
 *
 * Until the Apple account exists there is no ios/ project in git; Capacitor generates it here and
 * this script adds what the shell needs. iPhones refuse an unsigned IPA: it proves that the build
 * works and can be re-signed with an own Apple ID for tests. See docs/APPS.md (iOS).
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'darwin') throw new Error('iOS builds need macOS with Xcode.');
const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = JSON.parse(readFileSync(resolve(here, '../native.app.json'), 'utf8'));
const output = resolve(process.argv[2] ?? join(here, 'Taleshelf-ios-unsigned.ipa'));
const host = new URL(process.env.TALESHELF_APP_ORIGIN || app.productionOrigin).hostname;

function run(command, args, cwd = here) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(command + ' ' + args[0] + ' failed.');
}

run('pnpm', ['native:web']);
if (!existsSync(join(here, 'ios')))
  run('pnpm', ['exec', 'cap', 'add', 'ios', '--packagemanager', 'SPM']);
run('pnpm', ['exec', 'cap', 'sync', 'ios']);
run('node', ['scripts/assets.mjs', '--ios']);

const plist = join(here, 'ios/App/App/Info.plist');
const entries = {
  // Return address of the sign-in in the system browser (app.taleshelf:/auth/callback).
  CFBundleURLTypes: [{ CFBundleURLName: app.appId, CFBundleURLSchemes: [app.scheme] }],
  // Required by limitsNavigationsToAppBoundDomains (capacitor.config.ts).
  WKAppBoundDomains: [host],
  ITSAppUsesNonExemptEncryption: false,
};
for (const [key, value] of Object.entries(entries)) {
  spawnSync('plutil', ['-remove', key, plist], { stdio: 'ignore' });
  run('plutil', ['-insert', key, '-json', JSON.stringify(value), plist]);
}

const derived = join(here, 'ios/build');
rmSync(derived, { recursive: true, force: true });
run(
  'xcodebuild',
  [
    ...['-project', 'App.xcodeproj', '-scheme', 'App', '-configuration', 'Release'],
    ...['-sdk', 'iphoneos', '-destination', 'generic/platform=iOS', '-derivedDataPath', derived],
    'MARKETING_VERSION=' + app.shellVersion,
    'CODE_SIGNING_ALLOWED=NO',
    'CODE_SIGNING_REQUIRED=NO',
    'CODE_SIGN_IDENTITY=',
    'build',
  ],
  join(here, 'ios/App'),
);

// An IPA is a ZIP with the app bundle inside "Payload".
const payload = join(derived, 'Payload');
mkdirSync(payload, { recursive: true });
cpSync(join(derived, 'Build/Products/Release-iphoneos/App.app'), join(payload, 'App.app'), {
  recursive: true,
  verbatimSymlinks: true,
});
mkdirSync(dirname(output), { recursive: true });
rmSync(output, { force: true });
run('zip', ['-qry', output, 'Payload'], derived);
console.log('Unsigned iOS build: ' + output);
