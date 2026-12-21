# Native Apps (Android, iOS, Windows, macOS, Linux)

TaleShelf erscheint als Store- und Desktop-App, ohne zweiten UI-Code. Beide Hüllen laden die **Live-Origin** der Web-App (Remote-URL). Cookies, CSRF-Prüfung, Rollen und Web-Updates funktionieren deshalb genau wie im Browser. Gebündelt sind nur die Start- und Offline-Seite, das Icon und der Splash.

| Plattform | Technik     | Verteilung                                          | Updates der Hülle                         |
| --------- | ----------- | --------------------------------------------------- | ----------------------------------------- |
| Android   | Capacitor 8 | Google Play (AAB), signierte APK in GitHub Releases | Play bzw. Hinweis auf eine neue APK       |
| iOS       | Capacitor 8 | App Store / TestFlight (Build auf macOS-Runnern)    | App Store                                 |
| Windows   | Tauri 2     | Microsoft Store (MSIX), NSIS-Installer in Releases  | Store bzw. signierter Tauri-Updater       |
| macOS     | Tauri 2     | Universal-DMG in Releases                           | signierter Tauri-Updater                  |
| Linux     | Tauri 2     | AppImage, .deb, .rpm in Releases (Flathub später)   | AppImage: Tauri-Updater, deb/rpm: Hinweis |

Entscheidungen (12.12.2026): App-ID `app.taleshelf`, Hauptdomain voraussichtlich `taleshelf.app`. iOS und macOS werden über GitHub Actions gebaut, das Apple-Konto folgt später. Windows läuft vor allem über den Microsoft Store, die direkte .exe ist vorerst unsigniert. Android gibt es im Play Store und zusätzlich als direkte APK.

## Aufbau im Repository

- `apps/native.app.json`: einzige Quelle für Name, App-ID, URI-Schema, Hüllen-Version, Origins und Farben. `NATIVE_APP` in `packages/contracts/src/native.ts` muss dazu passen, ein Unit-Test prüft das. Name und ID sind bis zum ersten Store-Upload frei änderbar, danach ist die ID je Store fest. Der Anzeigename bleibt immer änderbar.
- `apps/mobile`: Capacitor-Projekt (`capacitor.config.ts`, `android/`, später `ios/`).
- `apps/desktop`: Tauri-Projekt (`src-tauri/`). `scripts/run.mjs` übernimmt die Werte aus `native.app.json`.
- `scripts/native-offline.mjs`: erzeugt Start- und Offline-Seite für beide Hüllen aus `apps/web/public/offline.html`.
- Web: `apps/web/src/lib/native/` (Hüllen-Erkennung, Bridge), `components/shell/native-shell.tsx` (Splash, Statusleiste, Zurück-Taste, Login-Übergabe, Update-Hinweis), Einstellungen → „Über TaleShelf“, `/download`, `/auth/app-return`.
- API: Login-Übergabe in `apps/api/src/auth/auth.service.ts`, Downloads und Desktop-Update-Endpunkt in `apps/api/src/apps/`.
- `apps/mobile` und `apps/desktop` gehören bewusst **nicht** zum pnpm-Workspace und haben eigene Lockfiles. `pnpm check`, CI und Docker-Images brauchen deshalb weder Capacitor, Android SDK noch Rust. Einmalig installieren: `pnpm --dir apps/mobile install --ignore-workspace` bzw. `pnpm --dir apps/desktop install --ignore-workspace`.

## App-Erkennung und App-Modus

Beide Hüllen hängen `TaleShelfApp/<version> (<android|ios|windows|macos|linux>; <store|direct>)` an den User-Agent. Der Server setzt danach `data-shell="mobile|desktop"` an `<html>`, die App startet also ohne Flackern im App-Modus:

