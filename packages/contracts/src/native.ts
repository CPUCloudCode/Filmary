import { z } from 'zod';

/**
 * Identity of the native shells (Capacitor on Android/iOS, Tauri on the desktop). The same values
 * live in apps/native.app.json for the native build tools; a unit test keeps both in step. The app
 * id is fixed per store after the first upload, the display name can change any time.
 */
export const NATIVE_APP = {
  name: 'Taleshelf',
  appId: 'app.taleshelf',
  /** Private-use URI scheme (RFC 8252, reverse domain) for returning from the system browser. */
  scheme: 'app.taleshelf',
} as const;

export const appPlatforms = ['android', 'ios', 'windows', 'macos', 'linux'] as const;
export type AppPlatform = (typeof appPlatforms)[number];
export const isAppPlatform = (value: unknown): value is AppPlatform =>
  typeof value === 'string' && (appPlatforms as readonly string[]).includes(value);

export type AppShell = {
  platform: AppPlatform;
  /** Version of the native shell, independent of the web release. */
  version: string;
  /** Store build (updates through the store) or direct download (own updater/notice). */
  channel: 'store' | 'direct';
  kind: 'mobile' | 'desktop';
};

const shellPattern =
  /\b(?:Taleshelf|Filmary)App\/(\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.]{1,32})?) \((android|ios|windows|macos|linux); (store|direct)\)/;

/** Both shells append `TaleshelfApp/<version> (<platform>; <channel>)` to the WebView user agent. */
export function parseAppShell(userAgent: string | null | undefined): AppShell | null {
  const match = shellPattern.exec((userAgent ?? '').slice(0, 1024));
  if (!match) return null;
  const platform = match[2] as AppPlatform;
  return {
    platform,
    version: match[1]!,
    channel: match[3] as AppShell['channel'],
    kind: platform === 'android' || platform === 'ios' ? 'mobile' : 'desktop',
  };
}

/** Compares dotted versions numerically; pre-release suffixes sort before the release. */
export function compareVersions(a: string, b: string): number {
  const parse = (value: string) => {
    const [core = '', pre] = value.split('-', 2);
    return { parts: core.split('.').map((part) => Number.parseInt(part, 10) || 0), pre };
  };
  const left = parse(a);
  const right = parse(b);
  for (let index = 0; index < 3; index++) {
    const diff = (left.parts[index] ?? 0) - (right.parts[index] ?? 0);
    if (diff) return Math.sign(diff);
  }
  if (left.pre === right.pre) return 0;
  if (!left.pre) return 1;
  if (!right.pre) return -1;
  return left.pre < right.pre ? -1 : 1;
}

/** S256 PKCE challenge of the app's login hand-off (43 base64url characters). */
export const appChallenge = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const appHandoffExchange = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  verifier: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
});
export type AppHandoffExchange = z.infer<typeof appHandoffExchange>;

export const downloadKinds = [
  'android-apk',
  'windows-exe',
  'macos-dmg',
  'linux-appimage',
  'linux-deb',
  'linux-rpm',
] as const;
export type DownloadKind = (typeof downloadKinds)[number];

export const appDownloadAsset = z.object({
  kind: z.enum(downloadKinds),
  name: z.string(),
  url: z.url(),
  size: z.number().int().nonnegative(),
  sha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
});
export type AppDownloadAsset = z.infer<typeof appDownloadAsset>;

export const appStores = ['appStore', 'playStore', 'microsoftStore', 'flathub'] as const;
export type AppStore = (typeof appStores)[number];

export const appDownloads = z.object({
  /** Latest published shell release (GitHub tag `apps-v<version>`), or null before the first. */
  release: z
    .object({
      version: z.string(),
      publishedAt: z.string(),
      notesUrl: z.url(),
      assets: z.array(appDownloadAsset),
    })
    .nullable(),
  /** Store listings; only configured stores appear. */
  stores: z.partialRecord(z.enum(appStores), z.url()),
  /** Shells below this version are asked to update (bridge contract changes), else null. */
  minimumShellVersion: z.string().nullable(),
});
export type AppDownloads = z.infer<typeof appDownloads>;

/** Answer of the desktop update endpoint in Tauri's dynamic-server format. */
export type DesktopUpdate = {
  version: string;
  notes: string;
  pub_date: string;
  url: string;
  signature: string;
};
