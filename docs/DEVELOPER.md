# Taleshelf Developer API

Das Entwicklerpanel liegt unter **Einstellungen → Entwickler**. Die öffentliche Einstiegsdokumentation liegt unter `/developers`. OAuth-Registrierung, Testeinladungen und Freigaben verwenden dasselbe Taleshelf-Konto wie die Bibliothek. Für die erste API-Version genügt der bestehende App-Origin. Eine eigene Developer-Subdomain könnte später Dokumentation, Changelog und Support bündeln, sobald der Umfang einen eigenen Einstieg rechtfertigt.

## Apps und Einwilligung

- **DEV** erlaubt dem Besitzer und neun eingeladenen Taleshelf-Konten den Zugriff. Einladungen reservieren einen Platz, verfallen nach 24 Stunden und sind einmal einlösbar. HTTPS funktioniert auch im DEV-Modus. HTTP ist für exakt registrierte Adressen auf `localhost`, `127.0.0.1` und `[::1]` zulässig.
- **PROD** verwendet eine eigene Client-ID und HTTPS-Callbacks. Jedes zugangsberechtigte Taleshelf-Konto kann auf der Einwilligungsseite zustimmen. Umgebungen und Client-Typen werden bei der Registrierung festgelegt.
- Public Clients verwenden PKCE S256. Confidential Clients verwenden zusätzlich ein einmal angezeigtes Secret. Eine App hat bis zu fünf exakte Callback-URLs und mindestens einen Scope.
- Die Einwilligung zeigt den Besitzer, das Taleshelf-Konto, die Ziel-URL und die angefragten Berechtigungen samt Feldbeschreibung. DEV-Apps tragen dort einen Testmodus-Hinweis. Die ausgewählten Scopes schließen private Einträge ein. Mitglieder können ihre Freigaben im Entwicklerpanel widerrufen.

## Entwicklerpanel

- **Neue App** öffnet einen Dialog mit Auswahlkarten für Umgebung und Client-Typ. Callback-URLs werden zeilenweise geprüft (`developerRedirectProblem` in `@taleshelf/contracts`), bevor etwas gesendet wird. Nach dem Anlegen zeigt ein Dialog Client-ID und gegebenenfalls das einmalige Secret mit Link zum Quickstart.
- Jede App-Karte zeigt Erstellungsdatum, Anzahl verbundener Mitglieder, Umgebung und Typ. Aufgeklappt: Zugangsdaten mit vorbefüllter Beispiel-Autorisierungs-URL, Konfiguration (Lesansicht, Bearbeiten mit Hinweis, wie viele Mitglieder nach einer Callback- oder Scope-Änderung erneut zustimmen müssen), Testkonten mit Platzanzeige und das Löschen.
- **Verbundene Apps** zeigt je Freigabe Besitzer, Scopes, „freigegeben am“, „zuletzt aktiv“ und das Ende des Grants. „Zuletzt aktiv“ leitet sich aus der jüngsten Access-Token-Ausgabe ab (`accessExpiresAt` minus zehn Minuten); es gibt keine zusätzliche Protokollierung einzelner API-Aufrufe.
- **Persönliche Zugriffstokens** stehen als eigener Bereich zwischen Apps und Verbundenen Apps (siehe unten).
- `/developers` ist die öffentliche Doku mit Quickstart, Parameter-, Fehler- und Limit-Tabellen und kopierbaren Beispielen (cURL, JavaScript). Inhalte sind englisch, der Seitentitel folgt der App-Sprache.

## OAuth 2.0

