# TaleShelf · Architektur und Grenzen

Das [Entwicklerpanel](DEVELOPER.md) registriert externe OAuth-Clients am TaleShelf-Origin. Externe Grants erlauben den lesenden Zugriff auf die eigene Bibliothek und den Sichtungsverlauf über `/api/v1/me`. TaleShelfs Anmeldung bleibt bei Keycloak.

TMDB-Kontoverbindungen ergänzen die Metadaten-Anbindung um verschlüsselte v3-Sitzungen und
einen optionalen Import/Zwei-Wege-Abgleich für Bewertungen, Favoriten und Watchlist.
Authentifizierung, Datenschutz, Konfliktregeln und Grenzen: [TMDB-Konten](TMDB_ACCOUNTS.md).
Die Härtung verwendet dauerhafte Vorschau-/Auftragszeilen innerhalb der API-Datengrenze,
Feldrichtungen und Konfliktpriorität, bestätigte Einzelzugriffe und erneuerbare Verarbeitungssperren.
Der Worker erhält dafür keine persönlichen Tabellen oder Sitzungsschlüssel.

Ergänzung 13. November 2026: Der [Bücher-Kontext](BOOKS.md) verwendet eigene Werk-/Ausgaben-
und Lesedatenmodelle. Die zunächst erwogene Erweiterung des Film-/TV-Aggregats wird
bewusst nicht vorgenommen: Bestehende Verträge setzen TMDB, Laufzeiten und Episoden voraus.
Provider-Snapshots, dauerhafter Response-Cache und lokale Korrekturen bleiben getrennt.
Seit 0.14 (23. November 2026) speist eine Quellen-Registry mehrere Buchquellen (Open Library,
DNB, Hardcover, Google Books) über normalisierte `BookSourceRecord`s ein; `BookSource` hält je
Quelle einen Snapshot, eine reine Merge-Funktion in `@taleshelf/contracts` materialisiert Werk und
Ausgabe samt Herkunft je Feld (siehe [Quellen-Architektur](BOOKS.md#quellen-architektur-014)).
Redis koordiniert Open-Library-Aufrufe mit 1.250 ms Mindestabstand. Die Bücher-Oberfläche bündelt Katalog, persönliche Bibliothek und Beiträge unter `/books`.

Ergänzung November 2026: `apps/support` und `apps/staff` sind eigenständig gebaute Next.js-Anwendungen auf einem eigenen Support-Origin (lokal `:4185`, später eine Support-Subdomain). Ein separater Support-API-/BFF-Prozess startet nur Authentifizierung und Supportmodule. Der Keycloak-Realm bleibt gemeinsam; `filmary-support` besitzt eigene Redirects, Verschlüsselungsschlüssel und Sitzungscookies. Die Haupt-API stellt nur eine schmale Lesebrücke für Roadmap, FAQ und Profilabzeichen bereit. Gemeinsame Datenmodelle bleiben versioniert und transaktional verbunden. Rollen und Betrieb sind in [Support und Staff](SUPPORT.md) dokumentiert.

Stand: 8. November 2026. Die erste Lieferung ist das ausführbare Fundament; der vollständige Produktumfang steht im Ausbauplan. Referenzen: LedgerFlow (`ARCHITECTURE.md`, `AUTH.md`) und Kurslinks Architektur- und OAuth-/API-Härtungsdokumente, ausschließlich als lesende Architekturvorlagen. Keine Zugangsdaten oder Geschäftsdaten wurden übernommen; die Implementierung setzt keine lokalen Pfade dieser Referenzprojekte voraus.

## Entscheidung vor der Implementierung

Ein pnpm-/Turborepo-Monorepo mit Next.js App Router, NestJS, Prisma 7 mit PostgreSQL-Treiberadapter, PostgreSQL, Redis, BullMQ und einem eigenständig deploybaren Keycloak. Ein modularer Monolith hält Transaktionen und Betrieb verständlich; nur Web, API, Worker und Identity sind getrennte Prozesse. Keine vorschnelle Microservice-Aufteilung. Docker Compose baut alle Dienste reproduzierbar; Caddy bietet einen gemeinsamen App-Origin. Produktion erfordert TLS und getrennte Betriebsgeheimnisse.

```mermaid
flowchart LR
  B[Browser] --> G[Caddy / TLS]
  G --> W[Next.js Web]
  G --> A[NestJS REST / BFF]
  B --> I[Keycloak OIDC]
  A --> I
  A --> P[(TaleShelf PostgreSQL)]
  A --> R[(Redis: Sessions / Limits / Jobs)]
  A --> RC[(Redis Cache: TMDB / LRU)]
  J[BullMQ Worker] --> R
  J --> P
  J --> T[TMDB]
  A --> T
  I --> IP[(Identity PostgreSQL)]
```

## Module und Abhängigkeiten

| Kontext          | Verantwortung                                           | Erlaubte Abhängigkeiten                                     |
| ---------------- | ------------------------------------------------------- | ----------------------------------------------------------- |
| Web              | Darstellung, Suche, Formulare, Navigation               | HTTP-Verträge, UI; keine DB oder IdP-Admin-API              |
| Auth             | OIDC, Sitzungen, CSRF, Rollen                           | Keycloak, Redis, Profil-Provisionierung                     |
| Profile          | Handle, Bio, Privatsphäre                               | App-Datenbank, Audit                                        |
| Catalog          | Normalisierte Metadaten, Discovery                      | Provider-Adapter, DB, Redis                                 |
| Library          | Einträge, persönliche Bewertungen                       | Catalog-IDs, DB, Auth                                       |
| Worker           | Metadaten-Aktualisierung, E-Mail-Versand                | BullMQ, Provider, DB (Aggregate/begrenzte Funktionen), SMTP |
| Tracking         | Sichtungsereignisse, Episoden, Serienfortschritt        | Library, Catalog, Transaktionen                             |
| Social / Reviews | Freunde, Folgen, Rezensionen, Interaktionen, Moderation | Auth, App-DB, gemeinsame Sichtbarkeitsregeln                |
| Analytics        | Plattform-Statistiken (`/site-stats`) & User-Rankings   | Vorberechnete Analyse-Tabellen, nächtlicher Job 02:00 UTC   |

`packages/contracts` enthält Zod-Schemas und Transporttypen; `database` ist nur serverseitig; `config` validiert die Umgebung; `utils` hält reine Domänenfunktionen; `ui` enthält zugängliche Design-Primitiven. Kein Import von API oder Prisma in Web.

Die Next.js-Routen liegen in `apps/web/src/app`. Komponenten und fachbezogene Stile liegen in Themenordnern unter `apps/web/src/components`, etwa `books`, `community`, `library` und `parties`. Wiederverwendbare Darstellung liegt unter `components/shared` bzw. in `@taleshelf/ui`. Bibliothek und Watch-Abende trennen Seitenzusammenstellung, Eingaben, Abfragen und Listenansichten.

Die API pr?ft Sitzung und CSRF zentral bei Schreibanfragen. Routen f?r anonyme Aufrufe, OAuth oder Einladungslinks deklarieren ihre eigene Validierung ausdr?cklich. Web, Support und Staff binden ihre Skripte per Content Security Policy an eine Nonce pro Antwort.

## Datenmodell

UUIDs als interne IDs. `User` referenziert `(issuer, subject)` eindeutig; E-Mail ist kein Identitätsschlüssel. Ein Benutzer hat genau ein Profil und maximal einen `UserMediaEntry` pro Titel. Metadaten (`Media`, `ExternalReference`, `Genre`, `Season`, `Episode`) und Nutzerdaten (`UserMediaEntry`, `EpisodeProgress`, `WatchEvent`, `CustomList`) sind getrennt.

Staffel-/Episodennummern sind innerhalb ihrer Eltern eindeutig; Specials haben Staffel 0. Ein Sichtungsereignis ist ein eigenständiger Datensatz, die Laufzeit wird zum Sichtungszeitpunkt eingefroren. Eine Episode hat zusätzlich genau einen aktuellen Fortschrittszustand je Benutzer. Bewertungen sind Integer 1–100; die persönliche Skala (`User.scoreFormat`) betrifft nur Ein- und Ausgabe. Datenbank-Checks sichern Bereiche und Titel-/Episodenzugehörigkeit zusätzlich zu Zod. Film- und Serienreferenzen gleichen TMDB-ID-Raums sind über `(provider, type, externalId)` getrennt. Titel werden nicht gelöscht, solange Nutzerdaten darauf zeigen.

Neue Profile und ihre Bereichsfreigaben starten privat. Ein Datenbank-Trigger setzt neue Film- und Serieneinträge bei einem privaten Profil auf `PRIVATE`, sonst auf `PUBLIC`, wenn keine Sichtbarkeit angegeben wurde. Bestehende Werte und ausdrücklich gewählte Sichtbarkeiten bleiben erhalten. Ein Update ohne Sichtbarkeitsfeld übernimmt die vorhandene Wahl. Persönliche Endpunkte leiten den Eigentümer ausschließlich aus der Sitzung ab. Profil-Freigabe veröffentlicht niemals automatisch private Notizen, Listen oder Einträge. Bei App-Kontolöschung werden persönliche Daten kaskadiert entfernt. Supportvorgänge und Staff-Audit werden vom Konto getrennt und nach den [Aufbewahrungsfristen](SUPPORT.md#aufbewahrung) bereinigt. Die Löschung beim externen IdP bleibt eine gesonderte Kontoaktion. Alle Social-Endpunkte (`/users/:handle/...`, `/activity`) lösen den Eigentümer über dieselbe Regel auf (`users/access.ts`: selbst; kein Block in beide Richtungen; PUBLIC; FOLLOWERS ausschließlich für bestätigte Freundschaften (`Friendship.acceptedAt`), unabhängig vom Folgen). Private, blockierte und unbekannte Profile antworten gleich mit 404. Freunde-Profile zeigen Fremden nur eine minimale Profilhülle für Anfragen; gesperrte Bereiche liefern keine Nutzdaten. Für andere werden private Titel, private Listen, deren Sichtungen sowie Notizen und Tagebuch nie ausgeliefert. Bios werden nie als HTML gerendert; externe Medien sind nur als https-Links erlaubt. Die CSP erlaubt dafür `img-src https:` und `media-src https:`, Skripte, Frames (nur youtube-nocookie) und Verbindungen bleiben beschränkt. Meilensteine sind Ableitungen aus Sichtungen, Einträgen, Listen und Follows; `UserMilestone` speichert nur das erste Freischaltdatum und ist keine Zählerwahrheit; `User.featuredMilestones` hält nur die angehefteten Kategorien, die angezeigte Stufe wird immer neu berechnet. Beiträge und Kommentare offener Communities sind öffentlich. Geschlossene Communities gewähren Zugriff über Mitgliedschaft und in offiziellen Communities über die Staff-Rolle. Benachrichtigungen und öffentliche Profilstatistiken beachten die Lesefreigabe. Schreiben verlangt Sitzung und CSRF. Gelöschte Beiträge und Kommentare verlieren ihren Text, bleiben aber als Platzhalter für Antworten erhalten; entfernte Inhalte sieht niemand, auch nicht über die API. Interne Links im Text sind auf feste App-Pfade (`/media/…`, `/person/…`, `/u/…`, `/community/…`) beschränkt. Umfrageergebnisse liefert die API erst nach eigener Stimme, nach Ablauf oder an die Autorin. Die Schrift (Figtree) liefert die Web-App selbst aus; Builds und Besuche brauchen keine Verbindung zu Google. Die TaleShelf-Popularität entsteht aus Aggregaten: Der Worker hat nur Lesezugriff auf die Ansicht `MediaPopularitySignal` (eine Zeile je Titel, keine Personen) und Schreibzugriff auf `MediaPopularity`, nicht auf Sichtungen, Listen oder Rezensionen. Ebenso laufen Plattform-Statistiken (`/site-stats`) und öffentliche Mitglieder-Rankings (`/rankings`) über vorberechnete Analyse-Tabellen (`SiteStatsSnapshot`, `SiteStatsHistory`, `UserRanking`): Der Worker liest beim Start sowie nächtlich um 02:00 UTC (`0 2 * * *`) ausschließlich die Aggregat-Ansichten `SiteStatsSignal`, `SiteStatsDailySignal` und `UserRankingSignal` und besitzt weiterhin keinen Lesezugriff auf `"User"`, `"WatchEvent"` oder `"UserMediaEntry"`. Die Mitglieder-Ranglisten zählen jeden Film und jede Episode pro Mitglied nur einmal (Laufzeit der ersten Sichtung); Rewatches, ob getrackt oder als Anzahl eingetragen, fließen nur in die eigene Statistik und die Plattform-Gesamtzahlen ein. Titel-Ranglisten und das Entdecken nach TaleShelf-Daten lesen `MediaStats`, das der Worker stündlich aus der Aggregat-Ansicht `MediaStatsSignal` (nur öffentliche Einträge öffentlicher Profile, keine Personen) neu aufbaut. Persönliche Statistiken (`/library/stats`, `/users/:handle/stats`) liegen vorberechnet in `UserStatsSnapshot` (je Nutzer und Variante aus Betrachterkreis, Medientyp und Sprache). Statement-Trigger auf `UserMediaEntry` und `WatchEvent` erhöhen `UserStatsVersion`, auch bei Importen und Massenaktionen; ein Snapshot wird nur ausgeliefert, solange Version, lokaler Kalendertag und Zeitzone passen, sonst einmal live berechnet und gespeichert. Nach schreibenden Anfragen bündelt ein BullMQ-Job (`filmary-user-stats`, 5 s, eine Job-ID je Nutzer) die Vorberechnung der eigenen Ansichten. Er läuft im API-Prozess, weil der Worker bewusst keinen Zugriff auf persönliche Tabellen hat. Seitenaufrufe landen ausschließlich als HyperLogLog mit täglich wechselndem Salz in Redis. Das Migrations-Image enthält nur Prisma, Schema und Migrationen; Datenbank-Checks laufen im bedarfsweise gebauten `dbtools`-Dienst. Benachrichtigungen entstehen nur in der API und nur, wenn der Empfänger den Typ eingeschaltet hat; Benachrichtigungs-E-Mails werden dort fertig gerendert (Namen ohne Steuerzeichen, HTML escaped) und als BullMQ-Job übergeben, damit der Worker weiterhin keine personenbezogenen Tabellen lesen darf. Jobs mit Adresse werden nach Erfolg sofort, nach endgültigem Fehlschlag nach sieben Tagen gelöscht. `User.email` wird nur aus einem bestätigten `email_verified`-Claim übernommen, bei jeder Anmeldung aktualisiert und mit dem Konto gelöscht. Profilbilder liegen als `UserImage` in PostgreSQL und werden mit Inhaltstyp, `nosniff`, `sandbox`-CSP und versionierter `private`-Cache-Angabe ausgeliefert.

## Anmeldung und Sitzungen

Externe Anmeldungen über Google, Hardcover und Trakt laufen über den gleichen Keycloak-Realm.
Login und Datenabgleich verwenden unabhängige Freigaben. Die Anbieterregistrierung, Verknüpfung
und Kontowiederherstellung sind in [Identity Provider](IDENTITY_PROVIDERS.md) beschrieben.

1. API generiert State, Nonce und PKCE S256. Eine kurzlebige Einmal-Transaktion liegt in Redis, gebunden an ein HttpOnly-Cookie.
2. Browser wird zu Keycloak umgeleitet. Registrierung, Verifikation, Passwort-Reset und MFA bleiben dort.
3. Callback verbraucht die Transaktion atomar, prüft State, Nonce, PKCE und OIDC-Antwort mit `openid-client`. Signatur, Issuer und API-Audience des Access-Tokens werden zusätzlich mit `jose` validiert.
4. Provisionierung erfolgt ausschließlich anhand validierter `(iss, sub)`; Handle wird kollisionsarm generiert. Keine Passwörter in der App.
5. Browser erhält ausschließlich eine zufällige HttpOnly-Sitzungskennung. Redis-Schlüssel verwendet deren SHA-256-Hash. ID- und Refresh-Token des IdP werden mit AES-256-GCM verschlüsselt serverseitig gehalten; keine Tokens in Local Storage.
6. Schreibzugriffe verlangen korrekten Origin und einen sitzungsgebundenen CSRF-Header. Login-Transaktionen laufen nach zehn Minuten aus.
7. Die App-Sitzung folgt der Keycloak-Sitzung: Ohne „Angemeldet bleiben“ endet sie spätestens nach acht Stunden und das Cookie mit dem Browser, mit „Angemeldet bleiben“ nach 30 Tagen Inaktivität bzw. spätestens nach 90 Tagen (persistentes Cookie). Höchstens alle fünf Minuten erneuert die nächste Anfrage die Token per Refresh-Token-Grant (rotierend, per Redis-Lock nur einmal gleichzeitig). Das verlängert die Laufzeit, übernimmt geänderte Rollen und beendet Sitzungen gesperrter, gelöschter oder abgemeldeter Konten (`invalid_grant`). Ist Keycloak kurzzeitig nicht erreichbar, bleibt die Sitzung bestehen und wird nach einer Minute erneut geprüft; ohne erfolgreiche Prüfung über 24 Stunden endet sie. Staff-/Realm-Rechte gelten dabei höchstens zehn Minuten nach der letzten erfolgreichen Prüfung. Backchannel-Logout beendet passende Sitzungen sofort.
8. Logout löscht die App-Sitzung vor der Weiterleitung zum OIDC-End-Session-Endpunkt.

E-Mail-Bestätigungen können in einem anderen Tab oder Browser abgeschlossen werden. Fehlt beim Callback die Einmal-Transaktion oder wurde sie bereits verbraucht, wird kein Code ohne Bindung akzeptiert. Browser mit bestehender App-Sitzung gelangen zu den Einstellungen; andernfalls führt `/auth/continue` über einen ausdrücklichen Klick in einen neuen Login mit State, Nonce und PKCE. API-Aufrufe erhalten weiterhin HTTP 401. Ein bereits erstelltes IdP-Konto bleibt erhalten.

Extern sichtbarer Issuer und interne Container-Adresse dürfen auseinanderliegen. Ein auf genau den konfigurierten Issuer-Origin begrenzter Transport schreibt interne Netzwerkadressen um, niemals die erwartete Issuer-Identität. HTTP ist nur in lokaler Entwicklung erlaubt. Production-Cookies sind Secure und mit `__Host-`-Präfix.

## TMDB und Jobs

Ergänzung 10. November 2026: [Import/Export](DATA_TRANSFERS.md) verwendet eine PostgreSQL-Outbox
mit BullMQ, Titel-Checkpoints, Vorschau und bedingter Rücknahme. Der Metadaten-Worker erhält keine
direkten Rechte auf persönliche Tabellen; drei eng begrenzte DB-Funktionen bearbeiten ausschließlich
von der API angelegte Übertragungen. API und Worker teilen ein Redis-Limit für TMDB (standardmäßig
35/s, zusätzlich höchstens 4/s für Imports) und einen gemeinsamen `Retry-After`-Cooldown.

Benachrichtigungsjobs enthalten eine Empfänger-ID. Die eng begrenzte Funktion
`filmary_mail_recipient` prüft vor dem Versand Konto, aktuelle bestätigte Adresse und Opt-in,
ohne dem Worker direkten Zugriff auf die Nutzertabelle zu geben. Ungebundene Legacy-Jobs und
mehr als sieben Tage alte Mails werden verworfen; ein regelmäßiger Cleanup entfernt alte Jobs
auch dann, wenn kein weiterer Versand erfolgt. Kontolöschung entfernt passende wartende Jobs.

Ein Provider-Adapter verwendet ausschließlich einen serverseitigen Bearer-Token. Zod validiert Antworten. Cache-Schlüssel enthalten Medientyp, Sprache, Region und Seite. Discovery: 15 Minuten. Details: 6 Stunden. Kurze Timeouts, begrenzte Wiederholungen mit Backoff bei 429/5xx; keine Wiederholung von 401/403. Normalisierte Daten liegen lokal, persönliche Daten niemals bei TMDB. Ein stündlicher BullMQ-Job aktualisiert höchstens 50 veraltete Titel; eindeutige Job-IDs und Upserts machen Wiederholungen sicher. Ohne TMDB-Token zeigt die Oberfläche einen ehrlichen Konfigurationszustand und importiert keine erfundenen Filme.

### Watch-Kalender (12. November 2026)

`/calendar` (API `/api/calendar/week|season|releases`) liest ausschließlich vorberechnete Tabellen; ein Aufruf löst keine TMDB- oder TVmaze-Anfrage aus. Die Queue `filmary-calendar` im Worker (Concurrency 1, hinter dem gemeinsamen TMDB-Limit) füllt sie. Gezielte Anforderungen der API (neue Serien und Filme, ein neues Land) laufen über die eigene Queue `filmary-calendar-requests`, damit sie nicht hinter einem langen geplanten Lauf warten; beide teilen dasselbe TMDB-Limit:

- **Serien** (alle 6 h): verfolgte Serien (Schaue ich, Rewatch, Geplant, Pausiert) über die personenfreie Aggregat-Ansicht `LibraryMediaSignal`; Details plus Episoden der letzten und nächsten Staffel. Neu hinzugefügte Serien fordert die API gezielt an (deduplizierte Job-ID), `Media.calendarCheckedAt` markiert den Stand.
- **Uhrzeiten** (optional, `TVMAZE_ENABLED`): TVmaze-Zuordnung über IMDb-/TVDB-ID (`Media.tvmazeId`), genaue Sendezeit in `Episode.airsAt`. Übernommen nur bei bekannter Uhrzeit und Datumsabweichung ≤ 1 Tag; gesendet werden nur Serien-IDs. Ohne Uhrzeit gilt das TMDB-Datum. Eine genaue Uhrzeit bestimmt den Kalendertag in der Zeitzone des Kontos.
- **Saison-Charts** (täglich; vorige, aktuelle, nächste Saison nach AniChart-Schema Winter/Frühling/Sommer/Herbst): Serienstarts der Saison plus beliebteste Serien mit Folgen in der Saison, gemeinsam nach TMDB-Popularität sortiert, eingeordnet als `NEW`, `RETURNING` oder `CONTINUING` (`CalendarSeasonEntry`). Nachrichten-, Talk- und Soap-Formate sind ausgeschlossen. Ältere Saisons bleiben als Archiv erhalten.
- **Filmstarts** (täglich): je genutztem Land (Server-Region und bestätigte Konto-Länder aus `StreamingRegionSignal`) Kino- (Release-Typ 2/3) und Digitalstarts (Typ 4) mit dem landeseigenen Datum, drei Wochen zurück und vier Monate voraus (`CalendarRelease`). Ein neues Land fordert die API einmalig an.
- **Verfügbarkeit** (alle 10 min): Backfill der Anbieter-Snapshots über TMDBs kleinen `watch/providers`-Endpunkt, Bibliothekstitel zuerst.

## Sicherheits- und Betriebsentscheidungen

Verbindliche Konfigurationsprüfung, Nest-Modulgrenzen, Helmet, Same-Origin-API, verteilte Rate Limits, Größenlimits, Zod, feste externe Provider-Hosts, strukturierte Logs ohne Cookies/Tokens, Health/Readiness, getrennte Identity-Datenbank, Migration vor API-Start. Nicht privilegierte App-Container, reduzierte Linux-Capabilities und feste Image-Versionen. Keine veröffentlichten DB-/Redis-Ports im Normalbetrieb. Produktion ist eine eigene Compose-Datei mit TLS; Entwicklungs-Keycloak läuft ausschließlich lokal im Dev-Modus. CI prüft Build, Typen, Lint, Tests, Migrationen und echten Login/Logout in Docker.

## ADRs

- ADR-001: Modularer Monolith mit separatem Worker; weniger Betriebskomplexität bei klaren Fachgrenzen.
- ADR-002: Keycloak statt eigener Passwort-/OIDC-Implementierung; kompatibel zu LedgerFlow und anderen OIDC-Providern.
- ADR-003: Opaque BFF-Sitzungen statt Browser-Tokens; zentrale Widerrufbarkeit und kleinere Token-Exposition, dafür Redis als erforderliche Infrastruktur.
- ADR-004: PostgreSQL als Wahrheit; Redis darf Metadaten-Caches verlieren, aber ein Redis-Ausfall lässt Auth sicher fehlschlagen.
- ADR-005: Unveränderliche Sichtungsereignisse plus aktueller Episodenfortschritt; Rewatches werden statistisch explizit getrennt.
- ADR-006: Kein Fake-Integrationspfad. Fehlende Credentials und nicht implementierte Funktionen bleiben sichtbar dokumentiert.

Quellen: [Keycloak Container](https://www.keycloak.org/server/containers), [Hostname](https://www.keycloak.org/server/hostname), [openid-client](https://github.com/panva/openid-client), [Prisma 7](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7), [TMDB Attribution](https://developer.themoviedb.org/docs/faq). Paketversionen werden aus der tatsächlich verfügbaren Registry aufgelöst und im Lockfile fixiert; Security-Audit und Release-Prüfung bleiben vor produktivem Einsatz erforderlich.

## Bereichsfreigaben und Entwürfe

`User.privacy` enthält strikt validierte Sichtbarkeiten für Bibliothek/Gesehenes, Statistik, Aktivität, Favoriten, eigene Listen und Social. Profil, Bereich und Titel werden jeweils auf die restriktivste Freigabe begrenzt. Ausstehende Anfragen und Follows geben keinen Zugriff. Private Titel werden auch aus Listen-Covern, Zählern, Feeds und fremden Statistiken entfernt. Notizen und Tagebuch bleiben beim Eigentümer; öffentliche Listen geben keine verborgenen Tracking-Felder preis.

`User.quickAdd` ist standardmäßig false. + öffnet einen lokalen Entwurf ohne Status; erst Speichern schreibt den gewählten Status und die Sichtbarkeit. Film-Sichtungen und Rewatch-Starts im Editor werden ebenfalls erst beim Speichern ausgeführt. Der optionale Schnellmodus speichert explizit direkt als Geplant. Dialoge behalten Radix-Fokusverwaltung und Escape; mobil ergänzen sie einen Pointer-Ziehgriff mit Safe-Area-Abständen und gesperrtem Schließen während laufender Speicherung.

Wird ein auf Freunde oder nur sich selbst beschränkter Eintrag entfernt, werden auch dessen Mitgliedschaften in eigenen Listen entfernt. Ohne diesen Schritt könnte der Wegfall der Eintragsfreigabe den Titel auf einer öffentlichen Liste sichtbar machen. Sichtungsereignisse ohne bestehenden freigegebenen Eintrag erscheinen ebenfalls nicht in fremden Feeds oder Statistiken.
