import {
  compareVersions,
  type AppDownloadAsset,
  type AppDownloads,
  type DesktopUpdate,
  type DownloadKind,
} from '@taleshelf/contracts';

/** The fields of GitHub's release API that the download page and the updater use. */
export type GithubRelease = {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  html_url: string;
  body?: string | null;
  assets: { name: string; size: number; browser_download_url: string }[];
};

/** Shell releases carry their own version line, separate from the web/image tags `v0.x`. */
export const APP_TAG = /^apps-v(\d+\.\d+\.\d+)$/;

/**
 * Fixed asset names written by .github/workflows/apps-release.yml (see docs/APPS.md). Anything
 * else in a release (AAB, MSIX, signatures, latest.json) is not offered for download.
 */
const assetKinds: [RegExp, DownloadKind][] = [
  [/^Taleshelf-\d+\.\d+\.\d+\.apk$/, 'android-apk'],
  [/^Taleshelf_\d+\.\d+\.\d+_x64-setup\.exe$/, 'windows-exe'],
  [/^Taleshelf_\d+\.\d+\.\d+_universal\.dmg$/, 'macos-dmg'],
  [/^Taleshelf_\d+\.\d+\.\d+_amd64\.AppImage$/, 'linux-appimage'],
  [/^Taleshelf_\d+\.\d+\.\d+_amd64\.deb$/, 'linux-deb'],
  [/^Taleshelf-\d+\.\d+\.\d+-1\.x86_64\.rpm$/, 'linux-rpm'],
];

export function assetKind(name: string): DownloadKind | null {
  return assetKinds.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

/** Newest published (not draft, not pre-release) shell release. */
export function latestAppRelease(releases: GithubRelease[]): GithubRelease | null {
  return (
    releases
      .filter((release) => !release.draft && !release.prerelease && APP_TAG.test(release.tag_name))
      .sort((a, b) =>
        compareVersions(APP_TAG.exec(b.tag_name)![1]!, APP_TAG.exec(a.tag_name)![1]!),
      )[0] ?? null
  );
}

/** `sha256sum` output: "<64 hex>  <name>" per line (a leading "*" marks binary mode). */
export function parseChecksums(text: string): Map<string, string> {
  const sums = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^([a-fA-F0-9]{64}) [ *]?(.+)$/.exec(line.trim());
    if (match) sums.set(match[2]!.trim(), match[1]!.toLowerCase());
  }
  return sums;
}

export function downloadRelease(
  release: GithubRelease,
  checksums: Map<string, string>,
): NonNullable<AppDownloads['release']> {
  const assets: AppDownloadAsset[] = [];
  for (const asset of release.assets) {
    const kind = assetKind(asset.name);
    if (!kind || !asset.browser_download_url.startsWith('https://')) continue;
    assets.push({
      kind,
      name: asset.name,
      url: asset.browser_download_url,
      size: asset.size,
      sha256: checksums.get(asset.name) ?? null,
    });
  }
  return {
    version: APP_TAG.exec(release.tag_name)![1]!,
    publishedAt: release.published_at ?? new Date(0).toISOString(),
    notesUrl: release.html_url,
    assets,
  };
}

/** Tauri targets (`{{target}}-{{arch}}`) and the self-updating bundle each one installs. */
const updateBundles: Record<string, RegExp> = {
  'windows-x86_64': /^Taleshelf_\d+\.\d+\.\d+_x64-setup\.exe$/,
  'darwin-x86_64': /^Taleshelf_\d+\.\d+\.\d+_universal\.app\.tar\.gz$/,
  'darwin-aarch64': /^Taleshelf_\d+\.\d+\.\d+_universal\.app\.tar\.gz$/,
  'linux-x86_64': /^Taleshelf_\d+\.\d+\.\d+_amd64\.AppImage$/,
};

export function updateBundle(release: GithubRelease, target: string, arch: string) {
  const pattern = updateBundles[target + '-' + arch];
  if (!pattern) return null;
  const bundle = release.assets.find((asset) => pattern.test(asset.name));
  const signature = bundle && release.assets.find((asset) => asset.name === bundle.name + '.sig');
  return bundle && signature ? { bundle, signature } : null;
}

/** Tauri's dynamic-server answer, or null for "204 No Content" (already current). */
export function desktopUpdate(
  release: GithubRelease,
  bundleUrl: string,
  signature: string,
  current: string,
): DesktopUpdate | null {
  const version = APP_TAG.exec(release.tag_name)?.[1];
  if (!version || compareVersions(version, current) <= 0) return null;
  return {
    version,
    notes: (release.body ?? '').slice(0, 4000),
    pub_date: release.published_at ?? new Date(0).toISOString(),
    url: bundleUrl,
    signature: signature.trim(),
  };
}
