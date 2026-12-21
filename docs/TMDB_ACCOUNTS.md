# TMDB-Kontoverbindung und Abgleich

Unter **Einstellungen → Verbindungen** kann ein eigenes TMDB-Konto verbunden werden. TaleShelf
bleibt der Speicher für persönliche Daten. Die Anbindung funktioniert auch mit auf beiden Seiten
befüllten Bibliotheken; manuelle Übertragungen beginnen mit einer prüfbaren Vorschau.

## Einrichtung und Sicherheit

Die API verwendet das bestehende serverseitige `TMDB_ACCESS_TOKEN` (API Read Access Token),
keine zusätzliche Client-ID und kein zusätzliches Client-Secret. Ohne Konfiguration erscheint ein
offener Hinweis. `APP_ORIGIN` bestimmt die öffentliche Callback-Adresse.

`POST /api/tmdb/connect` prüft TaleShelf-Sitzung, Origin und CSRF und erzeugt einen TMDB-Request-Token.
Die Zustimmung erfolgt auf TMDB. Der Callback prüft einen zufälligen, einmaligen State, die
ursprüngliche TaleShelf-Sitzung, den Request-Token und die Zustimmung; der State gilt zehn Minuten.
Die API tauscht den Token gegen eine Sitzung und prüft das TMDB-Konto. Eindeutige DB-Constraints
verhindern, dass dasselbe TMDB-Konto gleichzeitig mehreren TaleShelf-Konten gehört.

Sitzungen werden mit `SESSION_ENCRYPTION_KEY` verschlüsselt und nie im Browser, in Vorschauen,
Logs oder Datenexporten ausgegeben. Persönliche TMDB-Antworten werden nicht im Metadaten-Cache
gespeichert. Wiederverbinden desselben Kontos erhält Einstellungen und Fortschritt; ein Wechsel
des TMDB-Kontos entfernt alte Zuordnungen und Läufe, erhält aber sämtliche TaleShelf-Einträge.
Trennen und Kontolöschung widerrufen die Sitzung bestmöglich und entfernen lokale Zugangsdaten.
Dies funktioniert auch, wenn eine alte Sitzung nach einem Schlüsselwechsel nicht mehr entschlüsselbar ist.

## Daten und Grenzen

| Daten                                                        | TMDB → TaleShelf                                 | TaleShelf → TMDB                            |
| ------------------------------------------------------------ | ------------------------------------------------ | ------------------------------------------- |
| Film-/Serienbewertungen                                      | Ja, 0,5–10 auf 1–100 umgerechnet                 | Ja, auf halbe TMDB-Punkte gerundet          |
| Favoriten                                                    | Ja                                               | Ja                                          |
| Watchlist                                                    | Als „Geplant“, ohne aktive Sehstatus zu ersetzen | Ausschließlich der Status „Geplant“         |
| Eigene öffentliche Rezensionen                               | Optional als private Entwürfe mit Spoilerschutz  | Kein dokumentierter TMDB-API-Schreibzugriff |
| Eigene TMDB-Listen                                           | Ja, mit v4-Listenfreigabe (neue Listen privat)   | Ja, mit v4-Listenfreigabe (neue privat)     |
| Folgenbewertungen                                            | Ja, nur für gesehene Folgen                      | Ja, auf halbe TMDB-Punkte gerundet          |
| Sichtungen, Abgeschlossen-Status, Folgenfortschritt, Notizen | Keine Übernahme                                  | Keine Übernahme                             |

TMDB-Gast-Sessions erlauben ausschließlich numerische Wertungen. Sie geben keinen Zugriff auf
Rezensionen oder auf das Konto einer Person. TaleShelf verwendet für den persönlichen Abgleich die
autorisierte Kontositzung. Entfernte Film- und Serienwertungen gehen beim nächsten Abgleich an
TMDB, wenn die Wertungsrichtung Export erlaubt und **Entfernungen übernehmen** aktiv ist.

