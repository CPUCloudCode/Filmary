# Support und Staff

Support und Staff laufen als eigenständige Anwendungen auf einem eigenen Origin: lokal `http://localhost:4185`, später beispielsweise `https://support.filmary.net`. Die Hauptapp bleibt unter `http://localhost:4180` bzw. ihrem eigenen öffentlichen Host.

| Bereich                 | Eigener Prozess/Container                      | Einstieg auf dem Support-Host                                                                                               |
| ----------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Öffentlicher Support    | `apps/support` / `support:3002`                | `/`, `/tickets`, `/tickets/new`, `/ideas`, `/ideas/new`, `/report`, `/roadmap`, `/changelog`                                |
| Staff-Panel             | `apps/staff` / `staff:3001`                    | `/staff`, `/staff/tickets`, `/staff/reports`, `/staff/ideas`, `/staff/roadmap`, `/staff/faq`, `/staff/team`, `/staff/audit` |
| Support-API/BFF         | `support-api:4001`, Einstieg `support-main.ts` | `/api`                                                                                                                      |
| Lokaler Support-Ingress | `support-gateway`                              | Port 4185                                                                                                                   |

Der Support-BFF startet nur Authentifizierung und Supportmodule. Er bietet keine Bibliotheks-/Katalogverwaltung an. Die Haupt-API bietet keine Staff- oder Ticketverwaltung mehr; eine kleine Lesebrücke liefert dort weiterhin öffentliche Roadmap/FAQ und datenschutzgeprüfte Profilabzeichen. Community- und Review-Meldungen sind über die bestehenden Datenbanktrigger mit Supporttickets verbunden.

`packages/portal` enthält die gemeinsam verwendeten Komponenten.

## Oberfläche

Support und Staff teilen Design-Tokens, Schrift, Logo und Akzentfarben mit der Hauptapp. Der öffentliche Support hat eine feste Navigationsleiste (Hilfe, Meine Anfragen, Ideen, Roadmap, Neuigkeiten), ein Menü für kleine Bildschirme und einen Footer mit Versionshinweis. Das Staff-Panel nutzt eine Seitenleiste mit Bereichen je Berechtigung und Zählern für offene Tickets, Meldungen und Ideen in Prüfung; auf schmalen Bildschirmen wird sie als Schublade geöffnet. Jeder Bereich hat eine eigene URL; frühere Links mit `?area=`, `?ticket=` oder `?idea=` werden weitergeleitet.

Das Nutzermenü zeigt Profil, Teamrollen, eigene Anfragen und Ideen, Links in die Hauptapp, die Darstellung (Hell, Dunkel, wie System) und die aktuelle Version. Die Darstellung wird vor dem ersten Rendern aus dem lokalen Speicher gesetzt; die Akzentfarbe folgt dem Filmary-Profil. Avatare werden von der Hauptapp geladen, die Content-Security-Policy erlaubt dafür deren Origin.

Links innerhalb derselben Anwendung navigieren clientseitig, Links in die jeweils andere Anwendung oder die Hauptapp werden absolut aufgelöst (`/support/...`, `/staff/...`, sonst Hauptapp). Die Support- und Staff-Apps importieren keinen Quellcode aus `apps/web`. Getrennte Docker-Build-Ziele bauen nur die jeweils benötigten Apps und Pakete. Support und Staff besitzen weder direkten Datenbankzugang noch IdP-Admin-Zugang im Browser.

PostgreSQL, Redis, Keycloak und die versionierte Datenbankstruktur bleiben gemeinsame Infrastruktur. Änderungen am Datenmodell werden daher weiterhin abgestimmt migriert. Diese Trennung erlaubt unabhängige Builds, Neustarts und Wartung der Anwendungen, ohne Konten oder Tickets zu duplizieren. Sie entspricht dem eigenständigen Support-Frontend der lesend geprüften Involink-Referenz und ergänzt hier einen separaten Support-BFF.

## Identität und Berechtigungen

Beide BFFs verwenden denselben Keycloak-Realm mit Authorization Code, PKCE, HttpOnly-Sitzungen, Origin- und CSRF-Prüfung. Der Support nutzt den eigenen vertraulichen Client `filmary-support`, genaue Callback-/Logout-Adressen und eigene Sitzungsgeheimnisse. Sein Cookie heißt lokal `filmary_support_session`, unter HTTPS `__Host-filmary_support`; die Hauptapp behält ihre bisherigen Cookies. Die Sitzungen sind an ihren OIDC-Client gebunden, eine kopierte Filmary-Sitzung wird im Support abgewiesen. Bestehende Filmary-Sitzungen bleiben gültig. Keycloak SSO ermöglicht den Wechsel ohne erneute Passworteingabe; Konten werden anhand von Issuer und Subject wiedererkannt.

