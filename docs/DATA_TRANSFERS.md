# Import und Export

Seit 11. November 2026 enthält der vollständige JSON-Kontoexport auch private gespeicherte Bibliotheksansichten, die Blindwertungs-Einstellung und Theorie-Zeitkapseln mit referenzierten Titel-/Episodendaten. **Versiegelte Kapseltexte sind im eigenen Export enthalten**, auch vor dem Öffnen in der App. Diese Daten sind archiviert; der Bibliotheksimport stellt sie nicht automatisch wieder her.

Einstellungen → **Import & Export** (`/settings?section=data`). Dateien lassen sich per Drag-and-drop oder Dateiauswahl hinzufügen. Für Letterboxd wird die vollständige ZIP empfohlen, ohne Entpacken; einzelne exportierte CSV-Dateien sind ebenfalls möglich. Import und Export laufen im BullMQ-Worker. Die API nimmt Dateien und Entscheidungen entgegen; persönliche Bibliotheksdaten werden erst nach ausdrücklicher Bestätigung geschrieben.

## Unterstützte Daten

| Quelle                        | Übernahme                                                                                                                   |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Letterboxd-ZIP / einzelne CSV | `watched.csv`, `watchlist.csv`, `ratings.csv`, `diary.csv`, `reviews.csv`, `likes/films.csv`, `lists/*.csv`                 |
| Eigene CSV                    | UTF-8, Komma oder Semikolon, zitierte Felder und mehrzeilige Texte; übliche deutsche/englische Spalten und eigene Zuordnung |
| Excel                         | `.xlsx`, alle Tabellenblätter mit Titel-/ID-Spalte; gespeicherte Zellwerte, keine Ausführung von Formeln oder Makros        |
| Filmary-Bibliotheks-CSV       | `library.csv` aus dem Export mit Quelle „Eigene Tabelle“ und Bewertungsskala 100                                            |

Eigene Tabellen unterstützen Titel, Jahr, MOVIE/TV, TMDB-ID, IMDb-ID, Status, Bewertung, Sichtungsdatum, Favorit, Notiz, Rezension und Listenname. Die Bewertungsskala wird ausdrücklich gewählt (5, 10 oder 100); Letterboxd verwendet immer 5. Null Sterne bleiben ohne Bewertung. Eigene Spalten werden als `Spaltenname=Feld` zugeordnet. Datumswerte: `YYYY-MM-DD`, `DD.MM.YYYY` oder echte Excel-Datumszellen. Uneindeutige Datumsformate und unpassende Bewertungen werden mit Zeilennummer gemeldet.

Letterboxd-Dateien werden pro Film zusammengeführt. `Date` aus `watched.csv` ist der Zeitpunkt des Markierens, **kein Sichtungsdatum**. Nur `Watched Date` erzeugt eine datierte Sichtung. Gesehene Filme ohne Datum erhalten einen Nachtrag (`backfill`), der keine Sichtung am Importtag behauptet. Tagebuch und dieselbe Sichtung aus `reviews.csv` werden zusammengeführt; mehrere Sichtungen am selben Tag bleiben erhalten. Bewertungen werden auf Filmarys interne Skala 1–100 umgerechnet. Film-Likes werden Favoriten. Tags und zusätzliche Texte bleiben private Notizen. Rezensionen werden private Entwürfe; vorhandene Filmary-Rezensionen werden bewahrt. Neue Einträge und Listen verwenden die gewählte Sichtbarkeit (Privat, Freunde oder Öffentlich), standardmäßig Privat. Die Auswahl ist vor dem Upload und in der Vorschau bis zur Bestätigung änderbar. Profil- und Bereichsfreigaben begrenzen den Zugriff weiterhin. Bei neuen Letterboxd-Listen werden Beschreibung und Quellreihenfolge übernommen. Bestehende Listen gleichen Namens werden nur bei derselben Sichtbarkeit ergänzt; ihre Freigaben werden nicht geändert.

Filmary hat eine Rezension pro Titel. Weitere Quellrezensionen landen in Notizen. Profil-, Kommentar-, Social- und Likes-auf-fremde-Inhalte-Daten werden nicht in fremde Filmary-Beziehungen umgedeutet. Gelöschte/verwaiste Letterboxd-Inhalte werden nicht wiederhergestellt; die Vorschau nennt nicht übernommene Dateien. Serien können Status und Bewertung übernehmen; ohne Episodendaten werden keine Episodensichtungen erfunden. `.xls`, Makrodateien und andere Anbieterformate sind keine eigenen Adapter; geeignete Daten können als CSV/XLSX mit Spaltenzuordnung importiert werden.