**Übersicht und Listen/Folgenbewertungen (seit 6. Dezember 2026, ohne Migration):** Die
Verbindungskarte zeigt auf Wunsch pro Datenart (Bewertungen, Favoriten, Watchlist, eigene Listen,
Folgenbewertungen), wie viele Einträge das TMDB-Konto und TaleShelf haben und wie abgeglichen wird
(`GET /api/tmdb/overview`, erste Seiten der Kontolisten, fünf Minuten zwischengespeichert).
„Listen und Folgenbewertungen abrufen“ (`POST /api/tmdb/extras`) liest eigene Listen (v3
`account/{id}/lists`, `list/{id}`, höchstens 100 Listen) und bewertete Folgen
(`account/{id}/rated/tv/episodes`, ohne Specials) und legt daraus einen normalen Import mit
Vorschau, Konfliktregel und Rücknahme an (`tmdb-account.json.gz`, intern im Trakt-Format).
Listen werden private TaleShelf-Listen mit Reihenfolge und Beschreibung, Folgenbewertungen behalten
halbe Punkte und gelten nur für bereits gesehene Folgen. Im Wertungsmenü einer bewerteten Folge
kannst du die Wertung einzeln an TMDB senden. TaleShelf zeigt die bisherige und die gerundete neue
TMDB-Wertung zur Bestätigung und prüft Konto und Werte beim Schreiben erneut. Bei automatischen
Läufen übernimmt der laufende Abgleich beide Datenarten (siehe unten).

**Laufender Abgleich von Listen und Folgenbewertungen (seit 17. Dezember 2026, Migration
`202612240002_sync_lists_episode_ratings`):** „Folgenbewertungen“ und „Eigene Listen“ sind eigene
Datenarten mit Schalter und Richtung wie Bewertungen oder Watchlist; sie folgen derselben Erst- und
Konfliktregel und dem Schalter **Entfernungen übernehmen**. TaleShelf merkt sich je Folge und je
Listeneintrag den Stand beider Seiten nach dem letzten Abgleich (`SyncEpisodeRating`,
`SyncListLink`): Eine einseitige Änderung wandert in die erlaubte Richtung, gleichzeitige Änderungen
entscheidet die Konfliktregel, sonst bleibt beides stehen. Nach einem Richtungswechsel wandern nur
Ergänzungen, nie Entfernungen. Folgenbewertungen gehen auf halbe TMDB-Punkte gerundet an TMDB
(`tv/{id}/season/{n}/episode/{n}/rating`); TMDB-Wertungen werden nur für Folgen übernommen, die in
TaleShelf als gesehen markiert sind. Die frühere Option „Fehlende Folgenbewertungen automatisch
importieren“ wird dabei zu einem Folgenbewertungs-Abgleich in Richtung Import.

Listen schreibt TMDB nur über die v4-API mit eigener Benutzerfreigabe. **Listen bei TMDB freigeben**
(`POST /api/tmdb/lists/connect`) erzeugt mit dem Anwendungstoken ein Request-Token und führt zur
TMDB-Freigabeseite; der Rückweg (`GET /api/tmdb/lists/callback`) ist wie die Kontoverbindung an
die TaleShelf-Sitzung gebunden, tauscht das Token gegen ein v4-Zugriffstoken und prüft über eine
kurzlebige, sofort widerrufene v3-Sitzung, dass die Freigabe zum verbundenen TMDB-Konto gehört.
Das Zugriffstoken liegt verschlüsselt in `TmdbConnection.listToken`. **Freigabe widerrufen**
(`DELETE /api/tmdb/lists`), Trennen und Kontolöschung melden es bei TMDB ab und entfernen die
Listen-Zuordnungen. Ohne Freigabe bleibt der Listen-Abgleich aus, die einmalige Übernahme über
„Listen und Folgenbewertungen abrufen“ funktioniert weiterhin.

Listen werden zuerst über eine bestehende Zuordnung, dann über den Namen (ohne Groß-/Kleinschreibung)
gepaart; was auf der anderen Seite fehlt, wird dort privat angelegt (TaleShelf höchstens 50 Listen
mit je 2000 Titeln). Namen und Beschreibungen folgen einseitigen Änderungen. Ganze Listen werden nie
gelöscht: Wird eine Liste auf einer Seite gelöscht, endet nur die Zuordnung, die andere Liste bleibt
und wird nicht neu angelegt. TMDB-Titel, die TaleShelf noch nicht kennt, werden mit echten
TMDB-Metadaten angelegt; unbekannte oder abgelehnte Einträge zählt die Vorschau als „nicht
übertragbar“.

