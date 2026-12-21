# Bücher

Stand: 23. November 2026 (0.14: mehrere Quellen, Entwürfe, Charaktere und Reihen). Bücher sind
ein eigener Kontext mit eigener API und eigener Oberfläche unter `/books`. Die bestehenden
Film-/TV-Verträge erhalten keine neuen Medientypen.

## Quellen-Architektur (0.14)

Open Library allein liefert für viele (vor allem deutsche) Ausgaben zu wenig: oft weder
Beschreibung noch Cover, teils falsche Themen. Taleshelf verbindet deshalb mehrere **kostenlose**
Quellen und baut daraus einen eigenen, dauerhaften Katalog auf:

```text
Suche/Import/Abgleich ──► BookSources (apps/api/src/books/sources.ts)
                            │  pro Quelle: Adapter (packages/metadata), Redis-Takt + Tagesbudget,
                            │  dauerhafter Antwort-Cache (BookProviderCache), Fehler → Status statt Abbruch
                            ▼
                     normalisierte BookSourceRecords (packages/contracts/src/book-sources.ts)
                            ▼
BookIngestService ──► BookSource-Snapshots je Werk/Ausgabe (mit Ablauf, falls Lizenz es verlangt)
                            ▼
              mergeWork / mergeEdition: Feldprioritäten + freigegebene localFields
                            ▼
     materialisierte Spalten in BookWork/BookEdition + fieldSources (Herkunft je Feld)
```

| `/moderation/books` | Warteschlange offener Vorschläge (Person, Umfang, Zustimmungen, „Bereit“) mit Link zur Vorschlagsseite; gemeldete Buchrezensionen verbergen/abweisen mit protokollierter Begründung. |
| --------------------------------- | ------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| Open Library | keiner | Werk-Identität, Autor:innen, Cover-IDs, Ausgaben | dauerhaft (Daten CC0) |
| Deutsche Nationalbibliothek (SRU) | keiner (`DNB_ENABLED`) | deutsche Ausgaben: Titel, Seiten, Verlag, Format, Reihe/Band, GND-Themen | dauerhaft (CC0 1.0) |
| Hardcover (GraphQL) | `HARDCOVER_API_TOKEN` | Beschreibungen, Reihen + Position, Charakternamen (mit Spoiler-Flag), Genres, Cover, „Gerade beliebt“ | dauerhaft (Katalogdaten ohne Rechtevorbehalt, keine Nutzerdaten) |
| Google Books | `GOOGLE_BOOKS_API_KEY` | Beschreibungen in Ausgabesprache, Seiten, Cover | nur 30 Tage (Google APIs Terms), danach geleert |
| New York Times Books | `NYT_BOOKS_API_KEY` | wöchentliche Bestsellerlisten | nur Cache (12 h frisch, 7 Tage als Ersatz) |

Ohne Schlüssel ist eine Quelle aus; die Oberfläche zeigt das offen („nicht eingerichtet“) und
`GET /api/books/providers` nennt die fehlende Variable. Google Books ohne Schlüssel ist praktisch
nicht nutzbar (geteiltes Kontingent 0) und wird daher gar nicht erst angefragt.

**Ablauf wie bei Filmen:** Suchtreffer, „Gerade beliebt“ und Bestseller verlinken direkt auf
`/books/open/<quelle>/<id>` (bzw. `/books/open/isbn/<isbn>`). Kennt Taleshelf das Buch, geht es sofort
zur Buchseite; sonst wird es einmal aus den Quellen gespeichert (inkl. ISBN-Abfrage bei den übrigen
Quellen) und danach nur noch aus der Datenbank ausgeliefert – auch ohne Anmeldung, wie Filmseiten.
Neue Importe sind auf 60 pro Stunde und Besucher:in begrenzt, zusätzlich zum globalen API-Limit.
Ist ein Buch beim Aufruf älter als 30 Tage, gleicht Taleshelf es nach der Auslieferung im Hintergrund
mit den Quellen ab (höchstens einmal täglich pro Buch, instanzübergreifend per Redis gesperrt).
Lesestand, Bewertung, Rezension und Vorschläge funktionieren auf jeder Buchseite.

**Vorrang:** Quellendaten haben Vorrang. Freigegebene Community-Werte füllen, was keine Quelle
liefert (z. B. Beschreibung, Untertitel, Reihe), und bleiben bei jedem Abgleich gespeichert. Für
nachweislich falsche Quellendaten kann die Moderation einen Vorschlag „mit Vorrang vor den Quellen“
freigeben: Die Felder landen in `lockedFields` und gewinnen dann auch gegen spätere Abgleiche
(inkl. bewusst geleerter Werte). Charaktere werden zusammengeführt: Quellencharaktere bleiben, die
Community ergänzt fehlende Charaktere und leere Beschreibungen; eine Spoiler-Markierung von einer
Seite genügt. **Übersetzungen** (`translations`, Titel + Beschreibung je UI-Sprache) pflegt nur die
Community; die Buchseite zeigt eine Ausgabe in der UI-Sprache zuerst, dann die Übersetzung, dann
die Quellenbeschreibung. Vor 0.14 freigegebene Korrekturen wurden bei der Migration gesperrt, weil
sie damals Vorrang hatten.

**Feldprioritäten** (erste Quelle mit Wert gewinnt; Hardcover ist Hauptquelle):

- Werk: Titel, Untertitel, Beschreibung, Autor:innen, Reihe und Charaktere zuerst Hardcover, dann
  Open Library (bzw. DNB für Reihen); Themen Hardcover → DNB (GND) → Open Library;
  Erstveröffentlichung = frühestes bekanntes Jahr (DNB-Übersetzungsjahre zählen nicht).
- Ausgabe: Titel, Sprache, Verlag, Seiten, Format zuerst DNB, dann Hardcover und Open Library;
  Beschreibung Google → Hardcover. Die Buchseite zeigt die Beschreibung jeweils mit „Quelle: …“.
- Cover: gesperrte/Community-Cover-URL bzw. Hardcover-Cover → Open-Library-Cover-ID → Google.
  Cover-URLs sind nur von bekannten CDNs über HTTPS erlaubt (`bookCoverHosts`), auch in Vorschlägen.
- Suche „Alle Quellen“: Hardcover-Treffer zuerst, dann Open Library, DNB, Google.

**Identität:** Ein Import wird einem bestehenden Werk zugeordnet über (1) einen bekannten
Quellen-Link, (2) die Werk-ID der Quelle (Open-Library-Werk, Hardcover-Buch), (3) die
Open-Library-ID oder (4) eine bekannte ISBN. Sonst entsteht ein neues Werk. Eine ISBN, die einer
Ausgabe eines anderen Werks gehört, wird nie umgehängt; ein Quellen-Link bleibt bei seinem Werk.
Beim Import wird nie über Werke hinweg zusammengeführt. Eindeutige Dubletten (gleicher Titel samt
Untertitel, dieselben Autor:innen, höchstens ein Open-Library-Werk, passendes Jahr und passender Band)
führt seit 17. Dezember 2026 ein Lauf alle sechs Stunden mit den Prüfungen der manuellen
Zusammenführung zusammen; alles mit Konflikt bleibt für Admins unter „Mögliche Dubletten“
(siehe [Roadmap](ROADMAP.md)).

**Revisionen:** Die Re-Materialisierung erhöht die Revision nur, wenn sich ein sichtbarer Wert
ändert (jsonb-stabiler Vergleich). Offene Vorschläge bleiben so bei reinen Abgleichen gültig.

**Lizenzbedingtes Ablaufen:** Google-Snapshots haben `expiresAt` (30 Tage). Stündlich werden
höchstens 200 abgelaufene Snapshots geleert (der Link bleibt für einen späteren Abgleich) und
die betroffenen Werke neu berechnet. Bis 0.13 importierte Werke ohne Snapshot nutzen ihr
`providerData` weiter als Open-Library-Quelle.

