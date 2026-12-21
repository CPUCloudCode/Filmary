# Taleshelf · Übergabe an den Design-Agenten

## Auftrag

Überarbeite die bestehende Taleshelf-App zu einem eigenständigen, hochwertigen und konsistenten Produkt. Implementiere das neue Design im vorhandenen Monorepo. Die funktionierende Anwendung mit echten Daten, Anmeldung und gespeicherter Bibliothek ist die Grundlage.

Taleshelf ist eine persönliche und perspektivisch soziale Plattform zum Entdecken, Sammeln, Bewerten und Verfolgen von Filmen und Serien. Leitidee: **Your Stories. Your Universe.** AniList inspiriert Informationsarchitektur, Tracking, Bibliothek und spätere Profile/Statistiken; Letterboxd inspiriert Tagebuch, Reviews und Filmkultur; TMDB liefert Metadaten. Eine Streaming-Wiedergabe gehört nicht zum Produkt.

## Aktueller Stand

Das lokale System läuft vollständig in Docker. Die Architektur orientiert sich an Kurslink und LedgerFlow, insbesondere an der Trennung von Anwendung und Identität.

- Frontend: Next.js App Router, React, striktes TypeScript, Tailwind CSS, Radix-/shadcn-orientierte gemeinsame UI-Primitiven, Lucide, TanStack Query, React Hook Form/Zod, Motion.
- Backend: modulare NestJS-REST-API mit OpenAPI, Prisma 7 und PostgreSQL.
- Hintergrundverarbeitung: BullMQ-Worker und Redis; Metadaten-Cache und serverseitige Sitzungen.
- Identität: separater Keycloak mit eigener Datenbank, OIDC Authorization Code + PKCE, E-Mail-Verifikation, Login/Logout und Backchannel-Sitzungswiderruf.
- Der echte TMDB Read Access Token ist lokal konfiguriert. Live-Discovery wurde erfolgreich mit 20 Filmen geprüft. Der Token liegt ausschließlich in der ignorierten lokalen Umgebung.
- Bereits funktionsfähig: Filme/Serien entdecken und suchen, Titeldetails, Bibliothek mit Status, persönlicher Bewertung 1–100, Favoriten, privaten Notizen, Filtern, Sortierung, Raster-/Listenansicht und Pagination; Profil bearbeiten, Privatsphäre und JSON-Export.
- Dunkles/helles Design, mobile Navigation und globale Suche mit Ctrl/Cmd K sind vorhanden.
- Build, Typen, Lint, 13 Unit-Tests, drei Browser-Abläufe und Datenbankprüfungen wurden lokal erfolgreich durchgeführt. Details und Grenzen stehen in VALIDATION.md.

Noch geplant sind insbesondere Episoden-/Staffelfortschritt, tatsächliche Sichtungsereignisse und Rewatches, öffentliche Profile, Reviews, Follows, Aktivitätsfeeds, gemeinsame Listen, Benachrichtigungen, Empfehlungen und erweiterte Statistiken. Das Schema bereitet einige Beziehungen vor. Im Redesign keine unimplementierten Aktionen oder erfundenen Nutzerzahlen als funktionierende Produktelemente darstellen.

## Gestalterische Richtung

Eigenständige, filmkulturelle und persönliche Identität. Dunkler Grundton mit tiefen Anthrazitflächen und bewusst eingesetzten Violett-/Indigoakzenten; ein gleichwertig ausgearbeitetes helles Design. Reale Poster und Backdrops dürfen die Atmosphäre tragen.

Die Anwendung soll zugleich emotional und praktisch wirken: Freude am Entdecken, Orientierung in großen Sammlungen, schnelle tägliche Tracking-Aktionen. Hohe Informationsdichte durch gute Hierarchie, Abstände und Gruppierung erreichen. Lesbarkeit auf Mobilgeräten hat Vorrang vor winzigen Schriftgrößen.

Vermeide austauschbare SaaS-Kartenlandschaften, einen Netflix-artigen Streaming-Auftritt, übergroße wiederholte Hero-Banner, wahllose Verläufe, übermäßiges Glas und dekorative Animationen. AniList-Marke und proprietäre Gestaltung nicht kopieren.

## Prioritäten

1. **Designsystem und App-Shell.** Typografie, Farbtokens, Flächen, Abstände, Radien, Fokus-/Hover-/Disabled-Zustände sowie Buttons, Inputs, Dialoge, Tabs und Statusanzeigen konsistent gestalten. Desktop-Navigation, mobile Navigation und Suche überarbeiten.
2. **Discovery mit echten Daten.** Film-/Serienposter, sinnvolle Metadaten, klare Such- und Filterführung, passende Informationsdichte und eigenständige redaktionelle Atmosphäre. Die derzeitige einführende Bannerillustration darf überarbeitet oder ersetzt werden.
3. **Titeldetail und Bibliotheksaktion.** Poster/Backdrop, Titelinformationen und Beschreibung hierarchisieren. Status, persönliche Bewertung, Favorit und private Notizen gut erreichbar machen. Persönliche und Community-Bewertung klar unterscheiden.
4. **Bibliothek als zentrales Werkzeug.** Große Sammlungen übersichtlich darstellen; bestehende Filter, Status-Tabs, Sortierung, Raster-/Listenansicht und Pagination verfeinern. Künftige Filter/Bulk-Aktionen nur als ausdrücklich geplante Konzepte behandeln, sofern der Auftrag sie nicht funktional erweitert.
5. **Profil und Identität.** Bestehende Profil-/Privatsphäre-Einstellungen, Export und Konto-Verwaltung konsistent gestalten. Auch den separaten Keycloak-Auftritt berücksichtigen, ohne Login-Templates oder Authentifizierungsprotokolle selbst nachzubauen.
6. **Zustände und Barrierefreiheit.** Loading/Skeleton, leerer Katalog, fehlende Konfiguration, leere Bibliothek, Fehler, lange deutsche Titel, fehlende Poster, anonyme Benutzer und angemeldete Benutzer sorgfältig gestalten. Tastaturbedienung, sichtbarer Fokus, verständliche Labels, ausreichende Kontraste und Reduced Motion erhalten.

