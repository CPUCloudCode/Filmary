# Prüfstand · 8. November 2026

## Ergänzung vom 28. November 2026: TMDB-Abgleich gehärtet

- Vollständiges `pnpm check` in der Docker-Toolchain bestanden: Build, strikte Typprüfung,
  ESLint und 386 Unit-Tests in 49 Dateien. Der Prüfcontainer verwendet 5 GB RAM mit 2 GB
  Node-Heap; das frühere 2-GB-Containerlimit beendete die große API-Typprüfung wegen Heap-OOM.
  Der README-Prüfbefehl ist entsprechend angepasst; die Laufzeitdienste erhalten kein neues Limit.
- 57 gezielte Tests für TMDB, Budget und Übersetzungen bestanden, darunter Richtungen und
  Prioritäten, Entfernungs-Opt-in, deaktivierte Felder, komplette 900-Filme-Pagination,
  unbekannter Schreibausgang, konkurrierende Änderungen, Review-Quellprüfung, Lease-Verlust,
  abgelaufene Vorschauen, Schlüsselwechsel und unabhängig speicherbares Profilabzeichen.
- Chromium-Abläufe für TMDB-Verbindung und vollständige Kontolöschung bestanden. Die UI-Prüfung
  deckt Richtungswahl, Badge-Sofortspeicherung ohne Vorschauverlust, Rezensionsoptionen,
  Vorschau vor Anwendung, Abbruch und Desktop-/Mobile-Layout ab. Freigabe-URL und Sicherheits-
  grenzen nutzen die echte API; verbundene UI-Zustände sind ausschließlich Testantworten.
- Datenbanktests bestanden: nur ein aktiver Lauf pro Konto, keine persönlichen Leserechte für
  den Worker, Export ohne Sitzungsschlüssel und kaskadierende Bereinigung einschließlich Tasks.
- Großbibliothekstest mit echter lokaler DB bestanden: 900 vorhandene Filme, 37 Serien und
  20 zusätzliche TMDB-Testtitel, 957 gespeicherte Pläne, Fortsetzung nach neuem DB-Client,
  verlorene Schreibantwort, parallele Bearbeitung, private Review-Entwürfe, Schutz gelöschter
  Entwürfe sowie unveränderte Episoden und Sichtungen. Das Badge wird über die echte Profil-API geprüft.
- Beide Migrationen lokal angewendet; nur API und Web aktualisiert, keine Datenresets.
  Alle Testdatensätze entfernt. Persönliche TMDB-Freigabe und Live-Übertragung eines echten
  Nutzerkontos wurden nicht ausgeführt. `pnpm format:check` meldet weiterhin ausschließlich
  die zuvor vorhandene Abweichung in `apps/web/src/i18n/messages/copyright.ts`.

## Ergänzung vom 28. November 2026: TMDB-Kontoverbindung

- `pnpm check` bestanden: vollständiger Build, Typprüfung, ESLint und 357 Unit-Tests.
  Die danach ergänzten vier Randfalltests sind im abschließenden gezielten Lauf enthalten:
  32 Tests für TMDB, Budget und Übersetzungen bestanden.
- Zwei Chromium-Abläufe gegen den lokalen Docker-Stack bestanden: TMDB-Einstellungen mit
  echter Freigabe-URL, CSRF, Callback-Fehlern, Desktop/Mobil und Footer; vollständige Kontolöschung.
- `scripts/test-tmdb.mjs` bestanden: eindeutige Kontoverbindung, Einstellungs-Constraints,
  App-/Worker-Rechte, Export ohne Sitzungsschlüssel und Löschkaskaden.
- Alle für die Aufgabe bearbeiteten Dateien sind formatiert; die Gesamtprüfung
  `pnpm format:check` meldet eine bereits vorhandene Abweichung in
  `apps/web/src/i18n/messages/copyright.ts`.
- Migration lokal angewendet; nur API und Web neu gestartet, beide gesund. Keine Datenresets.
  Eine persönliche TMDB-Zustimmung und der anschließende Live-Abgleich wurden nicht ausgeführt;
  verbundene UI-Zustände und Datenübertragungen verwenden ausschließlich isolierte Testantworten.

## Ergänzung vom 22. November 2026: Beta-Härtung

Nach den letzten Guava-/Gateway-Fixes bestanden zusätzlich vier Browserabläufe für
OIDC, Registrierung/Mail, vollständige Kontolöschung und Support/Staff-SSO (4/4).