**Erweiterungspunkt (z. B. ISBNdb):** Ein neuer Anbieter braucht einen Adapter in
`packages/metadata` (Funktionen `isbn`, `record`, optional `search`, Ausgabe `BookSourceRecord`),
einen Eintrag in `bookProviders`, `BOOK_LIMITS`, `BOOK_STORAGE`, den Feldprioritäten und dem
CHECK-Constraint von `BookSource.provider`. ISBNdb (ab 14,99 $/Monat) und API.market sind
bewusst **nicht** eingebaut, solange es wirtschaftlich nicht trägt; der Pfad ist vorbereitet.

## Lesebibliothek, Buchlisten und Leseziele (0.15)

Der Profil-Reiter „Bücher“ und `/books/library` verwenden dieselbe Bibliotheks-Oberfläche wie Filme
und Serien (`BookShelf`): Suche, Status-Navigation mit Zählern, Favoriten, eigene Buchlisten,
Sortierung (zuletzt geändert, Titel, Bewertung, gelesene Seiten, Beginn, Ende, hinzugefügt),
maximale Seitenzahl, Tabelle oder Raster, nach Status gruppiert. Andere sehen nur, was Profil,
Bibliotheksbereich und Eintrag freigeben; Notizen nie.

- **Buchlisten** (`BookList`, `BookListItem`) sind ein eigener Kontext neben Film-/TV-Listen:
  Name, Beschreibung, Sichtbarkeit (Start: privat), optional nummerierte Rangliste, bis 100 Listen
  und 1.000 Bücher je Liste. Es gilt die strengste Freigabe aus Profil, Bereich „Listen“ und Liste.
  Auf jeder Buchseite fügt „Auf Liste“ das Buch hinzu oder entfernt es.
- **Leseziele** (`BookGoal`): Bücher oder Seiten in einem Zeitraum. Der Fortschritt wird immer aus
  abgeschlossenen Einträgen mit Enddatum im Zeitraum berechnet (Seiten: Gesamtseiten), nie von Hand
  gesetzt. Die Karte zeigt zusätzlich die Planlinie (gleichmäßiges Tempo bis heute). Andere sehen
  nur Ziele, die sie sehen dürfen, und nur Fortschritt aus Einträgen, die sie sehen dürfen.

## Hardcover-Kontoverbindung (0.15)

Unter Einstellungen → Verbindungen verbinden Leser:innen ihr eigenes Hardcover-Konto per OAuth
(vertraulicher Client mit PKCE S256, `state` an das angemeldete Taleshelf-Konto gebunden,
Issuer-Prüfung `https://api.hardcover.app`). Access- und Refresh-Token liegen AES-256-GCM-
verschlüsselt (Schlüssel `SESSION_ENCRYPTION_KEY`) in `HardcoverConnection`; „Trennen“ widerruft
sie bei Hardcover und löscht sie. Ein Hardcover-Konto kann nur mit einem Taleshelf-Konto verbunden
sein. Angefragte Scopes: `read:me:content`, `read:me:roles`, `read:library`, `read:catalog:data`,
`write:library`, `write:reviews`, `read:lists`, `write:lists`, `read:goals`, `write:goals`,
`read:social`, `write:social`, `offline_access`.

| Einstellung                                           | Wirkung                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Abgleich: Aus / Nur importieren / In beide Richtungen | Aus behält die Verbindung ohne Sync. Import: Hardcover → Taleshelf. Zwei-Wege: zusätzlich Taleshelf → Hardcover.                                                                                                                                                                               |
| Zeitpunkt: Automatisch / Nur manuell                  | Automatisch im gewählten Abstand von 1, 3, 6, 12 oder 24 Stunden (Standard 6; API-Prozess, alle 10 Minuten bis zu 5 fällige Konten, instanzübergreifend gesperrt); manuell höchstens alle 2 Minuten.                                                                                           |
| Rezensionen, Listen, Leseziele, Follows               | einzeln abschaltbar; Bibliothek, Status, Wertung, Fortschritt und Lesedaten immer.                                                                                                                                                                                                             |
| Hardcover-Abzeichen                                   | Jedes verbundene Konto: „Hardcover-Leser:in“; Supporter-Abo (`pro`): „Hardcover-Supporter“; jede Rolle außer den Standardrollen `""`/`appender` (z. B. `librarian`, `editor`, `book_mapper`): „Hardcover-Bibliothekar:in“; `hardcover_admin`: „Hardcover-Team“. Standardmäßig an, abschaltbar. |

**Abbildung:** Status Want to Read/Currently Reading/Read/Paused/Did Not Finish ↔ Geplant/Lese
ich/Gelesen/Pausiert/Abgebrochen („Ignored“ wird übersprungen, „Erneut lesen“ wird zu Currently
Reading). Wertung 0,5–5 Sterne ↔ 1–100 (×20, zurück auf halbe Sterne gerundet). Fortschritt und
Lesedaten über den neuesten Hardcover-Lesedurchgang; Neulesen über `read_count`. Die Ausgabe wird
per ISBN zugeordnet. Bücher, die Taleshelf noch nicht kennt, werden aus den mitgelieferten
Hardcover-Buchdaten gespeichert (keine zusätzlichen Katalogabfragen).

**Konflikte:** Pro Eintrag merkt sich Taleshelf den Zeitpunkt des letzten Syncs
(`hardcoverSyncedAt` = `updatedAt` nach dem Sync, per SQL ohne `@updatedAt`). Geändert hat sich,
was danach bearbeitet wurde; sind beide Seiten geändert, gewinnt die neuere Änderung.
Löschungen von Bibliothekseinträgen, Rezensionen, Listen und Zielen werden **nicht** übertragen.
Listeneinträge und Follows werden mit dem Stand des letzten Syncs verglichen
(`hardcoverSnapshot`, `followSnapshot`), sodass Hinzufügen und Entfernen auf beiden Seiten
übernommen werden. Hardcovers automatische Liste „Owned“ wird übersprungen.

**Datenschutz:** Importierte Einträge, Listen und Rezensionen starten in Taleshelf privat;
importierte Rezensionen sind Entwürfe. Nach Hardcover gehen nur veröffentlichte Rezensionen mit öffentlicher Profil-, Bibliotheks-, Eintrags- und Rezensionsfreigabe. Neue Einträge werden mit der Taleshelf-Sichtbarkeit (öffentlich/Freund:innen/privat → Public/Followers/Private) übertragen. Private Notizen verlassen Taleshelf nie. Follows werden nur zwischen Personen gespiegelt,
die beide Hardcover verbunden und Follows nicht abgeschaltet haben; Blocks verhindern sie. Status,
Rezensionen oder Bibliotheken anderer Hardcover-Nutzer:innen importiert Taleshelf nicht (Hardcover-
API-Bedingungen). Kontoexport enthält Listen, Ziele und die Verbindung ohne Tokens.

**Grenzen eines Laufs:** bis 2.000 Bibliothekseinträge lesen, 100 geänderte Einträge schreiben,
50 Listen mit je 500 Büchern, 50 Ziele, 1.000 Follows; Anfragen im Abstand von 1,1 s und höchstens
400 je Lauf (Hardcover: 60/min). Was übrig bleibt, folgt im nächsten Lauf (`PARTIAL`).

| Methode / Pfad                                                                           | Zweck                                                                   |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `GET /books/hardcover`                                                                   | Verbindungsstatus, Einstellungen, letzter Sync.                         |
| `GET /books/hardcover/connect`                                                           | Startet OAuth und leitet zu Hardcover weiter.                           |
| `GET /books/hardcover/callback`                                                          | Redirect-Ziel; leitet nach `/settings?section=connections&hardcover=…`. |
| `PUT /books/hardcover`                                                                   | Einstellungen speichern.                                                |
| `POST /books/hardcover/sync`                                                             | Manuellen Sync im Hintergrund starten (202).                            |
| `DELETE /books/hardcover`                                                                | Trennen, Tokens widerrufen; Taleshelf-Daten bleiben.                    |
| `GET/POST /books/lists`, `GET/PUT/DELETE /books/lists/:id`                               | Eigene Buchlisten.                                                      |
| `PUT/DELETE /books/lists/:id/books/:bookId`                                              | Buch auf eine Liste setzen bzw. entfernen.                              |
| `GET /books/users/:handle/lists`, `GET /books/:id/lists`                                 | Sichtbare Listen einer Person; eigene Listen mit „enthält dieses Buch“. |
| `GET/POST /books/goals`, `PUT/DELETE /books/goals/:id`, `GET /books/users/:handle/goals` | Leseziele.                                                              |
| `GET /books/library/facets`, `GET /books/users/:handle/library/facets`                   | Zähler je Status und Favoriten.                                         |
| `GET /books/library/index`, `POST /books/library/bulk`, `PUT /books/:id/favorite`        | Kompakter Bibliotheksindex, mehrere Bücher markieren, Herz ohne Status. |