Grenzen: Upload 10 MB, ZIP entpackt 40 MB/500 Dateien, maximal 10.000 Titel/50.000 Quellzeilen, Excel maximal 128 Spalten und 50.000 Datenzeilen je Blatt. Listenname maximal 100, Listenbeschreibung maximal 500 Zeichen. Zu lange zusammengeführte Texte werden vor der Bestätigung gemeldet. ZIPs werden im Speicher gelesen und nie auf Dateipfade entpackt; Pfadwechsel und XML-Dokumenttypen werden abgewiesen.

## Zuordnung und TMDB-Last

1. Eine explizite TMDB-ID wird mit dem Medientyp verwendet. Eine IMDb-ID wird über TMDB `/find` aufgelöst.
2. Ohne ID: TMDB-Suche nach Titel und ursprünglichem Erscheinungsjahr, ausdrücklich ohne Regionsvorgabe. Regionale Wiederveröffentlichungen dürfen das Jahr nicht verändern. Bei Bedarf ergänzt eine englische Suche die konfigurierte Sprache. Nur ein eindeutiger Treffer mit exaktem normalisiertem Original-/übersetztem Titel und Jahr wird automatisch akzeptiert. Ein unvollständiger lokaler Katalog beweist keine Eindeutigkeit.
3. Fehlende Jahre, unbekannte IDs und mehrdeutige/abweichende Ergebnisse erfordern eine Entscheidung. Fehlt ein passender Titel unter den jahresgefilterten Ergebnissen, ergänzt eine Suche ohne Jahresfilter die Vorschläge. Gleichnamige Titel mit nahem Erscheinungsjahr stehen zuerst; eine Jahresabweichung wird weiterhin nicht automatisch akzeptiert. Die Vorschau zeigt den tatsächlich zugeordneten TMDB-Titel und seine ID; manuelle ID-Auswahl und ausdrückliches Überspringen sind möglich.
4. Vorhandene Metadaten werden über die eindeutige TMDB-Referenz wiederverwendet. Suche/Details sind für Sprache und Region 24 Stunden in Redis gecacht; persistierte Metadaten werden nicht je Mitglied erneut importiert.

Alle TMDB-Anfragen der API und Worker teilen ein Redis-Limit von **maximal 5 Requests/s**. Importanfragen haben zusätzlich **maximal 2 Requests/s**. `429` setzt eine gemeinsame Pause; `Retry-After` als Sekunden oder HTTP-Datum wird berücksichtigt. Netzfehler/429/5xx haben begrenzte Wiederholungen mit Backoff; 401/403 werden nicht innerhalb des Providers wiederholt. Eine lange Providerpause wird für alle Instanzen in Redis erhalten.

Ein frischer Titel ohne externe ID kann eine Suche und eine Detailanfrage benötigen. 933 Filme bedeuten deshalb durchaus etwa 1.866 Anfragen insgesamt, über viele Minuten verteilt. Cachetreffer sparen Anfragen; eine feste Laufzeit wird nicht versprochen. Nach jeweils 32 Zuordnungen gibt der Job den Worker für andere Übertragungen frei. Der Browser darf geschlossen werden.