- kein Website-Footer. TMDB-Logo und -Hinweis (Pflicht nach den TMDB-Bedingungen), Datenquellen, Rechtliches und Version stehen unter **Einstellungen → Über TaleShelf** (`?section=about`). Die installierte PWA blendet den Footer per `display-mode: standalone` ebenfalls aus.
- Safe Areas über `--inset-*` (Capacitor liefert `--safe-area-inset-*` auch für ältere Android-WebViews) und `viewport-fit=cover`.
- keine Text-Auswahl, kein Tap-Highlight und kein Gummiband-Scrollen an der App-Chrome. Sprache und Theme stehen auf Telefonen nur in den Einstellungen.
- Android-Zurück-Taste: schließt zuerst Dialoge und Menüs, geht dann zurück, auf den Haupt-Tabs wird die App minimiert.
- Fremde Websites öffnen im System-Browser. `/download` leitet in der App auf „Über TaleShelf“ um.
- kein Service Worker: Die Hüllen bringen ihre eigene Offline-Seite mit, und die Android-WebView schickt Fetches eines Service Workers ohne den App-User-Agent. Seiten kämen dann als Website zurück. Ein früher registrierter Worker wird in der App abgemeldet und die Seite einmal neu geladen.

Die Web-App lädt kein natives SDK. `lib/native/bridge.ts` nutzt nur das, was die Hüllen injizieren (`window.Capacitor.Plugins`, `window.__TAURI__`), und verträgt fehlende Plugins. So funktionieren neue Web-Stände auch mit älteren Hüllen.

## Anmeldung über den IdP (lokal und in Produktion)

Google blockiert OAuth in eingebetteten WebViews, auch in Desktop-WebViews. Passkeys und Passwortmanager funktionieren im System-Browser besser. Deshalb läuft jeder Login und jeder Keycloak-Kontoschritt (Passkey, Passwort, Konto löschen) im **System-Browser** (Custom Tab, Safari-Sheet bzw. Standardbrowser). Die Sitzung wird per PKCE an die WebView übergeben (RFC 8252):

1. Die App erzeugt einen `verifier`, merkt ihn sich in der WebView und öffnet `APP_ORIGIN/api/auth/login?…&app=<plattform>&app_challenge=<S256>` im System-Browser.
2. Keycloak, Client und Redirect-URI bleiben **unverändert**. Der normale Callback setzt für App-Transaktionen aber kein Cookie, sondern legt die vorbereitete Sitzung unter einem Einmal-Code ab (Redis, 120 s, einmalig, an die Challenge gebunden).
3. Rücksprung: Android und iOS bekommen direkt `app.taleshelf:/auth/callback?code=…`. Desktop-Browser landen auf `/auth/app-return`, das mit einem Button in die App springt (Browser fragen vorher nach).
4. Die App ruft `POST /api/auth/app/exchange` mit Code und Verifier auf (Origin-Check, Rate-Limit wie Login). Die API setzt das HttpOnly-Cookie in der WebView, immer persistent, weil WebViews Sitzungscookies beim Beenden verwerfen. In der Geräteliste steht die Sitzung als „TaleShelf App · Android“.
5. Abmelden in der App beendet auch die Keycloak-SSO-Sitzung serverseitig (Logout mit Refresh-Token), damit der nächste Login ein anderes Konto wählen kann.

Eine fremde App, die das Schema abfängt, kann mit dem Code nichts anfangen: Ohne Verifier ist er wertlos.

**Lokal:** `APP_ORIGIN=http://localhost:4180`, Keycloak `http://localhost:4181`. Im Emulator oder auf einem USB-Gerät gelten dieselben Origins:

```sh
adb reverse tcp:4180 tcp:4180
adb reverse tcp:4181 tcp:4181
```

Klartext-HTTP ist nur erlaubt, wenn die Origin `http:` ist (lokale Builds). **Produktion:** `https://taleshelf.app` mit eigener Identity-Origin, an Keycloak ändert sich nichts. Während der geschlossenen Beta (`BETA_GATE=on`) zeigen die WebViews keinen Basic-Auth-Dialog. Gegen Produktion funktionieren die Apps deshalb erst mit `BETA_GATE=off`. Nur der Desktop-Update-Endpunkt ist von der Sperre ausgenommen.