## Bearbeiten-Seite und Prüfung (0.16)

**Bearbeiten:** „Korrektur vorschlagen“ öffnet `/books/<id>/edit` statt eines Dialogs. Tabs:
Allgemein (Titel, Untertitel, Autor:innen, Jahr, Reihe/Band, Beschreibung), Details
(Originaltitel, Originalsprache, Zielgruppe, Themen, Inhaltshinweise, Auszeichnungen, Cover),
Charaktere, Übersetzungen, Ausgaben (bestehende ändern, neue mit ISBN ergänzen), „Meine
Änderungen“ (Vorher/Nachher je Feld) und Vorschau (die Buchseite, wie sie nach dem
Veröffentlichen aussähe, Änderungen markiert). Jedes Feld zeigt seine Herkunft und lässt sich
einzeln zurücksetzen. Liefert eine Quelle das Feld, gilt ein Community-Wert nur als Lückenfüller,
außer die Person beantragt ausdrücklich Vorrang („Quelle ist falsch“); die Vorschau und der Diff
zeigen das als „Quelle hat Vorrang“ bzw. „Vorrang beantragt“.

**Änderungssatz:** Alles landet in einem `EDIT_BOOK`-Vorschlag je Buch und Person
(`work` als Teil-Patch, `editions[]`, `newEditions[]`, `override[]`, `reason`). „Entwurf
speichern“ ändert offiziell nichts; die Seite lädt den Entwurf beim nächsten Besuch. Diff und
Vorschau rechnen gegen den aktuellen Katalog (`web/src/lib/book-changes.ts`), deshalb prüft
`EDIT_BOOK` keine `baseRevision` – Hintergrund-Aktualisierungen machen Entwürfe nicht ungültig.
Ältere Arten (`EDIT_WORK`, `EDIT_EDITION`, `ADD_EDITION`) werden für Diff und Vorschau als
Änderungssatz gelesen; neue Bücher (`CREATE`) zeigen die eingereichten Felder.

**Prüfung wie ein Pull Request:** Eingereichte Vorschläge haben unter `/books/proposals/<id>`
eine eigene Seite: Änderungen (Diff), Vorschau, Verlauf, wer vorschlägt (dabei seit,
Vorschläge gesamt/übernommen/abgelehnt, Buch- und Filmrezensionen, Community-Beiträge,
Bibliothekseinträge) und der Freigabestand. Moderation und Admins stimmen zu, bitten um
Änderungen oder lehnen ab (die beiden letzten mit Kommentar, den die Person sieht). Regel
(`BOOK_PROPOSAL_RULE`): **zwei Zustimmungen aus Moderation/Admin oder eine Admin-Zustimmung**;
Ablehnungen brauchen dasselbe Gewicht. „Änderungen anfragen“ gibt den Vorschlag sofort als
`CHANGES_REQUESTED` zurück. Bearbeitet die Person einen eingereichten Vorschlag, steigt seine
Revision, und alle bisherigen Stimmen zählen nicht mehr (sie bleiben im Verlauf als „Ältere
Fassung“). Eigene Vorschläge prüfen immer andere. Sind genug Zustimmungen da, veröffentlicht
eine Moderatorin, ein Moderator oder ein Admin („Jetzt veröffentlichen“); erst dann werden die
Werte offiziell. Die einreichende Person bekommt eine In-App-Benachrichtigung
(`BOOK_PROPOSAL`: veröffentlicht, Änderungen angefragt, abgelehnt; in den
Benachrichtigungseinstellungen abschaltbar, keine E-Mail).

Moderator:innen schreiben Vorschläge nicht mehr selbst um; `decision` mit `payload` wird mit
400 abgelehnt. `decision` bleibt als Kurzweg erhalten und zählt als Stimme (bei erreichter Regel
wird direkt veröffentlicht).

## Übersetzungen, Listenfelder, Charaktere und eigene Cover (0.17)

**Übersetzungen** gibt es für jeden Text des Werks und jede UI-Sprache: Titel, Untertitel,
Reihenname, Beschreibung, Themen, Inhaltshinweise, Auszeichnungen und je Charakter Name und
Beschreibung (zugeordnet über den Originalnamen; Umbenennen im Editor zieht die Übersetzungen
mit). Leere Felder fallen auf das Original zurück; der Editor zeigt das Original neben jedem
Feld und kann Listen des Originals als Ausgangspunkt übernehmen. Vor 0.17 gespeicherte
Übersetzungen (nur Titel/Beschreibung) bleiben gültig, die neuen Felder haben Standardwerte.
`localizeBook` (Web) wendet die Übersetzung der UI-Sprache auf Buchseite und Vorschau an; Titel
und Beschreibung behalten ihre Reihenfolge (Ausgabe in der Lesesprache zuerst).

**Listenfelder** (Autor:innen, Themen, Inhaltshinweise, Auszeichnungen, Verlage, ISBNs) sind
Chips mit Entfernen-Knopf; Hinzufügen und Bearbeiten öffnen einen Dialog mit Eingabe (Enter,
eingefügte Listen werden getrennt), Sortieren, Korrigieren und – bei Themen und
Inhaltshinweisen – Vorschlägen. ISBNs werden beim Hinzufügen geprüft und normalisiert.

**Charaktere** werden als Karten gepflegt und in einem Dialog bearbeitet: Name, Beschreibung
als richtiges Textfeld mit Knopf „Als Spoiler markieren“ für ausgewählte Wörter
(`||so||`, mit Vorschau) und Schalter „Der ganze Charakter ist ein Spoiler“. Auf der Buchseite
sind markierte Stellen unscharf, bis man sie anklickt; Spoiler-Charaktere bleiben wie bisher
hinter „weitere anzeigen“.

**Eigene Cover:** Im Editor (Werk und Ausgaben, auch beim Vorschlagen neuer Bücher) lässt sich
ein Bild hochladen. Der Browser schneidet auf 2:3 zu und skaliert auf 600×900 (WebP, sonst
JPEG). `POST /api/books/covers` (Rohdaten, höchstens 1,5 MB, 150–3000 px, 20 je Konto und Tag)
speichert es in `BookCoverUpload` und liefert die Adresse `/api/books/covers/<id>`, die wie eine
Cover-URL im Vorschlag steht. Unveröffentlicht liefert `GET /api/books/covers/:id` das Bild nur
der hochladenden Person und der Moderation (`no-store`); Vorschläge dürfen nur eigene oder
bereits öffentliche Uploads verwenden. Beim Veröffentlichen werden die verwendeten Uploads
öffentlich (unveränderlich, ein Jahr Cache). Eigene unveröffentlichte Uploads, die älter als
30 Tage sind und in keinem offenen Vorschlag stehen, löscht der nächste Upload. Nach einer
Kontolöschung bleiben veröffentlichte Cover im Katalog (ohne Verweis auf die Person). Der
Buchexport listet die eigenen Uploads.

## Autorenseiten, Verlauf, Wiederherstellen und Charakterbilder (0.18)

