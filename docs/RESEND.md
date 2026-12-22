# Setting up mail delivery with Resend in production

Taleshelf sends mail from two processes:

- **Keycloak:** e-mail verification and password reset.
- **Worker:** notifications, digests and invitations.

Both use the same `SMTP_*` values from `.env.production`. Locally, Mailpit catches everything (http://localhost:4182). This guide changes nothing about the local environment.

Expect about 30 minutes of work, plus the time until the DNS records have propagated.

## Requirements

- Access to the DNS management of the domain, `taleshelf.app` in the example.
- A running VPS with the `fc` alias from [DEPLOYMENT.md](DEPLOYMENT.md).
- The private `.env.production`, on the server and as a private copy on your machine.
- Locally, a checkout of the repository at the release version and Node 22 or newer.

## 1. Create the account and the sending domain

1. Create an account at [resend.com](https://resend.com). As an individual, enter your real name and address, the same details as `LEGAL_*`.
2. **Domains → Add Domain:**
   - Domain: a separate sending subdomain, e.g. `mail.taleshelf.app`. This keeps the reputation of the main domain separate, and other mail services on `taleshelf.app` do not interfere.
   - Region: **Ireland (eu-west-1)**.
3. Resend now shows several DNS records. Create them at the DNS provider **exactly as shown**. Copy names and values instead of typing them. Usually these are:
   - **TXT `resend._domainkey.mail`:** the DKIM key.
   - **MX `send.mail`:** Resend's bounce address, priority as shown.
   - **TXT `send.mail`:** the SPF record (`v=spf1 include:… ~all`).

   Some DNS providers append the domain automatically. In that case, only enter the part before `taleshelf.app`.

4. Set a DMARC record for the main domain if there is none yet:
   `TXT _dmarc` → `v=DMARC1; p=none; rua=mailto:dmarc@taleshelf.app`
   Once the reports are clean after a few weeks, raise it to `p=quarantine`.
5. Click **Verify DNS Records** in Resend and wait until the domain is **Verified**. This usually takes minutes, rarely up to 48 hours.

## 2. Create an API key

1. **API Keys → Create API Key:**
   - Name: `taleshelf-production`
   - Permission: **Sending access**, never Full access.
   - Domain: only `mail.taleshelf.app`.
2. Copy the key immediately. Resend shows it only once.
3. The key belongs exclusively in `.env.production` and your private copy. Never in Git, tickets or chats.

## 3. Fill in `.env.production`

On the server and in your private copy:

```env
SMTP_HOST=smtp.resend.com
SMTP_PORT=587
SMTP_USER=resend
SMTP_PASSWORD=re_…            # the API key from step 2
SMTP_FROM=noreply@mail.taleshelf.app
SMTP_REPLY_TO=support@taleshelf.app
```

- `SMTP_USER` is literally `resend`. It is not the account e-mail.
- `SMTP_FROM` is the address only, without `Taleshelf <…>`. Keycloak sets the display name itself. The address must belong to the verified domain. It does not need a real inbox.
- `SMTP_REPLY_TO` is the inbox that receives replies to automatic mails, for Taleshelf `support@taleshelf.app` at OVHcloud. Worker and Keycloak set it as `Reply-To`. For an existing realm, `scripts/configure-identity.mjs --smtp` applies the value.
- STARTTLS on port 587 is fixed in `docker-compose.prod.yml`. Many hosters, including Hetzner, block ports 25 and 465; 587 works.

## 4. Check the configuration

On the server, in the release checkout:

```sh
fc config --quiet && node scripts/check-production.mjs
```

The check fails if one of the following conditions is not met:

- SMTP user and password are set.
- Worker and Keycloak use the same values.
- The host is not Mailpit.
- `SMTP_FROM` is a bare address.

## 5. Restart worker, API and Keycloak

```sh
fc up -d --no-build --wait worker api identity
```

Worker and API now read the new values. **Keycloak only applies them on the very first setup of the realm.** For an existing realm, step 6 follows.

## 6. Update the Keycloak realm

Keycloak is blocked for administration on the public host, so this goes through an SSH tunnel.

1. On the server, find Keycloak's internal address:
   ```sh
   docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' taleshelf-production-identity-1
   ```
2. On your machine, open the tunnel and keep it open:
   ```sh
   ssh -N -L 14181:<address>:8080 <server>
   ```
3. In a second terminal, in the repository at the release version:
   ```sh
   IDENTITY_ADMIN_ORIGIN=http://localhost:14181 node --env-file=<path/to/private/.env.production> scripts/configure-identity.mjs --smtp
   ```
   Expected output: `Realm SMTP updated. …` and `Identity updated: …`.
   If the bootstrap admin has already been deleted, additionally prepend `KEYCLOAK_ADMIN_ACCESS_TOKEN=<short-lived token>`. It comes from an MFA-protected admin session.
4. Close the tunnel with `Ctrl+C`.

If Google sign-in should be set up as well, `--smtp --google` works in one call (see [OPERATIONS.md](OPERATIONS.md#google-sign-in)).

## 7. Test delivery

Test with real inboxes, ideally at Gmail and Outlook:

1. **Keycloak:** register a new account and wait for the verification mail. Then trigger "Forgot password" and sign in with the new password.
2. **Worker:** enable mail notifications in the settings and have a second account send you a friend request.
3. In the Resend dashboard under **Emails**, every mail must show **Delivered**.
4. In Gmail, open the mail and choose "Show original". Expect `SPF: PASS`, `DKIM: PASS` and `DMARC: PASS`.
5. If a mail lands in spam: check the DNS records in Resend again; `SMTP_FROM` must match the verified domain exactly.

## 8. Privacy

- The data processing agreement with standard contractual clauses applies once the account is opened. Download the signed version under **Settings → Documents** and file it.
- The privacy policy already names Resend: data is stored in the USA, the transfer is based on the DPF and standard contractual clauses. The region Ireland only determines the sending location.
- If you change the provider, adjust `apps/web/src/i18n/messages/privacy-policy.ts` in all languages.

## Limits and plan

- **Free:** 100 mails per day, reset at midnight UTC, and 3,000 per month. Nothing beyond that can be booked. When the limit is reached, Resend rejects further mails. The worker tries every mail five times with increasing intervals, about eight minutes in total. After that it is lost. Failed jobs are deleted after seven days. Password reset and verification mails from Keycloak then fail immediately.
- **Pro:** about $20 per month for 50,000 mails, without a daily limit. Switch as soon as digests and notifications regularly approach 100 per day. Current prices at [resend.com/pricing](https://resend.com/pricing).
- Resend automatically puts bounces and spam complaints on a suppression list (**Suppressions**). An address on it receives no more mail until you remove it.

## Troubleshooting

| Symptom                                                  | Cause and solution                                                                                |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `535 Authentication failed`                              | `SMTP_USER` is not `resend`, or the API key is wrong or revoked.                                  |
| `550`/`450`, sender rejected                             | `SMTP_FROM` does not belong to the verified domain, or the domain is not verified yet.            |
| Timeout when connecting                                  | Outgoing port 587 is blocked. Check with `nc -vz smtp.resend.com 587` on the server.              |
| Keycloak sends nothing, but the worker does              | Step 6 is missing; the realm still uses the old values.                                           |
| `Mail configuration differs between Worker and Keycloak` | The `SMTP_*` values in `.env.production` are incomplete. Check them and render `fc config` again. |

## Rotating the key

1. Create a new key with the same permissions in Resend.
2. Enter it in `.env.production` and the private copy.
3. Repeat steps 4 to 6.
4. Delete the old key in Resend.