Eine Bewertung erfindet weder Sichtungen noch einen Abgeschlossen-Status. Ein abgeschlossener
Film ohne ausgewählte Bewertung, Favorit oder Watchlist-Zuordnung hat bei TMDB keinen entsprechenden
Tracking-Eintrag. TaleShelfs präzise Bewertung bleibt erhalten, wenn sie derselben gerundeten
TMDB-Bewertung entspricht. Neue Bibliothekseinträge sind immer privat; vorhandene Sichtbarkeit,
Notizen, Tags, Sichtungen und Fortschritte bleiben erhalten.

Rezensionen werden nur für die abgeglichenen Titel und die gewählte Sprache gesucht, nicht als
vollständige Liste aller Rezensionen eines TMDB-Kontos. Der Autor muss exakt dem von der Sitzung
bestätigten TMDB-Benutzernamen entsprechen; Anzeigenamen genügen nicht. Vor der Übernahme wird
die aktuelle Rezension erneut auf Autor, Titelzuordnung und Textversion geprüft. Bestehende
TaleShelf-Rezensionen werden behalten. Optional dürfen ausschließlich unveränderte, zuvor importierte
private Entwürfe aktualisiert werden. Ein Fingerprint schützt auch Änderungen an Titel und
Spoilereinstellungen. Veröffentlichte, moderierte oder selbst bearbeitete Texte werden nicht
überschrieben; absichtlich gelöschte importierte Entwürfe erscheinen nicht erneut. Texte über
12.000 Zeichen oder leere Texte werden sichtbar übersprungen und nicht still gekürzt.

## Personalisierung und Priorität

Standard für neue Verbindungen: **Nur importieren**, **Nur manuell**, alle drei Datenarten aktiv,
jeweilige Richtung **Wie Gesamtabgleich**, **Zusammenführen**, **Konflikttitel überspringen**.
Entfernungen, Rezensionen, Entwurfsaktualisierungen und öffentliches Profilabzeichen sind aus.

Der Gesamtabgleich kann auf Import, Export, beide Richtungen oder Aus gestellt werden. Bewertung,
Favorit und Watchlist können einzeln ausgeschaltet oder mit einer eigenen Richtung versehen werden.
Aus schaltet den gesamten Datenabgleich einschließlich Richtungs-Overrides aus; das Profilabzeichen
bleibt unabhängig davon schaltbar. Jeder Export kann ausgewählte private Werte an TMDB übertragen,
wo die dortigen Sichtbarkeitseinstellungen gelten; dies wird direkt in der Oberfläche erläutert.

Beim ersten Zusammenführen sind drei Strategien wählbar:

- **Zusammenführen:** Fehlende Bewertungen auffüllen, Favoriten und Planungen vereinigen.
  Unterschiedliche vorhandene Bewertungen folgen der gewählten Konfliktregel.
- **TaleShelf bevorzugen:** TaleShelf ist bei der ersten Zuordnung die bevorzugte Quelle.
- **TMDB bevorzugen:** TMDB ist bei der ersten Zuordnung die bevorzugte Quelle.

Bei späteren Abgleichen vergleichen Feld-Snapshots beide Seiten. Eine einseitige Änderung gewinnt,
soweit die erlaubte Richtung sie übertragen darf. Gleichzeitige Änderungen und verbleibende
abweichende Bewertungen folgen **TaleShelf gewinnt**, **TMDB gewinnt** oder **Konflikttitel überspringen**.
Letzteres überspringt den ganzen Titel einschließlich anderer Felder. TMDB v3 liefert keinen
zuverlässigen gemeinsamen Änderungszeitpunkt; es wird kein vermeintlich „neuerer“ Wert erfunden.
Ein Richtungswechsel baut die betroffene Feld-Basis konservativ neu auf; ausgeschaltete Felder
schreiben keine neue Basis und verändern keine Daten.