**Autorenseiten** (`/books/authors/<id>`): Jede Person aus den Autorennamen eines Werks bekommt
eine Seite (`BookAuthor`, verknüpft über `BookWorkAuthor` per normalisiertem Namen,
`authorKey()`; die Migration hat bestehende Werke zurückgefüllt, jede Materialisierung eines
Werks hält die Verknüpfung aktuell). Hardcover liefert, wo es die Person unter genau diesem
Namen kennt, Biografie, Bild, Lebensdaten und Ort (höchstens alle 30 Tage abgefragt, im
Quellen-Cache, Hardcover-ID nur einmal vergeben). Sonst zeigt die Seite nur den Namen. Die
Community ergänzt Foto (Upload 3:4), Biografie, Biografie-Übersetzungen, Lebensdaten, Ort und
Website über `EDIT_AUTHOR`-Vorschläge mit derselben Prüfung; Hardcover-Werte bleiben vorne,
außer Vorrang wird beantragt. Die Seite zeigt alle verknüpften Werke und – auf Knopfdruck –
weitere Bücher der Person bei den Quellen (`GET /books/authors/:id/candidates`: externe Suche
nach dem Namen, nur Treffer mit exakt passendem Autornamen). „Hinzufügen“ importiert das Buch
(per ISBN, wo bekannt), die Verknüpfung entsteht automatisch über den Namen. Buchseiten
verlinken ihre Autor:innen.

**Begründung immer:** Jede Prüfung (auch Zustimmen) und jedes Veröffentlichen braucht eine
Begründung (mindestens 5 Zeichen); das Veröffentlichen speichert sie als `decisionReason`.

**Verlauf** (`GET /books/:id/history`, `GET /books/authors/:id/history`, Reiter „Verlauf“):
veröffentlichte Änderungen mit Art, geänderten Feldern, vorschlagender Person (Name),
Begründung, den zählenden Prüfungen (nur Rolle, kein Name) und der Veröffentlichungs-Begründung.
Buchseiten zeigen „Zuletzt geändert“ im Faktenblatt.

**Eine Version zurück:** Vor jedem Veröffentlichen speichert Taleshelf den Community-Stand
(`snapshot`: lokale Felder und Sperren von Werk und Ausgaben bzw. Autor:in, dazu neu angelegte
Ausgaben). Die jeweils letzte veröffentlichte Änderung eines Buchs oder einer Autorenseite kann
die Moderation mit Begründung zurücknehmen lassen (`POST
/moderation/books/contributions/:id/restore`): Das erzeugt einen `RESTORE`-Vorschlag, der wie
jeder andere geprüft wird (zwei Moderator:innen oder ein Admin, nie von der beantragenden
Person). Beim Veröffentlichen werden die gespeicherten Werte zurückgeschrieben, angelegte
Ausgaben ohne Leseeinträge entfernt und die Änderung als `revertedAt` markiert. Ältere
Änderungen und neue Bücher (`CREATE`) lassen sich nicht zurücknehmen.

**Charakterbilder:** Charaktere haben ein optionales Bild (Upload quadratisch zugeschnitten
oder Link von den bekannten Cover-Hosts), das mit dem Vorschlag geprüft und beim Veröffentlichen
öffentlich wird. `BookCoverUpload.kind` unterscheidet Cover, Charakter- und Autorenbilder.

**Charakterrollen (wie AniList):** Protagonist:in, weibliche/männliche Hauptrolle,
Hauptcharakter, Antagonist:in, Nebencharakter, Randfigur, nur erwähnt (`characterRoles`). Hardcover
liefert nur „nur erwähnt“ (`only_mentioned`), dazu Reihenfolge und – wo vorhanden – die
Charakter-Biografie als Beschreibung; alle anderen Rollen setzt die Community im Charakter-Dialog.
Eine Community-Rolle gewinnt beim Zusammenführen. Die Buchseite zeigt Charaktere als Kacheln
(Bild, Name, Beschreibung, Rolle), sortiert nach Rolle, mit Filter Hauptcharaktere/
Nebencharaktere/nur erwähnt.

**Autor:innen als Favoriten:** Auf Autorenseiten gibt es das Herz wie bei Personen
(`FavoriteKind.AUTHOR`, `externalId` = ID der Autorenseite). Favoriten-Tab und Profilübersicht
zeigen sie als „Lieblingsautor:innen“; ein neues Foto der Autorenseite wird in den Favoriten
übernommen.

**Weitere Änderungen:** Neue Leseeinträge sind standardmäßig öffentlich (begrenzt durch Profil-
und Bibliotheks-Freigabe; Notizen bleiben privat; eingeschränkte Konten speichern neue Einträge
privat; Hardcover-Importe bleiben privat). Quellen werden pro Anbieter zusammengefasst
angezeigt. In der Ausgabenliste trägt die eigene Ausgabe den Lesestand („Du liest diese
Ausgabe“) statt „Diese Ausgabe lesen“. DNB-Titel verlieren MARC-Nichtsortier-Steuerzeichen.

## Reihen, ähnliche Bücher und Hardcover zuerst (0.19)

**Reihen:** Hardcover-Bücher bringen `featured_book_series` (Position, Reihen-ID, Zahl der
Hauptbände) und `cached_similar_book_ids` mit; der Quellen-Snapshot speichert beides als
`related` (`seriesId` `s<id>`, `seriesTotal`, `similar` als `b<id>`). Ältere Snapshots ohne
`related` werden beim Öffnen einmal am Tag je Werk im Hintergrund neu geladen (Cache-Schlüssel
`record:v2:`/`isbn:v2:`). `BookDetail.seriesRef` führt zur Reihenseite
(`GET /books/series/:id?language=`, `/books/series/<id>`): Bände in Lesereihenfolge, ganze
Positionen sind Hauptbände (`primary`). Mehrere Bücher auf derselben Position (Übersetzungen,
Doppelungen) werden auf das meistgelesene (`users_count`) reduziert. Bekannte Bücher öffnen
direkt, andere über `/books/open/hardcover/<id>` (Import beim Öffnen).

**Ähnliche Bücher** (`GET /books/:id/similar?language=`): bis zu 12 Bücher aus Hardcovers
`cached_similar_book_ids`, in einer Abfrage geladen und im Quellen-Cache gehalten.

**Autorenseiten:** `GET /books/authors/:id/hardcover?language=` liefert alle Bücher der Person
bei Hardcover (`contributions` nach `author_id`) und ihre Reihen (`series` nach `author_id`) als
`BookAuthorCatalog`. Die Autorenseite zeigt sie in den Reitern „Werke“ und „Reihen“.

**Hardcover zuerst:** Die externe Suche fragt Open Library nur, wenn Hardcover nicht antwortet
oder weniger als 8 Treffer liefert (`OPEN_LIBRARY_FALLBACK`); sonst meldet die Suche Open Library
als „übersprungen“. Grund: Open Library ist nach eigenen Regeln kein Daten-Backend für Dritte.
Hardcover-Treffer werden neu gereiht (`rankHardcoverHits`): Treffer innerhalb von 2 % der besten
Textrelevanz (`text_match`) gelten als gleich relevant und folgen der Leserzahl
(`users_count`); Teilbände (gebrochene Reihenposition) zählen ein Zehntel, Sammelbände 30 %.
Die Ergebnisliste verschränkt die Quellen im Muster Hardcover, Hardcover, Hardcover, DNB, Open
Library; Treffer mit gemeinsamer ISBN oder gleichem Titel/Autor werden zusammengeführt.

**DNB nur für Deutschland:** Die Textsuche fragt die DNB nur, wenn das Konto
`User.streamingRegion = 'DE'` hat; ohne gewähltes Land (und abgemeldet) entscheidet die
Oberflächensprache `de`. Ergänzende Treffer von DNB und Open Library ohne gemeinsame ISBN mit einem Hardcover-Treffer brauchen eine Autor:in, ein nicht zukünftiges Erscheinungsjahr und alle Suchwörter in Titel, Untertitel oder Autor (`supplementWorthShowing`): Die DNB liefert neueste Einträge zuerst, darunter Malsets, Puzzles und Ankündigungen; Open Libraries Volltextsuche trifft auch Beschreibungen. ISBN-Suchen und ISBN-Abgleiche fragen die DNB immer. Hardcover-Bücher
bringen die ISBN ihrer meistgelesenen deutschen Ausgabe mit (`related.germanIsbn`, Alias
`german: editions(...)` in derselben Abfrage); der Import gleicht sie bei allen Quellen ab, so
landet die deutsche Ausgabe samt DNB-Daten in den Ausgaben. Cache-Schlüssel dafür:
Hardcover `isbn:v3:`/`record:v3:`, DNB `isbn:v2:`/`record:v2:` (Texte als NFC), Suche `search:v2:`.

