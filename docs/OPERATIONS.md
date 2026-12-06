# Betrieb und Verifikation

## Production-Konfiguration

`.env.production.example` als eigene, nicht eingecheckte `.env.production` ausfüllen. Alle Secrets unabhängig mit einem Passwortmanager oder kryptographischem Generator erzeugen; die Sitzungsschlüssel exakt 64 Hexzeichen. Öffentliches APP_ORIGIN/IDENTITY_ORIGIN müssen HTTPS sein und zu den DNS-Namen passen. Die API verweigert sonst den Production-Start.

Images werden nicht auf dem Server gebaut, sondern mit `scripts/release-images.sh` nach GHCR gepusht und dort gezogen. Einrichtung, Release, Update und Rollback: [DEPLOYMENT.md](DEPLOYMENT.md).

```sh
docker compose -p filmary-production --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml config --quiet
docker compose -p filmary-production --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml pull
docker compose -p filmary-production --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml up -d --no-build --wait
```

DNS auf den Host, Ports 80/443 offen, Datenbank/Redis/API intern. Caddy stellt TLS-Zertifikate aus. Keycloak startet optimiert im Production-Modus und vertraut Proxy-Headern nur hinter dem internen Gateway. Keycloak-Admin, Management- und Health-Pfade werden am öffentlichen Identity-Host gesperrt; Administration über gesicherten Tunnel/VPN. Bootstrap-Admin nach Erstkonfiguration durch individuelle MFA-gesicherte Admin-Konten ersetzen.

SMTP ist in Produktion verpflichtend; lokalen Mailpit nicht veröffentlichen. Social Login in Keycloak unter Identity Providers konfigurieren; Callback ist `https://<identity>/realms/filmary/broker/<alias>/endpoint`. Keine privilegierte IdP-Service-Identität in der Filmary-App. TOTP/WebAuthn über Keycloak-Authentifizierungsflows einrichten; der Realm erfindet keine eigene Passwortsicherheit.

Für bestehende Realms übernimmt `scripts/configure-identity.mjs --smtp` die authentifizierten STARTTLS-Einstellungen aus `SMTP_*`. Optional richtet `--google` mit `GOOGLE_OIDC_CLIENT_ID` und `GOOGLE_OIDC_CLIENT_SECRET` den Google-Broker ein. Beide Optionen sind unabhängig und können gemeinsam gesetzt werden. Das Skript meldet sich über `IDENTITY_ADMIN_ORIGIN` an. Nutze dafür einen administrativen Tunnel und lade die Werte aus der privaten Konfiguration. `IDENTITY_ORIGIN` bleibt die öffentliche HTTPS-Adresse für den Google-Callback. Nach der Einrichtung separat Registrierung und Passwort-Reset per Mail sowie Google-Erstanmeldung und Verknüpfung eines bestehenden Kontos prüfen.

Für den Betrieb nach der Ersteinrichtung kann der Prozess ein kurzlebiges Token einer MFA-gesicherten Admin-Sitzung über `KEYCLOAK_ADMIN_ACCESS_TOKEN` übernehmen. Das Token nur dem laufenden Prozess bereitstellen.

Vor öffentlichem Betrieb TMDB-Lizenz und genehmigtes Logo im Credits-Bereich vervollständigen, Anbieter-/Datenschutzhinweise ergänzen, alle Container-/Dependency-Scans prüfen und einen echten Restore durchführen. Diese Lieferung ist ein geprüftes lokales Fundament, keine pauschale Sicherheitszertifizierung.

## Google-Login

Google ist ein Identity Provider in Keycloak. Filmary selbst sieht nur das Keycloak-Konto, `(issuer, subject)` bleibt gleich. Lokal und in Produktion je einen eigenen OAuth-Client verwenden.

**Google Cloud (einmalig):** In der Google Cloud Console ein Projekt anlegen und unter „Google Auth Platform“ die Branding-Angaben (App-Name, Support-Mail; für Produktion Startseite, Datenschutz-URL `https://<app>/privacy` und die autorisierte Domain) und die Zielgruppe „External“ setzen. Scopes: nur `openid`, `email`, `profile`. Diese gelten als nicht sensibel und brauchen keine Google-Prüfung. Solange die App im Status „Testing“ ist, können sich nur eingetragene Testnutzer anmelden.

