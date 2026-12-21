# Support und Staff

Support und Staff laufen als eigenständige Anwendungen auf einem eigenen Origin: lokal `http://localhost:4185`, später beispielsweise `https://support.taleshelf.app`. Die Hauptapp bleibt unter `http://localhost:4180` bzw. ihrem eigenen öffentlichen Host.

| Bereich                 | Eigener Prozess/Container                      | Einstieg auf dem Support-Host                                                                                               |
| ----------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Öffentlicher Support    | `apps/support` / `support:3002`                | `/`, `/tickets`, `/tickets/new`, `/ideas`, `/ideas/new`, `/report`, `/roadmap`, `/changelog`                                |
| Staff-Panel             | `apps/staff` / `staff:3001`                    | `/staff`, `/staff/tickets`, `/staff/reports`, `/staff/ideas`, `/staff/roadmap`, `/staff/faq`, `/staff/team`, `/staff/audit` |
| Support-API/BFF         | `support-api:4001`, Einstieg `support-main.ts` | `/api`                                                                                                                      |
| Lokaler Support-Ingress | `support-gateway`                              | Port 4185                                                                                                                   |

Der Support-BFF startet nur Authentifizierung und Supportmodule. Er bietet keine Bibliotheks-/Katalogverwaltung an. Die Haupt-API bietet keine Staff- oder Ticketverwaltung mehr; eine kleine Lesebrücke liefert dort weiterhin öffentliche Roadmap/FAQ und datenschutzgeprüfte Profilabzeichen. Community- und Review-Meldungen sind über die bestehenden Datenbanktrigger mit Supporttickets verbunden.

`packages/portal` enthält die gemeinsam verwendeten Komponenten.

## Oberfläche

Support und Staff teilen Design-Tokens, Schrift, Logo und Akzentfarben mit der Hauptapp. Der öffentliche Support hat eine feste Navigationsleiste (Hilfe, Meine Anfragen, Ideen, Roadmap, Neuigkeiten), ein Menü für kleine Bildschirme und einen Footer mit Versionshinweis. Das Staff-Panel nutzt eine Seitenleiste mit Bereichen je Berechtigung und Zählern für offene Tickets, Meldungen und Ideen in Prüfung (auch bei null, dann zurückgenommen); auf schmalen Bildschirmen wird sie als Schublade geöffnet. Jeder Bereich hat eine eigene URL; frühere Links mit `?area=`, `?ticket=` oder `?idea=` werden weitergeleitet.

Das Nutzermenü zeigt Profil, Teamrollen, eigene Anfragen und Ideen, Links in die Hauptapp, die Darstellung (Hell, Dunkel, wie System) und die aktuelle Version. Die Darstellung wird vor dem ersten Rendern aus dem lokalen Speicher gesetzt; die Akzentfarbe folgt dem TaleShelf-Profil. Avatare werden von der Hauptapp geladen: Personen in Support-Antworten tragen `avatarUrl`, die Content-Security-Policy erlaubt den Origin der Hauptapp, und der Bildendpunkt `/api/users/:id/images/…` sendet `Cross-Origin-Resource-Policy: same-site`, damit der Support-Host (gleiche Site, anderer Origin) die Bilder einbinden darf.

Support und Staff sind auf Deutsch und Englisch nutzbar. Die Sprache folgt dem gemeinsamen Cookie `filmary_locale` der Hauptapp, sonst dem Browser; Französisch, Spanisch und Italienisch fallen auf Englisch zurück. Gewechselt wird im Nutzermenü, über den Sprachschalter in der Kopfzeile (Support und Staff) oder im mobilen Menü, ohne Neuladen. Die Texte stehen gettext-artig im Code: Der deutsche Text ist der Schlüssel, `packages/portal/src/i18n-en.ts` enthält die englischen Texte, `tests/unit/portal-i18n.test.ts` meldet fehlende Übersetzungen und Platzhalter. Fehlermeldungen der API werden übersetzt, wenn ein Eintrag existiert, sonst nach HTTP-Status allgemein formuliert. Inhalte von Nutzer:innen und Team (Tickets, Ideen, FAQ, Roadmap, Versionshinweise) bleiben in ihrer Originalsprache.