## Android: lokal bauen und testen

Voraussetzungen: Android Studio (SDK 36, Emulator), **JDK 21** (Capacitor 8 kompiliert mit Java 21; JDK 17 und das JBR 25 von Android Studio passen nicht zu Gradle 8.14). `apps/mobile/scripts/gradle.mjs` nimmt `TALESHELF_JAVA_HOME` (z. B. `C:/Program Files/Java/jdk-21`), sonst ein portables `.local/tools/jdk-21*`, sonst `JAVA_HOME`. `ANDROID_HOME` wird bei Bedarf aus dem Standardpfad abgeleitet.

```sh
docker compose up -d                                   # lokaler Stack
pnpm --dir apps/mobile native:web               # Start-/Offline-Seite
TALESHELF_APP_ORIGIN=http://localhost:4180 pnpm --dir apps/mobile exec cap sync android
node apps/mobile/scripts/gradle.mjs assembleDebug
emulator -avd <AVD>                                    # oder Gerät per USB
adb reverse tcp:4180 tcp:4180 && adb reverse tcp:4181 tcp:4181
adb install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

Ohne `TALESHELF_APP_ORIGIN` zeigt die App auf Produktion. Debug-Builds heißen „TaleShelf Dev“ (`app.taleshelf.debug`) und lassen sich neben der Release-App installieren.

Icons, adaptive Icons und Splash (hell/dunkel, Android-12-Splash-API) entstehen aus dem TaleShelf-Zeichen in `apps/web/src/app/icon.svg`: `pnpm --dir apps/mobile native:assets`. Der Splash verschwindet, sobald die Web-App die Sitzung kennt, spätestens nach 6 s. Ohne Verbindung zeigt die App die Offline-Seite mit „Erneut versuchen“. Der WebView-Speicher mit dem Sitzungscookie ist von Android-Backups und Geräteumzügen ausgenommen.

**Signierung:** Release-Builds lesen `TALESHELF_KEYSTORE_FILE`, `TALESHELF_KEYSTORE_PASSWORD`, `TALESHELF_KEY_ALIAS` und `TALESHELF_KEY_PASSWORD` (lokal aus der Umgebung, in CI aus Secrets). Den Upload-/Direkt-Schlüssel nie committen, sondern doppelt offline sichern: Geht der Schlüssel der direkten APK verloren, können Nutzer sie nicht mehr aktualisieren. Für Google Play übernimmt Play App Signing den App-Schlüssel. Dasselbe Zertifikat später in der Android Developer Console registrieren (Entwicklerverifizierung, weltweit ab 2027 auch für APKs außerhalb von Play).

Erzeugen (einmalig, außerhalb des Repos):

```sh
keytool -genkeypair -v -keystore taleshelf-release.jks -alias taleshelf -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 taleshelf-release.jks   # → GitHub-Secret ANDROID_KEYSTORE_BASE64
```

## Desktop: lokal bauen

Voraussetzungen unter Windows: Rust (rustup, MSVC-Toolchain), Visual Studio Build Tools (C++) und WebView2 (in Windows 11 enthalten). Linux-Testbuilds laufen in WSL/Ubuntu mit `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf rpm`. macOS-Builds gibt es nur in CI.

```sh
pnpm --dir apps/desktop native:build:local   # „TaleShelf Local“ gegen http://localhost:4180
pnpm --dir apps/desktop native:build         # Produktion
pnpm --dir apps/desktop native:build:store   # ohne Updater (Microsoft Store)
```

Ergebnis unter Windows: `apps/desktop/src-tauri/target/release/bundle/nsis/TaleShelf_<v>_x64-setup.exe` (lokal: `TaleShelf Local_<v>_x64-setup.exe`, eigene App-ID `app.taleshelf.local`, läuft neben der echten App), rund 2 MB. Installiert wird pro Benutzer, ohne Administratorrechte. `cargo` muss nicht im `PATH` stehen, `scripts/run.mjs` ergänzt `~/.cargo/bin`.

Lokale Builds signieren Updater-Pakete, wenn `TALESHELF_UPDATER_KEY` auf die Schlüsseldatei zeigt (Passwort in derselben Datei mit Endung `.password`). Ohne Schlüssel entsteht der Installer ohne Updater-Signatur. Schlüssel erzeugen (einmalig, außerhalb des Repos): `pnpm --dir apps/desktop exec tauri signer generate -w <pfad>/filmary-updater.key`. Der öffentliche Teil steht in `src-tauri/tauri.conf.json`. Den privaten Schlüssel und das Passwort als GitHub-Secrets hinterlegen und offline sichern: Ohne ihn erreichen installierte Apps keine Updates mehr.

Das Fenster startet unsichtbar mit der Hintergrundfarbe, damit beim Start nichts weiß aufblitzt. Es erscheint, sobald die Web-App gerendert hat (`app_ready`), spätestens nach 6 s. Die lokale Startseite prüft zuerst die Verbindung und zeigt sonst die Offline-Seite. Ein zweiter Start oder ein Deep Link holt die laufende Instanz nach vorn. Die Remote-Capability (`src-tauri/capabilities/app.json`) erlaubt der Seite nur Events, Links im Browser öffnen, `app_ready` und die Update-Befehle. Lokale Builds erlauben zusätzlich `http://localhost:4180` (`tauri.local.conf.json`).

