# Deployment auf einen VPS

Verbindlicher Ablauf für Releases und den Produktionsbetrieb von Taleshelf. Agenten und Menschen folgen diesem Dokument; Abweichungen hier nachtragen. Ergänzend: [OPERATIONS.md](OPERATIONS.md) (Backup/Restore, Rollen, Beobachtbarkeit).

## Grundsätze

- **Nie auf dem Server bauen.** Images werden mit GitHub Actions oder auf einem Entwicklungsrechner gebaut, nach GHCR gepusht und auf dem VPS nur gezogen. Der Next.js-Build braucht mehrere GB RAM und würde den laufenden Betrieb gefährden.
- **Jedes Release hat eine Version** (`0.14.0`, `0.14.0-beta.1`) und entspricht genau einem Commit mit Git-Tag `v<version>`. Kein `latest`.
- **Images enthalten keine Secrets und keine Serveradressen.** Alles kommt zur Laufzeit aus `.env.production` (nur auf dem Server, `chmod 600`, nie committen). `.dockerignore` schließt `.env*` aus.
- **Keine Datenbank-/Volume-Resets.** Migrationen laufen vorwärts über den `migrate`-Dienst.
- **Laufzeit:** Öffentliche Node-Dienste laufen als UID 65532 in einer minimalen Distroless-Basis ohne Shell/Paketmanager. Diagnose über Node oder separate Tooling-Container. Das gemeinsame `database`-Release-Image für App und Identity enthält PostgreSQL 18.7 mit Paketupdates und läuft direkt als `postgres`, ohne `gosu`. Migration/DB-Tools bleiben getrennte Images. Bei Updates bestehende PostgreSQL-18-Volumes weiterverwenden; Hinweise der Minor-Releases zu Indizes beachten.
- **Dependency-Fixes:** Das `gateway`-Release-Image baut Caddy 2.11.9 mit `x/net` 0.62.0. Das Identity-Image ersetzt Guava durch das SHA-256-geprüfte 33.7.2-jre und führt danach Keycloaks Build aus. Der ursprüngliche JAR-Dateiname bleibt wegen des Upstream-Classpaths erhalten; die interne Maven-Version ist aktualisiert. Beim nächsten Keycloak-Update diese Übergangskorrektur erneut prüfen und entfernen, sobald der Hersteller den Fix mitliefert. Alle Images ausschließlich mit dem Release-Skript außerhalb des VPS bauen.

## Kapazität (Stand Beta)

Gemessen im Leerlauf (lokaler Stack): Keycloak ≈ 520 MB, API ≈ 245 MB, Worker ≈ 175 MB, Web/Support/Support-API/Staff je 45–85 MB, Postgres/Redis/Identity-DB/Caddy je 20–85 MB, zusammen ≈ 1,4 GB. Unter Last 2–2,5 GB einplanen.

- **Empfehlung:** x86-VPS (`linux/amd64`, passend zu den Images) mit 4 GB RAM, 2 vCPU, 2 GB Swap, Standort Deutschland/EU. ARM-Server brauchen `TALESHELF_PLATFORM=linux/arm64` beim Release.
- **Redis:** Sitzungen, Rate Limits und Queues verwenden `redis` mit `REDIS_MAXMEMORY` (Standard 512 MB) und `noeviction`. Der TMDB-Antwortcache verwendet getrennt `redis-cache` mit `REDIS_CACHE_MAXMEMORY` (Standard 256 MB), `allkeys-lru` und ohne Persistenz. In Produktion ist diese Trennung verpflichtend. Die Readiness prüft Schreibbarkeit und verweigert ab 90 % Kern-Redis-Belegung die Bereitschaft. Auf dem Host `vm.overcommit_memory=1` setzen, damit Redis' Hintergrundspeicherung nicht an `fork` scheitert.
- **Grenzen:** Das Produktions-Overlay setzt pro Dienst RAM-, CPU- und PID-Grenzen sowie rotierende Containerlogs. Die Speichergrenzen dürfen zusammen über dem Host-RAM liegen; sie ersetzen keine Messung von Spitzenlast, Swap, Disk und OOM-Neustarts auf dem konkreten VPS. Überschreibungen stehen in `.env.production.example`.
- **Bilder** (Avatare, Banner, Community-Bilder) liegen bewusst in Postgres (Limits 1–3 MB, im Browser zugeschnitten). Sie respektieren die Profil-Sichtbarkeit und sind automatisch im Datenbank-Backup. Ein Objektspeicher (S3-kompatibel, EU-Region, privat mit signierten URLs) lohnt erst ab mehreren GB oder bei neuen Bildfunktionen.