Die früher offenen Code-/Deployment-Befunde wurden korrigiert. Die folgenden Nachweise gelten
für den damals geprüften lokalen Arbeitsstand. Die aktuelle Owner-Konfiguration steht im
[Betriebshandbuch](OPERATIONS.md#staff-owner-einrichten).

| Prüfung                                          | Ergebnis                                                                                                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Builds, strikte Typprüfung, ESLint, Formatierung | Bestanden; Builds seriell bzw. mit begrenzter Parallelität                                                                                                     |
| Unit-Tests                                       | 310 Tests in 43 Dateien bestanden                                                                                                                              |
| Produktionsabhängigkeiten                        | `pnpm audit --prod --audit-level low`: keine bekannten npm-Befunde                                                                                             |
| Vollständige Chromium-Suite                      | 61/61 bestanden, echte TMDB-/Open-Library-Daten, beide Release-Provider-Flags aktiv                                                                            |
| Finale minimale Node-/DB-Images                  | Zusätzlich 8 kritische Browserabläufe bestanden: OIDC, Registrierung/Mail, Kontolöschung, Bücher, Support/Staff und HTTP-Fehlergrenzen                         |
| Datenbank                                        | Integrationsskript, Transfers und 42 Bücher-Assertions bestanden; alle 8 SQL-Dateien bestanden                                                                 |
| Frische Installation                             | Gehärtetes PostgreSQL-Image ohne root initialisiert, alle 60 Migrationen und alle 8 SQL-Dateien bestanden                                                      |
| Frischer Produktions-IdP                         | Optimiertes Identity-Image gestartet; Löschaktion, Rollenvererbung, Verifikation und Passwort-Reset-Einstellung geprüft                                        |
| Backup/Restore                                   | Echte lokale App-/Identity-Dumps in getrennte Volumes zurückgespielt, zentrale Zeilenzahlen verglichen; nach Restore-Vorbereitung alle 8 SQL-Dateien bestanden |
| Beta-Gateway                                     | Echte Produktions-Matcher mit fehlenden/falschen Bearer-Credentials, allen Hosts, manipulierten Pfaden, gültigem Basic Auth und offenem Modus bestanden        |

Behoben wurden insbesondere die fehlende Realm-Löschaktion, die Weiterverwendung
privilegierter Rollen bei längerem IdP-Ausfall, nicht bereinigte Mailjobs, unzureichende
Redis-Readiness, Cache-Belegung im Session-/Queue-Store, rohe Parser-Fehlermeldungen
und geheimnishaltige Fehlerpfade. Produktionskonfiguration verlangt Betreiberangaben,
echte Metadaten und SMTP; Container haben Ressourcen-/Loggrenzen. Ein Restore benötigt
die in `OPERATIONS.md` beschriebene Vorbereitung: frische Default-Grants dürfen keine
zusätzlichen App-Rechte hinterlassen. Ein beliebiger Bearer-Header öffnet die
Beta-Passwortsperre nicht mehr.

Alle elf Produktionsimages (einschließlich separater Support-/Staff- und Migrationsimages)
wurden mit Trivy 0.76.2 gegen den verfügbaren Datenbestand vom 22. November seriell geprüft.
Ergebnis: keine kritischen Befunde und keine hohen Befunde mit im Scanner angebotener
Korrektur mehr. Keine Befunde wurden über eine Ignore-Liste ausgeblendet. Das bedeutet
keine allgemeine CVE-Freiheit; folgende Herstellerbefunde bleiben dokumentiert:

- Die sechs minimalen Node-Dienste enthalten jeweils den OpenSSL-QUIC-Befund
  `CVE-2026-124709`. OpenSSL selbst bewertet ihn als niedrig; die Dienste betreiben
  keinen OpenSSL-QUIC-Server. Ein korrigiertes Distro-Paket wird im Scan nicht angeboten.
  [Herstellerhinweis](https://openssl-library.org/news/vulnerabilities/).
- Caddy enthält noch `go-jose/v3` mit `CVE-2026-116587`, ohne Fix für diesen Major-Zweig.
  Die geprüfte Konfiguration akzeptiert keine fremden JWKs, hat keine PKI-/ACME-Serverroute
  und deaktiviert die Admin-API. Diese Einordnung gilt nur für diese Konfiguration;
  ein späterer Ausbau benötigt eine erneute Bewertung.
  [Maintainer-Advisory](https://github.com/go-jose/go-jose/security/advisories/GHSA-mgcc-cww5-fp2q).
- Keycloak enthält fünf Red-Hat-Befunde ohne angebotenen Fix: vier zu SQLite, das bei
  `KC_DB=postgres` nicht als Datenbank eingesetzt wird, sowie `CVE-2026-91403` zur
  JDK-Vertrauenskette (Herstellerstatus `will_not_fix`). Die tatsächlich verwendeten
  ausgehenden TLS-/SMTP-Vertrauensketten müssen auf dem VPS mitgeprüft werden.
- Das einmalige Migrationsimage enthält 49 Distro-Meldungen ohne angebotenen Fix,
  einschließlich mehrfach gezählter Bibliotheken. Es stellt keinen HTTP-Dienst bereit,
  verarbeitet versionierte Migrationen und beendet sich anschließend. JavaScript-
  Abhängigkeiten weisen auch dort keine hohen/kritischen Befunde auf.

Guava wurde im Identity-Build mit geprüftem SHA-256 auf 33.7.2-jre angehoben; der erneute
Java-Scan ist ohne hohe/kritische Befunde. Caddys `x/net` wurde auf 0.62.0 korrigiert.
Das Datenbankimage hat nach Paketupdate und Entfernen des nicht benötigten `gosu`
keine hohen/kritischen Befunde. PostgreSQL und Redis bleiben in ihren bisherigen
Hauptversionen; bestehende Daten und Sitzungen wurden erhalten.

Rohberichte und lokale Prüfprotokolle liegen git-ignoriert unter `.local/beta-fixes/`.
Die Bewertung ersetzt keine Prüfung der später gebauten Release-Digests. Ein erfolgreicher
GitHub-Actions-Lauf dieses Arbeitsstands wurde nicht ausgelöst oder behauptet.
Für den konkreten VPS fehlen weiterhin DNS/TLS, reale SMTP-Zustellung, Firewall,
Last-/Ressourcennachweis, Monitoring/Probealarm, verschlüsselte Offsite-Sicherung und
deren echter Restore sowie die vom Betreiber gelieferten Angaben. Den verbindlichen
Abnahmeauftrag liefert `docs/VPS_BETA_ACCEPTANCE_PROMPT.txt`. Erst nach dieser Abnahme öffentlich
freigeben; Images dafür außerhalb des Servers mit dem Release-Skript bauen.

Aktuell ist ausschließlich die Umgebungsvorbereitung beauftragt. Dafür gilt
`docs/VPS_CODEX_PROMPT.txt`; Release und Deployment benötigen einen gesonderten Auftrag.

## Ergänzung vom 15. November 2026: gemeinsamer Stand vor der Versionierung

Der vollständige aktuelle Quellstand wurde mit der dokumentierten Docker-Toolchain gebaut:
alle Workspace-Builds, strikte Typprüfung, ESLint und **247 Unit-Tests in 33 Dateien**
bestanden. Die vollständige Formatprüfung bestand auf dem Host und im Prüfimage;
`pnpm audit --prod --audit-level low` meldete keine bekannten Schwachstellen. Die lokale
Compose-Datei und das Produktions-Overlay wurden mit `config --quiet` strukturell geprüft;
für das Produktionsbeispiel wurden ausschließlich temporäre Prüfwerte verwendet.

Die Datenbank-Integration und alle vier SQL-Prüfungen für Bücher, Support, Streaming- und
Staffelabschluss-Hinweise bestanden gegen den bestehenden lokalen Stack. Die SQL-Fixtures
wurden zurückgerollt. Alle **47 angewendeten Migrationsdateien** wurden mit den gespeicherten
Prüfsummen abgeglichen; es gab keine Abweichungen. Abschließende Leerzeilen in sechs bereits
angewendeten Migrationen bleiben deshalb unverändert. Es gab keinen Datenbank-/Volume-Reset.

Ein Scan der 377 zur Versionierung vorgesehenen Dateien gegen die zwölf tatsächlich lokal
konfigurierten Geheimniswerte sowie auf Schlüssel, bekannte Tokenformate und lokale Artefakte
blieb ohne Befund. Konfigurationen mit Geheimnissen, generierte Dateien, Testberichte und
lokale Werkzeuge bleiben ignoriert. Entwicklerabhängige Referenzpfade wurden aus der
Architekturdokumentation entfernt.

Der vollständige Chromium-Lauf im Linux-Prüfcontainer bestand zunächst **36 von 38
Szenarien**. Die beiden übrigen Fälle trafen auf das gemeinsame echte Auth-Limit. Der
Benachrichtigungstest berücksichtigt jetzt auch HTTP 429 im Callback und beginnt nach
`Retry-After` eine neue gebundene OIDC-Anmeldung; der Support-Test erhält ein eigenes
Auth-Zeitfenster. Die Sicherheitslimits der App bleiben unverändert. Der Support-Nachlauf
deckte außerdem veraltete laufende Portal-Images auf: Nur `support-api`, `support` und `staff`
wurden aus dem geprüften Quellstand aktualisiert. Der Versionscheck verwendet den gemeinsamen
Vertrag statt einer festgeschriebenen alten Release-Nummer. Beide gezielten Nachläufe
bestanden anschließend, einschließlich Moderationssperren und getrennten SSO-Sitzungen.
Damit sind **alle 38 Szenarien über Gesamtlauf und Nachläufe** nachgewiesen.

Die Windows-Prüfungen wurden wegen stockender Next-Builds bzw. eines Browser-Kontext-Teardown-
Timeouts durch die dokumentierte Docker-Toolchain ersetzt. Tests und Berichte liegen
ausschließlich in ignorierten lokalen Verzeichnissen. Die 49 exakt protokollierten lokalen
Testidentitäten waren nach den Test-Hooks bereits entfernt; 43 verbleibende App-Testprofile
wurden anhand derselben Subject-IDs bereinigt. Bestehende Konten, Daten und Sitzungen blieben
erhalten.

## Ergänzung vom 13. November 2026: Bücher-Backend

Die additive Migration `202611130002_books` ist lokal angewendet. Die bereits offene
Sanktions-Migration wurde als Voraussetzung des bestehenden Auth-Backends ebenfalls
angewendet. Nur die Haupt-API wurde neu gestartet; Web, Worker, Support, Identity und
persistente Daten/Sitzungen blieben erhalten. Alle Dienste melden healthy.

`pnpm check` bestand mit der README-Docker-Toolchain: vollständiger Workspace-Build,
Typprüfung, ESLint und **220 Unit-Tests in 29 Dateien**, darunter 15 neue Bücher-Tests.
Die abschließende Lint-Korrektur der Metadaten-Datei wurde beim Prüfcontainer nur lesbar
aus dem Workspace eingebunden. `pnpm format:check` bestand im Container und auf dem Host.
Der vollständige Windows-Next-Build wurde wegen langsamer Ausführung durch die
Docker-Prüfung ersetzt.

`scripts/test-books.mjs` bestand **42 Prüfungen** als eingeschränkte API-Datenbankrolle
gegen echtes PostgreSQL und Redis: Moderation eigener Bücher, ISBN-Eindeutigkeit und
Checksummen, Ausgaben-Zugehörigkeit, Suche nach deutschen Ausgabentiteln und ISBN,
konkurrierende Revisionen, private Notizen/Rezensionen, Blocks, Moderationssperren,
lokale Korrekturen trotz Provider-Refresh, dauerhafter Cache, parallele Abrufe,
Ausfall-Fallback, Export und Kontolöschung. Es wurden keine externen Buchabfragen
ausgeführt; ausschließlich eigene temporäre Fixtures wurden angelegt und entfernt.

`tests/database/books.sql` bestand als zurückgerollte Transaktion: vollständiger
Kontoexport mit eigenen Buchdaten und referenzierten Metadaten, keine fremden Notizen
und weiterhin keine direkten Worker-Leserechte auf persönliche Buchtabellen.

`pnpm test:e2e tests/e2e/books.spec.ts` bestand im finalen lokalen Stack: echte
Open-Library-Suche und Import samt deutscher Ausgabe/Cover, idempotenter Import,
lokale deutsche Titelsuche, OIDC, CSRF, Rollen, Lesefortschritt, Rezensionsfreigabe,
prüfbare Metadatenvorschläge, eigener Export und Löschung. Ein erster Lauf bestand
die fachlichen Assertions, scheiterte aber beim Schließen der Browser-Kontexte im
afterAll-Hook. Die Kontexte werden jetzt innerhalb ihres Tests geschlossen; der
abschließende Lauf bestand in 14,6 Sekunden. Testkonten und persönliche Testdaten
wurden entfernt. Das echte importierte Harry-Potter-Werk bleibt im lokalen Katalog.

Eine Bücher-Oberfläche wurde bewusst nicht umgesetzt. Grenzen und API-Verträge:
[Bücher-Backend](BOOKS.md).

## Ergänzung vom 12. November 2026: eigenständiger Support-Origin

`apps/support`, `apps/staff` und der Support-BFF wurden getrennt gebaut und lokal unter `http://localhost:4185` bzw. `/staff` gestartet. Die Hauptapp bleibt auf Port 4180. Der Support besitzt einen eigenen Keycloak-Client, eigene HttpOnly-Cookies und einen eigenen Sitzungsschlüssel. Die Haupt-API liefert für Staff-/Ticketverwaltung 404; die Support-API liefert für Bibliothekszugriffe 404.

`pnpm check` im Docker-Prüfimage bestand Builds, Typprüfung, ESLint und **202 Unit-Tests in 28 Dateien**. Zusätzliche Tests prüfen appübergreifende Links, die Bindung von Sitzungen an ihren OIDC-Client und sichere Markdown-Links. Die Formatprüfung bestand. Die letzte Verknüpfung kanonischer Portalpfade wurde zusätzlich gezielt getestet und in den Frontend-Images gebaut.

Der Browserablauf in `tests/e2e/support.spec.ts` bestand mit echten lokalen IdP-Testkonten: Anmeldung in Taleshelf, anschließendes Support-SSO ohne zweite Passworteingabe, identische Konto-ID bei getrennten CSRF-/Cookie-Werten, Zurückweisung einer in den Support-Cookie kopierten Taleshelf-Sitzung, Rollen, private Tickets, Moderation, Ideen, Votes, Profilauszeichnung, FAQ/Roadmap, Release Notes, Supportformular und Weiterleitung alter URLs. Die Position des Admin-Abzeichens rechts neben „Öffentlich“ wurde per Browsergeometrie und Screenshot geprüft. Testdaten aus erfolgreichen und abgebrochenen Läufen werden anhand protokollierter exakter UUIDs und ihrer Staff-Audit-Ziele bereinigt.

Die Anwendungen und ihre APIs sind getrennte Prozesse; PostgreSQL, Redis, Keycloak und die versionierte Datenbankstruktur bleiben bewusst gemeinsam. Der Produktions-VHost ist über `SUPPORT_HOST`/`SUPPORT_ORIGIN` vorbereitet; eine öffentliche Domain wurde nicht veröffentlicht.

## Ergänzung vom 12. November 2026: Support und Staff

- `pnpm check`: Build aller Apps einschließlich `@taleshelf/staff`, Typprüfung, ESLint und **190 Unit-Tests in 26 Dateien** bestanden. Die abschließenden App-Images wurden zusätzlich in Docker gebaut.
- Formatprüfung des gesamten Repositorys bestanden.
- Der gezielte OIDC-Browsertest `tests/e2e/support.spec.ts` prüft mit isolierten Konten Staff-SSO, CSRF, Rollenvergabe und sofortigen Entzug, abgewiesene Rechteausweitung, private Ticketgrenzen, interne Notizen, konkurrierende Revisionen, Bearbeiter und Beobachter, Profil-/Community-/Ideenmeldungen, Moderation, anonyme Ideen ohne öffentliche Konto-ID, idempotente Votes, Kommentare, Mitgestalter-Anerkennung, FAQ-Entwürfe/Veröffentlichung, Roadmap und Markdown-Release-Notes. Er prüft auch das tatsächliche Supportformular und Layouts bei 1440 und 390 Pixeln.
- Screenshots für Staff und Support in Hell/Dunkel wurden lokal geprüft. Die vorhandene Staff-Bindung und der fehlende direkte Ticketzugriff des Workers wurden lesend verifiziert.
- Die neuen Migrationen wurden im bestehenden Stack ohne Reset angewendet; keine Migration ist mehr offen. `tests/database/support.sql` bestand mit Rollback: Kontoexport schließt interne Notizen und Quellschlüssel aus, Owner-/Audit-Rechte bleiben geschützt.
- Die neue Oberfläche ist zunächst deutsch. Beobachter sind eine filterbare persönliche Queue; Ticket-E-Mails und Anhänge sind keine ausgelieferten Funktionen. Es gibt bislang keinen privaten Direktnachrichtenbereich. Ein zusätzlicher Entwurf zum Ändern der Kontolöschung wurde verworfen; die Kontolöschregeln blieben unverändert.

## Ergänzung vom 11. November 2026: Auswahl, Ansichten, Zeitkapseln und Blindwertungen

„Heute schauen“, private gespeicherte Bibliotheksansichten, Theorie-Zeitkapseln und die freiwillige Blindwertungs-Einstellung wurden in den bestehenden Stack integriert. `pnpm check` im Docker-Prüfimage bestand Build, Typprüfung, ESLint und alle **158 Unit-Tests in 22 Dateien**; `pnpm format:check` bestand ebenfalls. Die abschließende Web-Korrektur für sprachunabhängige Tagesauswahlen wurde zusätzlich gebaut, typgeprüft und im Browser mit Deutsch/Englisch geprüft.

Beide neuen Migrationen liefen auf der bestehenden lokalen Datenbank. Außerdem liefen alle 33 Migrationen erfolgreich auf einer eigens angelegten leeren Testdatenbank; ausschließlich diese Testdatenbank wurde danach entfernt. Die vorhandenen Datenbankprüfungen für Defaults, Eindeutigkeit, Bewertungsgrenzen, eingeschränkte Rollen und Kaskaden bestanden.

Der neue Chromium-Ablauf prüft reale OIDC-Sitzungen mit zwei getrennten Konten, CSRF, private Filteransichten mit Speicherung nach Neuladen, Zeitbudgets/Ausschlüsse, Laufzeitfilter, fehlende Kapseltexte in gesperrten Antworten, unveränderliche Kapseln, Freigabe nur über die konkrete Zielfolge, Kontotrennung, individuelle Titel-/Episodenfreigabe im Blindmodus, beide Dialoge, den Einstellungsschalter und vollständigen Worker-Export samt versiegelten Texten und ungesehenen Ziel-Episoden. Tagesausschlüsse bleiben auch beim Wechsel zwischen Deutsch und Englisch bestehen. Desktop-, Mobil-, Hell- und Dunkelaufnahmen wurden visuell geprüft; die 390-px-Startseite hat keinen horizontalen Überlauf.

Der vollständige Browserlauf bestand zunächst 27 von 29 Szenarien. Der Freundschaftstest traf nach mehreren Anmeldungen auf HTTP 429 und wartete anschließend auf ein Formular auf der Fehlerseite; er respektiert nun das gemeldete Retry-After-Fenster. Der Review-Test verwendete noch `/api/me/export` und wurde auf den vorhandenen Worker-Export umgestellt. Der gezielte Nachlauf dieser beiden Szenarien zusammen mit dem neuen Watch-Tools-Szenario bestand vollständig (**3/3**). Die übrigen Szenarien wurden nach ihrem erfolgreichen Gesamtlauf nicht unnötig wiederholt.

Die exakt erfassten lokalen Testidentitäten wurden anschließend bereinigt. Der Cleanup-Helper entfernt vorher Kommentar-Threads an Reviews dieser Testkonten, damit gleichzeitige Autorenlöschungen nicht mit den Review-/Kommentar-Fremdschlüsseln kollidieren. Kommentare unter Reviews anderer Konten bleiben den vorhandenen Platzhalter-Regeln unterworfen. Bestehende Nutzerdaten und lokale Sitzungen wurden beibehalten; es gab keinen Datenbank-/Volume-Reset.

## Ergänzung vom 9. November 2026: Uhrzeiten und persönliche Zeitzone

Die vorhandene Kontospalte `User.timezone` wird über validierte Einstellungen und die eigene Sitzung genutzt; eine Migration ist nicht erforderlich. Der gemeinsame Formatter berücksichtigt die Betrachter-Zeitzone bei Zeitstempeln und erhält reine Kalenderdaten. Fünf zusätzliche Unit-Tests prüfen gültige IANA-Zonen und Aliase, ungültige Zonen und feste Offsets, beide Sommerzeitwechsel einschließlich wiederholter Stunden, Jahreswechsel über Zeitzonengrenzen, unveränderte Kalenderdaten, leere Werte und lokalisierte Ausgabe in allen fünf Sprachen.

Der gezielte Review-/Zeitzonen-Build bestand `pnpm check` mit 99 Unit-Tests. Im gemeinsamen Workspace bestanden außerdem 110 Unit-Tests, API-/Web-Typprüfung, ESLint und die vollständige Formatprüfung. Für den lokalen Dienst wurde der zuletzt geprüfte Review-Stand erweitert; die parallel entwickelte Community-Migration wurde dabei nicht aktiviert. Nur API und Web wurden aktualisiert.

Der erweiterte Chromium-Reviewablauf bestand vollständig: benutzerdefinierte Auswahl von Los Angeles bei einem Browser in Berlin, Speicherung nach Neuladen, Übernahme der Gerätezeitzone, Ablehnung einer ungültigen Zone, Wechsel Deutsch/Englisch und korrekte Zeitangaben einer veröffentlichten Rezension und ihres Kommentars. Die bestehenden Review-Prüfungen zu Lazy Loading, Threads, Upvotes, Scores und Privatsphäre bestanden mit. Desktop- und Mobilaufnahmen wurden visuell kontrolliert. Der Test nutzt einen eigenen Ausgabeordner; anfängliche lokale Auth-429 durch parallele Testläufe werden mit dem echten Wartefenster behandelt, ohne Limits oder Redis zurückzusetzen. Die exakt protokollierten Testprofile werden anschließend entfernt.

## Ergänzung: Inline-Reviews, bedarfsgeladene Kommentare und Upvotes

Der erweiterte Review-Browserablauf bestand gegen eine isoliert gebaute lokale Fassung: Vor dem Aufklappen werden weder zusätzliche Review-Detaildaten noch Kommentare angefragt. „Mehr lesen“ lädt einen langen Volltext und genau einen Top-Level-Kommentar; Antworten bleiben zunächst geschlossen. Der Test prüft Kommentar-Upvotes einschließlich Zurücknehmen, wiederholte Upvotes ohne Doppelzählung, Login/CSRF und Verbot eigener Upvotes, Wechsel der Kommentarsortierung, explizites Nachladen mit Cursor, Antworten direkt in der Übersicht und Erhalt der Review-Detailverknüpfung. Desktop-/Mobilaufnahmen wurden visuell kontrolliert; bei 390 px gibt es keinen horizontalen Überlauf.

Die Datenbankintegration prüft die Service-Abfragen für Kommentar-Rangfolge und mehrere Seiten mit unterschiedlichen Seitengrößen, Cursor-Bindung an Sortierung/Thread, anonyme Lesezugriffe, blockierte Autoren und eindeutige Stimmen. Die Review-Migrationen bis `202611090008_comment_votes` liefen erfolgreich auf dem bestehenden Stack sowie einer separaten leeren Testdatenbank; die Testdatenbank und die exakt protokollierten App-Testprofile wurden entfernt.

Der isolierte Review-Stand bestand `pnpm check` einschließlich Build, Typen, Lint und 94 Unit-Tests. Während dieser Arbeit wurde der gemeinsame Workspace parallel um einen Community-Bereich mit weiteren Benachrichtigungs- und Meilenstein-Typen erweitert; der Gesamtbuild dieses Zwischenstands war deshalb noch nicht durchgängig prüfbar. Für die Review-Abnahme wurden der vorherige funktionsfähige Stand und ausschließlich die Review-Änderungen kombiniert. Temporäre Build-/Compose-Dateien und Screenshots liegen unter den ignorierten lokalen Artefakten; die parallelen Community-Quellen und ihre noch nicht freigegebene Migration wurden nicht verändert oder aktiviert.

## Ergänzung: Custom-Review-Editor, Threads und Score-Sortierung

Die Review-Prüfungen ergänzen den öffentlichen Standard mit Erhalt expliziter privater Einstellungen, den gemeinsamen Score im Review-Editor und dessen sofortige Synchronisierung mit der Bibliothek, reine Bewertungen ohne Trackingstatus, Standard-Upvote-Sortierung sowie neueste/älteste und höchste/niedrigste Scores. Score-Filter werden zusätzlich auf der persönlichen 5-Sterne-Skala geprüft, einschließlich zugrunde liegender 87 Punkte, die als 4,5 Sterne angezeigt werden.

Der Browserablauf erstellt Antworten und Antworten darauf über mehrere Ebenen, prüft sichtbare Einrückung, verbietet Eltern aus einem anderen Review und hält Nachkommen nach Löschen oder Blockieren eines Vorfahren sichtbar, ohne dessen Autor oder Text auszuliefern. Unit-Tests prüfen außerdem 1.500 Ebenen ohne rekursiven Serveraufruf sowie Score-Grenzen auf allen fünf Bewertungsskalen. Insgesamt bestehen 92 Unit-Tests.

Die Datenbankintegration prüft die echten Review-Service-Abfragen mit 25 isolierten Autoren, Upvotes, privatem Titel und mehreren Seiten; Filter und Sortierung müssen vor der Pagination greifen. Sie prüft außerdem die Erhaltung fremder Antworten bei einer Autorenlöschung einschließlich Entfernen des Autorentextes. Fixtures und Metadaten dieser Prüfungen werden gezielt entfernt.

Der abschließende `pnpm check` und die Formatprüfung bestanden. Vier gezielte Chromium-Prüfungen bestanden gegen den aktualisierten Stack: Bibliotheksdialoge, bestehende Privatsphäre, Favoritenreihenfolge und der erweiterte Review-Ablauf mit Threads, Custom-Auswahl und Score-Filtern. Neue Desktop-/Mobilaufnahmen wurden visuell geprüft. Beide neuen Migrationen bestanden außerdem zusammen mit allen vorherigen Migrationen auf einer separaten leeren Testdatenbank, die danach entfernt wurde.

## Ergänzung vom 9. November 2026: Reviews und Titel-Netzwerk

Reviews sind über die gemeinsame API vollständig in Titel und Profile integriert. Der gezielte Chromium-Ablauf prüft einen echten OIDC-Login mit drei isolierten Testkonten, CSRF und Rollen, Erstentwurf, Veröffentlichung, direkte und gefilterte Zugriffe, Spoiler-Schutz einschließlich Überschrift, idempotente Likes, eigene/fremde Kommentarrechte, sichere Plaintext-Ausgabe von HTML, Freundschaft statt bloßem Follow, getrennte Netzwerkgruppen, Entzug durch private Titel/Bibliothek/Blockierung, private Rezensionen nach Entfernen eines privaten Bibliothekseintrags, Meldungs-Deduplizierung, Moderation ohne Wiederveröffentlichung durch Bearbeiten sowie Export und Löschen. Er bestand gegen den bestehenden lokalen Docker-Stack.

Die Migration `202611090005_reviews` wurde sowohl auf dem bestehenden Datenbestand als auch zusammen mit allen vorherigen Migrationen in einer separaten leeren Testdatenbank erfolgreich ausgeführt. Die Testdatenbank wurde anschließend entfernt. Datenbankprüfungen bestätigen private Review-Defaults, eine Rezension pro Person/Titel, Mindestlänge publizierter Texte, eindeutige Likes, Kaskaden für Kommentare/Likes/Meldungen und fehlenden Zugriff der Worker-Rolle auf Reviews. Die transaktionale Sperre wurde zusätzlich mit der tatsächlichen App-Rolle geprüft.

Der Projektcheck (`pnpm check`: Generierung, Build, Typen, Lint, Tests) und `pnpm format:check` bestanden; 87 Unit-Tests einschließlich acht neuer Review-Tests sind grün. Desktop- und Mobilansichten wurden in Dunkel/Hell visuell kontrolliert, ohne horizontalen Überlauf bei 390 px. Neue Screenshots liegen ausschließlich in den ignorierten Testartefakten. Wiederholte komplette E2E-Läufe bekommen getrennte Auth-Zeitfenster; die produktiven Rate-Limits bleiben unverändert.

Alle 21 Chromium-Szenarien bestanden: 20 im Gesamtlauf und der Callback-Sicherheitsfall nach Korrektur seines zu knapp bemessenen Wartepunkts im gezielten Nachlauf. Die 42 dieser Arbeit zugeordneten lokalen App-Testprofile und verbliebene IdP-Fixtures wurden anhand exakter Subject-IDs bereinigt; bestehende Nutzerkonten, Daten und Sitzungen blieben erhalten.

## Ergänzung: Suche und Discovery

`pnpm check` (Build, Typprüfung, ESLint, 49 Unit-Tests), `pnpm format:check` und die vollständige Chromium-Suite mit 18 Tests bestanden auf dem bestehenden lokalen Docker-Stack. Nur API und Web wurden neu gebaut und aktualisiert. Für die Suche ist keine Datenbankmigration notwendig.

Fünf neue Browser-Tests prüfen Hover-/Tastaturnavigation mit Escape und Listen-Shortcuts, eigene Film-/Seriensuchseiten und gemeinsame Suche einschließlich Personen/Mitgliedern, URL-Erhalt und Browser-Zurück, echte TMDB-Textsuche „Reacher“ mit Genre, Laufzeit und Herkunftsland, Ablehnung vertauschter Bereiche, Nachladen nach einer leeren gefilterten Seite sowie das mobile Filter-Sheet mit verschachtelter Auswahl und Ziehgeste. Screenshots bei 1440 und 390 Pixeln in Hell/Dunkel wurden visuell kontrolliert; es gab keine JavaScript-Fehler und keinen horizontalen Überlauf. Die übrigen Tests decken weiterhin Anmeldung, Registrierung, Bibliotheksentwürfe und die Privatsphäre-Zugriffsmatrix ab.

Die Unit-Tests ergänzen Filtergrenzen, widersprüchliche Genres, Kombinationen der Textfilter, regionale Anbieter, Serienlaufzeit mit Episoden-Fallback, kompatible Routenwechsel und TMDB-Parameter. Discovery-Filter gehen an TMDB; zusätzliche Filter einer Textsuche werden je Kandidatenseite anhand gecachter Detaildaten geprüft. Deshalb bleibt die Textreihenfolge Relevanz und es wird keine ungeprüfte gefilterte Gesamtzahl angezeigt. Leere Zwischenseiten lassen sich weiterladen. „Eigene Titel ausblenden“ bezieht sich auf die bereits geladenen Ergebnisse.

## Ergänzung: Dialoge, Entwürfe und differenzierte Privatsphäre

`pnpm check` und `pnpm format:check` bestanden mit 43 Unit-Tests. Die vollständige Chromium-Suite bestand mit 13 Tests; die Zugriffsmatrix wurde nach der ergänzten Schutzregel beim Entfernen eingeschränkter Einträge nochmals erfolgreich ausgeführt. Die E2E-Fixtures erneuern kurzlebige Keycloak-Admin-Tokens und trennen anfragenintensive Phasen zeitlich, damit die unveränderten Auth-/API-Rate-Limits erhalten bleiben.

Geprüft wurden statuslose Entwürfe über Poster und Titelseite, Abbrechen ohne Bibliothekseintrag, bewusstes Speichern und optionaler Schnellmodus; eigener Kalender mit Monats-/Jahresauswahl, mittige Desktop-Dialoge, mobile Ziehgeste, kein horizontaler Überlauf bei 390 px, private Titelfreigabe und Hell-/Dunkel-Darstellung bei 1440 px. Screenshots wurden erzeugt und visuell kontrolliert; der Theme-Start läuft ohne Browser-JavaScript-Fehler.

Die Zugriffstests verwenden zwei echte OIDC-Testkonten und einen anonymen Besucher. Sie prüfen getrennte Bereichsfreigaben, Freunde-Profilhülle, fehlenden Zugriff für bloße Follower und offene Anfragen, Annahme nur durch den Empfänger, öffentliche/Freunde/private Titel, verborgene Notizen, Listen-Cover und -Zähler, redigierte Tracking-Felder, Feed, Statistik, Entzug durch Blockieren und das Entfernen privater Titel ohne spätere Veröffentlichung auf eigenen Listen. Neue Profile sind öffentlich; bestehende private Profile werden durch Migration `202611080007_privacy_friends` nicht freigegeben.

Migration und Datenbank-Integration bestanden auf dem bestehenden Stack. Alle sieben Migrationen wurden zusätzlich auf einer isolierten leeren PostgreSQL-Instanz ohne veröffentlichte Ports angewendet; ausschließlich diese temporäre Instanz und ihr Testnetz wurden danach entfernt. Im bestehenden Stack wurden nur API und Web aktualisiert.

## Ursprünglicher Nachweis

Die Abnahme bezieht sich auf den lokalen Docker-Stack unter http://localhost:4180.

| Prüfung                                               | Ergebnis                                                                                                                                                             |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Produktionsbuild aller acht baubaren Workspaces       | Erfolgreich                                                                                                                                                          |
| Strikte Typprüfung aller Workspaces einschließlich UI | Erfolgreich                                                                                                                                                          |
| ESLint                                                | Erfolgreich                                                                                                                                                          |
| Prettier                                              | Erfolgreich                                                                                                                                                          |
| Unit-Tests                                            | 37 bestanden                                                                                                                                                         |
| Chromium-End-to-End                                   | 3 vollständige Abläufe bestanden                                                                                                                                     |
| PostgreSQL-Integration                                | Private Defaults, Eindeutigkeit, Bewertungsgrenzen, Metadatenreferenzen, gültige/ungültige Staffeln, Episoden-Sichtungen, Kaskaden und eingeschränkte Rollen geprüft |
| Frische Datenbank                                     | Initialisierung und Migration auf isoliertem leerem PostgreSQL-Volume bestanden; Testressourcen anschließend entfernt                                                |
| Wiederholbare Migration                               | Bestehender Stack migriert und erneut gesund gestartet                                                                                                               |
| Dependency-Audit                                      | pnpm audit --prod --audit-level low: keine bekannten Schwachstellen im abgefragten npm-Audit                                                                         |
| Docker-Readiness                                      | Gateway, Web, API, Worker, Redis, App-DB, Identity-DB und Keycloak gesund                                                                                            |
| Produktions-Compose                                   | TLS-/SMTP-Overlay strukturell mit config --quiet geprüft                                                                                                             |

Die Browser-Abnahme umfasst anonyme Zugriffssperren, ungültige OIDC-Callbacks, Desktop/Mobil, Suche-Dialog und Navigation; echten OIDC/PKCE-Login, private Provisionierung, HttpOnly-Sitzung, CSRF-/Origin-Sperren, Rollenprüfung, Profiländerung, JSON-Export und Logout; sowie Registrierung, eine tatsächlich von Keycloak an Mailpit gesendete Verifikationsmail, Bestätigungslink, anschließendes Setzen des Passworts und Provisionierung. Ein zentraler Keycloak-Sitzungswiderruf entfernt über Backchannel-Logout auch die App-Sitzung.

Desktop-, Mobil- und Login-Screenshots wurden aus den echten Browsertests erzeugt und visuell geprüft. Testkonten im IdP und die exakt zugeordneten App-Testprofile wurden anschließend bereinigt.

Nach der Anpassung der Registrierungsfelder wurden der aktuelle Produktionsbuild, ESLint für die geänderten Dateien, Prettier und alle 28 Unit-Tests erfolgreich ausgeführt. Die gezielten Chromium-Prüfungen decken Registrierung mit und ohne optionalen Vornamen, Bestätigung im gleichen/neuen Tab und separaten Browser, verlorenes Transaktionscookie, wiederholten Callback bei bestehender Sitzung, sichere Fortsetzung ohne Sitzung, Ablehnung ungebundener Codes und falschen State sowie den bestehenden OIDC-/CSRF-/Logout- und Legacy-Profil-Ablauf ab. Diese Fälle bestanden in gezielten Läufen. API und Web wurden aktualisiert; IdP, Datenbanken und bestehende Nutzerkonten wurden dabei erhalten.

## Grenzen des Nachweises

Bei der ursprünglichen Abnahme war noch kein TMDB-Token konfiguriert. Adapter und Datenbeziehungen wurden deshalb zunächst mit kontrollierten Antworten geprüft. Anschließend hat der Nutzer seinen eigenen Read Access Token lokal hinterlegt; nach gezielter Aktualisierung von API und Worker lieferte der echte Katalog-Endpunkt HTTP 200, configured=true und 20 Filme. Der Token ist nicht Bestandteil des Repositories. Der Konfigurations-/Leerzustand bleibt für neue Checkouts und CI erhalten.

Es wurde kein öffentliches Produktionssystem bereitgestellt. Echtes TLS/DNS, produktives SMTP, Restore aus einem Offsite-Backup und Container-CVE-Scans sind damit nicht nachgewiesen. Der npm-Audit ersetzt diese Prüfungen nicht. Vor öffentlicher Nutzung sind außerdem Betreiber-/Datenschutzhinweise, TMDB-Logo/Lizenzklärung, vollständige Kontolöschung und die im Ausbauplan genannten Freigabeschritte erforderlich.

Die GitHub-Actions-Pipeline ist im privaten Repository CPUCloudCode/Filmary eingerichtet und lässt sich zusätzlich manuell starten. Beim ersten Push meldete GitHub startup_failure, bevor Jobs angelegt wurden; der Dienst erlaubte für diesen Start keinen erneuten Versuch. Der veröffentlichte Workflow wurde daraufhin mit Actionlint ohne Befund geprüft, die offizielle Checkout-Revision wurde auf GitHub bestätigt. Ein erfolgreicher GitHub-Lauf ist dadurch noch nicht nachgewiesen. Die oben aufgeführten Qualitätsprüfungen wurden lokal über die Docker-Toolchain ausgeführt.

## 0.14 · Buchquellen (23. November 2026)

Lokal gegen den Docker-Stack: `pnpm format:check` und `pnpm check` (Build, Typecheck, Lint,
44 Testdateien mit 322 Unit-Tests, darunter `tests/unit/book-sources.test.ts` für
Merge-Prioritäten, Cover-Hosts, Altvorschläge sowie DNB-, Google-, Hardcover- und NYT-Adapter)
bestanden. `scripts/test-books.mjs` bestand **45 Prüfungen** als API-Datenbankrolle (neu:
Quellen-Snapshot, Quellenvorrang vor Community-Werten, Moderations-Override mit gesperrten
Feldern, Revision 1 für frisch freigegebene Bücher). `tests/e2e/books.spec.ts` und `tests/e2e/book-sources.spec.ts` bestanden mit
`E2E_EXTERNAL_PROVIDERS=true` gegen echtes Open Library und die DNB: Entwurf → Einreichen →
korrigierte Freigabe, ISBN-Suche, Import deutscher Ausgabendaten und Quellenabgleich.
Hardcover (Suche, ISBN, Charaktere, „Gerade beliebt“, Öffnen per Klick) und die NYT-Listen
wurden live mit Schlüsseln geprüft; Google Books nur mit Adapter-Fixtures (kein Schlüssel). Ein weiterer
Browsertest deckt die Buchseite ab: Freund:innen-Leiste und -Liste unter Datenschutzregeln,
Herz ohne Editor (legt einen privaten Eintrag an), Charaktere-Tab und den Hinweis, dass
Taleshelf-Werte erst ab fünf Leser:innen erscheinen.

## 0.15 · Bücherregal, Leseziele, Hardcover (24. November 2026)

`pnpm format:check` und `pnpm check` (44 Testdateien, 327 Unit-Tests, u. a. Sterne-/Punkte-Umrechnung,
Rollen-Badge, PKCE, Ziel-/Listen-/Regal-Eingaben) bestanden; `scripts/test-books.mjs` weiterhin
45 Prüfungen. `tests/e2e/book-shelf.spec.ts` prüft den Bücher-Reiter (Statuszähler, Ziele mit
Fortschritt aus beendeten Büchern, private Liste, Rasteransicht, nichts sichtbar für Fremde) und
den OAuth-Start (Weiterleitung zu `hardcover.app/oauth2/authorize` mit PKCE S256, Redirect-URI und
Scopes; gefälschter Rücksprung wird abgewiesen). Alle Buch-E2E-Tests bestanden mit
`E2E_EXTERNAL_PROVIDERS=true`.

Live gegen das Hardcover-Konto des Betreibers, nur lesend (Modus „Nur importieren“, Server-Token
statt OAuth-Token): Profil und Rolle (`appender` → Badge „Hardcover-Bibliothekar:in“), zwei
Leseziele importiert, Bibliotheks- und Listenabfragen fehlerfrei (Konto ohne Bücher; „Owned“
übersprungen). Nicht live geprüft: die Zustimmung auf hardcover.app samt Token-Tausch (braucht
eine echte Anmeldung) und alle Schreibwege des Zwei-Wege-Syncs, um das echte Konto nicht zu
verändern.

## 0.16 · Bearbeiten-Seite, Prüfung wie ein Pull Request, Hardcover-Abzeichen (27. November 2026)

`pnpm format:check` und `pnpm check` (44 Testdateien, 331 Unit-Tests; neu: Abzeichen-Stufen
Leser:in/Supporter/Bibliothekar:in/Team, Diff und Vorschau eines Änderungssatzes mit
Quellen-Vorrang, beantragtem Vorrang und zusammengeführten Charakteren, ältere Vorschlagsarten
als Änderungssatz, Kommentarpflicht beim Prüfen) bestanden. `scripts/test-books.mjs` bestand
**64 Prüfungen** als API-Datenbankrolle im API-Container (neu: privater Entwurf ändert den Katalog
nicht, ein Änderungssatz je Buch und Person, Entwürfe für die Moderation unsichtbar, keine
Prüfung eigener Vorschläge, „Änderungen anfragen“ samt Benachrichtigung, Überarbeitung entwertet
alte Stimmen, eine Moderationsstimme reicht nicht, zwei veröffentlichen, Benachrichtigung
„veröffentlicht“, Statistik der vorschlagenden Person). Dabei fiel auf, dass `CHANGES_REQUESTED`
nicht in die Statusspalte passte; Migration `202611270002_book_contribution_status_width`
verbreitert sie auf 20 Zeichen.

Browser (`tests/e2e/book-sources.spec.ts`, `book-shelf.spec.ts`, `books.spec.ts`, alle 7 bestanden,
die drei mit echten Quellen mit `E2E_EXTERNAL_PROVIDERS=true`): neues Buch per Entwurf → Einreichen
→ zwei Moderator:innen stimmen zu → Veröffentlichen → Benachrichtigung; Bearbeiten-Seite mit
Entwurf (offizielle Daten unverändert), „Meine Änderungen“, Vorschau, Neuladen, Einreichen,
„Änderungen anfragen“ mit Kommentar auf der Bearbeiten-Seite, erneutes Einreichen, Verlauf mit
älterer Fassung, Admin-Zustimmung und Veröffentlichen. Die Einstellungen → Verbindungen wurden
hell und dunkel per Screenshot geprüft (nicht verbunden sowie mit einer lokalen
Platzhalter-Verbindung ohne Abgleich), ebenso das Profil-Abzeichen „Hardcover-Leser:in“.

Korrektur zu 0.15: Die dortige Live-Prüfung wertete die Standardrolle `appender` als
Bibliothekar:in. Laut Hardcover-API hat jedes Konto diese Rolle; sie ergibt jetzt
„Hardcover-Leser:in“. Supporter werden über `me { pro }` erkannt.

## 0.17 · Übersetzungen, Listenfelder, Charaktere, eigene Cover (27. November 2026)

`pnpm format:check` und `pnpm check` (44 Testdateien, 334 Unit-Tests; neu: Cover-Pfade und
Upload-IDs im Vorschlag, alte Übersetzungen mit Standardwerten, `localizeBook`) bestanden.
`scripts/test-books.mjs` bestand **69 Prüfungen** (neu: fremdes unveröffentlichtes Cover wird
abgelehnt, eigenes wird beim Veröffentlichen öffentlich und steht am Werk, englische Übersetzung
mit Untertitel und Themen). Dabei fiel auf, dass die Prüfregeln von `BookWork`/`BookEdition` nur
`https://`-Cover zuließen; Migration `202611270004_book_cover_upload_urls` erlaubt zusätzlich
`/api/books/covers/<uuid>`.

Alle 7 Buch-E2E-Tests bestanden (`E2E_EXTERNAL_PROVIDERS=true`); neu im Bearbeiten-Test:
Auszeichnungen und Inhaltshinweise (Vorschlag „Krieg“) über den Listendialog, Cover-Upload mit
Zuschnitt (anonym 404, für Autor:in und Moderation 200, nach dem Veröffentlichen öffentlich),
Charakter mit Inline-Spoiler im Dialog, englische Übersetzung mit Untertitel und Charaktername,
nach dem Veröffentlichen unscharfer Spoiler auf der Buchseite, der sich per Klick öffnet. Der
„Buch vorschlagen“-Dialog nutzt dieselben Bausteine. Screenshots (Listendialog, Details,
Charakterkarten, Übersetzungen, Buchseite) wurden geprüft; eine Überbreite durch das versteckte
Datei-Feld und zu weit gefasste „Geändert“-Rahmen im Übersetzungs-Tab wurden dabei behoben.

## 0.18 · Autorenseiten, Verlauf, Wiederherstellen, Charakterbilder (28. November 2026)

`pnpm format:check` und `pnpm check` (44 Testdateien, 337 Unit-Tests; neu: Namensnormalisierung,
Autor-Vorschläge und Wiederherstellung im Vertrag, Charakterbilder nur von erlaubten Hosts,
Begründungspflicht bei jeder Prüfung und beim Veröffentlichen, DNB-Nichtsortierzeichen)
bestanden. `scripts/test-books.mjs` bestand **86 Prüfungen** (neu: Verlauf mit
Veröffentlichungs-Begründung und Prüfungen, nur die letzte Änderung wiederherstellbar,
Wiederherstellung nur durch Moderation, nie selbst geprüft, Admin-Freigabe stellt Auszeichnung,
Originaltitel und Übersetzung zurück und markiert die Änderung als zurückgenommen,
Werk-Autor-Verknüpfung, Autor-Vorschlag mit Biografie und Geburtsjahr, Autorenverlauf). Der
Lauf fand zwei Fehler, die behoben sind: ein zirkulärer Import (API startete nicht) und dass
eine Wiederherstellung sich beim Veröffentlichen selbst als spätere Änderung zählte.

Alle 7 Buch-E2E-Tests bestanden (`E2E_EXTERNAL_PROVIDERS=true`), angepasst an Begründungen beim
Zustimmen/Veröffentlichen und öffentliche Standard-Einträge; neu: Verlauf-Reiter mit
Veröffentlichungs-Begründung und Sprung über den Autorennamen zur Autorenseite mit dem Werk.
Per Screenshot geprüft: Autorenseite mit echten Hardcover-Daten (Patrick Rothfuss, nur lesend),
Quellen-Suche nach weiteren Werken, Autor-Bearbeiten-Dialog, Verlauf, Ausgabenliste mit
„Du liest diese Ausgabe“, Charakter-Dialog mit Bildfeld.

Nachtrag 0.18 (Autor-Favoriten, Charakterrollen): 340 Unit-Tests bestanden (neu: Sortierung nach
Rolle, Community-Rolle beim Zusammenführen, Autor-IDs in der Favoriten-Reihenfolge); alle 7
Buch-E2E-Tests bestanden (neu: Rolle im Charakter-Dialog, Rolle auf der Buchseite, Autor:in als
Favorit und Abschnitt „Lieblingsautor:innen“). Gefunden und behoben: Eine ältere Prüfregel auf
`FavoriteEntity` ließ nur numerische IDs zu (Migration `202611280003_favorite_author_ids`). Die
Hardcover-Abfrage für Charaktere (`only_mentioned`, Biografie, Reihenfolge) wurde live geprüft.

## 0.19 · Buchreihen, ähnliche Bücher, Hardcover zuerst, DMCA-Seite (29. November 2026)

`pnpm format:check` und `pnpm check` bestanden (386 Unit-Tests; neu: Hardcover-Reihe behält je
Position das meistgelesene Buch, Buch verlinkt Reihe und ähnliche Bücher, alte Snapshots ohne
`related`). `scripts/test-books.mjs` bestand **86 Prüfungen**. Alle 7 Buch-E2E-Tests bestanden
(`E2E_EXTERNAL_PROVIDERS=true`; der ISBN-Test prüft jetzt die Quellenmarke `.source-mark` statt
des entfernten Zweibuchstaben-Badges). Per Screenshot mit echten Hardcover-Daten geprüft (nur
lesend): Buchseite „Bodyguard – die Geisel“ mit „Band 1 von 7 · Bodyguard“, Reihenleiste und
ähnlichen Büchern, Reihenseite mit 7 Hauptbänden und einblendbaren Zusatzbänden, Autorenseite
Chris Bradford mit Hardcover-Werken und Reihen, `/copyright` samt Footer-Link (ohne
`LEGAL_*` mit offenem Hinweis auf den fehlenden Kontakt).

„Statistics precomputation failed“ nach Kontolöschungen: Ursache war das Redis-Aufräumen der
Kontolöschung (`SCAN *<userId>*`), das auch den Datensatz des wartenden BullMQ-Jobs
`stats-<userId>` löschte; der Job lief danach ohne Daten (`findUnique` mit `id: undefined` →
`PrismaClientValidationError`). Nachgestellt mit Schreibzugriff unter `/api/me` und sofortiger
Löschung: Nach dem Fix (Queue-Schlüssel `bull:*` bleiben, Worker ignoriert Jobs ohne User-ID)
erscheint keine Warnung mehr. E2E-Fixture-Bücher wurden anschließend entfernt.

Nachtrag 0.19 (Hardcover-Fokus in der Suche): 390 Unit-Tests bestanden (neu: Hardcover-Reihung
nach Relevanzstufe und Leserzahl, ISBN der deutschen Ausgabe, Filter für ergänzende DNB-/Open-
Library-Treffer). Alle 7 Buch-E2E-Tests bestanden (einmal wiederholt: Keycloak-Admin-Token der
Fixture direkt nach dem Neubau nicht verfügbar). Live geprüft: „Bodyguard Hostage“ zeigt zuerst
„Hostage“ (mit deutscher Oberfläche als „Bodyguard - die Geisel“ samt DNB), englische Suchen
fragen die DNB nicht; „Harry Potter“ zeigt keine Malsets, Puzzles oder Ankündigungen mehr.
Hardcover liefert die deutsche Ausgabe per Alias in derselben Abfrage (Hostage → 9783641150877).
Per Screenshot: Suchseite ohne Google Books und ohne Konfigurationshinweise, DNB mit Logo.
Hinweis: DNB-Texte kommen zerlegt (u + U+0308) und werden jetzt als NFC gespeichert; bestehende
Daten enthielten keine zerlegten Titel.

Nachtrag 0.19 (Ausgaben, Vorschläge im Support, Charakter-Sprachen): `scripts/test-books.mjs`
bestand **93 Prüfungen** (neu: Ticket je eingereichtem Vorschlag mit Status „wartend“ nach
angeforderten Änderungen und „erledigt“ nach der Veröffentlichung, Verlaufseinträge, eigene
Wiederherstellung als Admin freigegeben, als Moderator:in weiterhin nicht). Alle 7 Buch-E2E-Tests
bestanden. Live geprüft: „Ransom“ ergänzte seine Ausgaben im Hintergrund von 2 auf 4 (Englisch,
Deutsch, Niederländisch, Französisch); der offene Vorschlag erschien per Migration als Ticket
REL-223. Per Screenshot: Staff-Ticket mit Begründung, beiden Charakterbildern und „Vorschlag
prüfen“, Prüfansicht mit Bildvorschau, Charakter-Dialog mit Sprachreitern, Leiste „Ähnliche
Bücher“ mit Pfeilen. Gefunden und behoben: Der Cover-Endpunkt sendete
`Cross-Origin-Resource-Policy: same-origin`, wodurch das Staff-Panel (andere Origin, gleiche Site)
Bilder nicht laden konnte – jetzt `same-site`. Betrieb: Der parallele Neubau von drei Next.js-Apps
ließ die Docker-Engine hängen; nach dem Neustart von Docker Desktop hielt Keycloak tote
Datenbankverbindungen (Admin-Token 500) und brauchte einen eigenen Neustart.
