'use client';
import { NATIVE_APP, type AppShell } from '@taleshelf/contracts';

/**
 * Thin, feature-detected access to the native shells. Capacitor injects `window.Capacitor` with
 * proxies of the installed native plugins; Tauri (withGlobalTauri) injects `window.__TAURI__`.
 * The web bundle ships no native SDK: on the normal web every function here is a no-op. Newer
 * web releases must keep working with older shells, so every call tolerates a missing plugin.
 */
type Listener = { remove: () => Promise<void> | void };
type CapacitorPlugin = Record<string, (...args: never[]) => Promise<unknown>> & {
  addListener?: (event: string, handler: (data: never) => void) => Promise<Listener>;
};
type CapacitorGlobal = {
  isNativePlatform?: () => boolean;
  Plugins: Record<string, CapacitorPlugin | undefined>;
};
type TauriGlobal = {
  core: { invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T> };
  event: {
    listen: <T>(event: string, handler: (event: { payload: T }) => void) => Promise<() => void>;
  };
};

function capacitor(): CapacitorGlobal | null {
  const value = (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
  return value?.isNativePlatform?.() ? value : null;
}
function tauri(): TauriGlobal | null {
  return (globalThis as { __TAURI__?: TauriGlobal }).__TAURI__ ?? null;
}
function plugin(name: string) {
  return capacitor()?.Plugins[name] ?? null;
}
async function call<T = unknown>(
  name: string,
  method: string,
  options?: unknown,
): Promise<T | null> {
  const target = plugin(name)?.[method] as ((options?: unknown) => Promise<T>) | undefined;
  if (!target) return null;
  return target(options).catch(() => null);
}

/** Native splash screen / hidden desktop window: shown until the first real render. */
export function nativeReady() {
  void call('SplashScreen', 'hide', { fadeOutDuration: 200 });
  void tauri()
    ?.core.invoke('app_ready')
    .catch(() => undefined);
}

/** Light or dark status bar icons to match the page theme (Capacitor style names). */
export function nativeTheme(resolved: 'light' | 'dark') {
  void call('StatusBar', 'setStyle', { style: resolved === 'dark' ? 'DARK' : 'LIGHT' });
}

export async function nativeListen<T>(
  name: 'appUrlOpen' | 'backButton' | 'resume',
  handler: (data: T) => void,
): Promise<() => void> {
  const app = plugin('App');
  if (app?.addListener) {
    const listener = await app.addListener(name, handler as (data: never) => void);
    return () => void listener.remove();
  }
  const desktop = tauri();
  if (desktop && name === 'appUrlOpen')
    return desktop.event.listen<string>('app-url', (event) => handler({ url: event.payload } as T));
  return () => undefined;
}

/** URL that cold-started the app (Android/iOS), e.g. the sign-in return. */
export async function nativeLaunchUrl() {
  const result = await call<{ url?: string } | undefined>('App', 'getLaunchUrl');
  return result?.url ?? null;
}

export function nativeMinimize() {
  void call('App', 'minimizeApp');
}

/** Opens a URL outside the WebView: Custom Tab / Safari sheet on phones, default browser on PCs. */
export async function openSystemBrowser(url: string) {
  if (plugin('Browser')) return void (await call('Browser', 'open', { url }));
  const desktop = tauri();
  if (desktop)
    return void (await desktop.core.invoke('open_external', { url }).catch(() => undefined));
  window.open(url, '_blank', 'noopener');
}

// ─── Sign-in hand-off (see AuthService.exchangeAppHandoff) ───────────────────────────────────

const VERIFIER_KEY = 'taleshelf.appLogin';

function base64url(bytes: Uint8Array) {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/**
 * Auth routes that must run in the system browser inside an app: sign-in and registration (Google
 * refuses embedded WebViews), and Keycloak's own account steps (passkeys, password, deletion).
 */
export const systemBrowserAuth = /^\/api\/auth\/(?:login|delete-login|security\/[a-z-]+)$/;

/**
 * Closed alpha: the system browser does not know that the password was entered in this app. The API
 * answers with a one-time address that unlocks it too; without a gate the plain address is used.
 */
async function unlockedForBrowser(url: string) {
  const response = await fetch('/api/alpha/ticket', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ next: url }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!response?.ok) return url;
  const data = (await response.json().catch(() => null)) as { url?: string | null } | null;
  return data?.url ?? url;
}

export async function startAppAuth(href: string, shell: AppShell) {
  const url = new URL(href, window.location.origin);
  url.searchParams.set('app', shell.platform);
  if (url.pathname === '/api/auth/login' || url.pathname === '/api/auth/security/link') {
    // The verifier stays in this WebView; only its S256 hash travels through the browser.
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    localStorage.setItem(VERIFIER_KEY, JSON.stringify({ verifier, at: Date.now() }));
    url.searchParams.set('app_challenge', base64url(new Uint8Array(digest)));
  }
  await openSystemBrowser(await unlockedForBrowser(url.href));
}

/**
 * Handles `app.taleshelf:/auth/callback?code=…|return=…` from the system browser and answers the
 * same-origin path to show next (null if the link was not for us or the code was rejected).
 */
export async function finishAppAuth(
  link: string,
): Promise<{ path: string } | { error: string } | null> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  // `app.taleshelf:/auth/callback` (some platforms hand it over as `app.taleshelf://auth/callback`).
  if (
    url.protocol !== NATIVE_APP.scheme + ':' ||
    (url.host + url.pathname).replace(/^\/+/, '') !== 'auth/callback'
  )
    return null;
  void call('Browser', 'close');
  const back = url.searchParams.get('return');
  const code = url.searchParams.get('code');
  if (!code) return { path: back && back.startsWith('/') && !back.startsWith('//') ? back : '/' };
  const stored = JSON.parse(localStorage.getItem(VERIFIER_KEY) ?? 'null') as {
    verifier: string;
    at: number;
  } | null;
  localStorage.removeItem(VERIFIER_KEY);
  if (!stored || Date.now() - stored.at > 15 * 60_000) return { error: 'expired' };
  const response = await fetch('/api/auth/app/exchange', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, verifier: stored.verifier }),
  }).catch(() => null);
  if (!response?.ok) return { error: 'rejected' };
  const data = (await response.json()) as { returnTo?: string };
  return { path: data.returnTo ?? '/' };
}

// ─── Desktop shell updates (Tauri updater, see apps/desktop) ─────────────────────────────────

export type ShellUpdate = { version: string };

export function onShellUpdate(handler: (update: ShellUpdate) => void) {
  const desktop = tauri();
  if (!desktop) return () => undefined;
  let stop: (() => void) | undefined;
  void desktop.event
    .listen<ShellUpdate>('update-ready', (event) => handler(event.payload))
    .then((unlisten) => (stop = unlisten));
  // An update may already be waiting from the check at start-up.
  void desktop.core
    .invoke<ShellUpdate | null>('pending_update')
    .then((update) => update && handler(update))
    .catch(() => undefined);
  return () => stop?.();
}

export async function checkShellUpdate(): Promise<ShellUpdate | null | 'unsupported'> {
  const desktop = tauri();
  if (!desktop) return 'unsupported';
  return desktop.core.invoke<ShellUpdate | null>('check_update').catch(() => null);
}

export function restartToUpdate() {
  void tauri()
    ?.core.invoke('restart_to_update')
    .catch(() => undefined);
}
