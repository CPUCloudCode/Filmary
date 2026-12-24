// Decides whether a platform release has to build the apps (docs/APPS.md, "Releases").
//
// The shells load the live site, so most releases do not change them. They are built only while no
// published release offers their version yet. Changed app sources under an already published
// version stop the release: installed apps compare the number and would never get the change.
//
//   node scripts/app-release.mjs 0.24.0-beta.5   (needs the GitHub CLI and the release tags)
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Everything that ends up in a shell; notes for developers do not. */
const SOURCES = [
  'apps/native.app.json',
  'apps/mobile',
  'apps/desktop',
  ':(exclude,glob)apps/**/*.md',
];

/** A release offers a shell version when it has the files for all four systems. */
function offers(release, version) {
  const names = new Set(release.assets.map((asset) => asset.name));
  return [
    `Taleshelf-${version}.apk`,
    `Taleshelf_${version}_x64-setup.exe`,
    `Taleshelf_${version}_universal.dmg`,
    `Taleshelf_${version}_amd64.AppImage`,
  ].every((name) => names.has(name));
}

/**
 * The published release that already offers this shell, or null. The download page and the updater
 * ignore pre-releases, so a full release only accepts a full one.
 */
export function publishedShell(releases, version, forPrerelease) {
  return (
    releases
      .filter(
        (release) =>
          !release.draft && (forPrerelease || !release.prerelease) && offers(release, version),
      )
      .sort(
        (a, b) =>
          Number(a.prerelease) - Number(b.prerelease) ||
          (b.published_at ?? '').localeCompare(a.published_at ?? ''),
      )[0] ?? null
  );
}

/** @param {(tag: string) => string[]} changedSince App sources that differ from a release tag. */
export function planApps({ releases, shellVersion, releaseVersion, changedSince }) {
  const published = publishedShell(releases, shellVersion, releaseVersion.includes('-'));
  if (!published) return { build: true, tag: '' };
  const changed = changedSince(published.tag_name);
  if (changed.length) {
    throw new Error(
      `The apps changed since ${published.tag_name}, but shellVersion is still ${shellVersion}. ` +
        'Raise it in apps/native.app.json, or turn off "apps" to release only the server. ' +
        `Changed: ${changed.slice(0, 5).join(', ')}${changed.length > 5 ? ', …' : ''}`,
    );
  }
  return { build: false, tag: published.tag_name };
}

function run(command, args) {
  return execFileSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function main() {
  const releaseVersion = process.argv[2];
  if (!releaseVersion) throw new Error('Usage: node scripts/app-release.mjs <release version>');
  const repository = process.env.GITHUB_REPOSITORY ?? 'CPUCloudCode/TaleShelf';
  const { shellVersion } = JSON.parse(readFileSync('apps/native.app.json', 'utf8'));
  const plan = planApps({
    releases: JSON.parse(run('gh', ['api', `repos/${repository}/releases?per_page=100`])),
    shellVersion,
    releaseVersion,
    changedSince: (tag) =>
      run('git', ['diff', '--name-only', `refs/tags/${tag}`, 'HEAD', '--', ...SOURCES])
        .split('\n')
        .filter(Boolean),
  });
  console.log(
    plan.build
      ? `Shell ${shellVersion} is new: the apps are built.`
      : `Shell ${shellVersion} is unchanged since ${plan.tag}: the apps are not built.`,
  );
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `build=${plan.build}\ntag=${plan.tag}\nshell=${shellVersion}\n`,
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    console.error(`${process.env.GITHUB_ACTIONS ? '::error::' : ''}${error.message}`);
    process.exit(1);
  }
}
