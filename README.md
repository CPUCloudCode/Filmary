<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/banner-light.svg">
  <img alt="Taleshelf – Deine Geschichten. Dein Universum." src=".github/assets/banner-dark.svg" width="100%">
</picture>

<p align="center">
  <a href="https://github.com/CPUCloudCode/Taleshelf/actions/workflows/ci.yml"><img alt="Taleshelf checks" src="https://github.com/CPUCloudCode/Taleshelf/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/CPUCloudCode/Taleshelf/security/code-scanning"><img alt="CodeQL" src="https://github.com/CPUCloudCode/Taleshelf/actions/workflows/github-code-scanning/codeql/badge.svg"></a>
  <a href="LICENSE"><img alt="License: Elastic-2.0" src="https://img.shields.io/badge/license-Elastic--2.0-5a46e0?labelColor=1e2026"></a>
  <img alt="Source-available" src="https://img.shields.io/badge/source-available-9d90ff?labelColor=1e2026">
</p>

<p align="center">
  <img alt="Node.js 26 LTS" src="https://img.shields.io/badge/Node.js-26_LTS-5FA04E?logo=nodedotjs&logoColor=white&labelColor=1e2026">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white&labelColor=1e2026">
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-ffffff?logo=nextdotjs&logoColor=white&labelColor=1e2026">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white&labelColor=1e2026">
  <img alt="NestJS 12" src="https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white&labelColor=1e2026">
  <img alt="Prisma 7" src="https://img.shields.io/badge/Prisma-7-5a67d8?logo=prisma&logoColor=white&labelColor=1e2026">
  <img alt="PostgreSQL 18" src="https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white&labelColor=1e2026">
  <img alt="Redis 8 and BullMQ" src="https://img.shields.io/badge/Redis-8_%C2%B7_BullMQ-FF4438?logo=redis&logoColor=white&labelColor=1e2026">
  <img alt="Keycloak 26 OIDC" src="https://img.shields.io/badge/Keycloak-26_%C2%B7_OIDC-4d9fd6?logo=keycloak&logoColor=white&labelColor=1e2026">
  <img alt="Docker Compose" src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white&labelColor=1e2026">
</p>

<p align="center">
  <strong>A community-driven, source-available platform for tracking movies, TV shows and books.</strong><br>
  Built together, hosted centrally. One platform, one community.
</p>

<p align="center">
  <a href="#funktionen">Funktionen</a> ·
  <a href="#architektur">Architektur</a> ·
  <a href="#lokal-starten">Lokal starten</a> ·
  <a href="#marke-und-medienpaket">Marke</a> ·
  <a href="#entwicklung-und-qualität">Entwicklung</a> ·
  <a href="#dokumentation">Dokumentation</a> ·
  <a href="#lizenz">Lizenz</a>
</p>

---

Taleshelf ist eine Plattform für Filme, Serien und Bücher: tracken, bewerten, entdecken und gemeinsam darüber sprechen. Das Taleshelf-Team betreibt die offizielle Plattform. Der Quellcode ist öffentlich einsehbar und kann für Entwicklung, Tests und den privaten Eigenbetrieb genutzt werden.