**Lokal:**

1. Unter „Clients“ einen Client vom Typ „Web application“ anlegen, Redirect-URI `http://localhost:4181/realms/filmary/broker/google/endpoint`. Client-ID und Secret sofort kopieren; das Secret wird nur einmal angezeigt.
2. Unter „Audience“ das eigene Google-Konto als Testnutzer eintragen.
3. `GOOGLE_OIDC_CLIENT_ID` und `GOOGLE_OIDC_CLIENT_SECRET` in die lokale `.env` eintragen.
4. `node --env-file=.env scripts/configure-identity.mjs --google` ausführen. Das Skript gibt die Callback-URL aus; sie muss exakt der Redirect-URI entsprechen.
5. Prüfen: abmelden, auf der Login-Seite „Google“ wählen, beim ersten Login einen Benutzernamen festlegen. Zusätzlich mit einem bestehenden Passwortkonto derselben E-Mail anmelden: Keycloak verknüpft erst nach Bestätigung per Passwort oder Mail.

**Produktion:**

1. Einen zweiten Client anlegen, Redirect-URI `https://<identity-host>/realms/filmary/broker/google/endpoint`.
2. Vor der Aktivierung den Abschnitt zu Google-Anmeldung in der Datenschutzerklärung ergänzen (Google Ireland Ltd. als Anbieter, übermittelt werden Name, E-Mail und Google-Kennung).
3. Werte in die private `.env.production` eintragen. Keycloak ist nicht veröffentlicht; deshalb über SSH tunneln: auf dem Server `docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' filmary-production-identity-1` für die interne Adresse, lokal `ssh -N -L 14181:<adresse>:8080 <server>`.
4. Im Repository mit der Release-Version: `IDENTITY_ADMIN_ORIGIN=http://localhost:14181 node --env-file=<private .env.production> scripts/configure-identity.mjs --google`. Ist der Bootstrap-Admin schon gelöscht, ein kurzlebiges Token über `KEYCLOAK_ADMIN_ACCESS_TOKEN` übergeben.
5. In „Google Auth Platform → Audience“ auf „In production“ veröffentlichen, sonst bleibt der Login auf Testnutzer beschränkt. Danach Erstanmeldung und Verknüpfung eines bestehenden Kontos mit einem echten Konto prüfen.

Entfernen: in Keycloak unter „Identity Providers“ den Anbieter `google` löschen. Bereits verknüpfte Konten behalten ihr Passwort, sofern sie eines gesetzt haben.

## Persistenz, Migrationen und Rollen

App-Postgres, Identity-Postgres und Redis haben eigene Volumes. Der Migrationsdienst läuft mit DDL-Rolle; die API mit einer Rolle ohne CREATE/SUPERUSER. Der Worker erhält Metadatenrechte, Aggregatansichten und eng begrenzte Funktionen für Transfers, Kalender und Mail; keinen direkten Zugriff auf Nutzertabellen. Initialisierungsrollen werden nur beim ersten Start einer leeren App-DB angelegt. Eine spätere Passwortänderung in der Env ändert keine bestehenden PostgreSQL-Rollen.

`support-db-access` richtet nach der Migration das separate Login `filmary_support` samt Berechtigungen für das Support-Portal ein. Bei einem Upgrade `SUPPORT_DB_PASSWORD` als neues, unabhängiges Geheimnis setzen. Der Dienst übernimmt es beim Start und die Support-API verwendet nur dieses Login. Für einen Restore auf einer vorbereiteten Instanz muss die Rolle vor dem Einspielen vorhanden sein. Auf neuen Volumes legt die Initialisierung sie an. Anschließend die Berechtigungen mit `tests/database/support.sql` prüfen.

Neue Migrationen gegen eine separate Entwicklungsdatenbank erzeugen und SQL prüfen; keine `db push`-Deployments. `migrate deploy` läuft vor API und Worker. Für zurückzurollende Releases zuerst prüfen, ob das alte Binary das neue Schema lesen kann; destruktive Migrationen separat planen.

## Umzug einer Installation vom früheren Namen „Reelio“

Bis 0.13 hießen Compose-Projekt, Volumes, Datenbank (`reelio`), Rollen (`reelio_*`), SQL-Funktionen, Keycloak-Realm und Clients noch nach Reelio. Ein bestehender Stand zieht ohne Datenverlust um; danach melden sich alle nur neu an:

1. Backup wie unten erstellen und den Restore prüfen. Für einen Umzug bevorzugt dieses logische Backup verwenden. Falls stattdessen Volumes kopiert werden: zuerst **das gesamte alte Compose-Projekt einschließlich beider PostgreSQL-Dienste, Identity und Redis sauber stoppen** und den erfolgreichen Stopp prüfen. Erst dann die stillstehenden Volumes (`reelio_*` bzw. `reelio-production_*`) in neue `filmary…`-Volumes kopieren. Niemals laufende PostgreSQL-/Redis-Datenverzeichnisse mit `cp -a` kopieren. Alte Volumes als Rückfallebene erhalten; niemals gleichzeitig beide Projekte auf denselben Volumes starten.
2. App-Dienste stoppen, Datenbank und Identity laufen lassen: `docker compose stop web api worker support support-api staff`.
3. `sh scripts/rename-to-filmary.sh` benennt Datenbank, Rollen und Funktionen in place um (Passwörter bleiben gültig), stellt die Konten auf den neuen Issuer um und trägt die umbenannten Migrationen ein.
4. In `.env` die Werte `reelio…` durch `filmary…` ersetzen (`DATABASE_URL`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `KEYCLOAK_ADMIN`), dann `node --env-file=.env scripts/rename-identity-to-filmary.mjs`: Realm, Clients, API-Audience und Login-Theme werden umbenannt; ein Admin-Konto `filmary-admin` mit gleichem Passwort ersetzt `reelio-admin`.
5. Stack mit den neuen Images starten (`docker compose up -d --build --wait`). Browser-Einstellungen wie Theme und Ansichten übernimmt die App beim ersten Aufruf.

## Backup und Restore

- App und Identity täglich mit `pg_dump -Fc` sichern; Secrets im Secret Manager, Backups verschlüsselt und offsite speichern.
- Passwörter nie als CLI-Argument ausgeben. Beispiel aus dem Repo: `docker compose exec -T postgres pg_dump -U postgres -d filmary -Fc --file=/tmp/filmary.dump`, danach `docker compose cp postgres:/tmp/filmary.dump ./filmary.dump`. Dump enthält persönliche Daten und gehört außerhalb des Repositories.
- Restore ausschließlich in eine neu angelegte isolierte DB/Compose-Projektkopie mit eigenen Ports/Volumes. Zuerst Rollen über den Init-Schritt anlegen. **Vor dem App-Restore** auf genau dieser Kopie `scripts/prepare-database-restore.sql` mit `psql -v ON_ERROR_STOP=1 -v isolated_restore=1 -U postgres -d filmary` über stdin ausführen. Danach `pg_restore --clean --if-exists --exit-on-error --no-owner --role=filmary_migrator` und Migrationstatus prüfen. Der vorbereitende Schritt entfernt die breiten App-Default-Grants der frischen Initialisierung: Sonst kann ein Restore zusätzliche Rechte erben, obwohl der Dump sie nicht erteilt. Die gesicherten Objekt-ACLs und Default-ACLs werden aus dem Dump wiederhergestellt. Anschließend **alle** `tests/database/*.sql` gegen die Kopie prüfen; insbesondere darf `filmary_app` die Owner-Zuordnung nicht löschen und `filmary_worker` keine Nutzertabellen lesen. Identity separat wiederherstellen und Issuer-/Client-Konfiguration prüfen.
- Danach Readiness, Login, Profiländerung und vorhandene Bibliothek testen. Ein erfolgreicher Dump allein beweist keinen Restore.
- Redis enthält Sitzungen und Queue-Zustand; Verlust meldet Benutzer ab. Metadaten-Cache ist ersetzbar. DB bleibt Wahrheit für persönliche Daten.

## Beobachtbarkeit und Grenzen

API-Liveness prüft den Prozess. Readiness prüft PostgreSQL sowie eine kurzlebige Redis-Schreib-/Leseprobe und schlägt ab 90 % Redis-Speicherbelegung fehl. Der Worker schreibt seinen Heartbeat nur bei erfolgreicher DB-/Redis-Prüfung und laufenden Queue-Consumern; Docker prüft dessen Alter. Keycloak hat seinen eigenen Management-Healthcheck. Ein Docker-Healthcheck allein startet keinen Container neu: extern alarmieren und die Ursache prüfen. Strukturierte Logs redigieren geheime Kalender- und Jahreslinks. An Auth-Fehlerantworten wird keine rohe Providerantwort angehängt.