## Routen und wichtige Dateien

| Bereich                     | Route / Dateien                                                |
| --------------------------- | -------------------------------------------------------------- |
| Discovery                   | /, /movies, /shows; apps/web/src/components/discover.tsx       |
| Titeldetail                 | /media/[id]; apps/web/src/components/media-detail.tsx          |
| Bibliothek                  | /library; apps/web/src/components/library.tsx                  |
| Profil/Privatsphäre         | /profile; apps/web/src/components/profile.tsx                  |
| App-Shell und Navigation    | apps/web/src/components/shell.tsx                              |
| Sitzung und Transport       | apps/web/src/components/providers.tsx; apps/web/src/lib/api.ts |
| Design-Tokens und Styles    | apps/web/src/app/globals.css                                   |
| Gemeinsame UI               | packages/ui/src/index.tsx                                      |
| Transportverträge           | packages/contracts/src/index.ts                                |
| Keycloak-Theme              | apps/identity/themes/taleshelf/login/                          |
| Credits / Produkt-Roadmap   | /about, /roadmap                                               |
| Ursprüngliche Produktvision | docs/PRODUCT.md                                                |
| Architektur / Ausbau        | docs/ARCHITECTURE.md; docs/ROADMAP.md                          |

## Technische Grenzen

- Vorhandene API-Endpunkte, Datenmodelle, Sitzungen und gespeicherte Daten erhalten. Primär in apps/web und packages/ui arbeiten.
- Browserzugriffe bleiben Same-Origin über /api. Keine Datenbankzugriffe im Frontend und keine Zugangsdaten in Browser-Bundles, Screenshots, Logs oder Git.
- OIDC, HttpOnly-Cookies, CSRF-/Origin-Prüfung und Rollenprüfung beibehalten. Der Browser erhält keine IdP-Admin-Zugänge.
- Profile starten privat. Neue Film- und Serieneinträge folgen bei einem privaten Profil dem privaten Standard, sonst starten sie öffentlich innerhalb der Profil- und Bibliotheksfreigaben. Private Notizen bleiben auf die eigene Ansicht beschränkt.
- Reale TMDB-Daten verwenden; bestehende Fehler-/Leerzustände nicht durch statische Filmlisten ersetzen. Attribution berücksichtigen.
- Kein Datenbank-Reset, keine Volume-Löschung und keine unnötigen Keycloak-Neustarts. Der Nutzer kann bereits angemeldet sein.
- Kleine Änderungen brauchen nur gezieltes Rebuild des betroffenen Dienstes. Ein Docker-Neustart allein lädt keine Quellcodeänderungen in ein bereits gebautes Image.

## Lokal arbeiten und abnehmen

App: http://localhost:4180 · Keycloak: http://localhost:4181 · lokale Mails: http://localhost:4182.

Für einen neuen Checkout zuerst pnpm env:init und docker compose up -d --build --wait. Für TMDB ist ein eigener lokaler Read Access Token erforderlich; keine Umgebungsdateien aus anderen Projekten übernehmen. Die vorhandene lokale .env beibehalten.

Nach Web-Änderungen: docker compose up -d --build web. Für reine API-/Worker-Änderungen die entsprechenden Dienste gezielt bauen.

Das Redesign an Desktop und Mobil sowie in Dunkel/Hell prüfen, mindestens bei 1440 und 390 Pixeln Breite. Kernabläufe mit echten Daten beibehalten: suchen → Titel öffnen → anmelden → Eintrag speichern/bearbeiten → Bibliothek filtern → Profil ändern → abmelden. Zusätzlich Registrierung mit Verifikationsmail und zentralen Sitzungswiderruf nicht beschädigen.

Prüfungen aus README.md ausführen; bei visuellen Änderungen neue Screenshots kontrollieren. Bestandene Prüfungen nicht als Ersatz für tatsächliche Layoutkontrolle behandeln.

## Erwartetes Ergebnis

Eine implementierte, sichtbar bessere App mit zusammenhängender Identität und gut bedienbarer Bibliothek; wiederverwendbare Komponenten/Tokens; funktionierende Desktop-/Mobilansichten und ehrliche Zustände. Zum Abschluss kurz erklären, welche Designentscheidungen umgesetzt wurden, wie sie geprüft wurden und welche Produktfunktionen weiterhin geplant sind.