| Methode und Pfad                              | Funktion                                                                                                                                                                           |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /.well-known/oauth-authorization-server` | Metadaten nach RFC 8414                                                                                                                                                            |
| `GET /api/oauth/authorize`                    | Browser-Autorisierung mit `response_type=code`, `client_id`, exakter `redirect_uri`, `scope`, `code_challenge` und `code_challenge_method=S256`. Clients senden und prüfen `state` |
| `POST /api/oauth/token`                       | Form-POST mit `grant_type=authorization_code`, `code`, `redirect_uri` und `code_verifier` oder mit `grant_type=refresh_token` und `refresh_token`                                  |
| `POST /api/oauth/revoke`                      | Form-POST mit `token`, widerruft den zugehörigen Zugriff samt Refresh-Token                                                                                                        |

Public Clients senden die `client_id` im Formular. Confidential Clients verwenden `client_secret_basic` oder `client_secret_post`. Clients prüfen im Callback auch `iss` gegen den erwarteten Taleshelf-Origin. Die Rückgabe erfolgt per Query-Parameter. Web-Apps rufen die Maschinenendpunkte ohne Taleshelf-Cookies auf. Die CORS-Freigabe gilt für diese Endpunkte und die Metadaten.

Codes sind einmalig und zwei Minuten gültig. Access-Tokens laufen spätestens nach zehn Minuten ab. Refresh-Tokens rotieren bei jedem Tausch. Ein erneut verwendeter Refresh-Token widerruft den zugehörigen Zugriff. Der Grant läuft 30 Tage nach dem ersten Token-Tausch ab. Clients speichern Tokens vertraulich und führen Refresh-Aufrufe pro Grant seriell aus.

Die API implementiert OAuth für delegierten Datenzugriff. Keycloak bleibt Taleshelfs eigener Identitätsprovider. Für externe Apps gibt es keine Keycloak-Client-Registrierung, Realm-Rollen oder OIDC-Identitätstokens. Die Browserendpunkte nutzen Taleshelfs bestehende HttpOnly-Sitzung und CSRF-Prüfung. Opaque externe Credentials werden gehasht gespeichert und nur von den eigenen Bearer-Endpunkten akzeptiert. Änderungen an Callbacks oder Scopes, Secret-Rotation, App-Löschung und Entfernen eines Testkontos invalidieren die betroffenen Grants. Die Selbstbedienung begrenzt die Registrierung auf zwölf Clients je Konto. Aktive Kontosperren unterbinden delegierten Zugriff sowohl für den App-Besitzer als auch für das freigebende Konto.

## Nutzerdaten

| Methode und Pfad         | Scope          | Felder                                                                                                                                            |
| ------------------------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/me/library` | `library:read` | `id`, `mediaId`, `status`, `rating` (1–100 oder null), `favorite`, `updatedAt`                                                                    |
| `GET /api/v1/me/history` | `history:read` | `id`, `mediaId`, `episodeId` (null bei Filmen), `watchedAt`, `datePrecision` (`DAY`, `MONTH`, `YEAR`), `backfill` (Nachtrag ohne bekanntes Datum) |

Beide Routen erfordern `Authorization: Bearer <access_token>` und leiten die Konto-ID aus dem Grant ab. Beide liefern `{ items, next_cursor }`. `limit` akzeptiert 1 bis 100 und steht standardmäßig auf 50. Für Folgeseiten wird `next_cursor` als `cursor` übergeben. Filme und Serien lassen sich im Taleshelf-Web über `/media/<mediaId>` öffnen. Alle IDs sind Taleshelf-IDs.

Katalogsuche, Titel, Bilder, TMDB-IDs, Provider-Rohdaten, private Freitextnotizen und Daten anderer Konten liegen außerhalb des API-Vertrags. Externe Katalognutzung benötigt eine eigene passende Lizenz. Die TMDB-FAQ beschreibt die nichtkommerzielle Nutzung mit Attribution. Die öffentlich wiedergegebenen Bedingungen beschränken die Unterlizenzierung von API-Zugriff und Inhalten. Für eine Metadaten-Weitergabe ist eine explizite Klärung mit TMDB ein eigener Schritt. [TMDB Developer FAQ](https://developer.themoviedb.org/docs/faq) · [Wiedergabe der TMDB-API-Bedingungen](https://apis.io/api-terms/tmdb/tmdb-terms-of-service/#redistribution)

OAuth eignet sich für Apps, die im Auftrag von Taleshelf-Mitgliedern arbeiten. Öffentliche API-Keys für den Zugriff auf einen Katalog haben eine andere Aufgabe und sind für diesen Umfang nicht erforderlich.

## Persönliche Zugriffstokens

Für eigene Skripte gibt es seit Migration `202612110001_developer_tokens` persönliche Zugriffstokens (`DeveloperToken`). Sie lesen ausschließlich die Daten des eigenen Kontos über dieselben Endpunkte `/api/v1/me/*`.

- Format `fpat_` plus 43 Zeichen. Gespeichert werden nur der SHA-256-Hash, die ersten sechs Zeichen als Erkennungshilfe, Scopes, Ablauf und `lastUsedAt`. Der Token erscheint einmal nach dem Erstellen.
- Laufzeit 7, 30, 90 oder 365 Tage, nie unbefristet. Höchstens zehn aktive Tokens je Konto; abgelaufene werden beim Anlegen und stündlich entfernt.
- `GET/POST /api/developer/tokens`, `DELETE /api/developer/tokens/:id` (Sitzung und CSRF wie das übrige Panel). Der Bearer-Pfad in `OAuthService.resource` erkennt das Präfix, prüft Ablauf, Kontosperre und Scope und schreibt `lastUsedAt` höchstens alle fünf Minuten.
- Widerruf wirkt sofort. Die Datenschutzerklärung nennt die Tokens im Abschnitt „Verbundene Entwickler-Apps“.

## Betrieb

Das Release braucht zuerst die additive Prisma-Migration, danach API, Web und die aktualisierte Caddy-Konfiguration. Der Closed-Beta-Passwortschutz bleibt auf Registrierung, Anmeldung, Einwilligung und der Doku. Für die eng begrenzten Metadaten-, Token- und Datenschnittstellen gelten eigene Protokoll- und Bearer-Prüfungen. Der Worker braucht keine zusätzlichen Zugriffsrechte. OAuth richtet sich nach [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html).