## Updates

- **Inhalte und Funktionen:** immer live vom Server, ohne App-Release.
- **Desktop-Hülle (direkte Builds):** `tauri-plugin-updater` prüft 15 s nach dem Start und danach alle 6 h `GET /api/apps/desktop/update/{target}/{arch}/{version}`. Die API liest die veröffentlichten GitHub-Releases `apps-v*` und antwortet mit 204 oder dem Tauri-JSON samt Signatur. Das Update wird im Hintergrund geladen, die Web-App zeigt „Version x ist bereit – Neu starten“. Unter „Über TaleShelf“ gibt es zusätzlich „Nach Updates suchen“. Die ed25519-Signatur ist Pflicht und unabhängig von Authenticode. Der öffentliche Schlüssel steht in `tauri.conf.json`, der private nur als Secret `TAURI_SIGNING_PRIVATE_KEY` (+ Passwort) und offline gesichert. Ein Release lässt sich zurückziehen, indem man es wieder als Entwurf markiert.
- **Store-Builds** (Microsoft Store, App Store, Play) aktualisiert der jeweilige Store.
- **Zwangs-Update:** `APP_MIN_SHELL_VERSION` setzen, wenn sich der Bridge-Vertrag bricht. Ältere Hüllen zeigen dann einen blockierenden Hinweis.

## Releases (GitHub)

Eigene Versionslinie: Tag `apps-v<MAJOR.MINOR.PATCH>`, unabhängig von den Web-Tags `v0.x`. Ablauf:

1. `shellVersion` in `apps/native.app.json` per PR erhöhen, CI grün.
2. Workflow **Publish TaleShelf apps** (`.github/workflows/apps-release.yml`) mit Version und geprüftem `main`-SHA starten. Er baut Windows, Linux, macOS und Android, erzeugt `SHA256SUMS.txt` und Provenienz-Attestierungen und legt einen **Draft-Release** an.
3. Den Entwurf prüfen (Installer testen) und veröffentlichen. Erst dann sehen ihn die Download-Seite (15 min Cache) und der Updater.

Release-Dateien: `TaleShelf_<v>_x64-setup.exe` (+ `.sig`), `TaleShelf_<v>_universal.dmg`, `TaleShelf_<v>_universal.app.tar.gz` (+ `.sig`), `TaleShelf_<v>_amd64.AppImage` (+ `.sig`), `TaleShelf_<v>_amd64.deb`, `TaleShelf-<v>-1.x86_64.rpm`, `TaleShelf-<v>.apk`, `SHA256SUMS.txt`. Nicht in den Release kommen das AAB (nur Play, Workflow-Artefakt), MSIX (nur Store), Schlüssel und Secrets. GitHub erlaubt Dateien bis 2 GiB. Downloads aus dem öffentlichen Repository kosten nichts.

