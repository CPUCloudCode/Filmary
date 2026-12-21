# Mailversand mit Resend in Produktion einrichten

TaleShelf verschickt Mails aus zwei Prozessen:

- **Keycloak:** Bestätigung der E-Mail-Adresse und Passwort-Reset.
- **Worker:** Benachrichtigungen, Digests und Einladungen.

Beide nutzen dieselben `SMTP_*`-Werte aus `.env.production`. Lokal fängt Mailpit alles ab (http://localhost:4182). An der lokalen Umgebung ändert diese Anleitung nichts.

Rechne mit etwa 30 Minuten Arbeit. Dazu kommt die Wartezeit, bis sich die DNS-Einträge verbreitet haben.

## Voraussetzungen

- Zugriff auf die DNS-Verwaltung der Domain, im Beispiel `taleshelf.app`.
- Ein laufender VPS mit dem `fc`-Alias aus [DEPLOYMENT.md](DEPLOYMENT.md).
- Die private `.env.production`, auf dem Server und als private Kopie auf deinem Rechner.
- Lokal ein Checkout des Repositorys auf dem Stand des Releases und Node 22 oder neuer.

## 1. Konto und Sende-Domain anlegen

1. Ein Konto auf [resend.com](https://resend.com) anlegen. Als Privatperson echten Namen und echte Anschrift angeben, also dieselben Angaben wie `LEGAL_*`.
2. **Domains → Add Domain:**
   - Domain: eine eigene Sende-Subdomain, z. B. `mail.taleshelf.app`. So bleibt der Ruf der Hauptdomain getrennt, und andere Mail-Dienste auf `taleshelf.app` stören nicht.
   - Region: **Ireland (eu-west-1)**.
3. Resend zeigt jetzt mehrere DNS-Einträge an. Lege sie beim DNS-Anbieter **genau so** an. Kopiere Namen und Werte, statt sie abzutippen. Üblich sind:
   - **TXT `resend._domainkey.mail`:** der DKIM-Schlüssel.
   - **MX `send.mail`:** die Bounce-Adresse von Resend, Priorität wie angezeigt.
   - **TXT `send.mail`:** der SPF-Eintrag (`v=spf1 include:… ~all`).

   Manche DNS-Anbieter hängen die Domain automatisch an. Trage dort also nur den Teil vor `taleshelf.app` ein.

4. Einen DMARC-Eintrag für die Hauptdomain setzen, falls es noch keinen gibt:
   `TXT _dmarc` → `v=DMARC1; p=none; rua=mailto:dmarc@taleshelf.app`
   Wenn die Berichte nach ein paar Wochen sauber sind, auf `p=quarantine` erhöhen.
5. In Resend **Verify DNS Records** klicken und warten, bis die Domain auf **Verified** steht. Das dauert meist Minuten, selten bis zu 48 Stunden.

## 2. API-Key erzeugen

1. **API Keys → Create API Key:**
   - Name: `taleshelf-production`
   - Permission: **Sending access**, auf keinen Fall Full access.
   - Domain: nur `mail.taleshelf.app`.
2. Den Key sofort kopieren. Resend zeigt ihn nur einmal an.
3. Der Key gehört ausschließlich in `.env.production` und deine private Kopie. Niemals in Git, Tickets oder Chats.

## 3. `.env.production` ausfüllen

Auf dem Server und in deiner privaten Kopie:

```env
SMTP_HOST=smtp.resend.com
SMTP_PORT=587
SMTP_USER=resend
SMTP_PASSWORD=re_…            # der API-Key aus Schritt 2
SMTP_FROM=noreply@mail.taleshelf.app
SMTP_REPLY_TO=support@taleshelf.app
```

- `SMTP_USER` lautet wörtlich `resend`. Das ist nicht die Konto-E-Mail.
- `SMTP_FROM` ist nur die Adresse, ohne `TaleShelf <…>`. Den Anzeigenamen setzt Keycloak selbst. Die Adresse muss zur verifizierten Domain gehören. Ein echtes Postfach braucht sie nicht.
- `SMTP_REPLY_TO` ist das Postfach, in dem Antworten auf automatische Mails landen, bei TaleShelf `support@taleshelf.app` bei OVHcloud. Worker und Keycloak setzen es als `Reply-To`. Für einen bestehenden Realm übernimmt `scripts/configure-identity.mjs --smtp` den Wert.
- STARTTLS auf Port 587 ist in `docker-compose.prod.yml` fest eingestellt. Die Ports 25 und 465 sperren viele Hoster, darunter Hetzner; 587 funktioniert.

## 4. Konfiguration prüfen

Auf dem Server im Release-Checkout:

```sh
fc config --quiet && node scripts/check-production.mjs
```

Die Prüfung schlägt fehl, wenn eine der folgenden Bedingungen nicht erfüllt ist:

- SMTP-Benutzer und Passwort sind gesetzt.
- Worker und Keycloak verwenden dieselben Werte.
- Der Host ist nicht Mailpit.
- `SMTP_FROM` ist eine reine Adresse.

## 5. Worker, API und Keycloak neu starten

```sh
fc up -d --no-build --wait worker api identity
```

Damit lesen Worker und API die neuen Werte. **Keycloak übernimmt sie nur bei der allerersten Einrichtung des Realms.** Bei einem bestehenden Realm folgt deshalb Schritt 6.

## 6. Keycloak-Realm aktualisieren

Keycloak ist am öffentlichen Host für Administration gesperrt. Deshalb geht es über einen SSH-Tunnel.

1. Auf dem Server die interne Adresse von Keycloak ermitteln:
   ```sh
   docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' taleshelf-production-identity-1
   ```
2. Auf deinem Rechner den Tunnel öffnen und offen lassen:
   ```sh
   ssh -N -L 14181:<adresse>:8080 <server>
   ```
3. In einem zweiten Terminal, im Repository auf dem Stand des Releases:
   ```sh
   IDENTITY_ADMIN_ORIGIN=http://localhost:14181 node --env-file=<pfad/zur/privaten/.env.production> scripts/configure-identity.mjs --smtp
   ```
   Erwartete Ausgabe: `Realm SMTP updated. …` und `Identity updated: …`.
   Ist der Bootstrap-Admin schon gelöscht, zusätzlich `KEYCLOAK_ADMIN_ACCESS_TOKEN=<kurzlebiges Token>` voranstellen. Es stammt aus einer MFA-gesicherten Admin-Sitzung.
4. Den Tunnel mit `Ctrl+C` schließen.

Soll auch der Google-Login eingerichtet werden, gehen `--smtp --google` in einem Aufruf (siehe [OPERATIONS.md](OPERATIONS.md#google-login)).

## 7. Zustellung testen

Teste mit echten Postfächern, am besten bei Gmail und bei Outlook:

1. **Keycloak:** ein neues Konto registrieren und die Bestätigungsmail abwarten. Danach „Passwort vergessen“ auslösen und mit dem neuen Passwort anmelden.
2. **Worker:** in den Einstellungen Mail-Benachrichtigungen einschalten und sich von einem zweiten Konto eine Freundschaftsanfrage schicken lassen.
3. Im Resend-Dashboard unter **Emails** muss jede Mail auf **Delivered** stehen.
4. In Gmail die Mail öffnen und „Original anzeigen“ wählen. Erwartet sind `SPF: PASS`, `DKIM: PASS` und `DMARC: PASS`.
5. Landet eine Mail im Spam: DNS-Einträge in Resend erneut prüfen, und `SMTP_FROM` muss genau zur verifizierten Domain passen.

## 8. Datenschutz

- Der Auftragsverarbeitungsvertrag mit Standardvertragsklauseln gilt mit der Kontoeröffnung. Die unterschriebene Fassung unter **Settings → Documents** herunterladen und ablegen.
- Die Datenschutzerklärung nennt Resend bereits: Daten liegen in den USA, die Übermittlung läuft über DPF und Standardvertragsklauseln. Die Region Irland bestimmt nur den Versandort.
- Bei einem Anbieterwechsel `apps/web/src/i18n/messages/privacy-policy.ts` in allen Sprachen anpassen.

## Limits und Tarif

- **Free:** 100 Mails pro Tag, Stichtag Mitternacht UTC, und 3.000 pro Monat. Darüber hinaus ist nichts buchbar. Ist das Limit erreicht, lehnt Resend weitere Mails ab. Der Worker versucht jede Mail fünfmal mit wachsendem Abstand, insgesamt etwa acht Minuten lang. Danach ist sie verloren. Fehlgeschlagene Aufträge löscht er nach sieben Tagen. Passwort-Reset und Bestätigungsmails von Keycloak scheitern dann sofort.
- **Pro:** etwa 20 $ im Monat für 50.000 Mails, ohne Tageslimit. Wechseln, sobald Digests und Benachrichtigungen regelmäßig an die 100 pro Tag herankommen. Aktuelle Preise unter [resend.com/pricing](https://resend.com/pricing).
- Bounces und Spam-Beschwerden setzt Resend automatisch auf eine Sperrliste (**Suppressions**). Eine Adresse, die dort steht, bekommt keine Mails mehr, bis du sie entfernst.

## Fehlerbilder

| Symptom                                                  | Ursache und Lösung                                                                                 |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `535 Authentication failed`                              | `SMTP_USER` ist nicht `resend`, oder der API-Key ist falsch bzw. widerrufen.                       |
| `550`/`450`, Absender abgelehnt                          | `SMTP_FROM` gehört nicht zur verifizierten Domain, oder die Domain ist noch nicht verifiziert.     |
| Zeitüberschreitung beim Verbinden                        | Ausgehender Port 587 ist gesperrt. Mit `nc -vz smtp.resend.com 587` auf dem Server prüfen.         |
| Keycloak schickt nichts, der Worker schon                | Schritt 6 fehlt, der Realm nutzt noch die alten Werte.                                             |
| `Mail configuration differs between Worker and Keycloak` | Die `SMTP_*`-Werte in `.env.production` sind unvollständig. Prüfen und `fc config` erneut rendern. |

## Key wechseln

1. In Resend einen neuen Key mit denselben Rechten erzeugen.
2. In `.env.production` und der privaten Kopie eintragen.
3. Die Schritte 4 bis 6 wiederholen.
4. Den alten Key in Resend löschen.
