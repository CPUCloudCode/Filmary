# Filmary

A community-driven, source-available platform for tracking movies, TV shows and books.

Built together, hosted centrally. One platform, one community.

Das Filmary-Team betreibt die offizielle Plattform. Die Community kann den Quellcode einsehen, forken, lokal entwickeln und testen sowie Verbesserungen per Pull Request beitragen.

[Mitwirken](CONTRIBUTING.md) · [Sicherheitsmeldungen](SECURITY.md) · [Elastic License 2.0](LICENSE) · [Drittanbieterhinweise](THIRD_PARTY_NOTICES.md)

## Lizenz

Filmarys Quellcode steht unter der [Elastic License 2.0](LICENSE). Du kannst ihn einsehen, forken, verändern und für Entwicklung, Tests und privaten Eigenbetrieb verwenden. Die Lizenz untersagt, Filmary als gehosteten oder verwalteten Dienst für Dritte bereitzustellen, wenn diese dabei Zugang zu wesentlichen Funktionen erhalten.

## Lokal starten

Filmary verwendet Next.js, NestJS, PostgreSQL, Prisma, Redis, BullMQ und Keycloak. Alle Dienste laufen in Docker.

Voraussetzungen: Docker Desktop mit Linux-Containern, Node.js 22.12+ und pnpm 9.4.0. Windows PowerShell: bei gesperrten npm-Skripten `npm.cmd` verwenden.

```powershell
pnpm env:init
docker compose up -d --build --wait
```

`pnpm env:init` erzeugt eine ignorierte `.env` mit unabhängigen Zufallsgeheimnissen und überschreibt keine vorhandene Konfiguration.

Bei einem bereits bestehenden Keycloak-Realm einmal nach `pnpm env:init` den neuen Support-Client ergänzen: `node --env-file=.env scripts/configure-support-identity.mjs`. Das Skript aktualisiert ausschließlich diesen Client und erhält bestehende Konten, Clients und Sitzungen. Neue Realms importieren ihn automatisch.

| Dienst                            | Adresse                                |
| --------------------------------- | -------------------------------------- |
| Filmary                           | http://localhost:4180                  |
| Staff-Panel                       | http://localhost:4185/staff            |
| Support / Ideen                   | http://localhost:4185                  |
| Keycloak                          | http://localhost:4181                  |
| Lokale Verifikations-/Reset-Mails | http://localhost:4182                  |
| OpenAPI / Swagger                 | http://localhost:4180/api/docs         |
| Readiness                         | http://localhost:4180/api/health/ready |

**Anmelden → Registrieren** legt ein echtes Keycloak-Konto an. Bestätigungslink in Mailpit öffnen; danach das Passwort im Identitätsdienst setzen. Beim ersten vollständigen Login wird das Filmary-Profil angelegt. Es gibt keine Demo-Benutzer oder Standardpasswörter. Die Bootstrap-Zugangsdaten für die lokale Keycloak-Administration stehen ausschließlich in deiner `.env` (`KEYCLOAK_ADMIN`, `KEYCLOAK_ADMIN_PASSWORD`).

Für echte Filmdaten den **TMDB API Read Access Token** als `TMDB_ACCESS_TOKEN` in `.env` setzen und `docker compose up -d api worker` ausführen. Der Token bleibt serverseitig. Ohne Token ist der Katalog bewusst leer. Keine fremden Credentials aus Referenzprojekten übernehmen.

Vor einem öffentlichen Betrieb die verantwortliche Stelle für die Datenschutzerklärung (`/privacy`) setzen: `LEGAL_NAME`, `LEGAL_ADDRESS` (Zeilen mit `|` getrennt) und `LEGAL_EMAIL`, danach `docker compose up -d api`. Fehlen die Angaben, weist `/privacy` sichtbar darauf hin.

## Was funktioniert

- Bücher unter `/books`: Suche im Filmary-Katalog oder in allen Quellen (Open Library,
  Deutsche Nationalbibliothek, optional Hardcover/Google Books; ISBN-Direktsuche), Übernehmen,
  Buchseite mit Reihe, Charakteren, Ausgaben und Herkunft je Feld, private Lesebibliothek mit
  Seitenfortschritt, Rezensionen, Profil-Tab, Vorschläge als Entwurf oder direkt eingereicht,
  Moderation mit Vorher/Nachher und korrigierter Freigabe, optional NYT-Bestseller.
  Bücher-Reiter wie die Filmbibliothek, Buchlisten, Leseziele und optionale
  Hardcover-Kontoverbindung (Import oder Zwei-Wege-Sync).
  [Oberfläche, API und Grenzen](docs/BOOKS.md).