Der Einstieg ist `http://localhost:4185/staff`. Alte Filmary-Links unter `/support/...` und `/staff` leiten zum konfigurierten Support-Origin weiter. Links aus dem Portal zu Profilen, Beiträgen und Rezensionen führen zur Hauptapp.

Der Betreiber ordnet den Owner einmalig anhand des verifizierten Issuers und der unveränderlichen Keycloak-ID zu. Der Singleton-Datensatz bindet die Berechtigung an die interne Benutzer-ID und schützt sie bei Namensänderungen. Die App kann die Zuordnung lesen. Änderungen erfordern den Datenbank-Administrationszugang. [Staff-Owner einrichten](OPERATIONS.md#staff-owner-einrichten)

| Rolle            | Befugnisse                                              |
| ---------------- | ------------------------------------------------------- |
| Owner / Admin    | Alle Staff-Bereiche, Teamrollen, Audit                  |
| Developer        | Supporttickets, Ideen, Roadmap                          |
| Support          | Supporttickets, Ideen                                   |
| Moderator        | Alle Inhalts- und Profilmeldungen, Community-Moderation |
| Community Expert | Globale Community-Moderation und Community-Meldungen    |
| Redaktion        | FAQ, Ideen, Roadmap                                     |

Rollen lassen sich kombinieren. Admins weisen Fachrollen zu, der Owner verwaltet zusätzlich Filmary-Admins. Nach der Suche per Handle wird das gefundene Konto bestätigt und die Zuweisung an dessen interne ID gebunden. Die App-Berechtigungen werden pro Anfrage ermittelt. Staff-Rechte setzen eine erfolgreiche Keycloak-Prüfung innerhalb der letzten zehn Minuten voraus. Für Rollenänderungen, Sperren, deren Aufhebung und Profil-Resets fordert der produktive Support eine frische OTP-Bestätigung an. Die Teamliste zeigt vorhandene Keycloak-Rollen `admin` und `moderator` mit eigener Kennzeichnung nach der zuletzt erfolgreichen Anmeldung oder Sitzungsprüfung.

## Tickets und Meldungen

Tickets haben eine fortlaufende `REL-`-Nummer, Kategorie, Priorität, Status, einen Bearbeiter, beliebig viele Beobachter, Antworten und interne Notizen. Zuständige Staff-Mitglieder sehen die Änderungshistorie. Nutzer sehen ausschließlich ihre eigenen Vorgänge und öffentliche Antworten; interne Notizen, Historie und Beobachter werden serverseitig ausgefiltert. Eine Antwort des Anfragenden öffnet ein wartendes oder gelöstes Ticket wieder. Geschlossene Tickets nehmen keine neuen Antworten an.

Zuweisen und Beobachten erteilen keine Zugriffsrechte. Optimistische Revisionen verhindern versehentliches Überschreiben gleichzeitiger Ticket- und Ideenänderungen. Rollenänderungen und redaktionelle/moderative Aktionen schreiben ein separates Audit-Protokoll. Die App-Datenbankrolle kann Audit- und Ticketereignisse nicht ändern oder löschen.

Community- und Review-Meldungen werden durch Datenbanktrigger aus den etablierten Meldeendpunkten übernommen. Entscheidungen in den bisherigen Warteschlangen aktualisieren die Staff-Tickets. Entscheidungen im Staff-Panel schließen die zugehörigen bestehenden Meldungen und blenden bei Bedarf den Inhalt aus. Community Experts erhalten keinen Zugriff auf private Supporttickets, Profilmeldungen oder Review-Meldungen. Profilmeldungen und Meldungen zu Ideenkommentaren ergänzen dieselbe Queue. Eine Kontomeldung löscht kein Konto; die Entscheidung wird dokumentiert. Ein privater Direktnachrichtenbereich existiert bisher nicht; entsprechend gibt es keine erfundenen DM-Meldeziele.

Die Warteschlangen sind paginiert und lassen sich nach Status (Standard: aktiv), Priorität, Titel/Nummer, Zuständigkeit und Beobachtung filtern. Das Panel aktualisiert offene Ticketansichten regelmäßig. Die Ticketansicht zeigt Status, Priorität, Bearbeiter und Beobachter in einer Seitenleiste; Nachrichten und Änderungen erscheinen in einem gemeinsamen Verlauf. Antworten können das Ticket direkt auf „Wartet auf Antwort“ setzen.

Beobachter lassen sich für sich selbst und für andere Teammitglieder mit Ticketzugriff festlegen. Jede Änderung erscheint im Verlauf. Wer zugewiesen wird, beobachtet das Ticket automatisch. Anfragende können pro Ticket eine E-Mail bei öffentlichen Antworten einschalten. Die Nachricht enthält einen allgemeinen Hinweis und den Link zu den eigenen Anfragen. Der Versand prüft die bestätigte Adresse und die Einstellung erneut. Anhänge sind geplant.

### Melden

Gemeldet werden können Profile, Community-Beiträge und -Kommentare, Rezensionen und Rezensionskommentare (in der Hauptapp) sowie Ideen und Ideenkommentare (im Support). Private Direktnachrichten gibt es nicht. Alle Stellen nutzen dieselben Gründe zum Antippen (`reportReasons` in `packages/contracts/src/support.ts`): Spam, Belästigung, Hass, unmarkierter Spoiler, unangemessene Inhalte, Fake-Profil (nur Profile) und „Etwas anderes“ (dann mit Pflichtbeschreibung). Gespeichert wird der deutsche Grund plus optionale Details, damit die Moderation unabhängig von der Oberflächensprache dieselbe Angabe liest. Profile werden direkt im Profilmenü der Hauptapp gemeldet; dafür bietet die Haupt-API `POST /api/support/reports/users/:username` an. Eine erneute Profilmeldung derselben Person öffnet die bestehende Meldung mit dem neuen Grund wieder.

Meldungen aus Community und Rezensionen erhalten lesbare Titel („Meldung: Community-Beitrag“). Die Moderation sieht weitere Meldungen zum selben Inhalt. Die Hauptapp und das Staff-Panel schreiben beim Abschluss dieselbe öffentliche Rückmeldung an die meldenden Personen. Interne Begründungen bleiben im Audit und im Ticketverlauf. Community Experts können Timeouts aus Community-Meldungen verhängen und eigene Community-Timeouts aufheben. Die globale Sanktionshistorie ist Moderation und Admins vorbehalten.

### Anwesenheit im Staff-Panel

Ein geöffnetes Staff-Panel sendet alle 15 Sekunden sowie bei Navigation, Tab-Wechsel und Tippen einen Heartbeat (`PUT /api/staff/presence`) mit Bereich, geöffnetem Ticket/Idee, Tipp- und Abwesenheitsstatus. Die Einträge liegen in Redis und verfallen 45 Sekunden nach dem letzten Heartbeat; beim Schließen des Tabs wird der Eintrag sofort entfernt. Das Panel zeigt in der Kopfzeile, auf der Übersicht, in der Ticketliste und im Ticket, wer gerade da ist und wer eine Antwort schreibt. Arbeiten mehrere Personen am selben Ticket, aktualisiert es sich alle 5 Sekunden. Ticket-Positionen sieht nur, wer das Ticket selbst öffnen darf; Personen ohne Staff-Rolle erhalten keinen Zugriff.

## Öffentliche Ideen und Anerkennung

Vorschläge werden sofort öffentlich. Angemeldete Nutzer können einmal pro Idee abstimmen und ihre Stimme ändern/zurücknehmen; eigene Ideen sind ausgeschlossen. Kommentare sind öffentlich und können gelöscht oder gemeldet werden. Zuständiges Staff setzt den Stand „Wird geprüft“, „Wird übernommen“, „In Entwicklung“, „Veröffentlicht“ oder „Nicht geplant“ und kann eine öffentliche Antwort hinterlegen. Die Ideenseite zeigt diesen Weg als Fortschritt und listet veröffentlichte Roadmap-Einträge, die mit der Idee verbunden sind.

Die Ideenliste (`GET /api/support/ideas`) sortiert nach Punktestand, Neuheit oder Anzahl der Kommentare, filtert nach Stand, Suchbegriff und eigenen Ideen (`mine=1`, nur angemeldet) und liefert die Anzahl je Stand. Beim Einreichen werden ähnliche Ideen gezeigt. Im Staff-Panel kann eine Idee per Klick als unveröffentlichter Roadmap-Entwurf übernommen werden.

„Ohne meinen Namen“ verbirgt Autorprofil und Konto-ID in allen öffentlichen Ideenantworten. Die Konto-Zuordnung bleibt intern zur Missbrauchsprävention gespeichert. Die Wahl ist nach Veröffentlichung unveränderlich. Kommentare zeigen stets ihren Autor; die Oberfläche weist vor dem Absenden darauf hin.

Die erste Annahme setzt einmalig `acceptedAt`. Angenommene öffentliche Ideen zählen zum Profilstatus **Mitgestalter**. Ein ausklappbarer Zähler verlinkt die Beiträge und ihre aktuellen Status. Späteres Verschieben entzieht diese Anerkennung nicht. Anonyme Ideen werden weder gezählt noch im Profil verlinkt, damit die Anonymität erhalten bleibt. Profile und Anerkennung beachten die bestehenden Profilfreigaben.

## FAQ, Roadmap und Versionen

Redaktion und Admin verwalten FAQ mit Markdown, Kategorie, Reihenfolge und Veröffentlichungsstatus. Redaktion, Developer und Admin verwalten Roadmap-Einträge mit Status, Reihenfolge, Veröffentlichung und optionalem Ideenlink in einem Board je Stand; die verbundene Idee wird per Suche ausgewählt. FAQ-Antworten haben eine Markdown-Vorschau. Die bisherigen Zukunftspläne sind als bearbeitbare Datensätze übernommen. Bereits ausgelieferte Produktbereiche bleiben als redaktionelle Funktionsübersicht im Code.

Die Versionsanzeige verwendet `APP_VERSION` in `packages/contracts/src/support.ts`. Versionshinweise liegen als versionierte Markdown-Dateien unter `docs/releases/<SemVer>.md`, werden beim API-Build mitgeliefert und über `GET /api/releases` geladen. Die UI rendert Markdown als sichere React-Elemente. Die Version erscheint im Footer, im Nutzermenü, in der Staff-Seitenleiste und unter `/changelog` mit Navigation nach Version.

Für einen Release: tatsächlichen Funktionsumfang prüfen, neue Markdown-Datei mit Datum sowie neuen/geänderten/behobenen Funktionen schreiben, `APP_VERSION` erhöhen und die betroffenen Apps bauen. Release Notes und Git-Änderungen gemeinsam versionieren. Datenbankinhalte wie FAQ und Roadmap sind unabhängig vom App-Release pflegbar.

## Betrieb und Prüfung

```powershell
pnpm install --frozen-lockfile
pnpm env:init
node --env-file=.env scripts/configure-support-identity.mjs
pnpm format:check
pnpm check
docker compose build api web support-api support staff
docker compose up -d --no-deps --wait api web support-api support staff support-gateway
docker compose restart gateway
pnpm exec playwright test tests/e2e/support.spec.ts
```

Beim ersten Hinzufügen des Dienstes muss Caddy seine neue Route laden (`docker compose restart gateway`); ein Neuaufbau ist für den gemounteten Caddyfile nicht nötig. Keycloak, Redis, Datenbanken und Volumes werden dabei nicht zurückgesetzt. Die Staff-Oberfläche und die neuen Supporttexte sind zunächst deutsch; die bestehenden fünf Oberflächensprachen der Hauptapp bleiben erhalten.

Für reine Support-Wartung reichen `docker compose build support-api support staff` und anschließend `docker compose up -d --no-deps --wait support-api support staff`. Die Hauptapp und ihre API werden dabei nicht gebaut oder neu gestartet. Für die öffentliche Domain `SUPPORT_HOST=support.filmary.net` und `SUPPORT_ORIGIN=https://support.filmary.net` setzen, DNS zum Gateway einrichten und den Support-Client mit diesen exakten URLs konfigurieren. Das Produktions-Caddyfile besitzt dafür einen eigenen TLS-VHost. Der lokale Port 4185 vermeidet die für Host-Entwicklung reservierten PostgreSQL-/Redis-Ports 4183/4184.

`pnpm env:init` ergänzt bei bestehenden Umgebungen ausschließlich fehlende Support-Einstellungen und unabhängige Zufallsgeheimnisse. Die bisherigen Geheimnisse bleiben unverändert. Testidentitäten werden zusätzlich unter `.local/support-e2e-subjects.json` protokolliert, damit gezielte Bereinigung auch nach einem abgebrochenen Testlauf möglich bleibt.

Der private Kontoexport enthält eigene Tickets, öffentliche Antworten, eigene Ideen, Stimmen und Kommentare. Interne Notizen und interne Quellschlüssel sind ausgeschlossen. `tests/database/support.sql` prüft diese Grenzen und die eingeschränkten Tabellenrechte mit anschließendem Rollback.

Sperrgründe werden nach der Anmeldung über eine kurzlebige HttpOnly-Berechtigung angezeigt. Bei konfigurierter Kontaktadresse gibt es einen direkten Link für den Einspruch per E-Mail. Externe Bilder in Buchvorschlägen lädt das Panel erst nach Freigabe durch die prüfende Person.

Für den Betrieb vor dem öffentlichen Start Aufbewahrungsfristen für geschlossene Vorgänge, interne Notizen und Audit festlegen und das Löschverfahren mit einem Restore prüfen. Tickettexte können auch nach dem Entfernen der Kontozuordnung personenbezogene Angaben enthalten.