Links innerhalb derselben Anwendung navigieren clientseitig, Links in die jeweils andere Anwendung oder die Hauptapp werden absolut aufgelöst (`/support/...`, `/staff/...`, sonst Hauptapp). Die Support- und Staff-Apps importieren keinen Quellcode aus `apps/web`. Getrennte Docker-Build-Ziele bauen nur die jeweils benötigten Apps und Pakete. Support und Staff besitzen weder direkten Datenbankzugang noch IdP-Admin-Zugang im Browser.

PostgreSQL, Redis, Keycloak und die versionierte Datenbankstruktur bleiben gemeinsame Infrastruktur. Änderungen am Datenmodell werden daher weiterhin abgestimmt migriert. Diese Trennung erlaubt unabhängige Builds, Neustarts und Wartung der Anwendungen, ohne Konten oder Tickets zu duplizieren. Sie entspricht dem eigenständigen Support-Frontend der lesend geprüften Involink-Referenz und ergänzt hier einen separaten Support-BFF.

## Identität und Berechtigungen

Beide BFFs verwenden denselben Keycloak-Realm mit Authorization Code, PKCE, HttpOnly-Sitzungen, Origin- und CSRF-Prüfung. Der Support nutzt den eigenen vertraulichen Client `filmary-support`, genaue Callback-/Logout-Adressen und eigene Sitzungsgeheimnisse. Sein Cookie heißt lokal `filmary_support_session`, unter HTTPS `__Host-filmary_support`; die Hauptapp behält ihre bisherigen Cookies. Die Sitzungen sind an ihren OIDC-Client gebunden, eine kopierte TaleShelf-Sitzung wird im Support abgewiesen. Bestehende TaleShelf-Sitzungen bleiben gültig. Keycloak SSO ermöglicht den Wechsel ohne erneute Passworteingabe; Konten werden anhand von Issuer und Subject wiedererkannt.

Der Einstieg ist `http://localhost:4185/staff`. Alte TaleShelf-Links unter `/support/...` und `/staff` leiten zum konfigurierten Support-Origin weiter. Links aus dem Portal zu Profilen, Beiträgen und Rezensionen führen zur Hauptapp.

