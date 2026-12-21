# TaleShelf · Anmeldung über externe Dienste

Keycloak verwaltet weiterhin alle Anmeldeidentitäten. Jede externe Anmeldung führt zu einem
Keycloak-Konto und damit zur bestehenden eindeutigen `(issuer, subject)`-Zuordnung in TaleShelf.
Der Provider muss sich beim ersten Login eindeutig identifizieren. Keycloak verlangt eine
E-Mail-Adresse, verifiziert sie und fragt bei einer bestehenden E-Mail oder einem bestehenden
Benutzernamen ausdrücklich nach der Bestätigung bzw. erneuten Anmeldung am bestehenden Konto.
Es findet keine automatische Übernahme einer bestehenden Bibliothek anhand der E-Mail statt.

Wer bereits ein TaleShelf-Konto besitzt, meldet sich zuerst dort an und fügt unter
**Einstellungen → Konto → Verknüpfte Anmeldemethoden** weitere Anbieter hinzu. Keycloak bestätigt
die externe Identität per `idp_link`; TaleShelf startet die Aktion mit einer einmaligen,
sitzungsgebundenen Transaktion und prüft beim Rückweg den ursprünglichen Keycloak-Subject.
Die Anmeldung über weitere Dienste ist auch in den nativen Apps im Systembrowser möglich.
Eingerichtete zweite Faktoren werden über den Post-Broker-Flow geprüft.

## Registrierung der OAuth-Anwendungen

Für die Anmeldung werden eigene Callback-Adressen bei den Anbietern registriert. Die öffentlichen
Adressen müssen in Produktion HTTPS verwenden. `IDENTITY_ORIGIN` ist der öffentliche Keycloak-Origin.
Der Realm-Alias `filmary` ist aus Kompatibilitätsgründen weiterhin Teil des Issuers und der Callback-
Adressen. Die öffentliche Anwendung heißt TaleShelf.

| Anbieter  | Registrierung                                  | Callback                                                     | Variablen                                                  |
| --------- | ---------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------- |
| Google    | OAuth-Web-Client                               | `<IDENTITY_ORIGIN>/realms/filmary/broker/google/endpoint`    | `GOOGLE_OIDC_CLIENT_ID`, `GOOGLE_OIDC_CLIENT_SECRET`       |
| Hardcover | Developer-App mit `openid`, `profile`, `email` | `<IDENTITY_ORIGIN>/realms/filmary/broker/hardcover/endpoint` | `HARDCOVER_OIDC_CLIENT_ID`, `HARDCOVER_OIDC_CLIENT_SECRET` |
| Trakt     | OAuth-App mit PKCE S256 (Secret optional)      | `<IDENTITY_ORIGIN>/realms/filmary/broker/trakt/endpoint`     | `TRAKT_LOGIN_CLIENT_ID`, `TRAKT_LOGIN_CLIENT_SECRET`       |

Hardcover kennt keinen eigenen App-Typ für OIDC: Jede Developer-App ist ein OIDC-Client, sobald sie `openid`, `profile` und `email` freigibt (Discovery unter `https://api.hardcover.app/.well-known/openid-configuration`). Empfohlen sind eigene Login-Registrierungen für Hardcover und Trakt, damit der Widerruf eines
Sync-Zugangs die andere OAuth-App nicht betrifft. Wenn der Anbieter mehrere Callback-Adressen und
die passenden Scopes erlaubt, kann dieselbe Registrierung verwendet werden. Die bestehende
Sync-Konfiguration (`HARDCOVER_OAUTH_*`, `TRAKT_CLIENT_*`) bleibt unabhängig. Eine weitere
OAuth-App kann keinen E-Mail-Scope bereitstellen, den ein Anbieter nicht unterstützt.

Trakt übermittelt eine eindeutige Nutzer-UUID in `/users/settings`, aber keine dokumentierte
E-Mail-Freigabe. Die Nutzer:innen geben ihre Adresse deshalb bei Keycloak an. Der generische
Keycloak-OAuth-Broker erreicht die Trakt-Anbindung über zwei private API-Endpunkte im Docker-Netz.
Sie akzeptieren ausschließlich den konfigurierten Client, den exakten Keycloak-Callback und PKCE
bzw. einen Trakt-Bearer-Token. Die Datengrenze liefert nur UUID und Nutzername zurück. Kein Slug
wird als Login-Identität akzeptiert. Keycloak speichert keine dauerhaften Provider-Tokens für
den Login. Hardcover verifiziert die signierten ID-Tokens per JWKS, Issuer und Client-ID.

## Aktivierung in einer bestehenden Umgebung

1. OAuth-Registrierungen beim Anbieter entsprechend der Tabelle anlegen oder ergänzen. Für Trakt
   sind Development-Apps auf den Entwickler und bis zu 16 eingeladene Personen begrenzt. Für
   einen größeren Alpha-Test ist Production-Zugang nötig.
2. Die Zugangsdaten in der lokalen bzw. Produktionsumgebung hinterlegen. Die Trakt-Login-Variablen
   werden vom API-Container benötigt. Die Hardcover-/Google-Login-Secrets verwendet nur das
   administrative Konfigurationsskript.
3. API, Web und Identity mit den regulären Release-Images aktualisieren. Lokal beispielsweise
   `docker compose up -d --build --no-deps api web identity` (keine Datenbank-Resets).
4. Bei einer laufenden Identitätsumgebung die gewünschten Anbieter explizit konfigurieren:

   ```sh
   node --env-file=.env scripts/configure-identity.mjs --google --hardcover --trakt
   ```

   Die Flags können einzeln verwendet werden. Nur ausgewählte Anbieter werden angelegt oder
   aktualisiert. Der Anmeldebildschirm zeigt die tatsächlich in Keycloak aktivierten Anbieter.

5. Für jeden Anbieter zuerst Registrierung, E-Mail-Bestätigung, erneute Anmeldung, Verknüpfen
   eines bestehenden Kontos und das Entfernen einer zusätzlichen Anmeldemethode testen.

## Trennen, Widerruf und Wiederherstellung

- Datenabgleich und Login sind unabhängig. Das Entfernen eines Login-Anbieters löscht weder die
  Sync-Verbindung noch importierte Nutzerdaten. Sync kann weiterhin pausiert oder getrennt werden.
- Die letzte externe Anmeldemethode kann nur entfernt werden, wenn ein Passwort oder ein weiterer
  aktiver Anbieter vorhanden ist. Keycloak 26.8.2 zählt beim Entfernen eines Broker-Links alleinige
  Passkeys aktuell nicht als Ersatz. Passkeys bleiben als reguläre Anmeldeoption verfügbar.
- Bei der Löschung oder einer Sperre des externen Kontos kann die nächste externe Anmeldung nicht
  mehr erfolgreich sein. Ein bereits bestehender Keycloak-Login kann bis zum Sitzungsablauf
  weiterlaufen. TaleShelf-Konto, persönliche Daten und Wiederherstellung über bestätigte E-Mail
  bleiben unabhängig davon verfügbar. Eine abgelaufene oder widerrufene Sync-Berechtigung wird
  beim nächsten Abgleich als Verbindungsfehler behandelt.

Anbieter-Dokumentation: [Hardcover OIDC](https://hardcover.app/blog/hardcover-report-for-november-2026),
[Trakt OAuth](https://developer.trakt.tv/docs/authentication-oauth),
[Trakt App-Registrierung](https://developer.trakt.tv/docs/create-an-app),
[Keycloak Account Linking](https://www.keycloak.org/docs/latest/server_development/index.html#client-initiated-account-linking).