TMDB dokumentiert derzeit eine ungefähre, veränderliche Obergrenze um 40 Requests/s und verlangt die Beachtung von 429: [Rate Limiting](https://developer.themoviedb.org/docs/rate-limiting), [Search Movies](https://developer.themoviedb.org/reference/search-movie), [Find by ID](https://developer.themoviedb.org/reference/find-by-id). Letterboxd-URIs sind keine von TMDB unterstützte `/find`-Quelle. Es gibt kein Scraping der Letterboxd-Seiten und keine Abrufe benutzerdefinierter URLs.

## Dauerhaftigkeit, Konflikte und Rücknahme

`DataTransfer` ist die dauerhafte Outbox in PostgreSQL; BullMQ enthält nur die Job-ID. Ein Sweep alle zehn Sekunden stellt fehlende Queue-Jobs wieder her. Jeder Titel hat einen eigenen `ImportRow`-Checkpoint. Pro Konto ist genau eine offene Übertragung erlaubt; ein partieller Unique-Index sichert das auch bei konkurrierenden API-Prozessen ab. Pro Stunde sind zehn neue Übertragungen zulässig. Fehlerhafte Läufe können fortgesetzt werden, ohne bereits abgearbeitete Titel neu anzulegen. Abbrechen lässt bereits übernommene Titel bestehen; Rücknahme ist eine eigene Aktion.

Ein Titel wird anhand der aufgelösten Medien-ID mit dem vorhandenen Bibliothekseintrag zusammengeführt (`UNIQUE(userId, mediaId)`), nicht anhand seines Anzeigenamens. Verschiedene Verfilmungen bleiben getrennt. Die Vorschau kennzeichnet bereits vorhandene Einträge und zeigt die bisherige und die importierte Bewertung. Die Konfliktregel ist vor dem Upload und bis zur Bestätigung wählbar:

- **Vorhandene Werte behalten** (`KEEP`, Standard): Vorhandene Status, Bewertungen, Notizen und Favoriten bleiben erhalten. Fehlende Bewertungen/Notizen und ein fehlender Status werden ergänzt.
- **Importierte Werte übernehmen** (`OVERWRITE`): Gelieferte Status, Bewertungen, Notizen und Favoriten ersetzen die entsprechenden Werte am selben Eintrag. Leere/fehlende Angaben löschen keine Daten. Ein ausdrücklich angegebenes `false` bei Favoriten kann `true` ersetzen. Fehlende Favoritenangaben und nur aus Listen-/Like-Dateien abgeleitete Standardstatus überschreiben keine vorhandenen Entscheidungen. Bei eigenen Tabellen gilt der gewählte „Status ohne Statusspalte“ als gelieferter Status. Bereits vorbereitete ältere Vorschauen ohne Feldherkunft werden bei Status und negativen Favoriten konservativ behandelt.

Beide Regeln ergänzen Sichtungen und Listen ohne doppelte Mitgliedschaften. Bestehende Freigaben und Rezensionen werden erhalten; ein abweichender importierter Rezensionstext wird als private Notiz gesichert. Die gewählte Freigabe gilt für neue Einträge und Listen; Notizen und Rezensionsentwürfe bleiben privat. Die API speichert Sichtbarkeit und Konfliktregel bei der Bestätigung atomar mit dem Jobstatus. Wiederholte Quelldaten benutzen stabile Sichtungsschlüssel aus Titelreferenz, Datum und Vorkommensnummer. Vorhandene Sichtungen desselben Tages werden angerechnet; undatierte Imports erzeugen keine zusätzliche Sichtung, wenn bereits eine existiert. Das ist bewusst konservativ bei unbekannter Uhrzeit.

Schreiben und Änderungsprotokoll passieren pro Titel in einer DB-Transaktion. Die Rücknahme entfernt nur selbst angelegte Sichtungen/Listenmitgliedschaften und unveränderte eigene Ergänzungen bzw. stellt überschriebene Werte wieder her. Geänderte Rezensionen, umbenannte Listen und später bearbeitete Einträge bleiben erhalten. Mehrere Importe können in umgekehrter Reihenfolge zurückgenommen werden. Ein unveränderter wiederholter Import erzeugt keine Änderung, die beim Undo zurückgeschrieben werden müsste. Gemeinsame Katalogdaten werden nicht gelöscht.

Jobs, Vorschauen, Änderungsprotokolle und Downloads laufen nach sieben Tagen ab und werden vom Sweep kaskadiert gelöscht. Rohuploads werden nach erfolgreichem Import oder Abbruch entfernt. Rücknahme ist innerhalb dieser sieben Tage möglich. Authentifizierung, Eigentümerprüfung, Same-Origin-CSRF und `no-store` gelten für alle persönlichen Endpunkte.

## Exportauswahl

Unter „Daten exportieren“ sind für das Filmary-Archiv alle Bereiche vorausgewählt und einzeln abwählbar. Das ZIP enthält eine Anleitung und im JSON die ausgewählten Bereiche samt zugehörigen Katalogreferenzen.

| Bereich                | Inhalt im JSON-Archiv                                                                                                                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Filme                  | Bibliothek, Status, Bewertungen und Bewertungshistorie, private Notizen, Rezensionen und Sichtungen                                                                                      |
| Serien                 | Serienbibliothek, Staffelwertungen, Episodenfortschritt, Episodensichtungen und Rezensionen                                                                                              |
| Bücher                 | Lesestatus, gewählte Ausgaben, ISBNs, Lesefortschritt, Bewertungen, Favoriten, Rezensionen, Listen, Ziele, eigene Katalogvorschläge und Cover-Uploads                                    |
| Listen & Favoriten     | Film- und Serienlisten mit Reihenfolge, gespeicherte Ansichten, Lieblingstitel und Favoriten zu Personen, Figuren, Firmen, Sendern und Buchautor:innen                                   |
| Social & Community     | Freundschaften, Follows, Blockierungen, Empfehlungen, Mitgliedschaften, eigene Beiträge, Kommentare, Umfragen und Interaktionen                                                          |
| Planung & Kalender     | Watchpartys, Terminvorschläge, eigene Abstimmungen und Einladungsinformationen, Seriennotizen, Theorie-Zeitkapseln, Empfehlungen-Einstellungen, Streaming-Abos und Kalenderkonfiguration |
| Profil & Einstellungen | Profil und Bilder, Privatsphäre, Bewertungs- und Statistik-Einstellungen, Benachrichtigungen, Übertragungsverlauf und Einstellungen zu TMDB/Hardcover                                    |
| Support & Feedback     | Eigene Tickets, sichtbare Antworten und Verbesserungsvorschläge mit eigenen Kommentaren und Stimmen                                                                                      |

Die Auswahl steuert die Abfragen in der Datenbank. Die jobgebundene Funktion ermittelt den Eigentümer aus der von der API angelegten Übertragung und liest einen konsistenten Repeatable-Read-Snapshot. Der Worker behält seine bestehenden Tabellengrenzen. Zugangsdaten, Sitzungen, Freigabe- und Einladungsgeheimnisse und interne Supportnachrichten fehlen im Archiv. Es enthält eigene Daten und mit dem Konto geteilte Inhalte wie Antworten auf eigene Tickets.

| Format                                | Verwendung                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Filmary-Archiv                        | `filmary.json` für die ausgewählten Bereiche. Wenn Filme oder Serien gewählt sind, liegt `library.csv` bei.                                                                                                                                                                                                                                                                           |
| Bibliothekstabelle                    | `library.csv` mit Status, Bewertungen, Favoriten, Notizen, Rezensionen und bekannten Sichtungsdaten auf Titelebene.                                                                                                                                                                                                                                                                   |
| Letterboxd                            | Separate CSVs für Profil/Tagebuch, Watchlist und je Filmliste. Halbe Sterne, höchstens eine Sichtung je Film und Kalendertag, veröffentlichte öffentliche Rezensionen ohne Spoiler. Reine Bewertungen für ungesehene Filme bleiben im Archiv. [Letterboxd-Import](https://letterboxd.com/about/importing-data/)                                                                       |
| Simkl                                 | Film- und Serienstatus, Bewertungen auf 1–10, letzte bekannte Sichtung und höchste gesehene reguläre Folge. Der Import kann einzelne Episodenlücken und Wiederholungen nicht abbilden. [Simkl-CSV-Import](https://simkl.com/apps/import/csv/)                                                                                                                                         |
| Goodreads, The StoryGraph & Hardcover | CSV für den Goodreads-Importweg mit verfolgten Büchern, ISBNs bekannter Ausgaben, Lesedaten, Bewertungen in ganzen Sternen und Regalen. Die Behandlung eigener Regale und abgebrochener Bücher hängt vom Ziel ab. [Goodreads-Import](https://www.goodreads.com/review/import) · [The StoryGraph](https://www.thestorygraph.com/) · [Hardcover](https://hardcover.app/account/imports) |

Zum Wiederimport von Film- und Serienbibliothekseinträgen in Filmary `library.csv` mit „Eigene Tabelle“ und Skala 100 hochladen. Der Import übernimmt die unterstützten Felder über die normale Vorschau. Ein vollständiger Kontoimport aus JSON ist derzeit nicht verfügbar. Exakte Werte, Episodenhistorie, Bücher, Social, Bilder und Einstellungen bleiben im Archiv erhalten. CSV-Textfelder sind gegen Tabellenformeln geschützt. Unbekannte Sichtungsdaten bleiben leer.

## Prüfen

```powershell
pnpm format:check
pnpm check
docker compose run --rm --no-deps dbtools scripts/test-transfers.mjs
pnpm test:e2e tests/e2e/foundation.spec.ts --grep 'real OIDC login'
```

Die Datenbankprüfung verwendet ausschließlich isolierte Testbenutzer und entfernt diese wieder. Der Browsertest umfasst echten OIDC-Login, CSRF, Worker-Export/Download, Upload, unverändernde Vorschau, Bestätigung, Wiederholung, Rücknahme und Desktop-/Mobilansichten.