**Entfernungen übernehmen** ist ein eigener, standardmäßig ausgeschalteter Schalter. Nur damit
darf das Entfernen einer Bewertung, eines Favoriten oder einer Planung die Gegenseite leeren.
Auch bevorzugte Quellen dürfen ohne diese Option keine vorhandenen Werte durch leere ersetzen.
Bibliothekseinträge, Rezensionen, Sichtungen und Episodenfortschritte werden niemals durch den
Abgleich gelöscht. Aktive Sehstatus werden auch bei eingeschalteten Entfernungen nicht überschrieben.

## Vorschau, große Bibliotheken und Wiederaufnahme

1. **Speichern**, dann **Vorschau erstellen**. Alle ausgewählten TMDB-Listen werden paginiert
   gelesen. Veränderte Gesamtzahlen, doppelte IDs und unvollständige Seiten brechen die Vorbereitung ab,
   bevor fehlende Werte als Entfernungen interpretiert werden können.
2. Die Vorschau zeigt geplante Importe, Aktualisierungen, Exporte, Entfernungen, Konflikte,
   Rezensionsentwürfe sowie Beispiele mit Ausgangs- und Zielwerten. Sie gilt eine Stunde.
   Andere Datenregeln oder ein anderes verbundenes Konto machen sie ungültig. Badge und Zeitplan
   verändern den Datenplan nicht. Der Badge-Schalter speichert sofort und funktioniert auch während eines Laufs.
3. **Vorschau anwenden** überträgt genau den gespeicherten Plan. Vor Änderungen werden TMDB-Zustand,
   lokale Revision und gegebenenfalls Quellrezension erneut geprüft. Zwischenzeitlich veränderte
   Titel werden übersprungen und benötigen eine neue Vorschau.
   Strittige Felder können in der Vorschau je Titel einzeln aus TaleShelf oder TMDB ausgewählt
   werden. Die Auswahl respektiert Richtung, Entfernungsoption und aktive Sehstatus. Titel ohne
   vollständige Auswahl bleiben offen.
4. Fortschritt und einzelne bestätigte Schreibzugriffe werden in `TmdbSyncRun` und `TmdbSyncTask`
   gespeichert. Batches bearbeiten höchstens 100 Titel beziehungsweise etwa 30 Sekunden und werden
   weitergeführt. Ein Prozessneustart liest den gespeicherten Fortschritt; abgeschlossene Titel
   werden nicht erneut geschrieben. Eine unterbrochene Vorbereitung wird ohne persönliche Änderungen
   frisch aufgebaut, damit eine konsistente Vorschau entsteht.

Vor jedem Rating-Schreibzugriff wird die gewünschte Watchlist-Wiederherstellung gespeichert:
TMDB kann beim Bewerten die Watchlist automatisch leeren. Auch bei ausgeschaltetem Watchlist-Abgleich
wird der zuvor gewählte Zustand erhalten. Geht eine Antwort nach einem tatsächlich erfolgten
Schreibzugriff verloren, liest der nächste Versuch den Zustand neu und gleicht den unbekannten
Ausgang mit der gespeicherten Absicht ab. Bereits bestätigte Werte werden nicht blind wiederholt.
Lokale Änderungen, Entwürfe, Snapshots und der Abschluss eines Titels werden gemeinsam mit
optimistischer Konkurrenzprüfung in einer DB-Transaktion gespeichert.

Lesefehler werden begrenzt wiederholt. Titel mit vorübergehenden Schreibfehlern erhalten drei
Versuche und danach einen sichtbaren Fehler; **Fehlgeschlagene Titel fortsetzen** behält bereits
bestätigte Schritte. Abgelaufene oder widerrufene Sitzungen verlangen eine erneute Verbindung und
verbergen das öffentliche TMDB-Abzeichen. Fortsetzen ist auf 24 Stunden und unveränderte Einstellungen
begrenzt. Konflikte, zwischenzeitlich geänderte Titel und beendete Läufe benötigen eine neue Vorschau.