- „Heute schauen“: bis zu drei Vorschläge aus der eigenen Bibliothek nach Zeitbudget und bekannten Laufzeiten. Private gespeicherte Bibliotheksfilter mit maximaler Titellaufzeit. Theorie-Zeitkapseln auf Serientiteln: unveränderliche private Vermutungen zum Öffnen nach einer gewählten späteren Folge. Optional „Blind bewerten“ unter Einstellungen → Listen: Community-Wertungen erst nach der eigenen Titel-/Episodenwertung anzeigen. Grenzen und weitere Schritte stehen im [Ausbauplan](docs/ROADMAP.md).

- Getrennt deploybare Web-, API-, Worker- und Identity-Dienste, persistente App-/Identity-Datenbanken.
- OIDC Authorization Code + PKCE, State/Nonce, geprüfte Signaturen/Issuer/Audiences, Login/Logout und Provisionierung.
- HttpOnly-Sitzungen in Redis, CSRF-/Origin-Prüfung, Backchannel-Logout, Rollenprüfung, verteiltes Rate Limit.
- Dunkle und helle responsive Oberfläche, Tastatursuche mit Ctrl/Cmd K, Profil und Privatsphäre, JSON-Datenexport.
- TMDB-Katalog mit kuratierten Listen und Hover-Navigation für die Suche. `/search` bündelt Filme, Serien, Personen und Mitglieder; `/search/movies` und `/search/shows` bieten eigene Suchseiten (auch über `/movies` und `/shows`). Gemeinsame Filterleiste mit Genre-Mehrfachauswahl, Jahr und Sortierung; weitere Filter für ausgeschlossene Genres, Zeiträume, Laufzeit, Bewertung, Stimmen, Herkunftsland, Originalsprache, regionale Anbieter und Serienstatus. Filter bleiben in der URL. Die Suchpalette (Strg K oder /) bleibt verfügbar.
- Titelseiten mit Banner, Datenleiste, Besetzung/Crew, Trailer-Link, Streaming-Verfügbarkeit (JustWatch über TMDB), Empfehlungen sowie Staffeln und Episoden.
- Bibliothek im Listenstil: Status-Listen mit Zählern, Genre-/Typ-/Favoritenfilter, sechs Sortierungen, gruppierte Tabellen- und Rasteransicht, +1-Episodenfortschritt, Schnellaktionen auf jedem Poster und ein Listen-Editor (Status, Bewertung auf der eigenen Skala, Fortschritt, Start-/Enddatum, Favorit, eigene Listen, Sichtbarkeit öffentlich/nur Freunde/nur ich, private Notizen).
- Eigene Listen: beliebig viele, mit Beschreibung und „privat“-Schalter; ein Titel kann auf mehreren Listen stehen. Verwaltung in der Bibliothek, im Editor und in den Einstellungen.
- Fünf Bewertungsskalen (100 Punkte, 10 Punkte mit/ohne Dezimalstelle, 5 Sterne mit/ohne halbe). Gespeichert wird immer 1–100, daher bleiben Mittelwerte und Community-Werte vergleichbar.
- Profile unter `/u/<handle>` mit Profilbild und Banner (im Browser zugeschnitten, serverseitig nach Format und Größe geprüft, in PostgreSQL gespeichert), Markdown-Bio, Profilfarbe (acht kontrastgeprüfte Akzente oder eine eigene Farbe per Farbwähler, lesbar abgeleitet), Tabs Übersicht, Liste, Favoriten, Statistik, Social und Tagebuch (nur für sich selbst). Filme und Serien erscheinen nebeneinander mit Titeln, Episoden bzw. Sichtungen, Tagen, Ø-Wertung und Meilenstein-Balken.
- Social: Folgen (einseitig, ohne Bestätigung), Freundschaften (gegenseitig, erst nach Annahme), Blockieren, Follower/Gefolgt/Freunde/Gegenseitig, Nutzersuche und Aktivitätsfeed aus Sichtungen und Statuswechseln. Neue Profile starten öffentlich; bestehende Konten behalten ihre Sichtbarkeit. Profil, Bibliothek/Gesehenes, Statistik, Aktivität, Favoriten, eigene Listen und Social sind getrennt öffentlich, nur für bestätigte Freunde oder nur für sich sichtbar. Anfragen können angenommen, abgelehnt und zurückgezogen werden. Jeder Titel hat ebenfalls drei Freigabestufen. Notizen und Tagebuch bleiben immer privat.
- - öffnet standardmäßig einen ungespeicherten Editor ohne Status. Unter Einstellungen → Listen kann direktes Speichern als „Geplant“ aktiviert werden. Eigene Kalender und Dropdowns ersetzen die Browserauswahl; Dialoge sind auf Desktop mittig und auf Mobilgeräten als Sheets mit Ziehgriff bedienbar.
- Startseite mit Aktivitätsfeed, „Läuft gerade“ (nächste Episode laufender Serien laut TMDB), „In Arbeit“ mit +1 und Kennzahlen getrennt nach Filmen und Serien.
- Suche mit Bereichen Alle/Filme/Serien/Personen/Mitglieder und Filtern für Genres (UND), Jahresbereich, Mindestwertung, Mindeststimmen, Laufzeit, Originalsprache, Streamingdienste in der Region, Serienstatus, Sortierung und „gelistete ausblenden“.
- Tracking: Episoden einzeln oder staffelweise abhaken, nächste Episode mit +1, Rewatch-Start, Film-Sichtungen mit Datum; alles als unveränderliche Sichtungsereignisse mit eingefrorener Laufzeit.
- Fünf Sprachen (Deutsch, Englisch, Französisch, Spanisch, Italienisch) für Oberfläche **und** TMDB-Daten: Titel, Beschreibungen, Genres, Episoden und Personen kommen in der gewählten Sprache; Übersetzungen werden in eigenen Tabellen gespeichert, die Grunddaten bleiben in `TMDB_LANGUAGE`. Sprache per Menü, Einstellungen oder Browser-Präferenz (Cookie `filmary_locale`), auch für den Keycloak-Login (`ui_locales`).
- Trailer und Videos direkt in der App: YouTube wird erst nach Klick im erweiterten Datenschutzmodus (`youtube-nocookie.com`) geladen; keine Google-API und kein API-Schlüssel nötig.
- Eigene Seiten für Personen (Biografie, bekannt für, vollständige Filmografie), Produktionsfirmen und Sender (Filme/Serien aus TMDB-Discover); alle Credits, Regie, Drehbuch, Produktion und Sender sind verlinkt, Personen zeigen beim Überfahren eine Vorschau. Personen, Studios und Sender lassen sich als Favoriten speichern.
- Episodenwertungen: gesehene Episoden einzeln bewerten (1–100), IMDb-artige Matrix (Staffeln × Episoden) mit TMDB- oder eigenen Wertungen, Ø je Staffel, beste/schwächste Episode. Bewertungsblock pro Titel mit TMDB-Wert, eigener Wertung, Ø eigener Episoden und Filmary-Community (Mean Score, Status-/Wertungsverteilung) – letztere erst ab 5 Mitgliedern (k-Anonymität), damit keine privaten Einträge erkennbar sind.
- „Abgeschlossen“ markiert alle ausgestrahlten Episoden (bzw. eine Film-Sichtung) als gesehen; solche Nachträge erscheinen als ein Tagebucheintrag und zählen nicht in Monats-/Wochentags-/Aktivitätsdiagramme. Gemeinsam protokollierte Episoden (z. B. Fortschritt 4 → 7) werden als „Episode 5–7“ zusammengefasst. Favoriten sind unabhängig vom Listenstatus.
- Profil mit Kennzahlen, Statusverteilung, Lieblingsgenres, Aktivitäts-Heatmap, Favoriten, Tagebuch und Statistik (Wertungsverteilung, Sichtungen pro Monat und Wochentag, Jahrzehnte, Zeit nach Typ, Abweichung zur TMDB-Community, häufigste Darsteller und Regie, Box-Office-Bilanz gesehener Filme mit Gewinn = Einspielergebnis − Budget) – ausschließlich aus echten Daten.
- Wiederholbare Migrationen, eingeschränkte App-DB-Rolle und eigener Metadatenzugriff für den Worker, Healthchecks und CI.
- Community (`/community`): Communities (`c/name`) gründen, beitreten und moderieren; Beiträge als Diskussion, Frage, Idee, Empfehlung oder News mit Spoiler-Markierung, Umfragen und bis zu fünf verknüpften Filmen, Serien oder Personen; beliebig tief verschachtelte Antworten, Up-/Downvotes, Sortierung Angesagt/Neu/Top/Aktiv, Lesezeichen, @-Erwähnungen, Bilder und GIFs per Link (nichts wird hochgeladen), Melden und Moderation. Diskussionen erscheinen auch auf Titel- und Personenseiten sowie im Profil-Tab „Community“; drei Abzeichen-Reihen belohnen Beiträge, Kommentare und erhaltene Upvotes.
- Benachrichtigungen: Glocke mit Zähler und direktem Annehmen/Ablehnen, Übersichtsseite und Einstellungen je Typ für App und E-Mail. Lokale E-Mails landen in Mailpit (http://localhost:4182); ohne `SMTP_HOST` ist der E-Mail-Kanal aus und wird so angezeigt.

Import und Worker-Export einschließlich Konfliktregeln und Rücknahme sind in [Datenübertragungen](docs/DATA_TRANSFERS.md) beschrieben. Reviews, Kommentare und Likes im Feed werden im [Ausbauplan](docs/ROADMAP.md) geführt. Nach der App-Löschung folgt die Bestätigung der Identity-Löschung bei Keycloak, gegebenenfalls mit erneuter Anmeldung. App-Daten und Sitzungen sind dann bereits gelöscht. Den zweiten Schritt abschließen; Details für bestehende Realms stehen in [Betrieb](docs/OPERATIONS.md).

## Entwicklung und Prüfungen

Das Staff-Panel, Rollen, Tickets, Meldungen, FAQ, Ideen, Roadmap und Versionshinweise sind in [Support und Staff](docs/SUPPORT.md) beschrieben. Die erste Owner-Zuordnung erfolgt bewusst durch den Betreiber. [Owner einrichten](docs/OPERATIONS.md#staff-owner-einrichten)

```powershell
pnpm install --frozen-lockfile
pnpm db:generate
pnpm check
pnpm format:check
pnpm exec playwright install chromium
pnpm test:e2e
```

Ohne TMDB-Konfiguration werden Tests mit `@tmdb` ausdrücklich übersprungen. Tests mit `@openlibrary` benötigen `E2E_EXTERNAL_PROVIDERS=true`. Für die Release-Abnahme beide Variablen `E2E_REQUIRE_METADATA=true` und `E2E_EXTERNAL_PROVIDERS=true` setzen; fehlende Provider gelten dann als Fehler. Die Suite verwendet echte Metadaten und legt ausschließlich eigene Testkonten an.

Die Browsertests benötigen den gestarteten Docker-Stack. Sie erzeugen ausschließlich lokale Testidentitäten und entfernen diese wieder. Für Host-Entwicklung zusätzlich die Loopback-Ports aktivieren:

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis identity mailpit
# Einmal Migrationen im normalen Stack ausführen; danach nur geänderte Dienste neu bauen.
pnpm build
node --env-file=.env node_modules/turbo/bin/turbo run dev
```

Host-Web: http://localhost:3000, API: http://localhost:4000. Für den Host-Login muss der gesamte App-Origin konsistent sein; deshalb ist der Standardweg für Auth-Tests der Gateway-Origin :4180. Für HMR mit Login den Web-Devserver hinter denselben Gateway routen und API intern anpassen. Keine wilden Redirect-Wildcards eintragen.

## Betrieb

Import und Worker-Export: **Einstellungen → Import & Export**. Unterstützte Formate,
Zuordnung, TMDB-Limits, Wiederholungen und Rücknahme stehen in [Import und Export](docs/DATA_TRANSFERS.md).

`docker compose stop` stoppt ohne Datenverlust; `docker compose up -d` startet bestehende Dienste. Codeänderungen: nur betroffene Dienste mit `docker compose up -d --build api worker` bzw. `web` aktualisieren. Realm-Import gilt nur beim ersten Erstellen des Realms. Änderungen am existierenden Realm über die Admin-Konsole/API anwenden und im Repo spiegeln.

Die Produktion verwendet die [TLS-Compose-Ergänzung](docker-compose.prod.yml), eigene Secrets und echte SMTP-Konfiguration. Releases werden lokal gebaut und über GHCR ausgeliefert, nie auf dem Server: [Deployment](docs/DEPLOYMENT.md). Backup-/Restore-Schritte und Grenzen: [Betrieb](docs/OPERATIONS.md). Der lokale `start-dev`-IdP ist ausschließlich Entwicklung.

[Architektur, Datenmodell und ADRs](docs/ARCHITECTURE.md) · [Ausbauplan und Rechenregeln](docs/ROADMAP.md) · [Briefing für den Design-Agenten](docs/DESIGN_BRIEF.md)

## Ohne lokale Paketinstallation prüfen

Die Toolchain ist auch im Docker-Image verfügbar:

    docker build --target checks -t filmary-checks:local -f infrastructure/docker/Dockerfile .
    docker run --rm --memory=5g --cpus=2 -e NODE_OPTIONS=--max-old-space-size=2048 filmary-checks:local sh -c "pnpm format:check && pnpm typecheck && pnpm lint && pnpm test && pnpm audit --prod --audit-level low"
    docker compose run --rm --no-deps dbtools scripts/test-database.mjs

Die Browsertests legen Fixture-Subject-IDs in test-results/identity-subjects.json ab. Keycloak-Testkonten werden automatisch entfernt. Zur Bereinigung zugehöriger lokaler App-Profile kann scripts/cleanup-e2e.mjs mit genau dieser Datei im `dbtools`-Container ausgeführt werden; der Helper akzeptiert ausschließlich UUIDs und lokale Issuer. In CI werden die isolierten Ressourcen anschließend beendet.
