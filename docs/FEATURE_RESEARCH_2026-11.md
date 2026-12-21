# TaleShelf · Funktionsrecherche und Ausbauvorschlag

Stand: **11. November 2026**. Entscheidungsgrundlage für die weitere Entwicklung; die hier vorgeschlagenen Erweiterungen sind nicht implementiert.

## 1. Empfehlung

TaleShelf sollte sich auf drei Fragen konzentrieren:

1. **Was schaue ich heute?** Wenige passende Vorschläge aus der eigenen Bibliothek, mit Zeitbudget und nachvollziehbaren Gründen.
2. **Wie komme ich wieder rein?** Serien nach einer Pause fortsetzen, ohne den Faden zu verlieren oder gespoilert zu werden.
3. **Was schauen wir zusammen?** Eine gemeinsame Entscheidung treffen und trotzdem persönliche Fortschritte, Bewertungen und Freigaben behalten.

Das passt zur Produktvision und funktioniert bereits für einzelne Personen oder kleine Freundeskreise. Zusätzliche Ranglisten und ein größerer öffentlicher Feed brauchen dagegen erst eine aktive Community.

**Meine erste Auswahl:** „Heute schauen“, intelligente Bibliotheksansichten und ein privater Serien-Merkzettel. Danach durchgängiger Spoiler-Schutz. Als nächste Abzweigung entweder differenzierte Bewertungen für die persönliche Nutzung oder Watch Circles für die soziale Nutzung.

## 2. Grundlage und Grenzen der Recherche

- TaleShelf: [Produktvision](PRODUCT.md), [Architektur](ARCHITECTURE.md), [Ausbauplan](ROADMAP.md), [Datentransfers](DATA_TRANSFERS.md), README sowie Stichproben im aktuellen Prisma-Schema und den API-Modulen für Listen, Reviews und Community.
- Markt: offizielle Produktseiten, Hilfeseiten, Änderungsprotokolle und API-Dokumentationen von Letterboxd, AniList, TMDB, Trakt, Serializd, TV Time, Fable und spezialisierten Auswahl-Apps.
- Kein vollständiger Test aller angemeldeten Oberflächen, Abos, regionalen Varianten oder Experimente. Teilweise waren nur die öffentlich indexierten offiziellen Dokumentationen zugänglich. API-Felder belegen Datenmodell-Fähigkeiten, nicht automatisch einen guten Ablauf in der Oberfläche.
- **„Bei niemandem vorhanden“ lässt sich damit nicht seriös belegen.** Eigenständige Ideen unten sind Produkthypothesen. Eine fehlende öffentliche Beschreibung beweist keine fehlende Funktion.
- Der ältere Designauftrag beschreibt manche inzwischen umgesetzten Funktionen noch als geplant. Für den aktuellen Stand haben der neuere Ausbauplan und der vorhandene Code Vorrang. Der Bestandsabgleich ist keine vollständige Funktionsabnahme.

Kennzeichnung der Chancen:

| Kürzel          | Bedeutung                                                                               |
| --------------- | --------------------------------------------------------------------------------------- |
| **Übernahme**   | Bei anderen nachweislich vorhanden; sinnvoll für TaleShelf, aber kein Neuheitsargument. |
| **Kombination** | Bekannte Bausteine ergeben einen für TaleShelf besonders passenden Ablauf.              |
| **Experiment**  | Eigenständiger Vorschlag mit unbewiesenem Bedarf; zuerst klein testen.                  |

## 3. Was der Markt bereits abdeckt

