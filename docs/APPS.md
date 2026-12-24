# Native apps (Android, iOS, Windows, macOS, Linux)

Taleshelf ships as a store and desktop app without a second UI code base. Both shells load the **live origin** of the web app (remote URL). Cookies, CSRF checks, roles and web updates therefore work exactly as in the browser. Only the start and offline page, the icon and the splash are bundled.

| Platform | Technology  | Distribution                                       | Shell updates                          |
| -------- | ----------- | -------------------------------------------------- | -------------------------------------- |
| Android  | Capacitor 8 | Google Play (AAB), signed APK in GitHub releases   | Play, or a notice about a newer APK    |
| iOS      | Capacitor 8 | App Store / TestFlight; unsigned IPA until then    | App Store                              |
| Windows  | Tauri 2     | Microsoft Store (MSIX), NSIS installer in releases | Store or signed Tauri updater          |
| macOS    | Tauri 2     | Universal DMG in releases                          | Signed Tauri updater                   |
| Linux    | Tauri 2     | AppImage, .deb, .rpm in releases (Flathub later)   | AppImage: Tauri updater, others notice |

Decisions (December 12, 2026): app ID `app.taleshelf`, main domain `taleshelf.app`. iOS and macOS are built on GitHub Actions; the Apple account follows later. Windows is mainly distributed through the Microsoft Store, the direct .exe is unsigned for now. Android is available from the Play Store and additionally as a direct APK.

## Repository layout

- `apps/native.app.json`: single source for name, app ID, URI scheme, shell version, origins and colors. `NATIVE_APP` in `packages/contracts/src/native.ts` must match it; a unit test checks this. Name and ID can be changed freely until the first store upload; after that the ID is fixed per store. The display name can always be changed.
- `apps/mobile`: Capacitor project (`capacitor.config.ts`, `android/`). The `ios/` project is generated at build time by `scripts/ios.mjs` until the Apple account exists.
- `apps/desktop`: Tauri project (`src-tauri/`). `scripts/run.mjs` applies the values from `native.app.json`.
- `scripts/native-offline.mjs`: creates the start and offline page of both shells from `apps/web/public/offline.html`.
- Web: `apps/web/src/lib/native/` (shell detection, bridge), `components/shell/native-shell.tsx` (splash, status bar, back button, sign-in handover, update notice), Settings → "About Taleshelf", `/download`, `/auth/app-return`.
- API: sign-in handover in `apps/api/src/auth/auth.service.ts`, downloads and desktop update endpoint in `apps/api/src/apps/`.
- `apps/mobile` and `apps/desktop` are deliberately **not** part of the pnpm workspace and have their own lockfiles. `pnpm check`, CI and Docker images therefore need neither Capacitor nor the Android SDK or Rust. Install once: `pnpm --dir apps/mobile install --ignore-workspace` and `pnpm --dir apps/desktop install --ignore-workspace`.

## App detection and app mode

Both shells append `TaleshelfApp/<version> (<android|ios|windows|macos|linux>; <store|direct>)` to the user agent. Based on that, the server sets `data-shell="mobile|desktop"` on `<html>`, so the app starts in app mode without flicker:

- No website footer. TMDB logo and notice (required by the TMDB terms), data sources, legal information and version are under **Settings → About Taleshelf** (`?section=about`). The installed PWA hides the footer through `display-mode: standalone` as well.
- Safe areas through `--inset-*` (Capacitor also provides `--safe-area-inset-*` for older Android WebViews) and `viewport-fit=cover`.
- No text selection, tap highlight or rubber-band scrolling on the app chrome. On phones, language and theme are only in the settings.
- Pull to refresh (`components/shell/pull-to-refresh.tsx`): pulling down at the top of a page fetches its data again; page, filters and sign-in stay. It also works in the installed PWA on touch devices, browsers keep their own gesture. It stays off while a dialog is open, a text field has the focus or a form on the page holds input, because fresh data could reset it. It is part of the web app, so installed apps get it without an app update.
- Android back button: closes dialogs and menus first, then navigates back; on the main tabs the app is minimized.
- External websites open in the system browser. In the app, `/download` redirects to "About Taleshelf".
- No service worker: the shells bring their own offline page, and the Android WebView sends a service worker's fetches without the app user agent, so pages would come back as the website. A worker registered earlier is unregistered in the app and the page reloads once.

The web app loads no native SDK. `lib/native/bridge.ts` only uses what the shells inject (`window.Capacitor.Plugins`, `window.__TAURI__`) and tolerates missing plugins. New web versions therefore also work with older shells.