## TMDB-Budget

TMDB nennt als Obergrenze „somewhere in the 40 requests per second range“ ([Rate Limiting](https://developer.themoviedb.org/docs/rate-limiting)); sie gilt für den Server (eine IP, ein Key), nicht pro Nutzer. Poster und Bilder laden Browser direkt von `image.tmdb.org`.

- Gemeinsamer Limiter über Redis für API und Worker (`packages/metadata/src/rate-limit.ts`): `TMDB_REQUESTS_PER_SECOND=35`, `TMDB_MAX_CONCURRENT=20` (Obergrenze 40). Importe zusätzlich höchstens 4/s. Ein `429` setzt eine gemeinsame Pause gemäß `Retry-After`.
- Interaktive Anfragen warten höchstens 6 s auf einen Slot, danach greift der Cache.
- Cache (`apps/api/src/catalog/swr-cache.ts`): stale-while-revalidate. Abgelaufene Einträge werden sofort geliefert und im Hintergrund erneuert, bleiben bis zu 7 Tage Rückfall bei TMDB-Störungen; gleichzeitige Fehlschläge desselben Schlüssels teilen sich eine Anfrage.
- Nicht-kommerzielle Nutzung ist kostenlos; Werbung oder Bezahlfunktionen brauchen eine kommerzielle TMDB-Lizenz. Attribution/Logo im Credits-Bereich vor dem öffentlichen Start prüfen.

## Buchquellen

Alle Buchquellen sind kostenlos; ohne Schlüssel bleibt eine Quelle aus und die App zeigt das offen an (Details und Lizenzregeln: [Bücher](BOOKS.md#quellen-architektur-014)).

- `OPEN_LIBRARY_ENABLED` / `OPEN_LIBRARY_CONTACT` wie bisher; `DNB_ENABLED=true` (Deutsche Nationalbibliothek, ohne Schlüssel, CC0).
- `HARDCOVER_API_TOKEN`: persönliches Token eines Betreiberkontos unter hardcover.app → Settings → API (nur Server, nie im Browser; läuft nach der gewählten Frist ab und kann in der Beta ohne Ankündigung zurückgesetzt werden). Gratisplan 60/min, 5.000/Tag; Taleshelf nutzt höchstens 4.500/Tag und nur Katalogdaten. Hardcover verlangt für öffentlich gezeigte Bilder eine DMCA-/Takedown-Seite: `/copyright` (Footer „Urheberrecht (DMCA)“) beschreibt Meldung, Entfernung, Gegendarstellung und Wiederholungsfälle; die Kontaktadresse kommt aus `LEGAL_NAME`/`LEGAL_ADDRESS`/`LEGAL_EMAIL`. Vor dem öffentlichen Start müssen diese Werte gesetzt sein, sonst zeigt die Seite offen, dass der Kontakt fehlt. Für US-Safe-Harbor zusätzlich einen DMCA-Agenten beim U.S. Copyright Office registrieren (optional, kostenpflichtig).
- `GOOGLE_BOOKS_API_KEY`: Google-Cloud-Projekt → „Books API“ aktivieren → API-Schlüssel, auf die Books API und die Server-IP beschränken. 1.000 Anfragen/Tag frei, Taleshelf nutzt höchstens 900. Google-Werte werden nur 30 Tage gehalten.
- `HARDCOVER_OAUTH_CLIENT_ID` / `HARDCOVER_OAUTH_CLIENT_SECRET`: Developer-App vom Typ „Web app (server-side)“ für die Kontoverbindung. Als Redirect-URI `https://<APP_HOST>/api/books/hardcover/callback` eintragen (lokal `http://localhost:4180/api/books/hardcover/callback`); abweichende öffentliche Adressen über `HARDCOVER_OAUTH_REDIRECT_URI`. Das Secret zeigt Hardcover nur einmal; es gehört nur in `.env.production`.
- `TRAKT_CLIENT_ID` (optional `TRAKT_CLIENT_SECRET`): App unter trakt.tv/oauth/applications für Import und optionalen Abgleich mit einem Trakt-Konto. Die Anmeldung läuft über PKCE, die Client-ID genügt; ein Secret wird nur mitgeschickt, wenn Trakt eines ausgestellt hat. Development-Apps lassen nur den Inhaber und bis zu 16 eingeladene Personen zu, für den Betrieb braucht es den Production-Zugang (eigene Client-ID, nur `https://`-Redirects). Redirect-URI `https://<APP_HOST>/api/me/trakt/callback` (lokal `http://localhost:4180/api/me/trakt/callback`); abweichende öffentliche Adressen über `TRAKT_REDIRECT_URI`. Leere Client-ID schaltet die Verbindung ab, der Datei-Import bleibt. Details zu PKCE, Production-Zugang und Token-Erneuerung: [TRAKT.md](TRAKT.md).
- `NYT_BOOKS_API_KEY`: developer.nytimes.com → App mit „Books API“ (nur der API-Key wird gebraucht, das Secret nicht). 500/Tag, 5/min; die Übersicht wird höchstens alle 12 Stunden abgerufen. Pflichtnennung „Data provided by The New York Times“ steht unter der Liste.
- Kostenpflichtige Quellen (ISBNdb ab 14,99 $/Monat, API.market) sind nicht angebunden; der Adapter-Pfad ist in BOOKS.md beschrieben.

## Release bauen und pushen

Wenn „Taleshelf checks“ für den Release-Commit auf `main` grün ist, den Workflow „Publish Taleshelf images“ für `main` mit der Version und dem vollständigen Commit-SHA starten. Der Workflow prüft den SHA und den CI-Lauf und nutzt das Repository-Token für GHCR. Nach erfolgreichem Image-Push den Git-Tag auf genau diesen SHA setzen.

Wenn GHCR einzelne Pakete beim Push mit `denied` abweist, in den Einstellungen des betroffenen Pakets unter „Manage Actions access“ die Schreibberechtigung für `CPUCloudCode/Taleshelf` prüfen. `packages: write` im Workflow gilt im Rahmen des Paket-Zugriffs. Pakete, die der Workflow selbst anlegt, sind automatisch mit dem Repository verknüpft. Das betrifft vor allem ältere, von Hand angelegte Pakete. Ein abgebrochener Lauf kann bereits einzelne Images veröffentlicht haben. Den nächsten vollständigen Lauf mit einer neuen Versionsnummer starten. [GitHub-Paketberechtigungen](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)

```sh
git tag -a v0.20.0-alpha.1 <geprüfter-commit-sha> -m "Taleshelf 0.20.0-alpha.1"
git push origin v0.20.0-alpha.1
```

### Alternativ lokal

Einmalig: GitHub Personal Access Token (classic) mit `write:packages` anlegen und `docker login ghcr.io -u CPUCloudCode` (Token als Passwort). Pakete bleiben privat.

```sh
pnpm format:check && pnpm check            # bzw. Docker-Toolchain laut README
git commit …                               # Arbeitsbaum muss sauber sein
sh scripts/release-images.sh 0.14.0-beta.1 # baut database, migrate, api, worker, web, support-api, support, staff, identity, gateway nacheinander und pusht
git tag -a v0.14.0-beta.1 -m "Taleshelf 0.14.0-beta.1" && git push origin v0.14.0-beta.1
```

Ergebnis: `ghcr.io/cpucloudcode/taleshelf-<dienst>:<version>` (Releases vor der Umbenennung liegen weiter unter `ghcr.io/cpucloudcode/filmary-<dienst>`; Umzug bestehender Server: [OPERATIONS.md](OPERATIONS.md)) mit OCI-Labels für Quelle, Version und Commit. Ändert sich ein Release, eine neue Version vergeben, nie einen Tag überschreiben.

Für den Browserlauf mit echten Metadaten den Workflow „Taleshelf checks“ manuell mit `provider_e2e` und dem Actions-Secret `TALESHELF_TMDB_ACCESS_TOKEN` starten. Ein fehlender TMDB-Zugang oder fehlende Katalogdaten brechen den Lauf ab. Open-Library-Tests sind in diesem Lauf ebenfalls aktiviert. Fehlgeschlagene Fälle werden einmal nach Ablauf des Rate-Limit-Fensters wiederholt. Ein erst bei Wiederholung bestandener Fall bleibt im Playwright-Bericht erkennbar.

### App-Releases (Android, Windows, macOS, Linux)

Die nativen Hüllen haben eine eigene Versionslinie (`apps-v<version>`, Version in `apps/native.app.json`). Sie werden über den Workflow „Publish Taleshelf apps“ als Draft-Release mit Installern, APK, Updater-Signaturen und `SHA256SUMS.txt` gebaut und nach dem Test manuell veröffentlicht. Server-Releases brauchen dafür kein neues Image: Download-Seite und Desktop-Updater lesen die GitHub-Releases über die API (`APP_RELEASES_REPO`, 15 min Cache). Ablauf, Secrets, Signierung und Store-Checklisten: [Native Apps](APPS.md).

## Domain und DNS

Produktionsdomain ist `taleshelf.app`, registriert bei OVHcloud. Die Endung `.app` ist fest auf HTTPS eingestellt (HSTS-Preload): Browser öffnen sie nie über HTTP. Das Gateway holt die Zertifikate für alle Hosts automatisch bei Let's Encrypt. Ein Zertifikat oder Hosting beim Registrar ist nicht nötig.

| Name in der Zone | Typ                      | Ziel                                                    | Zweck                                                                          |
| ---------------- | ------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------ |
| (leer)           | A, ggf. AAAA             | IP des VPS                                              | `APP_HOST`: App, Browser-API unter `/api`, Entwickler-API unter `/api/v1`      |
| `www`            | A, ggf. AAAA, oder CNAME | IP des VPS bzw. `taleshelf.app.`                        | Leitet dauerhaft auf `https://taleshelf.app` um                                |
| `auth`           | A, ggf. AAAA             | IP des VPS                                              | `IDENTITY_HOST`: Anmeldung, Registrierung und Konto-Sicherheit (Keycloak)      |
| `support`        | A, ggf. AAAA             | IP des VPS                                              | `SUPPORT_HOST`: Hilfe-Center, Tickets und Staff-Bereich unter `/staff`         |
| `mail`           | TXT/MX laut Resend       | Werte aus dem Resend-Dashboard                          | Absenderdomain für Mails, kein Webdienst ([RESEND.md](RESEND.md))              |
| (leer)           | CAA (optional)           | `0 issue "letsencrypt.org"` und `0 issue "sectigo.com"` | Nur Let's Encrypt und Caddys Ausweich-CA ZeroSSL dürfen Zertifikate ausstellen |

Eine eigene `api.`-Subdomain gibt es bewusst nicht. Die Browser-API läuft unter derselben Adresse wie die App, damit HttpOnly-Sitzungscookies und der CSRF-Schutz ohne Cross-Origin-Freigaben auskommen. Entwickler-API und OAuth-Metadaten liegen ebenfalls dort.

AAAA-Einträge nur setzen, wenn der VPS über IPv6 erreichbar ist und die Firewall 80/443 auch für IPv6 öffnet. Let's Encrypt prüft bevorzugt über IPv6, ein toter AAAA-Eintrag lässt die Zertifikatsausstellung scheitern.

**Einträge bei OVHcloud anlegen:** Control Panel → Web Cloud → Domainnamen → `taleshelf.app` → Reiter „DNS-Zone“. Subdomains werden nicht gekauft oder separat angelegt: Jeder Eintrag in der Zone ist eine.

1. Vorhandene Standardeinträge der Domain selbst und von `www` (A/AAAA auf eine OVH-Parkseite) über das Stift-Symbol auf die IP des VPS ändern oder löschen. Ein CNAME von `www` auf `taleshelf.app.` kann bleiben. MX- und SPF-Einträge für OVH-Mail stören nicht, Resend nutzt die eigene Subdomain `mail`.
2. „Eintrag hinzufügen“ → Typ „A“ → bei „Subdomain“ `auth` eintragen (für die Domain selbst das Feld leer lassen) → bei „Ziel“ die IPv4-Adresse des VPS → Weiter → Bestätigen. Für `support` und `www` wiederholen, bei IPv6 dasselbe mit Typ „AAAA“.
3. Der Reiter „DNS-Server“ bleibt auf den OVH-Servern. DNSSEC lässt sich dort optional aktivieren.
4. Änderungen sind meist nach wenigen Minuten sichtbar, spätestens nach der angezeigten TTL. Prüfen: `nslookup auth.taleshelf.app 1.1.1.1`.

Das Gateway erst starten, wenn alle Namen auf den VPS zeigen. Sonst schlägt die Zertifikatsausstellung fehl, und Let's Encrypt sperrt nach fünf Fehlversuchen pro Name und Stunde weitere Versuche.

**Callback-Adressen in Produktion** (bei den Anbietern zusätzlich zu den lokalen eintragen, Details in [IDENTITY_PROVIDERS.md](IDENTITY_PROVIDERS.md)):

- Anmeldung: `https://auth.taleshelf.app/realms/filmary/broker/google/endpoint`, ebenso `…/broker/hardcover/endpoint` und `…/broker/trakt/endpoint`
- Hardcover-Kontoverbindung: `https://taleshelf.app/api/books/hardcover/callback`
- Trakt-Import und -Abgleich: `https://taleshelf.app/api/me/trakt/callback`

## VPS einrichten (einmalig)

1. **System:** Ubuntu 24.04 LTS. Deploy-Benutzer mit SSH-Schlüssel anlegen; in `/etc/ssh/sshd_config` `PasswordAuthentication no` und `PermitRootLogin no`. `unattended-upgrades` aktivieren. 2 GB Swap anlegen, `vm.overcommit_memory=1` in `/etc/sysctl.d/` setzen.
2. **Firewall:** `ufw` nur 22, 80, 443. Docker umgeht `ufw` für veröffentlichte Ports; deshalb veröffentlicht in Produktion nur das Gateway (Caddy) 80/443, alle anderen Dienste sind intern (`docker ps` nach dem Start prüfen).
3. **Docker:** Docker Engine + Compose-Plugin aus dem offiziellen Docker-Repository. Die Gruppe `docker` ist root-gleich: nur der Deploy-Benutzer.
4. **DNS:** Einträge laut [Domain und DNS](#domain-und-dns) auf den VPS setzen und warten, bis sie öffentlich sichtbar sind. Caddy holt TLS-Zertifikate automatisch (`ACME_EMAIL`).
5. **Konfiguration:** Repository auf dem Server klonen (es liefert Compose-Dateien, Caddyfile, Realm-Import und DB-Init), Release-Tag auschecken. `.env.production` aus `.env.production.example` anlegen, `chmod 600`. Jedes Secret einzeln mit `openssl rand -hex 32` erzeugen (`SESSION_ENCRYPTION_KEY` exakt 64 Hexzeichen), keine Werte aus der Entwicklung übernehmen. `TALESHELF_VERSION`, Hosts, SMTP, TMDB, `BETA_PASSWORD_HASH` (siehe Geschlossene Beta) und Betreiberangaben (`LEGAL_*`) ausfüllen. Optional die eigenen Profile als `SOCIAL_<NETZWERK>_URL` (Discord, GitHub, Reddit, Bluesky, Mastodon, Instagram, YouTube; nur HTTPS) eintragen: Der Footer zeigt sie als Icons unter dem Logo, leere Werte blenden ein Netzwerk aus.
6. **Registry:** `docker login ghcr.io` mit einem Token, das nur `read:packages` darf.
7. **Erststart:**

```sh
alias fc='docker compose -p taleshelf-production --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml'
fc config --quiet
fc pull
fc up -d --no-build --wait
```

8. **Keycloak:** Bootstrap-Admin (`KEYCLOAK_ADMIN`) nur für die Ersteinrichtung. Admin-, Metrics- und Health-Pfade sind am öffentlichen Identity-Host gesperrt; Verwaltung über `fc exec identity /opt/keycloak/bin/kcadm.sh …` auf dem Server. Danach persönliche Admin-Konten mit MFA anlegen und den Bootstrap-Admin löschen. SMTP im Realm per Test-Mail prüfen.
9. **Prüfen:** `node scripts/check-production.mjs` kontrolliert die gerenderte Konfiguration ohne Secrets auszugeben. Passwortsperre auf allen drei Hosts, Startseite, Registrierung mit Bestätigungsmail, Login/Logout, Profilbild-Upload, Titelseite mit TMDB-Daten, Support-Portal und vollständige Kontolöschung prüfen. Bestehende Realms gemäß `OPERATIONS.md` um die Löschaktion ergänzen.
10. **Owner:** Vor Freigabe der Registrierung das kontrollierte Staff-Konto und den produktiven OTP-Flow für den Support-Client einrichten. Danach den Owner-Zugang und die erneute Bestätigung im Staff-Panel prüfen. Betreiberangaben `LEGAL_NAME`, `LEGAL_ADDRESS`, `LEGAL_EMAIL` müssen echt und vollständig sein. Die API verweigert den Produktionsstart bei fehlenden Angaben. [Staff-Owner einrichten](OPERATIONS.md#staff-owner-einrichten)

## Geschlossene Beta (Passwortsperre)

Solange `BETA_GATE=on` (Standard) gilt, verlangt das Gateway auf App-, Identity- und Support-Host ein gemeinsames Passwort (HTTP Basic Auth, Benutzer `BETA_USER`, Standard `beta`). Registrierung, Anmeldung, Einwilligung und der Browserzugriff auf die API sind damit für Eingeladene erreichbar. Suchmaschinen erhalten `X-Robots-Tag: noindex`. Keycloaks Token-Austausch und Back-Channel-Logout laufen intern. Die Keycloak-Konto-API auf dem Identity-Host prüft eigene Bearer-Tokens. Ein beliebiger Bearer-Header schaltet keine anderen Pfade oder Hosts frei. `node scripts/test-beta-gate.mjs` prüft diese Grenze gegen den lokalen Stack. Das Gateway entfernt das Beta-Passwort vor der Weitergabe an die Dienste.

- Ausnahmen nur auf dem App-Host: Watch-Abend-Einladungen (`/invite/<token>` samt `/api/invites/<token>`) und iCal-Abos (`/api/calendar/ical/<token>.ics`) funktionieren ohne Beta-Passwort, weil der 43-stellige Token selbst der Schlüssel ist. Dazu kommen die Dateien, die die Einladungsseite braucht (statische Next-Dateien, Fonts, Icon, Sitzungsabfrage, Avatare nach Profilsichtbarkeit), und die statischen Installationsdateien der App (`/manifest.webmanifest`, `/sw.js`, `/offline.html`, `/icons/*.png`) ohne persönliche Inhalte. Hintergrund-Prefetches ohne Beta-Zugang landen auf einem leeren Pfad, damit Gäste keinen Passwortdialog sehen. `scripts/test-beta-gate.mjs` prüft Freigaben und Umgehungsversuche.
- [Entwickler-API](DEVELOPER.md): Der App-Host gibt die OAuth-Metadaten und die fest definierten Maschinenpfade frei. Taleshelf prüft an diesen Endpunkten Client-Credentials, Grants und Scopes. HTTP Basic auf den POST-Routen für Token und Widerruf dient der OAuth-Client-Authentifizierung.
- Passwort und Hash stehen lokal in `.local/beta-access.txt` (git-ignoriert, nie committen). Auf dem Server nur den Hash in `.env.production` setzen: `BETA_PASSWORD_HASH='…'` mit einfachen Anführungszeichen, weil der Hash `$` enthält.
- Passwort wechseln: `docker run --rm -it caddy:2.11.9-alpine caddy hash-password` (verdeckte Eingabe; kein Passwort als CLI-Argument), Hash eintragen, `fc up -d --no-build gateway`.
- Native Apps: WebViews zeigen keinen Basic-Auth-Dialog. Gegen Produktion funktionieren die Apps deshalb erst mit `BETA_GATE=off`. Ohne Passwort erreichbar ist nur der Desktop-Update-Endpunkt (`GET /api/apps/desktop/update/<system>/<arch>/<version>`), der ausschließlich öffentliche Release-Metadaten liefert.
- Öffentlicher Start: vorher Impressum/Datenschutz (`LEGAL_*`) vollständig, dann `BETA_GATE=off` und `fc up -d --no-build gateway api support-api`.
- **Abzeichen für frühe Konten:** Wer sich anmeldet, solange `BETA_GATE=on` gilt, bekommt dauerhaft das Abzeichen „Alpha“. Mit `BETA_GATE=off` und `OPEN_BETA=on` gibt es „Beta“, mit `OPEN_BETA=off` keines mehr. Das Abzeichen wird bei der Kontoerstellung gespeichert und bleibt bei späteren Phasenwechseln erhalten. API und Support-API müssen nach jeder Änderung neu starten (`fc up -d --no-build api support-api`), sonst vergeben sie noch die alte Phase.

## Update und Rollback

```sh
git fetch --tags && git checkout v<version>   # Compose-/Caddy-/Realm-Dateien passend zum Release
# TALESHELF_VERSION=<version> in .env.production setzen
fc pull && fc up -d --no-build --wait          # migrate läuft vor API und Worker
fc ps && fc logs --since 10m api worker migrate
```

Vor jedem Update ein Backup (unten). Rollback = vorherige Version eintragen und erneut `pull`/`up`, aber nur, wenn das alte Release das neue Schema lesen kann; Migrationen werden nicht zurückgedreht. Destruktive Migrationen separat planen.

Die öffentliche Roadmap erhält ihre Startinhalte über die Datenmigrationen (`202611120003_support_staff` und `202612260003_roadmap_refresh`). Sie steht nach einem Erstdeployment ohne manuelle Einrichtung bereit. Bei Updates bleibt die produktive Roadmap in der App-Datenbank erhalten. Redaktionelle Änderungen im lokalen Staff-Panel gehören zur lokalen Datenbank und werden mit dem Image-Release nicht übertragen. Neue allgemeine Startinhalte lassen sich mit einer gezielten Datenmigration ausliefern, weitere Änderungen nimmt das Team im produktiven Staff-Panel vor. Details: [Support und Staff](SUPPORT.md#faq-roadmap-und-versionen).

## Backups und Überwachung

- Nächtlich `pg_dump -Fc` von App-DB (`filmary`, inkl. Bilder) und Identity-DB (`keycloak`) per Cron, verschlüsselt außerhalb des Servers ablegen (z. B. Storage Box/Objektspeicher in der EU), Aufbewahrung rotieren. Restore regelmäßig in einer isolierten Kopie testen ([OPERATIONS.md](OPERATIONS.md)).
- Kern-Redis enthält Sitzungen und Warteschlangen. Verlust meldet Nutzer ab und kann wartende Benachrichtigungen verlieren; deshalb Redis-AOF und Wiederanlauf mitprüfen. Die Import-Outbox liegt in PostgreSQL. Nur `redis-cache` ist vollständig entbehrlich. App- und Identity-DB müssen zum gleichen Wiederherstellungspunkt passen.
- Externer Uptime-Check auf App und Identity; Plattenplatz, RAM (`docker stats`) und `fc logs` beobachten.

## E-Mail (Login, Registrierung, Benachrichtigungen)

Keycloak (Bestätigung, Passwort-Reset) und Worker (Benachrichtigungen, Digest) nutzen dieselben `SMTP_*`-Werte, in Produktion immer authentifiziert über Port 587 mit STARTTLS. Viele Hoster (z. B. Hetzner Cloud) sperren ausgehend 25 und 465; 587 zu einem Relay funktioniert.

- **Gewählt: Resend** (resend.com, USA). Schritt-für-Schritt-Einrichtung, Test und Fehlerbilder: [RESEND.md](RESEND.md). SMTP: `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=587` (STARTTLS), `SMTP_USER=resend` (wörtlich), `SMTP_PASSWORD` = API-Key. Einrichtung: Konto anlegen, unter „Domains“ eine Sende-Subdomain wie `mail.taleshelf.app` in der Region **Ireland (eu-west-1)** hinzufügen und die angezeigten DNS-Einträge (DKIM-TXT, SPF-TXT und MX für die Bounce-Adresse) setzen, bis die Domain „Verified“ ist. Danach unter „API Keys“ einen eigenen Schlüssel mit **Sending access** nur für diese Domain erzeugen; kein Full-Access-Key auf dem Server. Der Schlüssel wird nur einmal angezeigt und gehört ausschließlich in `.env.production`. Kostenloser Tarif: 100 Mails pro Tag (UTC) und 3.000 pro Monat, ohne Überziehung. Reicht das für Digests und Benachrichtigungen nicht, auf Pro wechseln (50.000/Monat, kein Tageslimit); Preise vor Abschluss prüfen. Region Irland bestimmt nur den Versandort, Konto- und Protokolldaten liegen in den USA. Resend stellt einen vorunterschriebenen AVV mit Standardvertragsklauseln bereit (Dashboard → Documents) und ist unter dem EU-US Data Privacy Framework zertifiziert; die Datenschutzerklärung nennt Resend entsprechend.
- **Domain:** Eigene Absenderdomain mit SPF, DKIM und DMARC verifizieren. Für `SMTP_FROM` nur eine Adresse der verifizierten Domain eintragen, bei Taleshelf `noreply@mail.taleshelf.app`. Keycloak setzt den Anzeigenamen separat. Antworten gehen über `SMTP_REPLY_TO` an das Support-Postfach `support@taleshelf.app` (OVHcloud). Dieses Postfach ist auch Kontakt in Datenschutz, Urheberrecht/DMCA und auf der Über-Seite (`LEGAL_EMAIL`). Seine Zugangsdaten gehören nicht auf den Server: Automatische Mails laufen ausschließlich über den Resend-Schlüssel, der nur senden darf.
- **Datenschutz:** Der AVV ist mit der Kontoeröffnung abgeschlossen; die unterschriebene Fassung aus dem Dashboard ablegen. Bei einem Anbieterwechsel die Datenschutzerklärung (`privacy-policy.ts`, alle Sprachen) anpassen.
- **Zustellung prüfen:** Registrierung, Passwort-Reset und eine Worker-Benachrichtigung an echte Postfächer (z. B. Gmail und Outlook) senden; im Resend-Dashboard unter „Emails“ den Status „Delivered“ und im Mail-Header `dkim=pass` und `spf=pass` kontrollieren.
- Mailpit ist nur für die Entwicklung (`profiles: [development]`).
- Bei einem bestehenden Realm die Werte aus der privaten Produktionskonfiguration mit `scripts/configure-identity.mjs --smtp` über einen administrativen Tunnel übernehmen. Der Realm-Import wirkt bei der ersten Einrichtung. In beiden Fällen anschließend die Zustellung von Keycloak und Worker getrennt prüfen.

## Für Agenten

- Releases nur mit `scripts/release-images.sh` und sauberem Arbeitsbaum; nie Images ohne Version pushen, nie auf dem VPS bauen oder `--build` in Produktion verwenden.
- Neue Laufzeitkonfiguration immer in `.env.production.example` und hier dokumentieren; Secrets nie in Git, Logs oder Images.
- Neue Dienste: Image-Zeile im Muster `${TALESHELF_IMAGE_PREFIX:-taleshelf}-<dienst>:${TALESHELF_VERSION:-local}`, Ziel im Release-Skript ergänzen, nur das Gateway darf Ports öffentlich veröffentlichen.
- TMDB-Zugriffe über `TmdbProvider` beziehungsweise `TmdbAccountClient` mit `tmdbGate`; teure Metadaten-Lesepfade über den SWR-Cache. Persönliche TMDB-Antworten nicht cachen.

## TMDB-Kontoverbindung

Die Kontoverbindung nutzt das bestehende serverseitige `TMDB_ACCESS_TOKEN`; keine zusätzliche
Client-ID erforderlich. `APP_ORIGIN` bestimmt den Rücksprung nach der TMDB-Freigabe.
Die additive Migration `202611280004_tmdb_connections` muss vor dem API-Update angewendet werden.
Die Härtung ergänzt `202611280005_tmdb_sync_hardening` für Prioritäten, Profil-Badge und dauerhafte
Vorschauen/Läufe. Verarbeitung verbleibt in der API; der Worker benötigt keine erweiterten Rechte.
Nur API und Web müssen dafür neu gebaut werden. Einrichtung und Abgleich: [TMDB-Konten](TMDB_ACCOUNTS.md).