**Oberfläche:** Quellenmarken sind Logos (`/brand/hardcover.svg`, `/brand/openlibrary.png`,
`/brand/dnb.png`, jeweils die offizielle Bildmarke als reine Herkunftskennzeichnung). Die Suche
nennt nur befragte Quellen; nicht eingerichtete oder übersprungene Quellen und
Konfigurationshinweise erscheinen nicht, „gerade nicht erreichbar“ schon. Google Books ist aus
Oberfläche, Suche und Abgleich genommen (`BookSources.active()`); Adapter und Konfiguration
bleiben im Backend.

**DMCA:** Hardcover verlangt für öffentlich gezeigte Bilder eine Takedown-Seite. `/copyright`
beschreibt Meldung (Werk, Fundstelle, Kontakt, Gutgläubigkeit, Richtigkeit, Unterschrift),
Entfernung bzw. Ausblenden externer Bilder, Weiterleitung an die Quelle, Gegendarstellung und
Wiederholungsfälle; Kontakt aus `LEGAL_*`.

## Ausgaben, Vorschläge im Support, Charakter-Sprachen (0.19)

**Ausgaben von Hardcover:** Beim Import und beim Quellenabgleich holt Taleshelf zu jedem
Hardcover-Buch dessen Ausgabenliste (`editions` nach `book_id`, ohne von Hardcover
zusammengeführte Dubletten, `users_count` absteigend, höchstens 40) in einer Abfrage
(`hardcoverEditions`, Cache-Schlüssel `editions:<id>`, Metadaten-Frist). Jede Ausgabe wird ein
Editionsdatensatz desselben Werks (`e<id>`). Der Buchdatensatz notiert die Zahl
(`related.editions`); Snapshots ohne diese Angabe werden beim Öffnen einmal im Hintergrund
ergänzt. Der ISBN-Abgleich bei anderen Quellen bleibt begrenzt (Haupt-ISBN, deutsche Ausgabe;
beim Abgleich die ersten drei Ausgaben).

**Vorschläge als Support-Tickets:** Jeder eingereichte Vorschlag ist ein Ticket
(`kind = SUPPORT`, `category = BOOK_PROPOSAL`, `targetKind = BOOK_PROPOSAL`,
`sourceKey = book-proposal:<id>`, anfragende Person = einreichende Person;
`syncProposalTicket`). Status: in Prüfung `OPEN`, Änderungen angefordert `WAITING`,
veröffentlicht `RESOLVED`, abgelehnt/zurückgezogen `CLOSED`; Einreichen, neue Revisionen,
Prüfungen (mit Rolle und Kommentar), Veröffentlichung und Rückzug stehen im Ticketverlauf.
Entwürfe bleiben privat und haben kein Ticket. Das Staff-Panel zeigt Buch, Begründung und alle
Bilder des Vorschlags (Uploads und verlinkte Bilder, `proposalImages`) mit dem Link zur Prüfseite;
geprüft und freigegeben wird weiterhin in Taleshelf. Migration
`202611290001_book_proposal_tickets` trägt Tickets für offene Vorschläge nach. Ein Fehler beim
Ticket blockiert den Vorschlag nie (Log-Warnung).

**Eigene Vorschläge:** Moderator:innen prüfen nie eigene Vorschläge. Admins dürfen es; ihre
Zustimmung zählt (`tally`) und reicht wie jede Admin-Freigabe.

**Bilder in der Prüfung:** Die Änderungsansicht zeigt Charakterbilder als Vorschau neben dem
Charakter, Cover und Autorenfotos als Bild; alle öffnen in voller Größe. Unveröffentlichte
Uploads sehen nur die hochladende Person und die Moderation.

**Charaktere je Sprache:** Der Charakter-Dialog der Bearbeiten-Seite hat Reiter „Original“ und
je Oberflächensprache. Name und Beschreibung je Sprache landen in
`translations[<sprache>].characters` (über den Originalnamen zugeordnet; Umbenennen und Löschen
nehmen die Übersetzungen mit). Rolle, Bild und Spoiler gelten für alle Sprachen.

**Coverleisten** (`ScrollStrip`): Reihe und ähnliche Bücher ohne Browser-Scrollbar, mit
Pfeiltasten (nur wo es weitergeht, nicht auf Touch-Geräten), Ziehen mit der Maus (ein Ziehen
öffnet kein Buch) und weichen Rändern.

## Favoriten ohne Status, Schnellaktionen und Reihen (12. Dezember 2026)

Migrationen `202612150001_book_favorites_series`, `202612150002_book_series_favorite_ids` und
`202612150003_favorites_layout_grants` (Schreibrecht der App-Rolle auf `User.favoritesLayout`).

**Favorit unabhängig vom Lesestand:** `BookEntry.status` ist nullbar. Ein Eintrag ohne Status
ist ein reiner Favorit (Check `BookEntry_status_or_favorite`: Status gesetzt oder Favorit ohne
Enddatum). Das Herz auf einem Buch, das noch nicht in der Bibliothek ist, legt einen solchen
Eintrag an (`PUT /books/:id/favorite {favorite}`) statt „Geplant“; das Herz wieder lösen löscht
ihn. Reine Favoriten erscheinen in der Lesebibliothek nur unter „Favoriten“ (eigene Gruppe
„Nur Favorit“), zählen in keiner Statusgruppe und in keiner Lesestatistik, in den Favoriten aber
schon. Der Goodreads-Export führt sie als `to-read`, der Hardcover-Abgleich überträgt sie nicht.
Der Editor hat dafür die Option „Kein Status (nur Favorit)“; ohne Status und ohne Herz entfernt
Speichern den Eintrag.

**Schnellaktionen:** Buchseite (Geplant / Lese ich / Gelesen / Bearbeiten neben dem Herz) und
Cover in Regalen, Reihe und „Ähnliche Bücher“ (beim Überfahren, wie bei Filmen: Herz oben rechts,
Status-Knöpfe und Stift für den globalen Editor). Ein Status aus der Leiste nutzt
`POST /books/library/bulk` mit einem Buch und setzt bei „Gelesen“ das heutige Enddatum;
„Geplant“ auf einem Buch mit weiterem Status öffnet stattdessen den Editor, damit nichts still
verloren geht. Externe Treffer werden vorher über `GET /books/resolve/...` übernommen.
`GET /books/library/index` liefert dafür kompakt Status, Herz und Revision aller eigenen Einträge.

**Mehrere Bücher auf einmal:** `POST /books/library/bulk {bookIds (1–100), status, date, dated,
language}` antwortet mit `{created, updated, unchanged}`. Bestehende Einträge wechseln den Status
(„Gelesen“ setzt bekannte Gesamtseiten, ein Enddatum nur mit `dated` und nur, wenn keines
existiert; „Neu lesen“ aus „Gelesen“ zählt hoch), neue starten privat bzw. mit der
Standardfreigabe und mit der Standardausgabe (siehe unten).

**Reihen:** Auf der Reihenseite lässt sich die ganze Reihe als Favorit markieren
(`FavoriteKind.BOOK_SERIES`, `externalId` = `s<Hardcover-Reihen-ID>`, Snapshot mit Name,
Cover des ersten Hauptbands und Autor:in). „Bände markieren“ öffnet eine Auswahl (vorausgewählt:
Hauptbände ohne den gewählten Status; Schnellwahl Alle Hauptbände / Alle / Keine), Status
„Gelesen“ oder „Geplant“ und optional ein heutiges Enddatum. Unbekannte Bände werden zu zweit
importiert (mit Fortschritt), dann in einem Bulk-Aufruf gespeichert. Ohne Datum, weil
nachgetragene Reihen meist kein bekanntes Lesedatum haben.

