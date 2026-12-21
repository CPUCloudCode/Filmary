import type { CapacitorConfig } from '@capacitor/cli';
import app from '../native.app.json' with { type: 'json' };

/**
 * Remote-URL shell: the WebView loads the live Taleshelf origin, so cookies, CSRF checks and web
 * updates work exactly as in the browser. Only the offline/error page is bundled (www/).
 *
 * TALESHELF_APP_ORIGIN selects the server: unset → production; http://localhost:4180 for the local
 * stack (emulator/USB device with `adb reverse tcp:4180 tcp:4180` and `tcp:4181 tcp:4181`).
 * TALESHELF_CHANNEL=store marks store builds (updates through the store).
 */
const origin = new URL(process.env.TALESHELF_APP_ORIGIN || app.productionOrigin);
const local = origin.protocol === 'http:';
const channel = process.env.TALESHELF_CHANNEL === 'store' ? 'store' : 'direct';

const config: CapacitorConfig = {
  appId: app.appId,
  appName: app.name,
  webDir: 'www',
  backgroundColor: app.background.dark,
  server: {
    url: origin.origin,
    // Only for the local stack; release builds stay HTTPS-only.
    cleartext: local,
    // Other hosts (TMDB, JustWatch, Keycloak in a link) open in the system browser.
    allowNavigation: [],
    errorPath: 'offline.html',
  },
  // Both platforms append `TaleshelfApp/<version> (<platform>; <channel>)`; the web app switches to
  // app mode when it sees it (parseAppShell in packages/contracts).
  android: {
    appendUserAgent: `TaleshelfApp/${app.shellVersion} (android; ${channel})`,
    allowMixedContent: false,
    webContentsDebuggingEnabled: local,
  },
  ios: {
    appendUserAgent: `TaleshelfApp/${app.shellVersion} (ios; ${channel})`,
    contentInset: 'never',
    limitsNavigationsToAppBoundDomains: true,
  },
  plugins: {
    SplashScreen: {
      // The web app hides it as soon as the first real view is rendered
      // (components/shell/native-shell); after 6 s it goes away on its own in any case.
      launchAutoHide: true,
      launchShowDuration: 6000,
      backgroundColor: app.background.dark,
      showSpinner: false,
    },
    SystemBars: {
      // Correct --safe-area-inset-* values even in Android WebViews older than Chromium 140.
      insetsHandling: 'css',
    },
    StatusBar: {
      overlaysWebView: true,
    },
  },
};

export default config;