Der Betreiber ordnet den Owner einmalig anhand des verifizierten Issuers und der unveränderlichen Keycloak-ID zu. Der Singleton-Datensatz bindet die Berechtigung an die interne Benutzer-ID und schützt sie bei Namensänderungen. Die App kann die Zuordnung lesen. Änderungen erfordern den Datenbank-Administrationszugang. [Staff-Owner einrichten](OPERATIONS.md#staff-owner-einrichten)

| Rolle            | Befugnisse                                              |
| ---------------- | ------------------------------------------------------- |
| Owner / Admin    | Alle Staff-Bereiche, Teamrollen, Audit                  |
| Developer        | Supporttickets, Ideen, Roadmap                          |
| Support          | Supporttickets, Ideen                                   |
| Moderator        | Alle Inhalts- und Profilmeldungen, Community-Moderation |
| Community Expert | Globale Community-Moderation und Community-Meldungen    |
| Redaktion        | FAQ, Ideen, Roadmap                                     |

Rollen lassen sich kombinieren. Admins weisen Fachrollen zu, der Owner verwaltet zusätzlich TaleShelf-Admins. Nach der Suche per Handle wird das gefundene Konto bestätigt und die Zuweisung an dessen interne ID gebunden. Die App-Berechtigungen werden pro Anfrage ermittelt. Staff-Rechte setzen eine erfolgreiche Keycloak-Prüfung innerhalb der letzten zehn Minuten voraus. Für Rollenänderungen, Sperren, deren Aufhebung und Profil-Resets fordert der produktive Support eine frische OTP-Bestätigung an. Die Teamliste zeigt vorhandene Keycloak-Rollen `admin` und `moderator` mit eigener Kennzeichnung nach der zuletzt erfolgreichen Anmeldung oder Sitzungsprüfung.

## Tickets und Meldungen

Tickets haben eine fortlaufende `REL-`-Nummer, Kategorie, Priorität, Status, einen Bearbeiter, beliebig viele Beobachter, Antworten und interne Notizen. Zuständige Staff-Mitglieder sehen die Änderungshistorie. Nutzer sehen ausschließlich ihre eigenen Vorgänge und öffentliche Antworten; interne Notizen, Historie und Beobachter werden serverseitig ausgefiltert. Eine Antwort des Anfragenden öffnet ein wartendes oder gelöstes Ticket wieder. Geschlossene Tickets nehmen keine neuen Antworten an.

Zuweisen und Beobachten erteilen keine Zugriffsrechte. Optimistische Revisionen verhindern versehentliches Überschreiben gleichzeitiger Ticket- und Ideenänderungen. Rollenänderungen und redaktionelle/moderative Aktionen schreiben ein separates Audit-Protokoll. Die App-Datenbankrolle kann Audit- und Ticketereignisse nicht ändern oder löschen.

Community- und Review-Meldungen werden durch Datenbanktrigger aus den etablierten Meldeendpunkten übernommen. Entscheidungen in den bisherigen Warteschlangen aktualisieren die Staff-Tickets. Entscheidungen im Staff-Panel schließen die zugehörigen bestehenden Meldungen und blenden bei Bedarf den Inhalt aus. Community Experts erhalten keinen Zugriff auf private Supporttickets, Profilmeldungen oder Review-Meldungen. Profilmeldungen und Meldungen zu Ideenkommentaren ergänzen dieselbe Queue. Eine Kontomeldung löscht kein Konto; die Entscheidung wird dokumentiert. Ein privater Direktnachrichtenbereich existiert bisher nicht; entsprechend gibt es keine erfundenen DM-Meldeziele.

Die Warteschlangen sind paginiert und lassen sich nach Status (Standard: aktiv), Priorität, Titel/Nummer, Zuständigkeit und Beobachtung filtern. Das Panel aktualisiert offene Ticketansichten regelmäßig. Die Ticketansicht zeigt Status, Priorität, Bearbeiter und Beobachter in einer Seitenleiste; Nachrichten und Änderungen erscheinen in einem gemeinsamen Verlauf. Antworten können das Ticket direkt auf „Wartet auf Antwort“ setzen. Bearbeiter und Beobachter wählt man über eine durchsuchbare Personenauswahl (Name oder @Benutzername, Pfeiltasten und Enter).

Tickets und Meldungen lassen sich zusätzlich als Board ansehen (Umschalter Liste/Board, je Liste gemerkt). `GET /api/staff/board` liefert je Status eine Spalte; erledigte Spalten zeigen die letzten 14 Tage. „Alle Vorgänge“ ist eine Lesesicht über alle Tickets der eigenen Bereiche. Auf „Mein Board“ (eigene zugewiesene Tickets) verschiebt man Karten per Drag & Drop oder über „Verschieben nach …“ (Tastatur); das ändert den Status über dieselbe versionierte Ticketänderung wie in der Ticketansicht. Meldungen werden nicht per Board gelöst oder geschlossen, sondern über die dokumentierte Entscheidung; Tickets zu laufenden Buchvorschlägen sind gesperrt (`locked`).

Tickets zu Buchvorschlägen spiegeln den Stand der Prüfung in TaleShelf, ihr Status ist im Panel nicht änderbar; „Übernehmen“ setzt dort nur den Bearbeiter. Wird der Vorschlag gelöscht (zurückgezogen oder mit dem Konto entfernt), schließt ein Datenbanktrigger das Ticket mit Verlaufseintrag (Migration `202612170002_support_orphan_proposals`, bestehende Fälle werden nachgezogen); danach ist der Status wieder frei. Hat die anfragende Person ihr Konto gelöscht, zeigt das Ticket „Gelöschtes Konto“, Antworten sind deaktiviert und interne Notizen bleiben möglich.

Beobachter lassen sich für sich selbst und für andere Teammitglieder mit Ticketzugriff festlegen. Jede Änderung erscheint im Verlauf. Wer zugewiesen wird, beobachtet das Ticket automatisch. Anfragende können pro Ticket eine E-Mail bei öffentlichen Antworten einschalten. Die Nachricht enthält einen allgemeinen Hinweis und den Link zu den eigenen Anfragen. Der Versand prüft die bestätigte Adresse und die Einstellung erneut.

**Anhänge** (seit 17. Dezember 2026, Migration `202612240001_support_attachments`): Neue Anfragen,
Antworten und interne Notizen nehmen bis zu fünf Dateien auf, per Auswahl, Drag & Drop oder
eingefügtem Screenshot. Erlaubt sind PNG, JPEG, WebP, PDF und reiner UTF-8-Text (etwa Logs) bis
je 5 MB, höchstens 30 je Ticket. Die API prüft den Typ am Inhalt, nicht an der Endung, und
bereinigt Dateinamen; die Endung folgt immer dem erkannten Typ (CSV wird `.txt`, damit
Tabellenprogramme keine Formeln ausführen). SVG, HTML und andere aktive Formate sind nicht
erlaubt. PDFs mit aktiven Inhalten werden abgelehnt: Die API durchsucht Objektstruktur und alle
Flate-komprimierten Streams (auch Objekt-Streams, mit aufgelösten `#xx`-Escapes) nach
JavaScript, Launch-Aktionen, eingebetteten Dateien, XFA-/Absende-Formularen und
Fremddokument-Sprüngen; verschlüsselte PDFs und Streams mit anderen Filtern gelten als nicht
prüfbar. Das ist eine Strukturprüfung wie `pdfid`, kein Virenscanner. Dateien liegen in der Support-Datenbank (`SupportAttachment`, nur für die
Rolle `filmary_support`) und werden sofort beim Auswählen hochgeladen; nicht abgeschickte
Uploads verschwinden nach 24 Stunden. Abrufen dürfen nur Personen mit Zugriff auf das Ticket,
Dateien interner Notizen nur das Team. Die Auslieferung erfolgt mit `nosniff`, Sandbox-CSP und
ohne Cache; Bilder erscheinen als Vorschau, andere Dateien als Download. Anhänge folgen der
Aufbewahrungsfrist ihres Tickets, der Datenexport nennt die eigenen Anhänge ohne Inhalt.

### Melden

Gemeldet werden können Profile, Community-Beiträge und -Kommentare, Rezensionen und Rezensionskommentare (in der Hauptapp) sowie Ideen und Ideenkommentare (im Support). Private Direktnachrichten gibt es nicht. Alle Stellen nutzen dieselben Gründe zum Antippen (`reportReasons` in `packages/contracts/src/support.ts`): Spam, Belästigung, Hass, unmarkierter Spoiler, unangemessene Inhalte, Fake-Profil (nur Profile) und „Etwas anderes“ (dann mit Pflichtbeschreibung). Gespeichert wird der deutsche Grund plus optionale Details, damit die Moderation unabhängig von der Oberflächensprache dieselbe Angabe liest. Profile werden direkt im Profilmenü der Hauptapp gemeldet; dafür bietet die Haupt-API `POST /api/support/reports/users/:username` an. Eine erneute Profilmeldung derselben Person öffnet die bestehende Meldung mit dem neuen Grund wieder.

Meldungen aus Community und Rezensionen erhalten lesbare Titel („Meldung: Community-Beitrag“). Die Moderation sieht weitere Meldungen zum selben Inhalt. Die Hauptapp und das Staff-Panel schreiben beim Abschluss dieselbe öffentliche Rückmeldung an die meldenden Personen. Interne Begründungen bleiben im Audit und im Ticketverlauf. Community Experts können Timeouts aus Community-Meldungen verhängen und eigene Community-Timeouts aufheben. Die globale Sanktionshistorie ist Moderation und Admins vorbehalten.

### Anwesenheit im Staff-Panel

Ein geöffnetes Staff-Panel sendet alle 15 Sekunden sowie bei Navigation, Tab-Wechsel und Tippen einen Heartbeat (`PUT /api/staff/presence`) mit Bereich, geöffnetem Ticket/Idee, Tipp- und Abwesenheitsstatus. Die Einträge liegen in Redis und verfallen 45 Sekunden nach dem letzten Heartbeat; beim Schließen des Tabs wird der Eintrag sofort entfernt. Das Panel zeigt in der Kopfzeile, auf der Übersicht, in der Ticketliste und im Ticket, wer gerade da ist und wer eine Antwort schreibt. Arbeiten mehrere Personen am selben Ticket, aktualisiert es sich alle 5 Sekunden. Ticket-Positionen sieht nur, wer das Ticket selbst öffnen darf; Personen ohne Staff-Rolle erhalten keinen Zugriff.

## Öffentliche Ideen und Anerkennung

Vorschläge werden sofort öffentlich. Angemeldete Nutzer können einmal pro Idee abstimmen und ihre Stimme ändern/zurücknehmen; eigene Ideen sind ausgeschlossen. Kommentare sind öffentlich und können gelöscht oder gemeldet werden. Zuständiges Staff setzt den Stand „Wird geprüft“, „Wird übernommen“, „In Entwicklung“, „Veröffentlicht“ oder „Nicht geplant“ und kann eine öffentliche Antwort hinterlegen. Die Ideenseite zeigt diesen Weg als Fortschritt und listet veröffentlichte Roadmap-Einträge, die mit der Idee verbunden sind.

Die Ideenliste (`GET /api/support/ideas`) sortiert nach Punktestand, Neuheit oder Anzahl der Kommentare, filtert nach Stand, Suchbegriff und eigenen Ideen (`mine=1`, nur angemeldet) und liefert die Anzahl je Stand. Beim Einreichen werden ähnliche Ideen gezeigt. Im Staff-Panel kann eine Idee per Klick als unveröffentlichter Roadmap-Entwurf übernommen werden. Beim Einordnen zeigt das Panel den gespeicherten Stand („Aktuell“) neben der noch ungespeicherten Auswahl.

**Ideen und Roadmap** sind bewusst getrennt: Ideen gehören der Community, die Roadmap pflegt das Team. Ideen „In Prüfung“ mit mindestens `IDEA_CANDIDATE_SCORE` (5) Punkten gelten als **Roadmap-Kandidaten**: Das Panel zeigt sie auf der Übersicht, als Filter (`?candidates=1`) und als Kennzeichen auf der Karte. Auf die Roadmap kommt eine Idee nur durch eine bewusste Teamaktion („Als Roadmap-Entwurf anlegen“), zunächst unveröffentlicht. Eigene Vorhaben legt das Team direkt als Roadmap-Eintrag ohne Idee an. Solange ein verbundener Eintrag veröffentlicht ist, folgt der Stand der Idee dem Eintrag (Prüfung → Wird übernommen, Entwicklung → In Entwicklung, Veröffentlicht → Veröffentlicht; im Audit als Folge der Roadmap vermerkt). Die öffentliche Roadmap kennzeichnet solche Einträge mit „Aus der Community“ und dem Punktestand der Idee.

„Ohne meinen Namen“ verbirgt Autorprofil und Konto-ID in allen öffentlichen Ideenantworten. Die Konto-Zuordnung bleibt intern zur Missbrauchsprävention gespeichert. Die Wahl ist nach Veröffentlichung unveränderlich. Kommentare zeigen stets ihren Autor; die Oberfläche weist vor dem Absenden darauf hin.

Die erste Annahme setzt einmalig `acceptedAt`. Angenommene öffentliche Ideen zählen zum Profilstatus **Mitgestalter**. Ein ausklappbarer Zähler verlinkt die Beiträge und ihre aktuellen Status. Späteres Verschieben entzieht diese Anerkennung nicht. Anonyme Ideen werden weder gezählt noch im Profil verlinkt, damit die Anonymität erhalten bleibt. Profile und Anerkennung beachten die bestehenden Profilfreigaben.

## FAQ, Roadmap und Versionen

Redaktion und Admin verwalten FAQ mit Kategorie, Antwort, Übersetzungen und Veröffentlichungsstatus. Kategorien sind ein eigener Katalog (`SupportFaqCategory`, „Kategorien“ auf der FAQ-Seite): deutscher Name, optionale Namen auf Englisch, Französisch, Spanisch und Italienisch, eigene Reihenfolge. Im Editor wählt man die Kategorie aus einem Dropdown; eine Kategorie mit Fragen lässt sich nicht löschen. Die Supportseite filtert nach Kategorie. Jede Frage kann Übersetzungen in diese Sprachen haben (`SupportFaqTranslation`). Deutsch bleibt der Ausgangstext: Jede Übersetzung merkt sich einen Hash des deutschen Texts, für den sie geschrieben wurde; ändert sich der deutsche Text, gilt sie als veraltet (Kennzeichen in Liste und Editor, Filter „Übersetzung veraltet“), bis sie angepasst oder als aktuell bestätigt wird. `GET /api/support/faqs?locale=` liefert Fragen und Kategorien in der gewünschten Sprache und fällt ohne Übersetzung auf Deutsch zurück (dann mit Hinweis „Auf Deutsch“); die Supportseite nimmt dafür die TaleShelf-Sprache aus dem gemeinsamen Cookie. Die Antwort schreibt man in einem Rich-Text-Editor (fett, kursiv, Code, Zwischenüberschriften, Listen, Links); gespeichert wird weiterhin eingeschränktes Markdown, das die Supportseite sicher rendert. Die Reihenfolge stellt „Reihenfolge ändern“ ein: Fragen per Drag & Drop innerhalb ihrer Kategorie, Kategorien und Fragen alternativ mit Pfeilknöpfen; `PUT /api/staff/faqs/order` speichert alles in einem Schritt. Neue Fragen stehen am Ende ihrer Kategorie. Redaktion, Developer und Admin verwalten Roadmap-Einträge mit Status, Veröffentlichung und optionalem Ideenlink in einem Board je Stand; Karten werden zwischen und innerhalb der Spalten gezogen (`PUT /api/staff/roadmap/order`), die verbundene Idee wird per Suche ausgewählt. Beide Sortierungen erscheinen im Audit-Protokoll. Die bisherigen Zukunftspläne sind als bearbeitbare Datensätze übernommen. Bereits ausgelieferte Produktbereiche bleiben als redaktionelle Funktionsübersicht im Code.

Die Versionsanzeige verwendet `APP_VERSION` in `packages/contracts/src/support.ts`. Versionshinweise liegen als versionierte Markdown-Dateien unter `docs/releases/<SemVer>.md`, werden beim API-Build mitgeliefert und über `GET /api/releases` geladen. Die UI rendert Markdown als sichere React-Elemente. Die Version erscheint im Footer, im Nutzermenü, in der Staff-Seitenleiste und unter `/changelog` mit Navigation nach Version.

Für einen Release: tatsächlichen Funktionsumfang prüfen, neue Markdown-Datei mit Datum sowie neuen/geänderten/behobenen Funktionen schreiben, `APP_VERSION` erhöhen und die betroffenen Apps bauen. Release Notes und Git-Änderungen gemeinsam versionieren. Datenbankinhalte wie FAQ und Roadmap sind unabhängig vom App-Release pflegbar.

Die dynamische Roadmap der Hauptapp und des Supportportals kommt aus `RoadmapItem` in der jeweiligen App-Datenbank. `GET /api/support/roadmap` liefert nur veröffentlichte Einträge. Neue Datenbanken erhalten die neun ursprünglichen Einträge über `202611120003_support_staff`; `202612260003_roadmap_refresh` aktualisiert die ausgelieferten Funktionen und ergänzt offene Vorhaben (Veröffentlichung der nativen Apps, Push, Offline-Lesen und erweiterte Episodenrückblicke). Beide Migrationen laufen auch bei der Produktionsinstallation. Die Aktualisierung greift gezielt auf die ursprünglichen Redaktionstexte zu, lässt Entwürfe, abgelehnte und individuell bearbeitete Texte sowie verknüpfte Community-Ideen bestehen und legt die neuen Vorhaben nur bei fehlendem Titel an. Manuelle Änderungen und zusätzliche Karten im lokalen Staff-Panel sind ausschließlich lokale Daten. Im laufenden Produktionsbetrieb pflegt das Team seine Roadmap dort über das Staff-Panel. Allgemeine redaktionelle Startinhalte für ein künftiges Release werden bereits bei der Entwicklung durch eine neue Datenmigration versioniert. Die statische Übersicht „Verfügbar“ der Hauptapp wird unabhängig davon im Web-Code gepflegt. Sind alle dynamischen Karten zurückgezogen oder gelöscht, zeigt das Board den Hinweis „Die Roadmap wird gerade vorbereitet.“

### Löschen fremder Einträge

Eigene FAQ, Kategorien und Roadmap-Einträge löscht man direkt (nach einer Bestätigung), ebenso Admins jeden Eintrag. Wer etwas löschen will, das jemand anderes angelegt hat, stellt einen Löschantrag mit Begründung (`POST /api/staff/deletions`). Freigegeben ist er durch einen Admin, durch die Person, die den Eintrag angelegt hat, oder durch zwei andere Teammitglieder mit derselben Berechtigung; die eigene Stimme der antragstellenden Person zählt nie (`deletionOutcome` in `packages/contracts/src/support.ts`). Genauso beenden ein Admin, die Erstellerin bzw. der Ersteller oder zwei Gegenstimmen den Antrag als abgelehnt. Wer den Antrag gestellt hat, kann ihn zurückziehen. Offene Anträge erscheinen über der FAQ- bzw. Roadmap-Liste, am Eintrag als „Löschantrag · 1/2“ und auf der Übersicht; Anträge, Stimmen und Entscheidungen stehen im Audit-Protokoll, Anträge selbst lassen sich nicht löschen. Pro Eintrag gibt es höchstens einen offenen Antrag. Wer etwas angelegt hat, speichern `createdById`-Spalten; ältere Einträge wurden aus dem Audit-Protokoll nachgetragen, Einträge ohne bekannte Person gelten als fremd.

## Audit-Protokoll

Admins sehen unter `/staff/audit` alle Rollenänderungen, Moderationsentscheidungen, Sanktionen und redaktionellen Änderungen (FAQ, Roadmap, Ideen). Die Standardansicht formuliert jeden Eintrag als Satz („Ana hat die Frage „…“ bearbeitet“) mit Link zum betroffenen Ticket, zur Idee, zum Konto oder Eintrag, den geänderten Feldern (vorher/nachher) und dem auslösenden Ticket. Farben und kleine Symbole am Profilbild zeigen die Art der Aktion: angelegt grün, geändert gelb, Abstimmungen und Aufhebungen blau, Rollen violett, Timeouts orange, Löschungen und Sperren rot. Details stehen eingeklappt unter dem Satz, Einträge sind nach Tagen gruppiert. Fährt man über den Namen der handelnden Person (oder tippt ihn an), erscheint eine Karte mit Profilbild, Benutzername, aktuellen Teamrollen in ihren Rollenfarben, Link zum TaleShelf-Profil und „Namen kopieren“. Die Dev-Ansicht zeigt alle Details und zusätzlich die gespeicherten Rohdaten als JSON. `GET /api/staff/audit?area=` filtert serverseitig nach Bereich (Team, Tickets, Moderation, Konten, Ideen, FAQ, Roadmap); Bezeichnungen und Links werden beim Lesen aufgelöst, das Protokoll selbst bleibt unveränderlich.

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

Beim ersten Hinzufügen des Dienstes muss Caddy seine neue Route laden (`docker compose restart gateway`); ein Neuaufbau ist für den gemounteten Caddyfile nicht nötig. Keycloak, Redis, Datenbanken und Volumes werden dabei nicht zurückgesetzt.

Für reine Support-Wartung reichen `docker compose build support-api support staff` und anschließend `docker compose up -d --no-deps --wait support-api support staff`. Die Hauptapp und ihre API werden dabei nicht gebaut oder neu gestartet. Für die öffentliche Domain `SUPPORT_HOST=support.taleshelf.app` und `SUPPORT_ORIGIN=https://support.taleshelf.app` setzen, DNS zum Gateway einrichten und den Support-Client mit diesen exakten URLs konfigurieren. Das Produktions-Caddyfile besitzt dafür einen eigenen TLS-VHost. Der lokale Port 4185 vermeidet die für Host-Entwicklung reservierten PostgreSQL-/Redis-Ports 4183/4184.

`pnpm env:init` ergänzt bei bestehenden Umgebungen ausschließlich fehlende Support-Einstellungen und unabhängige Zufallsgeheimnisse. Die bisherigen Geheimnisse bleiben unverändert. Testidentitäten werden zusätzlich unter `.local/support-e2e-subjects.json` protokolliert, damit gezielte Bereinigung auch nach einem abgebrochenen Testlauf möglich bleibt.

Der private Kontoexport enthält eigene Tickets, öffentliche Antworten, eigene Ideen, Stimmen und Kommentare. Interne Notizen und interne Quellschlüssel sind ausgeschlossen. `tests/database/support.sql` prüft diese Grenzen und die eingeschränkten Tabellenrechte mit anschließendem Rollback.

Sperrgründe werden nach der Anmeldung über eine kurzlebige HttpOnly-Berechtigung angezeigt. Bei konfigurierter Kontaktadresse gibt es einen direkten Link für den Einspruch per E-Mail. Externe Bilder in Buchvorschlägen lädt das Panel erst nach Freigabe durch die prüfende Person.

### Aufbewahrung

| Daten                                                                                                           | Frist                                                                                             |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Erledigte oder geschlossene Tickets und Meldungen samt Antworten, Verlauf, Beobachtern und offenen Antwortmails | 180 Tage seit der letzten Änderung                                                                |
| Interne Ticketnotizen erledigter oder geschlossener Vorgänge                                                    | 90 Tage seit der letzten Änderung des Vorgangs                                                    |
| Private Supporttickets eines gelöschten Kontos                                                                  | 30 Tage ab Trennung vom Konto, sofern die Frist für einen erledigten Vorgang nicht früher abläuft |
| Staff-Audit                                                                                                     | 365 Tage ab Eintrag                                                                               |

Offene Tickets und Meldungen bleiben für die Bearbeitung erhalten. Bei Kontolöschung bleiben offene Meldungen in der Moderationsqueue, unabhängig von der kürzeren Frist für private Supporttickets. Die Kontozuordnung fällt bei der Löschung weg. Freitext kann bis zur jeweiligen Bereinigung personenbezogene Angaben enthalten. Bereits getrennte private Tickets erhalten bei der Migration eine 30-tägige Übergangsfrist, soweit die Frist für abgeschlossene Vorgänge noch läuft.

Der Worker bereinigt beim Start und danach stündlich in begrenzten Transaktionen. Er bekommt nur Anzahlen zurück. Support und Haupt-API können die Löschfunktion nicht aufrufen. Der Audit-Verlauf ist bis zum Ablauf der Aufbewahrung unveränderlich. Die Prüfung `tests/database/support-retention.sql` legt eigene Fälle an, prüft Berechtigungen und Fristen und rollt den Lauf zurück. Nach einem Restore auf einer isolierten Kopie prüfen und nach Freigabe den Worker auf der wiederhergestellten Instanz starten, damit fällige Einträge erneut bereinigt werden.