Sitzungslaufzeiten kommen aus Keycloak: ohne „Angemeldet bleiben“ maximal acht Stunden, mit „Angemeldet bleiben“ 30 Tage Inaktivität bzw. maximal 90 Tage (`realm.json`; bestehende Realms per `scripts/configure-identity.mjs`). Die API prüft Sitzungen höchstens alle fünf Minuten per Refresh-Token gegen Keycloak; sofort wirkt ein Session-Widerruf per Backchannel-Logout. Bei einem IdP-Ausfall bleiben normale Sitzungen bis zu 24 Stunden verwendbar, Staff-Rechte benötigen eine höchstens zehn Minuten alte erfolgreiche Identitätsprüfung. Lokales Abmelden funktioniert auch bei nicht erreichbarem IdP.

Die Kontolöschung entfernt nach Handle-Bestätigung die App-Daten und Sitzungen und führt anschließend zu Keycloaks eigener Löschbestätigung. Ein Abbruch wird ausdrücklich als verbliebene Anmeldeidentität angezeigt. Frische Realms aktivieren die Required Action `delete_account` und deren Account-Rolle. Bestehende Realms einmal mit `scripts/configure-identity.mjs` über lokalen Admin-Zugang/Tunnel aktualisieren und anschließend den kompletten Browserablauf testen. Der Realm-Import aktualisiert keinen vorhandenen Realm. Neue Mailjobs sind an die Empfänger-ID gebunden; vor Versand prüft der Worker, ob Adresse und Konto noch zusammengehören. Kontolöschung entfernt wartende Mailjobs; fehlgeschlagene Mails werden nach sieben Tagen und spätestens beim regelmäßigen 15-Minuten-Cleanup entfernt. Alte ungebundene Jobs werden beim Upgrade verworfen.

Sitzungen, Rate-Limits und BullMQ bleiben im persistenten Redis mit `noeviction`. Der ersetzbare TMDB-Cache liegt separat in `redis-cache` mit `allkeys-lru`, eigener Speichergrenze und ohne Persistenz. `CACHE_REDIS_URL` ist in Produktion verpflichtend und darf nicht dieselbe Instanz wie `REDIS_URL` verwenden. Cache-Ausfall nutzt den Provider-Fallback und beendet keine Sitzungen. Redis-Speicher, Queue-Alter/Fehler, RAM und Plattenplatz müssen überwacht werden. Produktions-Compose setzt Containergrenzen und rotiert Logs; die Grenzen an die gemessene VPS-Kapazität anpassen.

## Staff-Owner einrichten

Bestehende Owner-Zuordnungen bleiben beim Upgrade erhalten. Bei einer neuen Installation zuerst ein kontrolliertes Konto in Keycloak anlegen, E-Mail bestätigen, MFA aktivieren und sich einmal bei Filmary anmelden. Den Issuer und die unveränderliche Benutzer-ID (`sub`) in der Keycloak-Administration verifizieren.

Mit dem PostgreSQL-Administrationszugang im Filmary-Compose-Projekt verbinden, z. B. lokal mit `docker compose exec postgres psql -U postgres -d filmary`. In `psql` die beiden Platzhalter über die verifizierten Werte ersetzen:

```sql
\set owner_issuer 'https://identity.example.com/realms/filmary'
\set owner_subject 'ID-AUS-KEYCLOAK'

INSERT INTO "StaffOwner" (id, "userId")
SELECT 'owner', id FROM "User" WHERE issuer = :'owner_issuer' AND subject = :'owner_subject'
ON CONFLICT (id) DO NOTHING;
```

`INSERT 0 1` bestätigt die Erstanlage. Bei `INSERT 0 0` die Anmeldedaten oder bestehende Zuordnung prüfen. Danach im Staff-Panel anmelden und mit `/api/staff/me` die Rechte prüfen. Die App-Datenbankrolle hat für die Owner-Zuordnung Leserechte. Die Konsole benötigt für die Erstanlage Administratorrechte.