Secrets: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Später kommen `APPLE_*` und ein App-Store-Connect-API-Key dazu, optional ein Windows-OV-Zertifikat.

Die Download-Seite liest `APP_RELEASES_REPO` (Standard `CPUCloudCode/TaleShelf`). Store-Badges erscheinen erst mit `APP_STORE_URL`, `PLAY_STORE_URL`, `MS_STORE_URL` bzw. `FLATHUB_URL`. Vor dem Livegang die textbasierten Store-Buttons durch die offiziellen, lokalisierten Badges ersetzen (Markenrichtlinien von Apple, Google und Microsoft).

## Windows-Signierung

Die direkte .exe ist vorerst **unsigniert**. SmartScreen zeigt beim Start einen Hinweis, die Download-Seite erklärt das offen. Azure Artifact Signing gibt es für Privatpersonen nur in den USA und Kanada. In Deutschland bleibt ein OV-Zertifikat (etwa 200–500 € im Jahr). Für den **Microsoft Store** (kostenloses Einzelkonto) wird ein MSIX eingereicht, das Microsoft selbst signiert. Tauri erzeugt kein MSIX, das übernimmt Microsofts `winapp` CLI (Tauri-Anleitung) aus dem Store-Build ohne Updater.

## Store-Checklisten (vor dem ersten Upload)

- **Google Play:** Ein neues privates Konto braucht vor der Produktionsfreigabe einen geschlossenen Test mit 12 Testern über 14 Tage. Außerdem: Data-Safety-Formular, öffentliche URL zur Kontolöschung, Inhaltseinstufung, Datenschutzerklärung, targetSdk 36.
- **Microsoft Store:** Einzelkonto (kostenlos), MSIX, Datenschutz-URL, Altersfreigabe.
- **Apple (Phase 4):** Apple-Developer-Programm, iOS-Projekt per `cap add ios` auf macOS (CI). Richtlinie 4.2 verlangt echten Mehrwert, deshalb gehören Push, Teilen und ein Widget „Weiterschauen“ zur ersten iOS-Version. Richtlinie 4.8 verlangt neben Google eine gleichwertige datensparsame Anmeldung: begründen, dass E-Mail/Passwort bzw. Passkey über Keycloak das erfüllt, sonst „Sign in with Apple“ als Keycloak-IdP ergänzen. Dazu App-Datenschutzangaben. Kontolöschung in der App ist vorhanden.
- **Überall:** TMDB-Attribution in „Über TaleShelf“ (vorhanden), keine Funktionen ankündigen, die es noch nicht gibt.

## Noch offen

- Capacitor 9 (Dezember 2026 erschienen): verlangt Node 24, AGP 9.4/Gradle 9.8, minSdk 26, compile/targetSdk 37, Xcode 27 und iOS 16. Außerdem ist `SystemBars.insetsHandling` jetzt standardmäßig `native`; TaleShelf setzt `css` ausdrücklich. Umstieg per `npx cap migrate`, sobald lokal und in CI Node 24 läuft, spätestens vor dem iOS-Start. targetSdk 36 genügt Google Play bis zur nächsten Anhebung (August 2027).
- iOS-Projekt, TestFlight und Signierung (nach Apple-Konto); macOS-Notarisierung.
- Push-Benachrichtigungen (eigener Plan: neuer Kanal je Benachrichtigungstyp, FCM/APNs, Worker).
- App Links/Universal Links (`assetlinks.json`, `apple-app-site-association`), sobald Links aus E-Mails direkt in der App aufgehen sollen.
- MSIX-Pipeline für den Microsoft Store; Flathub.