**Standardausgabe:** `preferredEdition` (Verträge) wählt für neue Einträge und den Editor: zuerst
eine Ausgabe in der eigenen Sprache, sonst in der Originalsprache (Werk, sonst Referenzausgabe);
bei Japanisch, Koreanisch und Chinesisch gilt Englisch als Original (Light Novels, Manga).
Innerhalb der Sprache gewinnt eine Ausgabe mit Seitenzahl, dann Druck vor E-Book vor Hörbuch,
dann die Referenzausgabe (`referenceEditionId` in `GET /books/:id`: die Standardausgabe von
Hardcover, `default_physical_edition`).

**Schnellerer Import:** Ein neues Buch speichert Taleshelf jetzt, sobald Hardcover-Datensatz und
Ausgabenliste da sind (Hardcover-Takt 1,1 s je Abfrage). Die ISBN-Querabfragen bei DNB und
Open Library liefen vorher seriell davor (rund 4 s) und laufen jetzt im Hintergrund
(`BookIngestService.complete`); die Buchseite fragt in den ersten 20 Sekunden nach dem Import
alle 4 Sekunden nach Ergänzungen. Der Quellenabgleich (`sync`) bleibt vollständig.

**Favoriten auf dem Profil:** `User.favoritesLayout` (`{blocks:[{id,visible}]}`, Blöcke Filme,
Serien, Bücher, Buchreihen, Personen, Charaktere, Autor:innen, Firmen) bestimmt Reihenfolge und
Sichtbarkeit der Favoriten-Blöcke in der Profilübersicht; Einstellungen → Darstellung mit
„Standard“. Der Favoriten-Tab zeigt immer alles. Gespeichert über `PATCH /me/preferences`.
Der Schalter „Platzierungen zeigen“ im Favoriten-Tab (`favoritesLayout.ranked`) nummeriert alle
Abschnitte nach der eigenen Reihenfolge, die ersten zehn Plätze in Akzentfarbe; er gilt für alle,
die das Profil sehen, und ist beim Sortieren ausgeblendet.

## Datenmodell

`BookWork` bezeichnet ein Werk, `BookEdition` dessen Ausgabe mit Sprache, Verlag,
Seitenzahl, Format und ISBN. `BookIsbn` normalisiert geprüfte ISBN-10 auf ISBN-13 und
sichert katalogweite Eindeutigkeit. Ein persönlicher `BookEntry` gehört einem Konto
und Werk; ein zusammengesetzter Fremdschlüssel verhindert eine fremde Ausgabe.

Quellen-Snapshots (`BookSource`) und freigegebene `localFields` bleiben getrennt. Die validierte Kombination
materialisiert Metadaten für lokale Abfragen (Quellen zuerst, Community füllt Lücken, gesperrte
Felder gewinnen). Fehlende Angaben bleiben leer/null. Revisionen verhindern
das Überschreiben paralleler Änderungen. `BookCoverUpload` hält hochgeladene Cover (siehe oben). `BookContributionReview` speichert jede Stimme mit der
Revision des Vorschlags, für die sie abgegeben wurde; `Notification.bookContributionId` und
`proposalEvent` verknüpfen Benachrichtigungen mit dem Vorschlag. ISBN-Konflikte verlangen redaktionelle Klärung;
automatisches Zusammenführen gibt es nicht.

Der Kontext ist bewusst getrennt vom aktuellen `Media`-Aggregat: dessen Verträge setzen
TMDB, Film-Laufzeiten, Staffeln und Streaming voraus. Eine gemeinsame Oberfläche kann
später die unabhängigen Kartenverträge kombinieren. Film-/TV-Statistiken zählen keine Bücher.

## Cache und externe Last

| Ressource                        | Frisch     | Bei Fehler noch nutzbar |
| -------------------------------- | ---------- | ----------------------- |
| Suchantwort                      | 24 Stunden | bis 7 Tage nach Abruf   |
| Werk / Ausgabe / Zusammenfassung | 30 Tage    | bis 365 Tage nach Abruf |
| Leere Suche                      | 1 Stunde   | bis 24 Stunden          |
| Tatsächliches HTTP-404           | 6 Stunden  | bis 24 Stunden          |

Antworten liegen dauerhaft in PostgreSQL. Schlüssel enthalten Ressource, Sprache, Seite
und Schemaversion; Suchtexte werden normalisiert und gehasht. Redis bündelt gleiche
Abrufe instanzübergreifend. Bei laufendem Abruf wird ein alter Wert sofort ausgeliefert;
ohne alten Wert wird höchstens drei Sekunden gewartet, danach 503.

Je Quelle begrenzt ein gemeinsamer Redis-Slot den Takt: Open Library **eine Anfrage je
1.250 ms**, DNB 1.000 ms, Google 1.000 ms, Hardcover 1.100 ms (Plan: 60/min), NYT 12,5 s
(Plan: 5/min). Tagesbudgets unter den Gratisplänen: Google 900, Hardcover 4.500, NYT 450.
Auf den Slot wird höchstens fünf Sekunden gewartet. Ohne Redis gibt es keinen externen
Abruf. HTTP-Timeout: acht Sekunden, maximal 2 MB Antwort, keine Redirects oder automatischen
HTTP-Wiederholungen. 429/503 aktiviert eine gemeinsame Pause von mindestens 60 Sekunden,
`Retry-After` wird bis 24 Stunden berücksichtigt. Fehler werden nicht als fehlende Bücher
gespeichert. Ein Fehler-Backoff pro Ressource dämpft weitere Versuche für eine Minute.

Externe Suche, Öffnen eines noch unbekannten Buchs, Import, der Abgleich „Mit Quellen abgleichen“
und die Hintergrund-Aktualisierung veralteter Bücher (älter als 30 Tage) kontaktieren Quellen. Details, Bibliothek
und Rezensionen lesen unsere Datenbank. Suchtreffer werden nicht pauschal importiert.
Es gibt keinen Crawl oder Hintergrund-Gesamtimport. Abgelaufene Response-Caches werden
stündlich in Batches von maximal 500 entfernt; gespeicherte Bücher bleiben erhalten.