## Sign-in through the IdP (locally and in production)

Google blocks OAuth in embedded WebViews, including desktop WebViews. Passkeys and password managers work better in the system browser. Every sign-in and every Keycloak account step (passkey, password, account deletion) therefore runs in the **system browser** (custom tab, Safari sheet or default browser). The session is handed over to the WebView with PKCE (RFC 8252):

1. The app creates a `verifier`, keeps it in the WebView and opens `APP_ORIGIN/api/auth/login?…&app=<platform>&app_challenge=<S256>` in the system browser.
2. Keycloak, client and redirect URI stay **unchanged**. For app transactions, however, the regular callback sets no cookie but stores the prepared session under a one-time code (Redis, 120 s, single use, bound to the challenge).
3. Return: Android and iOS directly receive `app.taleshelf:/auth/callback?code=…`. Desktop browsers land on `/auth/app-return`, which jumps to the app with a button (browsers ask first).
4. The app calls `POST /api/auth/app/exchange` with code and verifier (origin check, rate limit like sign-in). The API sets the HttpOnly cookie in the WebView, always persistent, because WebViews discard session cookies on exit. The device list shows the session as "Taleshelf App · Android".
5. Signing out in the app also ends the Keycloak SSO session on the server (logout with refresh token), so that the next sign-in can choose a different account.

A foreign app that intercepts the scheme cannot use the code: without the verifier it is worthless.

**Local:** `APP_ORIGIN=http://localhost:4180`, Keycloak `http://localhost:4181`. The same origins apply in the emulator or on a USB device:

```sh
adb reverse tcp:4180 tcp:4180
adb reverse tcp:4181 tcp:4181
```