| Plattform                       | Öffentlich belegte Funktionen                                                                                                                                                                                                                                                                                                                                                                           | Folgerung für TaleShelf                                                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **TMDB**                        | Kontolisten und kontobezogene Serienempfehlungen sind dokumentiert. [Listen](https://developer.themoviedb.org/reference/account-lists), [Empfehlungen](https://developer.themoviedb.org/v4/reference/account-tv-recommendations)                                                                                                                                                                        | Eine weitere Merkliste oder „ähnliche Titel“ reichen als Unterscheidung nicht.                                                 |
| **Letterboxd**                  | Tagebuch, Reviews, Listen, Jahres-/Gesamtstatistik; zusätzlich Listenstatistik, Anbieterfilter, Verfügbarkeitshinweise, Freundesdurchschnitt und individuelle Bilder je nach Abo. Auch Themes und Nanogenres sind vorhanden. [Produktumfang](https://embed.letterboxd.com/about/pro/), [Hilfe zu Discovery](https://letterboxd.com/faq/)                                                                | Weder Jahresrückblick noch feinere Genreentdeckung oder andere Poster als neue Erfindung verkaufen.                            |
| **AniList**                     | Frei benannte Bewertungsdimensionen, eigene Listenabschnitte, Planungspriorität und Wiederholungszähler sind im API-Modell enthalten. Unvollständige Datumsangaben werden unterstützt. [Listenoptionen](https://docs.anilist.co/reference/input/medialistoptionsinput), [Einträge](https://docs.anilist.co/reference/object/medialist), [FuzzyDate](https://docs.anilist.co/reference/object/fuzzydate) | Besonders gute Vorbilder für eine mächtige persönliche Bibliothek und ehrliche historische Daten.                              |
| **AniList**                     | Tags können Spoilerkennzeichen tragen; ein Episoden-Sendeplan ist dokumentiert. [Tags](https://docs.anilist.co/reference/object/mediatag), [Sendeplan](https://docs.anilist.co/reference/object/airingschedule)                                                                                                                                                                                         | Tags und Kalender sind bewährte Werkzeuge. TaleShelfs Chance liegt im Zusammenspiel mit Film-/Serienfortschritt und Freigaben. |
| **Trakt**                       | Das Update vom 15. Oktober 2026 beschreibt bearbeitbare Smart Lists aus Bibliothek/Watchlist/Empfehlungen, Listen mit Mitwirkenden und Staffeln/Episoden sowie Kalenderabos und Plex-Synchronisierung. Geteilte Empfehlungen merken sich die empfehlende Person. [Offizielles Update](https://roadmap.trakt.tv/changelog/rocket-trakt-product-update-october-2026)                                      | Smart Lists, gemeinsame Listen, gemischte Abspielreihenfolgen und Empfehlungshistorie sind bereits besetzt.                    |
| **Serializd**                   | Serien-Tracking, Community, Listen für Serien und Episoden sowie Import aus TV Time und Trakt. [Offizielle FAQ](https://serializd.com/)                                                                                                                                                                                                                                                                 | „Letterboxd für Serien“ ist allein keine freie Marktlücke.                                                                     |
| **TV Time / Fable**             | TV Time bewirbt spoilerfreie Fan-Diskussionen; Fable hat TV-Clubs mit episodengebundenen Diskussionsräumen und Meilensteinen. [TV Time](https://play.google.com/store/apps/details?hl=en&id=com.tozelabs.tvshowtime), [Fable](https://fable.co/blog/our-story-world-just-got-bigger-welcome-home-bookworms-and-binge-watchers)                                                                          | Ein Episodenraum mit Spoilerwarnung ist kein Alleinstellungsmerkmal.                                                           |
| **Spezialisierte Auswahl-Apps** | Synema und FlickMate bieten Gruppenentscheidungen per Swipe; FlickMate auch Abstimmungen und Duelle. [Synema](https://www.synemaapp.com/), [FlickMate](https://www.flickmate.app/)                                                                                                                                                                                                                      | Auch „Tinder für Filmabende“ existiert. Wert entsteht durch die Integration mit der eigenen Bibliothek.                        |

Der Ausbauplan sollte deshalb zwischen **nützlicher Vollständigkeit** und **bewusster Differenzierung** unterscheiden. Bei Letterboxds künftigem bzw. aktuellem Serienumfang wird hier keine unbestätigte Annahme getroffen; die Empfehlung hängt nicht davon ab.

## 4. Was TaleShelf bereits hat

Laut aktuellem Ausbauplan und Bestandsstichprobe sind diese Grundlagen schon vorhanden:

- Film-/Serienbibliothek, eigene Listen, verschiedene Bewertungsskalen und private Titelnotizen.
- Episodenfortschritt und Episodenwertungen, Sichtungsereignisse, Rewatches, Tagebuch und umfangreiche Statistiken.
- Profile, Freundschaften, Folgen, Blockieren und getrennte Bereichsfreigaben.
- Reviews mit Kommentaren/Likes, Communities mit Umfragen und Moderation, Benachrichtigungen.
- TMDB-Discovery, Personen-/Studio-/Senderseiten, Streaminginformationen und fünf Sprachen.
- Letterboxd-/Tabellenimport mit Zuordnung und Rücknahme sowie Kontoexport.

Diese Dinge werden hier nicht erneut als neue Features vorgeschlagen. Neue Ideen bauen darauf auf.

Im vorhandenen Ausbauplan bereits **geplant** sind unter anderem Kalender, Veröffentlichungsbenachrichtigungen, Empfehlungen, gemeinsame Listen/Abende, fortschrittsabhängiger Spoiler-Schutz, Jahresrückblicke, Kompatibilität, Offline-PWA, Filtervorlagen und Bulk-Aktionen. Die folgenden Vorschläge konkretisieren diese Punkte und ergänzen neue Möglichkeiten.

## 5. Priorisierte Auswahl

Aufwand: grobe Schätzung in **Personentagen (PT)** für eine mit dem Projekt vertraute Person, einschließlich UI/API, nötiger Migrationen und passender Prüfungen. Keine Zusage; externe Datenqualität und bestehende technische Schulden können den Aufwand erhöhen. Zusammengehörige Arbeiten teilen Grundlagen, die Spannen sind deshalb keine exakt addierbare Projektkalkulation.

„Nutzen“ und „Profil“ sind meine Einschätzung, keine gemessenen Marktdaten. Profil bedeutet Wiedererkennbarkeit des Produkts, nicht weltweite Neuheit.

| ID  | Funktion                                      | Art                     | Nutzen / Profil    | Erstes Inkrement | Reihenfolge                    |
| --- | --------------------------------------------- | ----------------------- | ------------------ | ---------------- | ------------------------------ |
| F01 | Heute schauen                                 | Kombination             | sehr hoch / mittel | 5–8 PT           | zuerst                         |
| F06 | Intelligente Ansichten + Watchlist aufräumen  | Übernahme + Kombination | sehr hoch / mittel | 5–8 PT           | zuerst                         |
| F03 | Serien-Merkzettel und Wiedereinstieg          | Kombination             | hoch / hoch        | 5–8 PT           | zuerst                         |
| F02 | Fortschrittsabhängiger Spoiler-Schutz         | Kombination             | sehr hoch / hoch   | 10–15 PT         | danach, Grundlage für Social   |
| F05 | Eigene Bewertungsdimensionen                  | Übernahme               | hoch / mittel      | 4–7 PT           | danach, persönlicher Fokus     |
| F04 | Watch Circles und gemeinsame Auswahl          | Kombination             | hoch / mittel      | 10–15 PT         | danach, sozialer Fokus         |
| F07 | Bewertungsverlauf bei Rewatches               | Kombination             | hoch / hoch        | 8–12 PT          | zweite Ausbaurunde             |
| F09 | Persönlicher Kalender und Staffelbereitschaft | Übernahme + Kombination | hoch / mittel      | 6–10 PT          | zweite Ausbaurunde             |
| F08 | Erklärbare Empfehlungen mit Steuerung         | Kombination             | hoch / mittel      | 10–15 PT         | nach den Bibliothekswerkzeugen |
| F10 | Persönliche Empfehlungskarten                 | Kombination             | mittel / mittel    | 4–7 PT           | nach Bedarf kleiner Gruppen    |
| F12 | Geschmack vergleichen                         | Übernahme + Kombination | mittel / mittel    | 6–10 PT          | bei aktiven Freundeskreisen    |
| F11 | Kuratierte Sichtungsrouten                    | Kombination             | mittel / hoch      | 15–25 PT         | später, kleiner Pilot          |

### F01 · Heute schauen

**Problem:** Eine große Watchlist hilft wenig, wenn man 70 Minuten Zeit hat und endlich etwas auswählen möchte.

**Ablauf:** „Ich habe 70 Minuten“ → Filme oder nächste Episoden → optional Anbieter/Region → höchstens drei Vorschläge mit Gründen: „Passt in dein Zeitfenster“, „Seit längerem vorgemerkt“, „Nächste ungesehene Episode“. Ein Vorschlag führt direkt zum vorhandenen Titeldetail bzw. Tracking.

**Erste Version:** Eigene geplante/laufende Titel, verfügbare Laufzeiten, sichere nächste Episode, deterministische Sortierung und „heute überspringen“. Auch ohne Freunde und viele Bewertungen brauchbar. Bei leerer Bibliothek vorhandene Discovery anbieten.

**Grenzen:** Unbekannte Laufzeit nicht als passend rechnen. Serien-Verfügbarkeit bestätigt nicht automatisch jede Folge. Stimmung zunächst nur aus freiwilligen eigenen Tags; „cozy“ oder „ohne Cliffhanger“ nicht aus beliebigen TMDB-Keywords als gesicherte Tatsache ableiten.

**Abnahme:** Zeitbudget hält bei bekannten Laufzeiten; Sprünge im Episodenfortschritt werden berücksichtigt; eine Ablehnung verändert keinen Bibliotheksstatus. Messen: Finden Testpersonen schneller eine Wahl als mit ihrer normalen Liste?

### F02 · Spoiler-Schutz nach tatsächlichem Fortschritt

**Stand 14. November 2026:** erste Version umgesetzt (Rezensionen, Community-Beiträge samt Kommentaren und Benachrichtigungen, persönlicher Episoden-Schutz). Details im [Ausbauplan](ROADMAP.md#phase-4--besondere-funktionen).

**Problem:** Eine Warnung im Beitrag schützt nicht vor Spoilern in Überschriften, Vorschaubildern, E-Mails oder Suchtreffern.

**Ablauf:** „Ich bin bis S02E04“ → unbekannte Episodentitel und Bilder bleiben verdeckt; Beiträge geben an, welche Episoden sie voraussetzen. Bei mehreren verknüpften Titeln müssen alle Voraussetzungen erfüllt sein.

**Erste Version:** Episodenmetadaten und Beiträge mit explizitem Episodenbezug; dieselbe serverseitige Regel für Feed, Detail, Suche, Benachrichtigung und E-Mail. Unklar zugeordnete Spoiler bleiben verdeckt. Gastansicht konservativ, bewusstes Aufdecken möglich.

**Besonderer Wert:** Ein einheitlicher Schutz über die gesamte App. Dass andere episodengebundene Diskussionen anbieten, ist oben belegt; der hier vorgeschlagene Umfang ist TaleShelfs Differenzierungsansatz, kein belegter Weltneuheitsanspruch.

**Grenzen:** Keine automatische Garantie für falsch markierte Nutzertexte. Cast, Trailer und allgemeine Serienbeschreibungen können ebenfalls spoilern; ein späterer strenger Modus kann sie pauschal ausblenden. Eine vollständige semantische Erkennung ist nicht Teil der ersten Version.

**Abnahme:** Folgenlücken zählen als ungesehen; Kommentar übernimmt mindestens die Anforderungen seines Elternbeitrags. Verdeckter Inhalt fehlt auch in API-Antworten, Seitenmetadaten und Mailvorschauen, statt nur unscharf dargestellt zu werden.

### F03 · „Wo war ich?“ – persönlicher Serien-Merkzettel

**Stand 14. November 2026:** erste Version umgesetzt (private Notizen mit Episodenstand, Wiedereinstiegskarte, „Wieder einsteigen“ auf der Startseite). Details im [Ausbauplan](ROADMAP.md#phase-4--besondere-funktionen).

**Problem:** Nach einer Pause kennt man den Fortschritt, aber nicht mehr die offenen Fragen oder den Grund, warum man weiterschauen wollte.

**Ablauf:** Beim Pausieren freiwillig drei kurze Notizen speichern: „Das ist passiert“, „Darauf bin ich gespannt“, „Deshalb schaue ich weiter“. Beim Rückkehrbesuch erscheinen sie mit letztem Sichtungsdatum und nächster ungesehener Episode.

**Erste Version:** Private Notizen mit Episodenbezug, Textvorlagen und ein Wiedereinstiegsbereich. Bisherige allgemeine Titelnotizen bleiben erhalten. Die Funktion bringt schon ohne automatisch erzeugte Zusammenfassungen Nutzen.

**Später:** Kuratierte Zusammenfassungen pro Episode mit Herkunft und Spoilergrenze. Ein vollständiger Serien-Überblick ist keine sichere Grundlage für den Zwischenstand. Ein KI-Recap müsste ausschließlich erlaubte Episodenquellen erhalten und wäre ein separates Experiment.

**Abnahme:** Notizen bleiben privat und sind exportierbar; Rückkehransicht enthält keine Handlung späterer Folgen. Mit einigen Personen prüfen, die tatsächlich Serien pausieren: Hilft der Merkzettel oder wird er nie ausgefüllt?

### F04 · Watch Circles

**Problem:** Eine gemeinsame Watchlist entscheidet weder den Filmabend noch erklärt sie, mit wem man welche Serie verfolgt.

**Stand 13. Dezember 2026:** erste Version umgesetzt (Einladungen unter Freund:innen, Rollen, Vorschläge, unabhängige Abstimmung, Auswahl mit Gründen, Zeitbudget und gemeinsame Dienste, Watch-Abend aus dem Kreis). Kreis-Fortschritt bei Serien und Gastzugang sind offen. Details im [Ausbauplan](ROADMAP.md#phase-4--besondere-funktionen).

**Ablauf:** Privaten Kreis anlegen → Titel ausdrücklich vorschlagen → Zeitbudget und gemeinsame Anbieter wählen → unabhängig mit „ja / vielleicht / heute nicht“ abstimmen → kleine gemeinsame Auswahl.

**Erste Version:** Einladungen für TaleShelf-Konten, Rollen für Verwaltung/Mitglieder, manuelle Kandidaten, Abstimmung, eine geplante Sitzung. Ergebnis mit erklärbaren Gründen, etwa „alle haben zugestimmt“. Sichtungen bestätigt jede Person selbst.

**Differenzierung:** Derselbe Kreis kann später eine Serie begleiten. Eigener Fortschritt und Kreisfortschritt bleiben unterscheidbar; niemand wird durch die Aktion einer anderen Person als fertig markiert. Private Bibliotheken werden nicht automatisch zu Gruppenlisten.

**Grenzen:** Swipe-Auswahl existiert bereits. Eigene Fortschrittsstände je parallelem Sichtungskontext, Gastzugang und Echtzeit-Player-Synchronisierung wären weitere, deutlich größere Ausbaustufen.

**Abnahme:** Entfernte Mitglieder verlieren Zugriff; private Abstimmungen werden erst wie vereinbart gezeigt; jeder Tracking-Schreibzugriff betrifft ausschließlich das eigene Konto. Bedarf mit zwei oder drei echten Gruppen prüfen.

### F05 · Bewertungen nach eigenen Kriterien

**Vorbild:** AniList erlaubt benannte Advanced-Scoring-Kategorien. [Dokumentation](https://docs.anilist.co/reference/input/medialistoptionsinput)

**Ablauf:** Optional etwa Handlung, Figuren, Atmosphäre, Schauspiel und Musik bewerten. Unterschiedliche Vorlagen für Filme und Serien; Gesamtbewertung bleibt direkt bedienbar.

**Erste Version:** Wenige optionale Dimensionen, feste interne Werte 1–100, klare Anzeige der gewählten Skala. Bestehende Gesamtbewertungen bleiben unverändert. Ein berechneter Vorschlag darf erst nach Bestätigung zur Gesamtbewertung werden.

**Später:** Gewichtete Vorlagen und Statistik: „Atmosphäre ist bei deinen Favoriten wichtiger als Action.“ Solche Aussagen nur aus tatsächlich vorhandenen Dimensionen ableiten.

**Abnahme:** Teilweise ausgefüllte Kriterien erzeugen keine irreführende Nullwertung; Änderungen an Vorlagen verändern alte Bewertungen nicht stillschweigend. Der Editor bleibt ohne Zusatzfelder schnell benutzbar.

### F06 · Intelligente Ansichten und eine entspannte Watchlist

**Vorbild:** Trakt dokumentiert regelbasierte Smart Lists. TaleShelf hat bereits Filter und eigene Listen, aber gespeicherte Regeln sind laut Ausbauplan noch vorgesehen. [Trakt-Update](https://roadmap.trakt.tv/changelog/rocket-trakt-product-update-october-2026)

**Ablauf:** Filter speichern als „Kurze Filme“, „Pausierte Serien“ oder „Lange vorgemerkt“. Dazu „später wieder zeigen“, persönliche Priorität und optionale eigene Tags. Ein Titel verschwindet aus „Heute schauen“, ohne seinen Status zu verlieren.

**Erste Version:** Private gespeicherte Bibliotheksfilter mit versioniertem Regelmodell, Priorität und Wiedervorlage. Bulk-Aktionen mit Vorschau und klarer Auswahlgrenze. Statische Listen und dynamische Ansichten sichtbar unterscheiden.

**Später:** Regionale Verfügbarkeit als Regel, sobald Cache und Datenqualität zuverlässig genug sind. Nur unterstützte Bedingungen anbieten; nicht alle Discovery-Filter sind auf lokalen Metadaten verfügbar.

**Abnahme:** Regeln wirken nach einem Neuladen und erklären ihre Treffer. Veraltete Regeln scheitern verständlich. Keine Mahnungen oder Streak-Verluste dafür, eine Serie bewusst liegenzulassen.

### F07 · „Früher 9, heute 7“ – persönlicher Bewertungsverlauf

**Stand 21. November 2026:** erste Version umgesetzt (Verlauf per Datenbank-Trigger mit Startstand, Korrekturfenster 15 Minuten, „nach erneutem Schauen“). Details im [Ausbauplan](ROADMAP.md#phase-4--besondere-funktionen).

**Problem:** Eine aktuelle Gesamtbewertung erzählt nicht, wie ein Titel bei einer späteren Sichtung gewirkt hat.

**Ablauf:** Bewertung zur konkreten Sichtung notieren; die Titelseite zeigt die aktuelle Wertung und optional die eigene Entwicklung. Später lassen sich Erstsehen und Rewatch vergleichen.

**Erste Version:** Historische Bewertungsstände mit Zeit, Herkunft und optionalem Sichtungsbezug. Eine reine Korrektur bleibt von einer neuen Rewatch-Bewertung unterscheidbar. Alte Werte nicht nachträglich erfinden.

**Technischer Anknüpfungspunkt:** Aktuell steht die Gesamtwertung auf `UserMediaEntry.rating`; `WatchEvent` enthält keine entsprechende Wertung. Eine ergänzende Historie passt besser, als die eine aktuelle Wertung mehrfach in Statistiken zu zählen. Pro Autor/Titel existiert aktuell eine Review; mehrere sichtungsbezogene Rezensionen wären separat zu planen.

**Abnahme:** Community-Mittelwerte zählen weiterhin höchstens eine aktuelle Wertung je Person und Titel. Bestehende Nutzer sehen ab Einführung einen nachvollziehbaren Startstand, keine rekonstruierte Vergangenheit.

### F08 · Erklärbare Empfehlungen, die man beeinflussen kann

**Stand 21. November 2026:** erste Version als „Für dich“ umgesetzt (Gründe aus TMDB-Empfehlungen gemochter Titel, Regie, Genres; Beliebtheit und eigene Abos getrennt benannt; Heute nicht, Kein Interesse, nicht mehr wegen Titel/Genre, „Mal was anderes“). Details im [Ausbauplan](ROADMAP.md#phase-4--besondere-funktionen).

**Ablauf:** „Warum dieser Titel?“ zeigt überprüfbare Gründe. Rückmeldung: „schon gesehen“, „dieses Thema nicht“, „heute nicht“, „mehr außerhalb meiner üblichen Auswahl“.

**Erste Version:** Gewichtete Genres, eigene Bewertungen und bereits vorhandene Metadaten; klare Trennung von persönlichem Signal, Popularität und regionaler Verfügbarkeit. Wenige Vorschläge mit bewusst etwas Vielfalt. Konfiguration und Ausblendungen bleiben privat.

**Grenzen:** TMDB bietet bereits kontobezogene Empfehlungen; Letterboxd beschreibt Discovery anhand gesehener/gelikter Filme. Die Chance liegt in der Steuerbarkeit und Integration, nicht im Wort „Empfehlung“. [TMDB](https://developer.themoviedb.org/v4/reference/account-tv-recommendations), [Letterboxd](https://letterboxd.com/faq/)

**Abnahme:** Gründe stammen aus echten Daten; Kaltstart funktioniert über eine kleine freiwillige Auswahl oder vorhandene Watchlist. Eine Anzeige wie „97 % dein Geschmack“ erst nach geeigneter Kalibrierung und Validierung erwägen.

### F09 · Kalender und „Ich warte auf die ganze Staffel“

**Stand 14. November 2026:** Kalender (12.11.) und iCal-Abo umgesetzt; Sammelbenachrichtigung und Wartestrategie offen.

**Ablauf:** Kalender mit kommenden Folgen eigener Serien; zusätzlich eine persönliche Wartestrategie: wöchentlich, einige Folgen sammeln oder nach dem angekündigten Staffelfinale erinnern.

**Erste Version:** Bekannte Sendedaten, Zeitzone, Tagesübersicht, Sammelbenachrichtigung und keine mehrfachen Meldungen nach Metadatenkorrekturen. Eine bekannte Staffel kann als voraussichtlich ausgestrahlt gelten; das ist keine Garantie für Vollständigkeit beim eigenen Anbieter.

**Datenbasis:** TMDB dokumentiert Anbieterinformationen auch auf Staffelebene. Diese helfen, ersetzen aber keine Prüfung einer konkreten Folge, Sprachfassung oder eines zukünftigen Lizenzendes. Die API liefert keine vollständigen direkten Streaminglinks. [Staffelanbieter](https://developer.themoviedb.org/reference/tv-season-watch-providers)

**Abnahme:** Unbekannte Termine bleiben unbekannt; Datumsverschiebungen aktualisieren statt duplizieren. „Läuft heute“, „Staffel laut Metadaten ausgestrahlt“ und „bei Anbieter gelistet“ bleiben getrennte Aussagen. Kalenderabos mit widerrufbarem Zugriff erst als nächste Scheibe.

### F10 · Persönliche Empfehlungskarten

**Ablauf:** Einen Titel an eine befreundete Person empfehlen, mit eigenem kurzem Grund und freiwilliger spoilerfreier Notiz. Empfänger kann vormerken, zurückstellen oder still ablehnen. Optional nach dem Sehen antworten.

**Erste Version:** Nur für bestätigte Freunde und abschaltbar; keine Lesebestätigung oder automatische Veröffentlichung. Im eigenen Konto bleibt die Herkunft der Empfehlung nachvollziehbar.

**Marktgrenze:** Trakt merkt sich bereits, von wem ein Titel geteilt wurde. TaleShelfs Erweiterung wäre ein bewusst gestalteter Austausch mit Zuständen und Rückmeldung. [Trakt](https://roadmap.trakt.tv/changelog/rocket-trakt-product-update-october-2026)

**Abnahme:** Blockieren beendet Zustellung; private Sichtungen werden nicht durch Antworten oder automatische Statusmeldungen offengelegt. Erst bauen, wenn Freunde tatsächlich regelmäßig Empfehlungen außerhalb der App austauschen.

### F11 · Sichtungsrouten durch Filmreihen und Serien

**Ablauf:** Eine kuratierte Route kann Filme, Staffeln und einzelne Episoden verbinden: Veröffentlichungsreihenfolge, alternative Reihenfolge oder eine kleine thematische Reise mit Begründungen.

**Erste Version:** Wenige redaktionell gepflegte Routen, eindeutige Einträge, Herkunft und Version der Reihenfolge, Fortschritt aus den eigenen Sichtungen. Erforderliche und optionale Schritte unterscheiden; keine pauschalen „Filler“-Urteile.

**Datenbasis und Marktgrenze:** TMDB bietet Episode Groups als möglichen Baustein, aber keinen garantierten vollständigen Franchise-Graphen. Trakt unterstützt bereits gemischte Listen mit Episoden. [TMDB Episode Groups](https://developer.themoviedb.org/reference/tv-series-episode-groups), [Trakt](https://roadmap.trakt.tv/changelog/rocket-trakt-product-update-october-2026)

**Abnahme:** Routenänderungen überschreiben keine Sichtungen. Alternative Episodenreihenfolge und Fortschritts-/Spoilerprüfung beziehen sich auf stabile Episoden-IDs. Community-Bearbeitung mit Moderation erst nach einem erfolgreichen redaktionellen Pilot.

### F12 · Geschmack vergleichen, ohne Scheingenauigkeit

**Stand 14. November 2026:** erste Version umgesetzt (Profil-Tab „Vergleich“, Mindestzahl 10, Bewertungsabstand getrennt). Details im [Ausbauplan](ROADMAP.md#phase-4--besondere-funktionen).

**Ablauf:** Gemeinsame bewertete Titel, größte Übereinstimmungen und Unterschiede, getrennt nach Filmen und Serien. Dazu: „Diese öffentlich sichtbaren Titel gefallen der anderen Person und fehlen dir noch.“

**Erste Version:** Expliziter Vergleich zwischen freigegebenen Profilen; Anzahl gemeinsamer Bewertungen immer sichtbar. Keine Prozentzahl bei zu kleiner oder ungeeigneter Stichprobe. Vorschlag für den Pilot: mindestens zehn gemeinsame Bewertungen für eine zusammenfassende Kennzahl, später anhand echter Daten prüfen.

**Abnahme:** Titel-/Bereichsfreigaben und Blockierungen werden beim Lesen erneut angewendet. Kein privater Titel erscheint durch Schnittmengen, Trefferzahlen oder Empfehlungsbegründungen. Unterschiedlich strenge Bewertungsgewohnheiten nicht mit unterschiedlichem Geschmack verwechseln.

### F13 · Eigene Streaming-Abos und persönliche Verfügbarkeit

**Zusätzlicher Nutzerwunsch vom 11. November 2026; seit 12. November teilweise umgesetzt** (Einstellungen mit optionalem Abo-Ende, Titeldetail, „Heute schauen“, Kacheln unter „In Arbeit“). Seit dem 12. November auch mit Land pro Konto. Seit dem 21. November dokumentiert: Abo-Filter in Suche/Entdecken, Bibliothek und gespeicherten Ansichten sind umgesetzt; Stand im [Ausbauplan](ROADMAP.md#eigene-streaming-abos). Ergänzt F01, F06 und die bereits vorhandenen allgemeinen Anbieterinformationen.

**Ablauf:** In den Einstellungen eigene aktive Streamingdienste und die Region hinterlegen. Danach in Suche, Entdecken und Bibliothek nach „In meinen Abos enthalten“ filtern. „Heute schauen“ berücksichtigt nur passende eigene Abos. Auf Titeldetails erscheint direkt **„Kannst du aktuell sehen“** mit den verfügbaren eigenen Diensten.

**Erste Version:** Private Mehrfachauswahl im Konto, aktivierbare/deaktivierbare Abos, regionaler Abgleich mit den vorhandenen Anbieterdaten und ein gemeinsamer Filter für die betroffenen Bereiche. Gespeicherte Ansichten beziehen sich auf die jeweils aktuellen eigenen Abos, damit eine Aboänderung auch deren Treffer aktualisiert. Streaming-Zugangsdaten werden nicht benötigt.

**Grenzen:** Leihen, Kaufen und nicht abonnierte Zusatzkanäle gelten nicht als im eigenen Abo enthalten. Ohne Abos einen Einstieg in die Einstellungen anbieten; bei fehlender Datenlage „Verfügbarkeit unbekannt“ statt einer positiven Zusage anzeigen. Eine Serien-/Staffelangabe bestätigt nicht automatisch jede konkrete Folge, Sprachfassung oder Paketstufe. Auf Titeldetails passende eigene Abos hervorheben und weitere Angebote getrennt erhalten.

**Abnahme:** Abos und Region bleiben nach Neuladen erhalten; deaktivierte Dienste verschwinden aus passenden Treffern. Zeitbudget und Episodenfortschritt gelten bei F01 weiter. Ein Titel ohne passendes eigenes Abo wird dort nicht stillschweigend als Alternative eingeschoben. Regionswechsel, gespeicherte Filter, leere Treffer sowie Desktop-/Mobilanzeige prüfen.

**Einordnung:** Nützliche Erweiterung der bestehenden Abläufe, kein Neuheitsanspruch. Die Umsetzungsliste steht im [Ausbauplan](ROADMAP.md#eigene-streaming-abos).

## 6. Eigenständigere Experimente

Diese Ideen haben einen höheren konzeptionellen Reiz, aber noch keinen belegten Bedarf. Für keine wird behauptet, dass sie weltweit noch nie umgesetzt wurde.

| Idee                                       | Konkreter Ablauf                                                                                                                               | Kleiner Test                                                                      | Hauptunsicherheit                                                                                                           |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **E01 · Theorie-Zeitkapsel**               | Nach einer Episode eine private Vermutung versiegeln und nach einer gewählten Folge wieder öffnen. Später optional in einem Kreis vergleichen. | Private Notiz mit Wiederöffnungszeitpunkt und ursprünglichem Stand; keine Punkte. | Wird der Mehrwert gegenüber einer normalen Notiz verstanden? Spätere Bearbeitungen müssten als neue Version erkennbar sein. |
| **E02 · Blind bewerten**                   | Community-Scores für ungesehene Titel ausblenden; erst eigene Wertung abgeben, dann vergleichen.                                               | Persönlicher Schalter für Detail und Suchkarten.                                  | Nutzer können Scores andernorts sehen; keine wissenschaftliche Unabhängigkeit versprechen.                                  |
| **E03 · Doppelvorstellung mit Verbindung** | Zwei Filme für ein Zeitbudget vorschlagen und die Verbindung erklären: gleiche Regie, kontrastierende Genres oder ein selbst gewähltes Thema.  | Aus eigener Watchlist mit Laufzeit plus Pause; keine generierte Handlungsanalyse. | Sind zwei konkrete Vorschläge hilfreicher als eine einzelne Auswahl?                                                        |
| **E04 · Beziehungs-Tagebuch**              | Sichtungen freiwillig einem Kontext zuordnen: allein, mit Partnerperson, im Freundeskreis; Erinnerung und Rewatch-Vergleich.                   | Private eigene Kontextlabels, noch keine Zuordnung anderer Konten.                | Hohe Sensibilität, wenig Bedarf? Soziale Verknüpfung braucht Zustimmung aller Beteiligten.                                  |
| **E05 · Reise außerhalb der Gewohnheit**   | „Ein Film aus einem für mich neuen Land“ oder „eine bisher unbekannte Regie“, mit nachvollziehbarer Auswahl.                                   | Ein freiwilliger Entdeckungsplatz in F01/F08.                                     | Produktionsland ist kein kultureller Identitätsbeweis; Metadaten und Auswahlabdeckung offen behandeln.                      |

Besonders passend erscheinen **E01** als Ergänzung zum Serien-Merkzettel und **E02** als kleiner Versuch für ein persönlicheres Bewertungserlebnis. Erst mit wenigen Personen prüfen, bevor daraus ein größeres Social-System wird.

## 7. Weitere sinnvolle Ergänzungen

| Ergänzung                                               | Warum sie helfen kann                                                                                  | Einordnung                                                                                                          |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Eigene Tags, Planungspriorität, ungenaue Sichtungsdaten | Große Bibliotheken besser organisieren; „2021 gesehen“ soll nicht als erfundener Januartag erscheinen. | AniList als Vorbild; Datumpräzision muss bis Export und Statistik erhalten bleiben.                                 |
| Staffelbewertungen                                      | Ergänzen die vorhandenen Titel- und Episodenwertungen.                                                 | Seit 21. November umgesetzt: eigene private Wertung je Staffel, getrennt vom berechneten Episodenmittel.            |
| Jahresrückblick mit Vergleich                           | Ein schöner Anlass, vorhandene echte Daten erneut anzusehen.                                           | Sinnvoll, aber bei Letterboxd und anderen bereits etabliert.                                                        |
| Zuverlässiger Trakt-Import                              | Senkt die Wechselhürde für Serienfans.                                                                 | Bereits geplant; erst Import, später gegebenenfalls laufende Synchronisierung.                                      |
| PWA und zunächst Offline-Lesen                          | Bibliothek unterwegs verfügbar machen.                                                                 | Offline-Schreiben mit Konfliktauflösung deutlich aufwendiger und separat planen.                                    |
| Sichtungsdetails                                        | Optional Kino, Zuhause, Format oder eigene Fassung notieren.                                           | Seit 21. November: Ort und private Notiz je Sichtung, Tagebuchfilter und Jahresrückblick; Format/Fassung als Notiz. |
| Inhaltswarnungen                                        | Freiwillige Sensibilitäten berücksichtigen.                                                            | Nur mit geeigneter Herkunft, Lizenz und Datenabdeckung. „Keine Warnung vorhanden“ bedeutet nicht „unbedenklich“.    |

## 8. Technische Umsetzung im bestehenden Projekt

Die folgenden Namen sind Modellvorschläge, keine Aufforderung, alle Tabellen im Voraus anzulegen.

| Baustein | Passender Anschluss                                                                     | Wichtige Regel                                                                                                 |
| -------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| F01/F06  | Library/Catalog; kleine Präferenz- und Filtermodelle; bestehende Suchverträge erweitern | Regeln serverseitig validieren, Version speichern, lokale und externe Filterfähigkeiten unterscheiden.         |
| F02      | Gemeinsame Spoiler-Regel und Episodenanforderungen an Community-/Review-Inhalte         | Sichtbarkeit zuerst prüfen, dann Spoiler; auch Caches, SSR-Metadaten und E-Mails beachten.                     |
| F03      | Private episodengebundene Notizen neben bestehenden Titelnotizen                        | Keine privaten Notizen in öffentliche Karten, Suche, Aggregationen oder Empfehlungen übernehmen.               |
| F04      | Kreis, Mitgliedschaft, Kandidat, Stimme und Sitzung                                     | Eine Einladung erlaubt keinen Zugriff auf die übrige private Bibliothek.                                       |
| F05/F07  | Bewertungsdimensionen, Vorlagenversionen und Historie neben der aktuellen Titelwertung  | Genau eine aktuelle Wertung zählt zu Community-Aggregaten; Korrektur und neue Sichtung unterscheiden.          |
| F09      | Release-Ereignisse und Benachrichtigungs-Abonnements im vorhandenen Worker              | Stabile Schlüssel, Aktualisierung statt Duplikat, Versand nur bei aktivem Abonnement.                          |
| F08/F12  | Erklärbare Berechnung und sparsame vorberechnete Signale                                | Kein automatischer Zugriff auf private Bibliotheken anderer Personen; bestehende Aggregationsgrenzen erhalten. |

Alle fachlichen Browseraktionen bleiben über `/api` und gemeinsame Verträge. Metadaten und Nutzerdaten bleiben getrennt, der vorhandene OIDC-/Sitzungsablauf wird weiterverwendet. Dafür sind keine neuen Microservices nötig.

TMDB-Anbieterinformationen brauchen JustWatch-Attribution. Für kommerzielle TMDB-Nutzung ist laut FAQ eine passende Lizenz zu klären; zusätzliche Datenanbieter nicht als kostenlos verfügbare Grundlage voraussetzen. [Anbieterbedingungen](https://developer.themoviedb.org/reference/tv-series-watch-providers), [TMDB FAQ](https://developer.themoviedb.org/docs/faq)

Prüfungen pro Umsetzung: bestehende Format-/Typ-/Build-Prüfungen plus fachliche Tests zu tatsächlich neuen Regeln. Bei F02/F04/F12 sind Sichtbarkeit und Datenlecks kritische Browser-/API-Fälle; bei F01/F06 vor allem Auswahl, Filter, Persistenz und Korrektheit bei fehlenden Metadaten. Migrationen müssen bestehende Daten erhalten.

## 9. Ein realistischer erster Ausbauzyklus

Planungsannahme: eine mit dem Projekt vertraute Person, ungefähr 50–60 verfügbare Entwicklungstage innerhalb von drei Monaten. Bei Teilzeit verschiebt sich der Kalender entsprechend. Umfang nach jedem Abschnitt neu entscheiden.

| Abschnitt                          | Umfang                                                                                                                     | Erwartetes Ergebnis                                                   |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| **Start: 2–3 PT**                  | Mit 5–8 Personen ihre letzte Filmauswahl, eine pausierte Serie und ihre Watchlist durchgehen; kleine Klickentwürfe zeigen. | Prüfen, ob die drei empfohlenen Alltagsprobleme wirklich vorkommen.   |
| **Erstes Paket: 12–18 PT**         | F06 und F01 als zusammenhängender Ablauf, inklusive gezielter Validierung.                                                 | Aus der eigenen Bibliothek schnell etwas Passendes auswählen.         |
| **Wiedereinstieg: 6–9 PT**         | F03, Test mit tatsächlichen Rückkehrern; E01 höchstens als sehr kleiner Zusatzversuch.                                     | Pausierte Serien sinnvoll wieder aufnehmen.                           |
| **Verlässlicher Schutz: 11–17 PT** | F02 mit explizit begrenztem Inhaltstypen-Umfang und Prüfungen über die betroffenen Ausgabekanäle.                          | Ein konsistenter Spoiler-Schutz für die freigegebenen Bereiche.       |
| **Abzweigung: 5–8 oder 11–16 PT**  | F05 bei überwiegend persönlicher Nutzung **oder** F04 bei bereits aktiven kleinen Gruppen.                                 | Ein erkennbarer Schwerpunkt; nicht beide Zweige zugleich versprechen. |

Die untere bis mittlere Spanne passt in den angenommenen Zeitraum. Bei höheren Aufwänden wird die Abzweigung verschoben; Puffer und Fehlerbehebung gehen vor zusätzlichen Funktionen. F07–F12 sind danach ein Auswahlpool.

Vor einer öffentlichen Öffnung außerdem die bereits dokumentierten Lücken bei vollständiger Kontolöschung und Sitzungsverwaltung schließen. Das ist unabhängig von der Feature-Neuheit ein praktischer Bestandteil eines benutzbaren Kontos.

## 10. Woran man erkennt, ob es funktioniert

Zu Beginn sind beobachtete Abläufe und Interviews aussagekräftiger als Prozentwerte aus wenigen Konten. Die folgenden Kriterien sind vorgeschlagene Prüfziele, keine bereits gemessenen Ergebnisse.

- **F01:** Testpersonen gelangen schneller zu einer tatsächlich gewählten Option als mit ihrer bisherigen Liste. Ein Klick ist noch kein Beleg für eine Sichtung.
- **F03:** Rückkehrende Nutzer können den eigenen Stand und die nächste Folge erklären; prüfen, ob überhaupt genügend eigene Notizen entstehen.
- **F02:** In allen unterstützten Ausgabekanälen keine Leaks in den definierten Prüfkonstellationen; Nutzer verstehen die Grenzen manueller Spoilermarkierung.
- **F04:** Ein Kreis trifft eine Auswahl und organisiert einen weiteren Abend. Wiederholte Nutzung ist aussagekräftiger als viele angelegte Kreise.
- **F05/F06:** Zusätzliche Möglichkeiten verlängern den einfachen Speichervorgang nicht unnötig; gespeicherte Ansichten werden erneut geöffnet.

Falls später Produktmetriken ergänzt werden, nur notwendige Ereignisse erfassen und die Nutzer darüber informieren. Für den ersten Pilot reichen freiwilliges Feedback und vorhandene, für den Zweck freigegebene Daten.

## 11. Bewusst später entscheiden

- Native Mobil-Apps erst, wenn die wichtigsten Abläufe im responsiven Web tragen.
- Automatisches Scrobbling und Synchronisierung erst nach einer belastbaren Import-/Konfliktstrategie; vorhandene Sichtungen dürfen nicht doppelt zählen.
- Große KI-Chatoberfläche oder automatische Serien-Recaps erst nach einem belegten Bedarf und geeigneten Quellen. F01 und F03 funktionieren ohne diese Abhängigkeit.
- Bücher und weitere Medienarten erst nach einem klaren Film-/Serienkern; der vorhandene Ausbauplan sieht die spätere Erweiterung bereits vor.
- Zusätzliche öffentliche Bestenlisten und Watchtime-Wettbewerbe nur bei belegtem Wunsch. TaleShelf hat bereits Ranglisten und Meilensteine; daraus entsteht aktuell weniger zusätzlicher Alltagsnutzen als aus Auswahl und Wiedereinstieg.

**Konkrete nächste Entscheidung:** Das erste Umsetzungspaket aus **F06 + F01** spezifizieren. Parallel an wenigen echten Nutzern prüfen, ob **F03** genutzt würde. Danach **F02** als gemeinsame Grundlage für die weitere soziale Nutzung ausbauen.
