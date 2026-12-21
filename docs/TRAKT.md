# Trakt-Kontoverbindung

Unter **Einstellungen → Verbindungen** kann ein Trakt-Konto verbunden werden. Die Karte enthält
einen einstellbaren **Abgleich** für Verlauf, Bewertungen, Merkliste, Favoriten,
Folgenbewertungen und eigene Listen (Richtung je Datenart, Regeln für den ersten Abgleich und für
Konflikte, manuell oder automatisch alle 1–24 Stunden). Was der Abgleich nicht laufend vergleicht
(Rezensionen, abgebrochene Serien und Staffelbewertungen), holt „Einmalig komplett importieren“ als normalen
Trakt-Import mit Vorschau und Rücknahme (siehe [DATA_TRANSFERS.md](DATA_TRANSFERS.md)). Zu Trakt
schreibt Taleshelf, wenn eine Abgleichrichtung oder eine einmalige Aktion im Rezensionseditor es erlaubt.

## Einrichtung

1. Unter [trakt.tv/oauth/applications](https://trakt.tv/oauth/applications) eine App anlegen.
2. Als Redirect-URI `<APP_ORIGIN>/api/me/trakt/callback` eintragen, lokal also
   `http://localhost:4180/api/me/trakt/callback`. Trakt vergleicht die Adresse zeichengenau, auch
   die Groß- und Kleinschreibung.
3. Die Client-ID als `TRAKT_CLIENT_ID` in die `.env` eintragen (lokal oder auf dem Server, nie ins
   Repository) und die API neu starten:

   ```sh
   docker compose up -d --no-deps api
   ```

Weicht die öffentliche Adresse von `APP_ORIGIN` ab, setzt `TRAKT_REDIRECT_URI` sie ausdrücklich.
Bleibt `TRAKT_CLIENT_ID` leer, zeigt die Verbindungsseite offen „Nicht eingerichtet“. Der Import
einer Trakt-Exportdatei funktioniert dann weiter.

## Anmeldung mit PKCE

Trakt gibt neuen Apps standardmäßig kein Client Secret aus. Taleshelf meldet deshalb mit PKCE
(Proof Key for Code Exchange, Verfahren `S256`) an:

- Für jede Anmeldung entstehen ein neuer Verifier und der passende `code_challenge`. Beides liegt
  zusammen mit dem State zehn Minuten in Redis und ist an die ursprüngliche Taleshelf-Sitzung gebunden.
- Der Rückweg tauscht den Code nur, wenn State, Sitzung und Konto passen. Dabei geht der Verifier an
  Trakt, aber kein Secret.
- Anmeldung, Token-Tausch und Abmeldung laufen über `auth.trakt.tv`, die Datenabfragen über
  `api.trakt.tv`.
- Access- und Refresh-Token liegen AES-GCM-verschlüsselt (mit `SESSION_ENCRYPTION_KEY`) in der
  Tabelle `TraktConnection`.

## Abgleich

Regeln (`TraktConnection`, `PUT /api/me/trakt`):

| Einstellung             | Werte                                                       |
| ----------------------- | ----------------------------------------------------------- |
| Richtung                | Nur Trakt → Taleshelf, nur Taleshelf → Trakt, beide, aus    |
| Je Datenart             | an/aus und eigene Richtung oder „Wie Gesamtabgleich“        |
| Erster Abgleich         | Zusammenführen, Taleshelf bevorzugen, Trakt bevorzugen      |
| Konflikte               | Überspringen und anzeigen, Taleshelf gewinnt, Trakt gewinnt |
| Entfernungen übertragen | aus (Standard) oder an; gilt nie für Sichtungen             |
| Zeitpunkt               | Nur manuell oder automatisch alle 1, 3, 6, 12 oder 24 Std.  |

Ablauf (`TraktSyncRun`, `TraktSyncTask`):

1. **Vorschau** (`POST /api/me/trakt/preview`): Taleshelf liest Trakt und die eigene Bibliothek und
   legt einen Plan an, schreibt aber nichts. Die Karte zeigt Zählungen, Beispiele und Konflikte.
   Eine Vorschau gilt eine Stunde; geänderte Regeln verwerfen sie.
2. **Ausführen** (`POST /api/me/trakt/sync`): In der Vorschau kann jedes strittige Feld eine
   Quelle erhalten, soweit die Einstellung Richtung und Entfernen erlaubt. Ohne Auswahl bleibt der
   Konflikttitel offen. Taleshelf liest den Trakt-Stand erneut, prüft seine eigene Bibliothek und
   überspringt zwischenzeitlich geänderte Titel. Trakt-Schreibvorgänge erfolgen gebündelt.
3. **Automatisch:** Nach dem ersten bestätigten Abgleich startet der Server im gewählten Abstand
   selbst einen Lauf mit den gespeicherten Regeln, ohne Vorschau. Konflikte bleiben dabei
   unverändert und erscheinen in der Karte.

## Einzelne Rezensionen

Im Film- und Serienrezensionseditor lassen sich die eigenen Trakt-Versionen nach Titel vergleichen.
Eine ausgewählte Version kann in das Taleshelf-Formular kopiert, beim Veröffentlichen ausdrücklich
ersetzt oder separat auf Trakt gelöscht werden. Taleshelf sendet öffentliche englische Rezensionen
mit mindestens 200 Wörtern. Trakt erhält Text und die Spoilermarkierung. Vor einem Schreibzugriff
werden Konto, Titelzuordnung und angezeigte Version erneut geprüft. Bei einer fehlenden
Schreibbestätigung bleibt die Taleshelf-Rezension gespeichert, und die Oberfläche zeigt den Fehler.
Das Löschen in Taleshelf startet keinen Trakt-Schreibzugriff. Trakt kann das Löschen älterer
Rezensionen mit Antworten verweigern.

Ein unterbrochener Lauf lässt sich fortsetzen; jeder Schritt ist wiederholbar, ohne doppelt zu
schreiben.

**Bewertungen, Merkliste, Favoriten** folgen denselben Regeln wie der TMDB-Abgleich: Pro Titel merkt
sich Taleshelf den Stand beider Seiten nach dem letzten Abgleich (`TraktSyncItem`). Ab dem zweiten
Abgleich gewinnt die Seite, die sich seitdem geändert hat; nur wenn beide sich geändert haben,
greift die Konfliktregel. Trakt bewertet in ganzen Punkten: Taleshelf schickt 7,5 als 8 und
betrachtet 7,8 und 8 nicht als Unterschied, damit nichts hin- und herspringt. Ein Titel, der in
Taleshelf bereits gesehen oder angefangen ist, kommt nicht wieder auf die Merkliste.

**Verlauf** wird nur ergänzt, nie gelöscht. Verglichen wird je Film bzw. Folge und Tag, wie oft auf
jeder Seite gesehen wurde:

- _Trakt → Taleshelf:_ Fehlende Sichtungen werden zu einem Import mit `autoConfirm`
  (`trakt-sync.json.gz`). Er läuft durch die normale Pipeline (Zuordnung, Folgen von TMDB,
  Doppelschutz je Tag) und lässt sich unter „Daten“ sieben Tage lang rückgängig machen. Nicht
  eindeutig zugeordnete Titel werden übersprungen. Spätere Läufe lesen nur Sichtungen ab dem
  letzten Stand (`historyCursor`, mit einem Tag Überlappung). Ist gerade eine andere Übertragung
  offen, kommen die Sichtungen beim nächsten Lauf.
- _Taleshelf → Trakt:_ Sichtungen mit genauem Tag gehen einmal zu Trakt; Taleshelf merkt sich jede
  gesendete, bei Trakt schon vorhandene oder dort unbekannte Sichtung (`TraktHistoryExport`) und
  sendet sie nie erneut, auch nicht nach einer Löschung bei Trakt. Sichtungen mit nur Monat/Jahr
  oder ohne Datum bleiben in Taleshelf, weil Trakt einen Zeitpunkt braucht; die Karte nennt ihre
  Zahl.

**Folgenbewertungen und eigene Listen** (seit 17. Dezember 2026, Migration
`202612240002_sync_lists_episode_ratings`) laufen nach den Titeln und vor dem Verlauf als eigener,
wiederholbarer Schritt. Taleshelf merkt sich je Folge (`SyncEpisodeRating`) und je Listeneintrag
(`SyncListLink.base`) den Stand beider Seiten; einseitige Änderungen wandern, gleichzeitige
entscheidet die Konfliktregel, Entfernungen nur mit **Entfernungen übertragen**. Nach einem
Richtungswechsel wandern nur Ergänzungen. Folgenbewertungen gehen in ganzen Punkten an Trakt
(`/sync/ratings`, `/sync/ratings/remove`); Trakt-Wertungen werden nur für Folgen übernommen, die in
Taleshelf als gesehen markiert sind. Listen (`/users/me/lists`) werden über eine bestehende Zuordnung,
sonst über den Namen gepaart; was auf einer Seite fehlt, wird dort privat angelegt (Taleshelf
höchstens 50 Listen mit je 2000 Titeln). Namen und Beschreibungen folgen einseitigen Änderungen.
Ganze Listen werden nie gelöscht: Verschwindet eine Liste auf einer Seite, endet nur die Zuordnung.
Die frühere Option „Fehlende Folgenbewertungen automatisch importieren“ wird zu einem
Folgenbewertungs-Abgleich in Richtung Import. Vorschau und Ergebnis zeigen die Zählungen getrennt.

Gratis-Konten bei Trakt haben Obergrenzen (zum Beispiel für Merkliste und eigene Listen). Lehnt Trakt einen
Schreibvorgang deshalb ab (HTTP 420), bleibt der bisherige Stand dieser Datenart für die
betroffenen Titel erhalten, und der Lauf endet „mit offenen Punkten“ und einem Hinweis. Titel, die
Trakt nicht kennt, werden ebenso behandelt.

Trennen löscht Zugangsdaten und Abgleichsstand; bereits übernommene Daten bleiben auf beiden
Seiten. Wird später ein anderes Trakt-Konto verbunden, beginnt der Abgleich von vorn.

## Development- und Production-Status

Jede Trakt-App startet im Status **Development**:

- Anmelden können nur die Person, der die App gehört, und bis zu 16 eingeladene Personen.
- Jede Redirect-URI ist erlaubt, auch `localhost`. Das reicht zum lokalen Testen.

Für den Betrieb mit allen Nutzern braucht es **Production-Zugang**:

- Trakt vergibt dafür eine eigene Client-ID. Die Development-App bleibt eine Testumgebung.
- Production-Apps erlauben nur `https://`-Redirects auf einer eigenen Domain, kein `localhost`.
- Auf dem Server gehört deshalb die Production-Client-ID in `TRAKT_CLIENT_ID`, lokal die
  Development-Client-ID.

## Token-Erneuerung und Client Secret

Ein Access-Token gilt laut Trakt sieben Tage. Taleshelf erneuert es kurz vor Ablauf, sobald ein
Abruf oder Abgleich ansteht. Refresh-Tokens gelten nur einmal: Jede Erneuerung liefert ein neues
Paar, das Taleshelf sofort speichert. Zwei Erneuerungen für dasselbe Konto laufen nie gleichzeitig
(Redis-Sperre `trakt:refresh:<Konto>`).

**Offen ist, ob die Erneuerung ohne Secret funktioniert.** Die Trakt-Doku sagt, ein Server, der
Tokens selbst tauscht und erneuert, solle beim Anlegen der App ein Secret beantragen und den Grund
nennen. Ob die Erneuerung bei reinen PKCE-Apps auch ohne Secret klappt, ist dort nicht eindeutig
beschrieben.

- **Ohne Secret:** Scheitert die Erneuerung, markiert Taleshelf die Verbindung als abgelaufen. Die
  Karte zeigt dann nach etwa sieben Tagen „Neu verbinden“; Einstellungen und Abgleichsstand
  bleiben erhalten, automatische Abgleiche pausieren bis dahin.
- **Mit Secret:** Für den Dauerbetrieb kann bei Trakt ein Client Secret angefragt und als
  `TRAKT_CLIENT_SECRET` eingetragen werden. Taleshelf schickt es dann bei Token-Tausch, Erneuerung
  und Abmeldung automatisch mit. Weitere Änderungen sind nicht nötig.

Konten, die vor Trakts Umstellung der Anmeldung verbunden wurden, kann Trakt nicht erneuern
(`invalid_grant`, „session not found“). Auch dann hilft einmal neu verbinden.

## Grenzen

- Ein Komplett-Import pro Konto alle zwei Minuten. Solange eine Übertragung offen ist, startet
  kein neuer.
- Ein Abgleich pro Konto gleichzeitig; eine neue Vorschau höchstens alle 15 Sekunden.
- Höchstens 100 eigene Listen und 400 Seiten je Endpunkt. Der komprimierte Abruf darf höchstens
  10 MB groß sein, sonst bittet Taleshelf um den Trakt-Datenexport als Datei.
- Trakt erlaubt pro angemeldetem Konto 500 Lesezugriffe in fünf Minuten und einen
  Schreibvorgang pro Sekunde. Taleshelf schreibt gebündelt (bis zu 100 Einträge je Anfrage) mit
  Pausen. Antwortet Trakt mit 429, wartet Taleshelf die angegebene Zeit und versucht es erneut.

## Marke

Die Trakt-Karte und „Über Taleshelf“ zeigen das offizielle, unveränderte Trakt-Zeichen
(`apps/web/public/brand/trakt-mark.svg`) mit dem verlangten Hinweis, dass Taleshelf Trakt nutzt,
aber nicht von Trakt unterstützt oder zertifiziert wird. Das Zeichen darf nicht umgefärbt,
gedreht oder Teil des Taleshelf-Logos werden.