Plain HTTP is only allowed if the origin is `http:` (local builds). **Production:** `https://taleshelf.app` with its own identity origin; nothing changes in Keycloak. During the closed alpha (`BETA_GATE=on`) the apps show the same password page as the website, once after installation. Before sign-in the app requests a one-time address so that the system browser is unlocked too ([Closed alpha](DEPLOYMENT.md#closed-alpha-password-gate)).

## Android: build and test locally

Requirements: Android Studio (SDK 36, emulator), **JDK 21** (Capacitor 8 compiles with Java 21; JDK 17 and Android Studio's JBR 25 do not work with Gradle 8.14). `apps/mobile/scripts/gradle.mjs` uses `TALESHELF_JAVA_HOME` (e.g. `C:/Program Files/Java/jdk-21`), otherwise a portable `.local/tools/jdk-21*`, otherwise `JAVA_HOME`. `ANDROID_HOME` is derived from the default path if necessary.

```sh
docker compose up -d                                   # local stack
pnpm --dir apps/mobile native:web                      # start/offline page
TALESHELF_APP_ORIGIN=http://localhost:4180 pnpm --dir apps/mobile exec cap sync android
node apps/mobile/scripts/gradle.mjs assembleDebug
emulator -avd <AVD>                                    # or a device over USB
adb reverse tcp:4180 tcp:4180 && adb reverse tcp:4181 tcp:4181
adb install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

Without `TALESHELF_APP_ORIGIN` the app points at production. Debug builds are called "Taleshelf Dev" (`app.taleshelf.debug`) and can be installed next to the release app.

Icons, adaptive icons and splash (light/dark, Android 12 splash API) are generated from the Taleshelf mark in `packages/ui/src/brand.ts`: `pnpm --dir apps/mobile native:assets`. The splash disappears as soon as the web app knows the session, after 6 s at the latest. Without a connection the app shows the offline page with "Try again". The WebView storage with the session cookie is excluded from Android backups and device transfers.

## iOS: unsigned build

`pnpm --dir apps/mobile native:ios <output.ipa>` runs on macOS with Xcode only. It generates the iOS project, adds the URL scheme for the sign-in return and the allowed app domain, and builds without a signature. The release workflow does this on a macOS runner when its option `ios` is switched on. It is off by default until the Apple account exists, so releases do not wait for a preview nobody can install.

**An unsigned IPA cannot be installed directly on an iPhone.** It proves that the build works. For tests on your own device it has to be signed with your own Apple ID, for example with Xcode or a sideloading tool; with a free Apple ID such an installation expires after seven days. Regular installation needs the Apple Developer Program: first TestFlight, then the App Store. The project is then committed, and `release.yml` gets a signed build with an App Store Connect API key.

## Desktop: build locally

Requirements on Windows: Rust (rustup, MSVC toolchain), Visual Studio Build Tools (C++) and WebView2 (included in Windows 11). Linux test builds run in WSL/Ubuntu with `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf rpm`. macOS builds only exist in CI.

```sh
pnpm --dir apps/desktop native:build:local   # "Taleshelf Local" against http://localhost:4180
pnpm --dir apps/desktop native:build         # production
pnpm --dir apps/desktop native:build:store   # without updater (Microsoft Store)
```

Result on Windows: `apps/desktop/src-tauri/target/release/bundle/nsis/Taleshelf_<v>_x64-setup.exe` (local: `Taleshelf Local_<v>_x64-setup.exe` with its own app ID `app.taleshelf.local`, runs next to the real app), about 2 MB. It installs per user, without administrator rights. `cargo` does not have to be in the `PATH`; `scripts/run.mjs` adds `~/.cargo/bin`.

Local builds sign updater packages if `TALESHELF_UPDATER_KEY` points at the key file (password in the same file name with the extension `.password`). Without a key, the installer is built without an updater signature.

The window starts invisible with the background color, so nothing flashes white at startup. It appears as soon as the web app has rendered (`app_ready`), after 6 s at the latest. The local start page checks the connection first and otherwise shows the offline page. A second start or a deep link brings the running instance to the front. The remote capability (`src-tauri/capabilities/app.json`) only allows the page events, opening links in the browser, `app_ready` and the update commands. Local builds additionally allow `http://localhost:4180` (`tauri.local.conf.json`).

## Updates

- **Content and features:** always live from the server, without an app release.
- **Desktop shell (direct builds):** `tauri-plugin-updater` checks `GET /api/apps/desktop/update/{target}/{arch}/{version}` 15 s after startup and then every 6 h. The API reads the published GitHub releases and answers with 204 or the Tauri JSON including the signature. The update downloads in the background and the web app shows "Version x is ready – Restart". "About Taleshelf" additionally offers "Check for updates". The ed25519 signature is mandatory and independent of Authenticode. A release can be withdrawn by turning it back into a draft.
- **Store builds** (Microsoft Store, App Store, Play) are updated by the respective store.
- **Forced update:** set `APP_MIN_SHELL_VERSION` if the bridge contract breaks. Older shells then show a blocking notice.

## Releases (GitHub)

The shells keep their own version (`shellVersion` in `apps/native.app.json`), because most releases only change the server. Raise it in a PR whenever something in `apps/mobile` or `apps/desktop` changes: the desktop updater and Android compare this number.

The workflow **Publish Taleshelf release** builds the apps only when this version is new and then attaches them to the release `v<version>` ([Deployment](DEPLOYMENT.md#building-a-release)). `scripts/app-release.mjs` decides:

- **No published release offers the version yet:** the apps are built. Drafts do not count, and a full release does not accept the files of a pre-release, because the download page ignores those.
- **Version already published, sources unchanged:** the apps are skipped, and the release notes link to the release that has them.
- **Version already published, sources changed:** the release stops before anything is built. Raise `shellVersion`, or turn off "apps" to release only the server.

For a change that only concerns the shells, start the workflow **Publish Taleshelf apps** by hand. It creates a draft `apps-v<shellVersion>`.

The files appear on the download page and in the updater only after the draft has been **published** (15 min cache). Pre-releases are ignored there. If several releases carry the same shell version, the most recent one counts.

| File                                                        | With signing secrets           | Without                                            |
| ----------------------------------------------------------- | ------------------------------ | -------------------------------------------------- |
| `Taleshelf_<v>_x64-setup.exe`                               | plus `.sig` for the updater    | installs, no self-update                           |
| `Taleshelf_<v>_universal.dmg`                               | signed and notarized           | ad-hoc signed, must be allowed once                |
| `Taleshelf_<v>_universal.app.tar.gz` (+ `.sig`)             | updater package                | not built                                          |
| `Taleshelf_<v>_amd64.AppImage`, `_amd64.deb`, `.x86_64.rpm` | AppImage plus `.sig`           | installs, no self-update                           |
| `Taleshelf-<v>.apk`                                         | signed, offered on `/download` | instead `-preview.apk`, only in the GitHub release |
| `Taleshelf-<v>-ios-unsigned.ipa`                            | only with the option `ios`     | same, see [iOS](#ios-unsigned-build)               |
| `SHA256SUMS.txt`                                            | always                         | always                                             |

Build provenance is attested for all files. The AAB (Play only, workflow artifact), MSIX (store only), keys and secrets never go into a release. GitHub allows files up to 2 GiB; downloads from the public repository cost nothing.

The preview APK is signed with a throwaway key that changes with every build. A newer preview therefore only installs after the previous one was removed.

### Signing secrets

All of them are optional and are stored under **Settings → Secrets and variables → Actions**. The build uses each one as soon as it exists.

| Secrets                                                                                                                    | Effect                           | Costs                                 |
| -------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------- |
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`                                                          | Self-updating desktop apps       | none, own key                         |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`                        | Real APK and AAB for Google Play | none, own key                         |
| `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | macOS app without a warning      | Apple Developer Program, $99 per year |

**Updater key** (once, outside the repository): `pnpm --dir apps/desktop exec tauri signer generate -w <path>/taleshelf-updater.key`. The public part is in `src-tauri/tauri.conf.json`. Keep the private key and password offline as well: without them, installed apps never receive updates again.

**Android key** (once, outside the repository):

```sh
keytool -genkeypair -v -keystore taleshelf-release.jks -alias taleshelf -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 taleshelf-release.jks   # → GitHub secret ANDROID_KEYSTORE_BASE64
```

Never commit the key and keep two offline backups: if the key of the direct APK is lost, users can no longer update it. For Google Play, supply **this key** when setting up Play App Signing, before the first upload (Play Console → app signing settings → use your own key). Otherwise Google generates its own, and people with the APK from the website would have to uninstall it before they can switch to the Play version. The Play build also needs the same or a higher `shellVersion`. Register the same certificate in the Android Developer Console later (developer verification, also for APKs outside Play worldwide from 2027). Local release builds read `TALESHELF_KEYSTORE_FILE`, `TALESHELF_KEYSTORE_PASSWORD`, `TALESHELF_KEY_ALIAS` and `TALESHELF_KEY_PASSWORD` from the environment.

The download page reads `APP_RELEASES_REPO` (default `CPUCloudCode/Taleshelf`). Store badges only appear with `APP_STORE_URL`, `PLAY_STORE_URL`, `MS_STORE_URL` or `FLATHUB_URL`. Before going live, replace the text-based store buttons with the official localized badges (brand guidelines of Apple, Google and Microsoft).

## Windows signing

The direct .exe is **unsigned** for now. SmartScreen shows a notice on startup; the download page explains this openly. Azure Artifact Signing is only available to individuals in the USA and Canada. In Germany, an OV certificate remains (about €200–500 per year). For the **Microsoft Store** (free individual account) an MSIX is submitted, which Microsoft signs itself. Tauri does not create an MSIX; Microsoft's `winapp` CLI does (Tauri guide), from the store build without the updater.

## Store checklists (before the first upload)

- **Google Play:** a new personal account needs a closed test with 12 testers over 14 days before production access. Also: data safety form, public URL for account deletion, content rating, privacy policy, targetSdk 36.
- **Microsoft Store:** individual account (free), MSIX, privacy URL, age rating.
- **Apple (phase 4):** Apple Developer Program, iOS project through `cap add ios` on macOS (CI). Guideline 4.2 demands real added value, so push, sharing and a "Continue watching" widget belong in the first iOS version. Guideline 4.8 demands an equivalent privacy-friendly sign-in alongside Google: argue that e-mail/password or passkey through Keycloak fulfills this, otherwise add "Sign in with Apple" as a Keycloak IdP. Also the app privacy details. Account deletion in the app exists.
- **Everywhere:** TMDB attribution in "About Taleshelf" (exists); do not announce features that do not exist yet.

## Still open

- Capacitor 9 (released in December 2026): requires Node 24, AGP 9.4/Gradle 9.8, minSdk 26, compile/targetSdk 37, Xcode 27 and iOS 16. `SystemBars.insetsHandling` also defaults to `native` now; Taleshelf sets `css` explicitly. Migrate with `npx cap migrate` once Node 24 runs locally and in CI, before the iOS launch at the latest. targetSdk 36 is sufficient for Google Play until the next increase (August 2027).
- Committed iOS project, TestFlight and signing (after the Apple account); macOS notarization.
- Push notifications (separate plan: new channel per notification type, FCM/APNs, worker).
- App links/universal links (`assetlinks.json`, `apple-app-site-association`) once links from e-mails should open directly in the app.
- MSIX pipeline for the Microsoft Store; Flathub.