> **Früher Filmary.** Seit Dezember 2026 heißt die App Taleshelf, weil sie neben Filmen und Serien auch Bücher abdeckt. Das Repository hieß vorher `CPUCloudCode/Filmary`; alte Links leiten weiter. Bestehende Installationen ziehen mit der Anleitung unter [Umzug vom früheren Namen](docs/OPERATIONS.md#umzug-einer-installation-vom-früheren-namen-filmary) um, ohne Daten oder Sitzungen zu verlieren.

## Funktionen

| Bereich                  | Umfang                                                                                                                                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Filme & Serien**       | TMDB-Katalog mit Suche, kombinierbaren Filtern und kuratierten Listen. Titel-, Personen-, Studio- und Senderseiten, Streaming-Verfügbarkeit (JustWatch über TMDB), Trailer im erweiterten Datenschutzmodus von YouTube.            |
| **Tracking**             | Episoden einzeln oder staffelweise, +1-Fortschritt, Rewatches und Film-Sichtungen mit Datum als unveränderliche Sichtungsereignisse. Watch-Kalender mit kommenden Folgen, Saison-Übersicht, Filmstarts und widerrufbarem iCal-Abo. |
| **Bibliothek**           | Status-Listen, beliebig viele eigene Listen, Favoriten, private Notizen und Tagebuch. Fünf Bewertungsskalen auf einer gemeinsamen Basis von 1–100, Episodenwertungen mit Staffelmatrix, Spoiler-Schutz nach eigenem Fortschritt.   |
| **Bücher**               | Suche über Open Library, Deutsche Nationalbibliothek, optional Hardcover und Google Books, ISBN-Direktsuche. Lesebibliothek mit Seitenfortschritt, Rezensionen, Buchlisten, Leseziele, Hardcover-Sync und moderierte Vorschläge.   |
| **Community & Social**   | Folgen, Freundschaften, Blockieren und Aktivitätsfeed. Communities mit Beiträgen, Umfragen, verschachtelten Antworten, Votes und Moderation. Benachrichtigungen in der App und per E-Mail, je Typ einstellbar.                     |
| **Statistik**            | Profilstatistiken mit Heatmap, Verteilungen, Genres, Darstellern und Box-Office-Bilanz. Plattform-Statistiken und Rankings aus vorberechneten Aggregaten.                                                                          |
| **Privatsphäre & Daten** | Sichtbarkeit je Profilbereich und je Titel (öffentlich, nur Freunde, nur ich). Community-Werte erst ab fünf Mitgliedern. Import mit Konfliktregeln und Rücknahme, wählbarer JSON-Export und vollständige Kontolöschung.            |
| **Sprachen**             | Oberfläche und TMDB-Daten in Deutsch, Englisch, Französisch, Spanisch und Italienisch, auch im Keycloak-Login.                                                                                                                     |
| **Support & Staff**      | Eigenes Support-Portal mit Tickets, FAQ, Ideen, Roadmap und Versionshinweisen sowie ein Staff-Panel mit Rollen und Moderation.                                                                                                     |

Geplante Funktionen und bekannte Grenzen stehen im [Ausbauplan](docs/ROADMAP.md).

## Architektur

Taleshelf ist ein **modularer Monolith** in einem pnpm-/Turborepo-Monorepo. Transaktionen bleiben in einer Datenbank nachvollziehbar, getrennt laufen nur die Prozesse mit eigener Aufgabe: Web, API, Worker, Identity und das Support-Portal. Alle Dienste werden mit Docker Compose reproduzierbar gebaut.

```mermaid
flowchart LR
  B([Browser])

  subgraph app [App-Origin]
    G[Caddy Gateway] --> W[Web<br/>Next.js]
    G --> A[API / BFF<br/>NestJS]
  end

  subgraph support [Support-Origin]
    SG[Caddy Gateway] --> SP[Support<br/>Next.js]
    SG --> ST[Staff<br/>Next.js]
    SG --> SA[Support-API<br/>NestJS]
  end

  subgraph identity [Identity]
    K[Keycloak<br/>OIDC] --> KP[(Identity-<br/>PostgreSQL)]
  end

  subgraph background [Hintergrund]
    M[Migrate<br/>Prisma]
    J[Worker<br/>BullMQ]
  end

  subgraph data [App-Daten]
    P[(PostgreSQL)]
    R[(Redis<br/>Sitzungen, Queues)]
    RC[(Redis Cache<br/>TMDB)]
  end

  X[[Metadaten-Anbieter<br/>TMDB, Open Library, DNB,<br/>Hardcover, Google Books, NYT]]
  S[[SMTP]]

  B --> G
  B --> SG
  B --> K
  A --> data
  SA --> data
  J --> data
  M --> P
  A -. OIDC .-> K
  SA -. OIDC .-> K
  A --> X
  J --> X
  J --> S
  K --> S
```

### Dienste

| Dienst                                               | Technik                | Aufgabe                                                                                                          |
| ---------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `gateway`                                            | Caddy 2                | Gemeinsamer App-Origin: `/api/*` an die API, alles andere an Web. In Produktion mit TLS und Beta-Passwortsperre. |
| `web`                                                | Next.js 16, React 19   | Oberfläche. Greift nur über die HTTP-Verträge auf die API zu, nie auf Datenbank oder IdP-Admin.                  |
| `api`                                                | NestJS, Express 5      | REST-API und BFF: OIDC-Login, Sitzungen, CSRF, Rollen und Domänenlogik. OpenAPI unter `/api/docs`.               |
| `worker`                                             | BullMQ                 | Metadaten-Aktualisierung, Kalender, Aggregate und E-Mail-Versand, ohne Zugriff auf personenbezogene Tabellen.    |
| `migrate`                                            | Prisma 7               | Führt Migrationen vorwärts aus, bevor API und Worker starten.                                                    |
| `support-gateway`, `support`, `staff`, `support-api` | Caddy, Next.js, NestJS | Support-Portal und Staff-Panel auf eigenem Origin mit eigenem OIDC-Client und eigenen Sitzungen.                 |
| `identity`                                           | Keycloak 26            | Registrierung, Login, E-Mail-Bestätigung, Passwort-Reset und MFA.                                                |
| `postgres`, `identity-db`                            | PostgreSQL 18          | App-Daten mit getrennten Rollen für Migrator, App und Worker sowie die Keycloak-Datenbank.                       |
| `redis`, `redis-cache`                               | Redis 8                | Sitzungen, Rate Limits und Queues ohne Verdrängung sowie ein getrennter LRU-Cache für TMDB-Antworten.            |

### Monorepo

```text
apps/
  web/            Next.js-Oberfläche
  api/            NestJS-API und Einstieg der Support-API
  worker/         BullMQ-Worker
  support/        Support-Portal (Next.js)
  staff/          Staff-Panel (Next.js)
  identity/       Keycloak-Image, Realm-Import und Themes
  mobile/         Capacitor-Hülle für Android und iOS
  desktop/        Tauri-Hülle für Windows, macOS und Linux
packages/
  contracts/      Zod-Schemas und Transporttypen zwischen Web und API
  database/       Prisma-Schema, Migrationen und Client (nur serverseitig)
  metadata/       TMDB- und Buchquellen-Adapter, gemeinsamer Rate-Limiter
  config/         Validierung der Umgebung und Health-Checks
  ui/             Zugängliche Design-Primitiven und die Markenquelle (brand.ts)
  portal/         Gemeinsame Bausteine für Support und Staff
  utils/          Reine Domänenfunktionen
infrastructure/   Dockerfile, Caddy, Datenbank-Init und Deployment
scripts/          Einrichtung, Release, Test- und Betriebsskripte
tests/            Unit-, Datenbank- und Browsertests
docs/             Produkt, Architektur, Betrieb und Versionshinweise
```

### Sicherheit und Datenschutz im Entwurf

- **OIDC als BFF:** Authorization Code mit PKCE, State und Nonce. Signatur, Issuer und Audience werden geprüft. Der Browser erhält nur eine zufällige HttpOnly-Sitzungskennung, die IdP-Tokens liegen AES-256-GCM-verschlüsselt serverseitig.
- **Schreibzugriffe** verlangen Origin-Prüfung und einen sitzungsgebundenen CSRF-Header. Dazu kommen Backchannel-Logout und ein verteiltes Rate Limit.
- **Datenbankgrenzen:** Migrator, App und Worker nutzen getrennte Rollen. Der Worker liest nur Aggregat-Ansichten, keine Nutzerdaten.
- **Sichtbarkeit** wird für alle sozialen Endpunkte über dieselbe Regel aufgelöst. Private Notizen und das Tagebuch werden nie an andere ausgeliefert.
- **Laufzeit:** Die Node-Dienste laufen als UID 65532 in einem distroless-Image ohne Shell und Paketmanager. Images enthalten weder Secrets noch Serveradressen.

Details, Datenmodell und Entscheidungen: [Architektur](docs/ARCHITECTURE.md).

## Lokal starten

Voraussetzungen: Docker Desktop mit Linux-Containern, Node.js 22.12+ und pnpm 9.4.0. Unter Windows PowerShell bei gesperrten npm-Skripten `npm.cmd` verwenden.

```powershell
pnpm env:init
docker compose up -d --build --wait
node --env-file=.env scripts/configure-identity.mjs
```

`pnpm env:init` erzeugt eine ignorierte `.env` mit unabhängigen Zufallsgeheimnissen und überschreibt keine vorhandene Konfiguration. `configure-identity.mjs` richtet im frisch importierten Realm ein, was der Import nicht kann: zweiter Faktor (Authenticator-App, Sicherheitsschlüssel, Wiederherstellungscodes) im Anmelde-Flow, Selbstverwaltung in den Einstellungen und die Passkey-Richtlinie. Das Skript ist idempotent und lässt bestehende Konten und Sitzungen unverändert.

| Dienst                              | Adresse                                |
| ----------------------------------- | -------------------------------------- |
| Taleshelf                           | http://localhost:4180                  |
| Support und Ideen                   | http://localhost:4185                  |
| Staff-Panel                         | http://localhost:4185/staff            |
| Keycloak                            | http://localhost:4181                  |
| Mailpit (Bestätigungs-/Reset-Mails) | http://localhost:4182                  |
| OpenAPI                             | http://localhost:4180/api/docs         |
| Readiness                           | http://localhost:4180/api/health/ready |

- **Konto:** „Anmelden → Registrieren“ legt ein echtes Keycloak-Konto an. Den Bestätigungslink in Mailpit öffnen und danach das Passwort setzen. Es gibt keine Demo-Benutzer oder Standardpasswörter.
- **Echte Filmdaten:** den TMDB API Read Access Token als `TMDB_ACCESS_TOKEN` in `.env` eintragen und `docker compose up -d api worker` ausführen. Ohne Token bleibt der Katalog bewusst leer.
- **Buchquellen:** Open Library und DNB funktionieren ohne Schlüssel. Hardcover, Google Books und NYT sind optional, siehe [Bücher](docs/BOOKS.md#quellen-architektur-014).
- **Bestehender Realm:** Den Support-Client einmalig mit `node --env-file=.env scripts/configure-support-identity.mjs` ergänzen. Neue Realms importieren ihn automatisch.
- **Öffentlicher Betrieb:** Vorher die Betreiberangaben `LEGAL_NAME`, `LEGAL_ADDRESS` und `LEGAL_EMAIL` setzen. Fehlen sie, zeigen `/privacy` und `/copyright` das offen an.

**Installation aus der Filmary-Zeit:** Compose heißt jetzt `taleshelf` und würde mit leeren Volumes starten. Bis zum Umzug der Volumes mit `sh scripts/rename-volumes-to-taleshelf.sh` den alten Projektnamen angeben: `docker compose -p filmary up -d --build --wait`. Danach einmal `configure-identity.mjs` ausführen, es setzt Login-Theme und Anzeigenamen im bestehenden Realm.

`docker compose stop` hält die Dienste ohne Datenverlust an. Nach Codeänderungen nur die betroffenen Dienste neu bauen, etwa `docker compose up -d --build web` oder `docker compose up -d --build api worker`.

## Marke und Medienpaket

Das Zeichen zeigt zwei Bücher im Regal und ein drittes, das sich anlehnt – die Geschichte, an der du gerade dran bist. Der Name schreibt sich **Taleshelf**, in einem Wort mit großem T und kleinem s.

Alle Logo-Varianten, App-Icons, Farben und Verwendungsregeln stehen im Medienpaket der App unter `/brand` (lokal http://localhost:4180/brand), samt ZIP zum Herunterladen. Die Dateien liegen auch unter [`apps/web/public/brand/taleshelf`](apps/web/public/brand/taleshelf).

| Farbe          | Wert      | Einsatz                                       |
| -------------- | --------- | --------------------------------------------- |
| Violett        | `#5a46e0` | Akzent, lehnendes Buch, App-Icon              |
| Violett dunkel | `#9d90ff` | Akzent auf dunklen Flächen                    |
| Helles Violett | `#cfc8ff` | Lehnendes Buch auf dem violetten App-Icon     |
| Tinte          | `#15161b` | Bücher, Regal und Schrift auf hellen Flächen  |
| Papier         | `#ecedf2` | Bücher, Regal und Schrift auf dunklen Flächen |
| Nacht          | `#0e0f12` | Dunkle Hintergründe                           |

Einzige Quelle für Zeichen, Schriftzug und Farben ist [`packages/ui/src/brand.ts`](packages/ui/src/brand.ts). Nach einer Änderung erzeugt `node scripts/brand-assets.mjs` Favicons, PWA-Icons, die Login-Logos und das Medienpaket neu. Die nativen Icons folgen mit `pnpm --dir apps/mobile native:assets` und `pnpm --dir apps/desktop native:icons`.

## Entwicklung und Qualität

```powershell
pnpm install --frozen-lockfile
pnpm format:check
pnpm check                 # Prisma-Client, Build, Typecheck, Lint und Unit-Tests
pnpm exec playwright install chromium
pnpm test:e2e              # Browsertests gegen den laufenden Docker-Stack
```

Der Jahresrückblick ist nur im Dezember offen. Für die Browsertests außerhalb des Dezembers `YEAR_REVIEW_ALWAYS_OPEN=true` in `.env` setzen und die API neu starten; die CI macht das automatisch.

Jeder Pull Request nach `main` durchläuft den Pflichtcheck `foundation`. Er besteht aus Secret-Scan der Git-Historie, Bau aller Images, Formatierung, Typen, Lint, Unit-Tests und Paket-Audit, einem isolierten Stack mit Migrationen, Datenbank-Integritäts- und Rechteprüfungen, der Beta-Gate-Grenze und einem echten OIDC-Browserflow. `main` ist geschützt und wird nur per Squash-Merge aktualisiert.

<details>
<summary>Host-Entwicklung, Testdaten und Prüfung ohne lokale Paketinstallation</summary>

Für Host-Entwicklung die Loopback-Ports zusätzlich aktivieren:

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis identity mailpit
pnpm build
node --env-file=.env node_modules/turbo/bin/turbo run dev
```

Host-Web läuft auf http://localhost:3000, die API auf http://localhost:4000. Für Login-Tests bleibt der Gateway-Origin `:4180` der Standard, weil der gesamte App-Origin konsistent sein muss.

Ohne TMDB-Konfiguration werden Tests mit `@tmdb` übersprungen. Tests mit `@openlibrary` benötigen `E2E_EXTERNAL_PROVIDERS=true`. Für eine Release-Abnahme `E2E_REQUIRE_METADATA=true` und `E2E_EXTERNAL_PROVIDERS=true` setzen, dann gelten fehlende Provider als Fehler. Die Suite legt ausschließlich eigene Testkonten an und entfernt sie wieder.

Die Toolchain ist auch im Docker-Image verfügbar:

```powershell
docker build --target checks -t taleshelf-checks:local -f infrastructure/docker/Dockerfile .
docker run --rm --memory=5g --cpus=2 -e NODE_OPTIONS=--max-old-space-size=2048 taleshelf-checks:local sh -c "pnpm format:check && pnpm typecheck && pnpm lint && pnpm test && pnpm audit --audit-level low"
docker compose run --rm --no-deps dbtools scripts/test-database.mjs
```

</details>

## Betrieb

Releases werden außerhalb des Servers gebaut, versioniert über GHCR ausgeliefert und auf dem Server nur gezogen. Konfiguration und Secrets kommen zur Laufzeit aus `.env.production` auf dem Server. Migrationen laufen nur vorwärts, Datenbank-Volumes werden nie zurückgesetzt.

[Deployment](docs/DEPLOYMENT.md) · [Betrieb, Backup und Restore](docs/OPERATIONS.md) · [Support und Staff](docs/SUPPORT.md)

## Dokumentation

| Dokument                                    | Inhalt                                                 |
| ------------------------------------------- | ------------------------------------------------------ |
| [Produkt](docs/PRODUCT.md)                  | Vision, Technik, Designrichtung und Produktumfang      |
| [Architektur](docs/ARCHITECTURE.md)         | Module, Datenmodell, Anmeldung, Sitzungen und ADRs     |
| [Ausbauplan](docs/ROADMAP.md)               | Umgesetzter Stand, Rechenregeln und nächste Schritte   |
| [Bücher](docs/BOOKS.md)                     | Buchquellen, Datenmodell und Lizenzregeln der Anbieter |
| [Import und Export](docs/DATA_TRANSFERS.md) | Formate, Zuordnung, Konfliktregeln und Rücknahme       |
| [TMDB-Konten](docs/TMDB_ACCOUNTS.md)        | Kontoverbindung, Abgleich und Datenschutz              |
| [Support und Staff](docs/SUPPORT.md)        | Portal, Rollen, Tickets und Moderation                 |
| [Deployment](docs/DEPLOYMENT.md)            | Releases, VPS, Kapazität, TMDB-Budget und E-Mail       |
| [Native Apps](docs/APPS.md)                 | Android, iOS und Desktop: Build, Login, Updates        |
| [Betrieb](docs/OPERATIONS.md)               | Backup, Restore, Rollen und Beobachtbarkeit            |
| [Mail mit Resend](docs/RESEND.md)           | Produktiven Mailversand einrichten, testen und warten  |
| [Repository](docs/REPOSITORY.md)            | Branch-Regeln, Checks und Sicherheitseinstellungen     |
| [Versionshinweise](docs/releases)           | Änderungen je Version                                  |

## Sicherheit

Mutmaßliche Sicherheitslücken bitte vertraulich über [GitHubs private Sicherheitsmeldungen](https://github.com/CPUCloudCode/Taleshelf/security/advisories/new) melden, nicht als öffentliches Issue. Details stehen in der [Sicherheitsrichtlinie](SECURITY.md).

## Lizenz

Taleshelfs Quellcode steht unter der [Elastic License 2.0](LICENSE) (`Elastic-2.0`). Du kannst ihn einsehen, forken, verändern und für Entwicklung, Tests und den privaten Eigenbetrieb verwenden. Die Lizenz untersagt, Taleshelf Dritten als gehosteten oder verwalteten Dienst bereitzustellen, wenn diese dabei Zugang zu wesentlichen Funktionen erhalten.

Die Lizenz gewährt keine Rechte an Taleshelf- oder Drittanbietermarken; wie Name und Logo verwendet werden dürfen, steht im [Medienpaket](#marke-und-medienpaket). Schriften, Abhängigkeiten sowie Katalogdaten, Poster und Cover unterliegen den Bedingungen ihrer Rechteinhaber: [Drittanbieterhinweise](THIRD_PARTY_NOTICES.md).