`OPEN_LIBRARY_ENABLED=false` deaktiviert externe Aufrufe. Der lokale Katalog bleibt
verfügbar. `OPEN_LIBRARY_CONTACT` ist die optionale Betreiber-E-Mail im User-Agent.
Cover-URLs zeigen anhand ihrer Cover-ID direkt auf `covers.openlibrary.org`, wie von der
[Covers-API](https://openlibrary.org/dev/docs/api/covers) gewünscht. Kein Cover-Crawl oder
Massendownload; `?default=false` ermöglicht einen Platzhalter bei 404. Die spätere
Oberfläche soll Open Library verlinken. API-Zugang ist keine pauschale Cover-Rechtefreigabe.
Bei stark besuchtem kommerziellem Betrieb sind Abstimmung oder Dumps nötig:
[Nutzungsregeln](https://openlibrary.org/developers/api).

## API

Die lokale Suche berücksichtigt Werktitel, gespeicherte Ausgabentitel, Autoren und ISBN.
`preferredEdition` enthält den Titel und das Cover der bevorzugten Ausgabe. Ihre interne
`id` ist bei externen Suchtreffern null; bei lokalen Ausgaben ist die `openLibraryId`
optional. So lassen sich auch rein lokal erstellte Ausgaben auswählen.

Alle Pfade beginnen mit `/api`. Schreiben verlangt Sitzung, Origin und `X-CSRF-Token`
aus `/auth/session`. Strikte Zod-Eingaben und Antworttypen: `packages/contracts/src/books.ts`.

| Methode / Pfad                                                    | Zweck                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /books/search?q=…&source=local\|external&language=de&page=1` | Standard lokal. `external` (Alias `openlibrary`) fragt alle aktiven Quellen parallel, führt Treffer per ISBN/Titel+Autor zusammen (`sources`, `seed`) und meldet `providers[].state`. Eine gültige ISBN wird bei jeder Quelle direkt nachgeschlagen (`isbn`). |
| `GET /books/resolve/:provider/:externalId?isbn=`                  | Öffnen wie bei Filmen: liefert `{id}` eines bekannten Buchs oder importiert es einmalig (`provider` auch `isbn`). Ohne Anmeldung; max. 60 neue Importe/Stunde je Besucher:in.                                                                                 |
| `GET /books/:id/community`                                        | Anonyme Taleshelf-Werte (Leser:innen, Favoriten, Rezensionen, Status-Verteilung, gewichtete Wertung) erst ab 5 Personen, wie bei Filmen.                                                                                                                      |
| `GET /books/:id/friends`                                          | Bestätigte Freund:innen mit dem Buch (Status, Wertung, Fortschritt, Favorit, Rezension) – nur soweit Profil, Bibliotheksbereich und Eintrag es erlauben.                                                                                                      |
| `GET /books/:id/related`                                          | Bücher derselben Reihe (nach Band sortiert) und derselben Erstautor:in aus dem Taleshelf-Katalog, ohne Quellenabfrage.                                                                                                                                        |
| `POST /books/import`                                              | `{refs:[{provider,externalId}],isbn?}` (aus `seed`), `{isbn}` oder wie bisher `{workId,editionId?}`. Fragt die ISBN zusätzlich bei allen übrigen Quellen an. Nur angemeldet; idempotent.                                                                      |
| `POST /books/:id/sync`                                            | „Mit Quellen abgleichen“: verknüpfte Quellen + ISBN-Abfrage bei den übrigen; einmal pro Buch und Tag, je Konto höchstens alle 5 Minuten und 30/Tag (Moderation jederzeit). Bücher aktualisieren sich zusätzlich selbst (älter als 30 Tage).                   |
| `GET /books/providers`                                            | Quellen mit Status, Lizenz, Speicherart und fehlender Konfiguration.                                                                                                                                                                                          |
| `GET /books/bestsellers`                                          | NYT-Listen (gecacht) samt bekannter Taleshelf-Bücher; `enabled:false` ohne Schlüssel.                                                                                                                                                                         |
| `GET /books/trending?period=week\|month\|year&language=de`        | Von Hardcover-Leser:innen am häufigsten beendete Bücher (aggregierte Katalogdaten, 2 Anfragen, 12 h gecacht) als importierbare Treffer.                                                                                                                       |
| `GET /books/:id?page=1`                                           | Werk, Provenienz und 40 gespeicherte Ausgaben pro Seite.                                                                                                                                                                                                      |
| `GET /books/library?status=READING&q=…&page=1`                    | Eigene Bibliothek, 20 Einträge pro Seite.                                                                                                                                                                                                                     |
| `GET /books/:id/library`                                          | Eigener Eintrag.                                                                                                                                                                                                                                              |
| `PUT /books/:id/library`                                          | Vollständiges Ersetzen; `revision:null` erstellt, aktuelle Revision aktualisiert.                                                                                                                                                                             |
| `DELETE /books/:id/library?revision=…`                            | Eigenen Eintrag entfernen und Rezension privat setzen.                                                                                                                                                                                                        |
| `GET /books/users/:handle/library?page=1`                         | Lesbare Einträge; keine privaten Notizen.                                                                                                                                                                                                                     |
| `GET /books/:id/reviews?page=1`                                   | Lesbare veröffentlichte Rezensionen, ohne Gesamtzahl verborgener Inhalte.                                                                                                                                                                                     |
| `GET /books/reviews/:reviewId`                                    | Lesbare Einzelrezension.                                                                                                                                                                                                                                      |
| `GET /books/:id/review`                                           | Eigene Rezension samt Entwurf/Moderationsstatus.                                                                                                                                                                                                              |
| `PUT /books/:id/review`                                           | Eine eigene Rezension pro Werk; Bibliothekseintrag erforderlich. Revision wie oben.                                                                                                                                                                           |
| `DELETE /books/:id/review?revision=…`                             | Eigene Rezension löschen.                                                                                                                                                                                                                                     |
| `POST /books/reviews/:reviewId/reports`                           | Lesbaren fremden Inhalt mit `{reason}` melden.                                                                                                                                                                                                                |
| `POST /books/contributions`                                       | Metadaten direkt einreichen, maximal 20 Einreichungen/Konto in 24 Stunden.                                                                                                                                                                                    |
| `POST /books/contributions/drafts`                                | `{revision:null,payload}` legt einen privaten Entwurf an (max. 30 offene).                                                                                                                                                                                    |
| `PUT /books/contributions/:id`                                    | Entwurf mit `{revision,payload}` speichern; Art und Ziel bleiben gleich.                                                                                                                                                                                      |
| `POST /books/contributions/:id/submit`                            | `{revision}` reicht einen Entwurf ein (prüft die Revision des Ziels, zählt zum Tageslimit).                                                                                                                                                                   |
| `GET /books/contributions/mine?status=DRAFT&page=1`               | Eigene Entwürfe/Vorschläge/Entscheidungen, inkl. `current` (Vorher-Werte) und `appliedPayload`.                                                                                                                                                               |
| `GET /books/contributions/:id`                                    | Eigener Vorschlag; Moderation sieht eingereichte, nie fremde Entwürfe.                                                                                                                                                                                        |
| `GET /books/contributions/:id/review`                             | Vorschlagsseite für die einreichende Person (und Moderation): Stimmen, Statistik, Freigabestand.                                                                                                                                                              |
| `GET /books/:id/draft`                                            | `{item}`: eigener Änderungssatz dieses Buchs (Entwurf, zurückgegeben oder in Prüfung) oder `null`.                                                                                                                                                            |
| `DELETE /books/contributions/:id`                                 | Offenen Vorschlag zurückziehen bzw. Entwurf löschen.                                                                                                                                                                                                          |
| `GET /books/export`                                               | Eigene Buchdaten mit Notizen, Rezensionen, Vorschlägen und Meldungen.                                                                                                                                                                                         |
| `GET /moderation/books/contributions?page=1&status=`              | Offene Vorschläge (`PENDING`, nach Einreichung sortiert) bzw. `CHANGES_REQUESTED`; Admin/Moderator.                                                                                                                                                           |
| `GET /moderation/books/contributions/:id`                         | Vorschlagsseite: Vorschlag mit Stimmen, Statistik der einreichenden Person, `canReview`, `canPublish`.                                                                                                                                                        |
| `POST /moderation/books/contributions/:id/reviews`                | `{verdict:"APPROVE"\|"REQUEST_CHANGES"\|"REJECT",comment}`; Kommentar ab 5 Zeichen außer bei Zustimmung. Eigene Vorschläge nur als Admin.                                                                                                                     |
| `POST /moderation/books/contributions/:id/publish`                | Veröffentlicht, sobald zwei aus Moderation/Admin oder ein Admin zugestimmt haben; benachrichtigt die Person.                                                                                                                                                  |
| `POST /moderation/books/contributions/:id/decision`               | Kurzweg `{action:"APPROVE"\|"REJECT",reason,override?}`: zählt als Stimme, veröffentlicht bei erreichter Regel. `payload` wird seit 0.16 abgelehnt.                                                                                                           |
| `GET /moderation/books/reports?page=1`                            | Offene Meldungen, Admin/Moderator.                                                                                                                                                                                                                            |
| `POST /moderation/books/reports/:id/decision`                     | `{action:"HIDE"\|"DISMISS",reason}`.                                                                                                                                                                                                                          |

Ein Lesestand kann mit `{revision:null,status:"READING",pagesRead:80,totalPages:334}`
angelegt werden. Weitere Felder: `editionId`, `rating` (1–100/null), `favorite`, `notes`,
`rereadCount`, `visibility`, `startedAt`, `completedAt` (Datum/null). Die Seitenzahl
stammt sonst aus der ausgewählten Ausgabe; der gespeicherte Snapshot ändert sich bei
Metadatenupdates nicht. „Abgeschlossen“ setzt bekannte Gesamtseiten als Fortschritt.
Unbekannte Lesedaten werden nicht erfunden; unbekannte Gesamtzahl ergibt `progressPercent:null`.

Einträge und Rezensionen starten privat. Veröffentlichung benötigt mindestens 80 Zeichen.
Die restriktivste Freigabe aus Profil, Bibliotheksbereich, Eintrag und Rezension gilt.
`FOLLOWERS` meint bestätigte Freunde; Blocks gelten beidseitig. Notizen bleiben privat.
Rezensionen beziehen den Score aus der Bibliothek. Verborgene Rezensionen bleiben nach
Autorenänderungen verborgen. Bestehende MUTE-/SUSPEND-Sanktionen gelten auch hier.

## Lokale Ergänzungen und Datenschutz

Werkfelder: Titel, Untertitel, Beschreibung, Autor:innen, Themen, Erstveröffentlichung, Reihe
(`{name, position}`), Charaktere (`[{name, description, spoiler}]`, max. 80), Cover-ID und
Cover-URL; seit 0.16 Originaltitel, Originalsprache (MARC-Code), Zielgruppe
(`CHILDREN`/`MIDDLE_GRADE`/`YOUNG_ADULT`/`ADULT`), Inhaltshinweise und Auszeichnungen (je max. 30).
Quellen: Originaltitel/-sprache und Zielgruppe aus der DNB, Inhaltshinweise aus Hardcover-Tags. Ausgabenfelder zusätzlich: Untertitel, eigene Beschreibung (Sprache der Ausgabe),
Cover-URL. Vor 0.14 gespeicherte Vorschläge ohne diese Felder bleiben gültig.

**Entwürfe:** Vorschläge lassen sich als privater Entwurf (`DRAFT`) speichern, beliebig oft
überarbeiten und später einreichen (`PENDING`). Erst das Einreichen zählt zum Tageslimit und
prüft die Revision des Ziels. Abgelehnte oder zurückgezogene Vorschläge können als neuer Entwurf
übernommen werden. Geprüft wird auf der Vorschlagsseite (siehe oben); vor 0.16 korrigiert freigegebene Vorschläge
behalten ihr `appliedPayload`. Veröffentlichen schreibt `localFields` (beantragter Vorrang wird
zu `lockedFields`) und berechnet das Werk mit derselben Merge-Logik neu.

`CREATE` schlägt ein Werk vor (optional erste Ausgabe/ISBNs), `EDIT_BOOK` einen ganzen
Änderungssatz (Bearbeiten-Seite), `EDIT_WORK` Werkfelder, `EDIT_EDITION` Ausgabenfelder und
`ADD_EDITION` eine zusätzliche Ausgabe. Änderungen
enthalten `bookId`, `baseRevision`, `fields` und `reason`; Ausgabenänderungen zusätzlich
`editionId`. Neue Werke verwenden vollständige `bookWorkFields`; Ausgaben vollständige
`bookEditionFields`. Änderungen und neue Einträge erscheinen erst nach Freigabe.

Freigaben beachten die Revision und sind transaktional. Import und Redaktion teilen
Werk-Sperren. ISBN-Konflikte rollen alles zurück; veraltete Vorschläge bleiben offen.
Offensichtliche doppelte lokale Werke werden anhand Titel/Autoren abgefangen.

Kontolöschung entfernt eigene Buchdaten per Kaskade. Freigegebene bibliografische Angaben
bleiben im Katalog. Der vollständige Kontoexport enthält Buchtabellen und referenzierte
Metadaten; der Worker erhält keine Leserechte auf persönliche Buchtabellen. Die bestehende
Film-/TV-CSV bleibt unverändert; Bücher sind im JSON enthalten. Buch-Reimport fehlt noch.

Nicht enthalten: Rezensionslikes/-kommentare, Übersetzungstabellen, Empfehlungen,
automatisches Merging und eine Charakter-Datenbank über Werke hinweg. Reihen-Seiten und
Lesestatistiken sind inzwischen umgesetzt (siehe oben und [Roadmap](ROADMAP.md)).
`rereadCount` ist ein persönlicher Zähler; eine Lesesitzungs-/Reread-Historie fehlt noch.

## Oberfläche

| Route                   | Inhalt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/books`                | Suche im Taleshelf-Katalog; „Alle Quellen“ nur nach ausdrücklicher Umschaltung, mit Quellen-Badges und Quellenstatus. Ohne Suche: „Gerade beliebt“ (Hardcover, Woche/Monat/Jahr) und NYT-Bestseller als Cover-Regale mit Rang. Angemeldet: „Gerade am Lesen“.                                                                                                                                                                                                                                  |
| `/books/[id]`           | Werk mit Cover, Untertitel, Reihe/Band, Autor:innen, Herz direkt neben dem Lesestand, Freund:innen-Leiste; Überblick mit Beschreibung (Herkunft), Themen, Charakter-Vorschau, Freund:innen, „Mehr aus der Reihe“ und „Mehr von …“; Faktenblatt mit Taleshelf-Werten (ab 5 Leser:innen), Hardcover-Kennzahlen (als Hardcover-Daten gekennzeichnet), Seiten, Lesezeit, Verlag, Sprache, Quellen und Abgleich. Tabs Überblick, Charaktere (mit Filter und Spoiler-Schutz), Ausgaben, Rezensionen. |
| `/books/library`        | Eigene Lesebibliothek mit Status-Filter, Titelsuche, Fortschritt, Bewertung, Freigabe und JSON-Export (`/api/books/export`).                                                                                                                                                                                                                                                                                                                                                                   |
| `/books/contributions`  | Reiter „Eingereicht“ und „Entwürfe“; Entwürfe bearbeiten/einreichen/löschen, Vorschlagsseite öffnen, offene oder zurückgegebene Vorschläge zurückziehen, neues Buch vorschlagen (`?new=1`).                                                                                                                                                                                                                                                                                                    |
| `/books/[id]/edit`      | Bearbeiten-Seite mit Tabs, Herkunft je Feld, Entwurf, „Meine Änderungen“, Vorschau und Einreichen.                                                                                                                                                                                                                                                                                                                                                                                             |
| `/books/proposals/[id]` | Vorschlagsseite wie ein Pull Request: Diff, Vorschau, Verlauf, Person, Freigabestand, Prüfen und Veröffentlichen.                                                                                                                                                                                                                                                                                                                                                                              |
| `/books/reviews/[id]`   | Einzelne lesbare Rezension.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/u/[username]/books`   | Profil-Tab mit den für Betrachtende freigegebenen Einträgen, ohne Notizen.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/moderation/books`     | Vorschläge freigeben/ablehnen und gemeldete Buchrezensionen verbergen/abweisen, jeweils mit protokollierter Begründung.                                                                                                                                                                                                                                                                                                                                                                        |

Der Leseeintrag-Editor (Buchseite, Lesebibliothek) bearbeitet Status, Ausgabe, gelesene und
gesamte Seiten, Bewertung auf der persönlichen Skala, Favorit, Lesedaten, Wiederholungen,
Freigabe und private Notizen. Neue Einträge und Rezensionen starten privat. Ein Enddatum setzt
„Gelesen“, Seitenfortschritt auf einem geplanten Buch setzt „Lese ich“. Auf der Buchseite
erhöht „+10 Seiten“ den Fortschritt direkt. Vorschläge senden nur geänderte Felder (der Änderungssatz der Bearbeiten-Seite ebenso); ISBNs
werden vor dem Senden geprüft. Cover kommen direkt von Open Library mit Platzhalter bei 404;
Quelle und Lizenzhinweis sind auf Suche und Buchseite verlinkt. Die Oberfläche ist in allen
fünf UI-Sprachen übersetzt; fachliche API-Fehler erscheinen wie überall auf Deutsch.

## Validierung

`pnpm check`, `pnpm format:check`, `pnpm test -- tests/unit/books.test.ts tests/unit/book-sources.test.ts`
(Merge-Prioritäten, Lizenz-/Cover-Regeln, DNB-MARC21-, Google-, Hardcover- und NYT-Adapter).
`scripts/test-books.mjs` prüft echte PostgreSQL-/Redis-Invarianten mit eigenen temporären
Fixtures und ohne externe Buchabfragen. `pnpm test:e2e tests/e2e/books.spec.ts` prüft
OIDC, CSRF und Backend-Grenzen sowie den Browser-Ablauf Suche → Buch → Lesestand → Lesebibliothek
→ Rezensionsentwurf gegen den lokalen Stack. Die Migration ist additiv.