**Abgleich beenden** stoppt weitere Titel, setzt bereits übertragene Daten aber nicht zurück.
Ein laufender Titel darf eine durch seinen Rating-Aufruf nötige Watchlist-Reparatur noch abschließen.
Alle privaten Läufe bleiben im API-Prozess und verwenden dessen DB-Rolle; der Metadaten-/Mail-Worker
erhält weder persönliche Tabellenrechte noch Sitzungsschlüssel. Verarbeitungssperren gelten
instanzübergreifend, werden erneuert und vor Änderungen überprüft. Eine nach einem Absturz
verwaiste Sperre läuft nach spätestens 60 Sekunden ab.

Optionaler automatischer Abgleich läuft im gewählten Abstand (1, 3, 6, 12 oder 24 Stunden, Standard 6) mit den gespeicherten Regeln,
nachdem ein erster Lauf manuell bestätigt wurde. Er benötigt keine erneute Bestätigung pro Lauf.
Abgeschlossene oder beendete Pläne werden nach sieben Tagen entfernt; Verbindungs- und
Feld-Snapshots bleiben bis zum Trennen bestehen. Alle API-Anfragen teilen das vorhandene globale
TMDB-Budget, Hintergrundabgleiche dessen langsamere Bulk-Spur.

Die Listenobergrenze beträgt 500 Seiten pro ausgewählter TMDB-Liste. Ein Lauf gilt höchstens
24 Stunden. Während eines externen Schreibzugriffs kann TMDB mangels atomarer Versionsprüfung
keine perfekte Isolation gegen gleichzeitige Änderungen auf seiner Website garantieren; frisches
Lesen, feste Absichten und lokale Transaktionen begrenzen dieses verbleibende Zeitfenster.

## Prüfung

- `pnpm check`: Build, Typprüfung, Lint und Unit-Tests.
- `pnpm test:e2e tests/e2e/tmdb-connections.spec.ts tests/e2e/account-deletion.spec.ts`:
  echte lokale Anmeldung, echte Freigabe-URL, CSRF, Callback-Fehler, Einstellungen, Vorschau,
  Bestätigung, Abbruch, mobile Darstellung und Kontolöschung. Verbundene UI-Zustände werden nur
  im Testbrowser simuliert; kein persönliches TMDB-Konto wird verändert.
- `docker compose run --rm --no-deps dbtools scripts/test-tmdb.mjs`: Constraints, Rollen,
  Export ohne Sitzungsschlüssel und Löschkaskaden.
- `docker compose run --rm --no-deps dbtools scripts/test-tmdb-sync.mjs`: echte lokale DB mit
  900 Film-, 37 Serien- und 20 zusätzlichen TMDB-Testtiteln, 957 gespeicherte Pläne, neuer
  DB-Client während der Verarbeitung, verlorene Schreibantwort, parallele Änderungen,
  Rezensionen, Lösch-Tombstones, unveränderte Sichtungen/Episoden und Profil-Badge über die echte API.
  Provider-Antworten sind isoliert; alle Fixture-Daten werden anschließend entfernt.
- `docker compose run --rm --no-deps dbtools scripts/test-sync-extras.mjs`: Listen und
  Folgenbewertungen gegen die echte lokale DB mit einem Anbieter im Speicher (Vorschau ohne
  Schreiben, Rundung, nur gesehene Folgen, Paarung per Name, Entfernungen, Konflikte, gelöschte
  Listen, Richtungswechsel). `tests/database/sync-baselines.sql` prüft Constraints und das
  Vergessen der Abgleichstände beim Trennen, Kontowechsel und Widerruf der Listenfreigabe.

Ein vollständiger Live-Abgleich eines persönlichen TMDB-Kontos benötigt weiterhin dessen persönliche
Freigabe. Offizielle Referenzen: [Sitzungsfluss](https://developer.themoviedb.org/reference/authentication-how-do-i-generate-a-session-id),
[Anwendungstoken](https://developer.themoviedb.org/docs/authentication-application),
[Account-Zustand](https://developer.themoviedb.org/reference/movie-account-states),
[Bewertungen und Watchlist](https://developer.themoviedb.org/reference/movie-add-rating),
[Rezension lesen](https://developer.themoviedb.org/reference/review-details).
