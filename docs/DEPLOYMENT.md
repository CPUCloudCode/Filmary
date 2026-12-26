# Deployment to a VPS

The binding procedure for releases and production operation of Taleshelf. Agents and humans follow this document; record deviations here. See also [OPERATIONS.md](OPERATIONS.md) (backup/restore, roles, observability).

## Principles

- **Never build on the server.** Images are built with GitHub Actions or on a development machine, pushed to GHCR and only pulled on the VPS. The Next.js build needs several GB of RAM and would endanger the running service.
- **Every release has a version** (`0.14.0`, `0.14.0-beta.1`) and corresponds to exactly one commit with the Git tag `v<version>`. No `latest`.
- **Images contain no secrets and no server addresses.** Everything comes from `.env.production` at runtime (only on the server, `chmod 600`, never committed). `.dockerignore` excludes `.env*`.
- **No database or volume resets.** Migrations run forward through the `migrate` service.
- **Runtime:** public Node services run as UID 65532 in a minimal distroless base without shell or package manager. Diagnose through Node or separate tooling containers. The shared `database` release image for app and identity contains PostgreSQL 18.7 with package updates and runs directly as `postgres`, without `gosu`. Migration and database tools remain separate images. On updates keep using existing PostgreSQL 18 volumes; follow the notes on indexes in the minor releases.
- **Dependency fixes:** the `gateway` release image builds Caddy 2.11.9 with `x/net` 0.62.0. The identity image replaces Guava with the SHA-256-verified 33.7.2-jre and then runs Keycloak's build. The original JAR file name is kept because of the upstream classpath; the internal Maven version is updated. Review this interim fix with the next Keycloak update and remove it once the vendor ships the fix. Build all images exclusively with the release script outside the VPS.

## Capacity (beta)

Measured idle (local stack): Keycloak ≈ 520 MB, API ≈ 245 MB, worker ≈ 175 MB, web/support/support API/staff 45–85 MB each, Postgres/Redis/identity DB/Caddy 20–85 MB each, together ≈ 1.4 GB. Plan for 2–2.5 GB under load.

- **Recommendation:** x86 VPS (`linux/amd64`, matching the images) with 4 GB RAM, 2 vCPU, 2 GB swap, located in Germany/EU. ARM servers need `TALESHELF_PLATFORM=linux/arm64` for the release.
- **Redis:** sessions, rate limits and queues use `redis` with `REDIS_MAXMEMORY` (default 512 MB) and `noeviction`. The TMDB response cache separately uses `redis-cache` with `REDIS_CACHE_MAXMEMORY` (default 256 MB), `allkeys-lru` and no persistence. This separation is mandatory in production. Readiness checks that Redis is writable and refuses from 90 % usage of the core Redis. Set `vm.overcommit_memory=1` on the host so that Redis background saving does not fail at `fork`.
- **Limits:** the production overlay sets RAM, CPU and PID limits per service and rotating container logs. The memory limits may add up to more than the host RAM; they do not replace measuring peak load, swap, disk and OOM restarts on the actual VPS. Overrides are in `.env.production.example`.
- **Images** (avatars, banners, community images) deliberately live in Postgres (limits 1–3 MB, cropped in the browser). They respect profile visibility and are automatically part of the database backup. Object storage (S3-compatible, EU region, private with signed URLs) only pays off from several GB or with new image features.

## TMDB budget

TMDB states an upper limit "somewhere in the 40 requests per second range" ([Rate Limiting](https://developer.themoviedb.org/docs/rate-limiting)); it applies to the server (one IP, one key), not per user. Browsers load posters and images directly from `image.tmdb.org`.

- Shared limiter through Redis for API and worker (`packages/metadata/src/rate-limit.ts`): `TMDB_REQUESTS_PER_SECOND=35`, `TMDB_MAX_CONCURRENT=20` (upper limit 40). Imports additionally at most 4/s. A `429` sets a shared pause according to `Retry-After`.
- Interactive requests wait at most 6 s for a slot, then the cache takes over.
- Cache (`apps/api/src/catalog/swr-cache.ts`): stale-while-revalidate. Expired entries are served immediately and renewed in the background, and remain a fallback for TMDB outages for up to 7 days; simultaneous misses of the same key share one request.
- Non-commercial use is free; advertising or paid features need a commercial TMDB license. Check attribution and logo in the credits section before the public launch.

## Book sources

All book sources are free; without a key a source stays off and the app shows this openly (details and license rules: [Books](BOOKS.md#sources-architecture-014)).

- `OPEN_LIBRARY_ENABLED` / `OPEN_LIBRARY_CONTACT`; `DNB_ENABLED=true` (German National Library, no key, CC0).
- `HARDCOVER_API_TOKEN`: personal token of an operator account at hardcover.app → Settings → API (server only, never in the browser; expires after the chosen period and may be reset without notice during their beta). Free plan 60/min, 5,000/day; Taleshelf uses at most 4,500/day and catalog data only. Hardcover requires a DMCA/takedown page for publicly shown images: `/copyright` (footer "Copyright (DMCA)") describes notice, removal, counter-notice and repeat cases; the contact address comes from `LEGAL_NAME`/`LEGAL_ADDRESS`/`LEGAL_EMAIL`. These values must be set before the public launch, otherwise the page openly shows that the contact is missing. For US safe harbor, additionally register a DMCA agent with the U.S. Copyright Office (optional, paid).
- `GOOGLE_BOOKS_API_KEY`: Google Cloud project → enable "Books API" → API key, restricted to the Books API and the server IP. 1,000 requests/day free, Taleshelf uses at most 900. Google values are kept for 30 days only.
- `HARDCOVER_OAUTH_CLIENT_ID` / `HARDCOVER_OAUTH_CLIENT_SECRET`: developer app of type "Web app (server-side)" for the account connection. Register `https://<APP_HOST>/api/books/hardcover/callback` as the redirect URI (locally `http://localhost:4180/api/books/hardcover/callback`); different public addresses through `HARDCOVER_OAUTH_REDIRECT_URI`. Hardcover shows the secret only once; it belongs in `.env.production` only.
- `TRAKT_CLIENT_ID` (optionally `TRAKT_CLIENT_SECRET`): app at trakt.tv/oauth/applications for import and optional sync with a Trakt account. Sign-in uses PKCE, so the client ID is enough; a secret is only sent if Trakt issued one. Development apps only admit the owner and up to 16 invited people; regular operation needs production access (separate client ID, `https://` redirects only). Redirect URI `https://<APP_HOST>/api/me/trakt/callback` (locally `http://localhost:4180/api/me/trakt/callback`); different public addresses through `TRAKT_REDIRECT_URI`. An empty client ID turns the connection off, the file import remains. Details on PKCE, production access and token renewal: [TRAKT.md](TRAKT.md).
- `NYT_BOOKS_API_KEY`: developer.nytimes.com → app with "Books API" (only the API key is needed, not the secret). 500/day, 5/min; the overview is fetched at most every 12 hours. The mandatory credit "Data provided by The New York Times" is shown below the list.
- Paid sources (ISBNdb from $14.99/month, API.market) are not connected; the adapter path is described in BOOKS.md.

## Building a release

One run of the workflow **Publish Taleshelf release** does everything. It needs no `.env`, no server access and no manually stored secrets.

1. Write the release notes as `docs/releases/<version>.md` (first line `# <version> · <title>`) and merge them to `main` with the change. A pre-release such as `0.24.0-beta.1` uses the notes of `0.24.0`.
2. Wait until "Taleshelf checks" is green for this commit on `main`.
3. **Actions → Publish Taleshelf release → Run workflow**: branch `main`, enter the version without `v`. The apps are only built when their own version is new ([Releases of the apps](APPS.md#releases-github)); turn off "Build the apps" to leave them out in any case. Or on the command line: `gh workflow run release.yml -f version=0.24.0`.
4. The workflow checks version, notes and CI run, pushes the ten images to GHCR, builds new apps for Windows, macOS, Linux and Android (iOS only with the option `ios`) and creates a **draft release** `v<version>` with notes, downloads and `SHA256SUMS.txt`.
5. Check the draft (try an installer) and publish it. Only this creates the Git tag on exactly the built commit and makes the apps visible on the download page.
6. Update the server: [Update and rollback](#update-and-rollback).

If a job fails for a temporary reason, "Re-run failed jobs" continues the same run. If the content changes, use a new version; a published version is never overwritten.

Signed apps only need additional Actions secrets; without them, the workflow builds test versions and says so in the release: [Signing secrets](APPS.md#signing-secrets).

If GHCR rejects individual packages with `denied` when pushing, check under "Manage Actions access" in the settings of the affected package whether `CPUCloudCode/Taleshelf` has write access. `packages: write` in the workflow applies within the limits of the package access. Packages created by the workflow itself are linked to the repository automatically. This mainly concerns older packages created by hand. [GitHub package permissions](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)

### Images without GitHub Actions

Once: create a GitHub personal access token (classic) with `write:packages` and run `docker login ghcr.io -u CPUCloudCode` (token as password). Packages stay private.

```sh
pnpm format:check && pnpm check            # or the Docker toolchain from the README
git commit …                               # the working tree must be clean
sh scripts/release-images.sh 0.14.0-beta.1 # builds and pushes database, migrate, api, worker, web, support-api, support, staff, identity, gateway one after the other
git tag -a v0.14.0-beta.1 -m "Taleshelf 0.14.0-beta.1" && git push origin v0.14.0-beta.1
```

Result: `ghcr.io/cpucloudcode/taleshelf-<service>:<version>` with OCI labels for source, version and commit (releases before the renaming remain under `ghcr.io/cpucloudcode/filmary-<service>`; moving existing servers: [OPERATIONS.md](OPERATIONS.md#moving-an-installation-from-the-former-name-filmary)).

### Browser run with real metadata

Start the workflow "Taleshelf checks" manually with `provider_e2e` and the Actions secret `TALESHELF_TMDB_ACCESS_TOKEN`. Missing TMDB access or missing catalog data abort the run. Open Library tests are enabled in this run as well. Failed cases are repeated once after the rate limit window has passed. A case that only passes on repetition remains visible in the Playwright report.

## Domain and DNS

The production domain is `taleshelf.app`, registered with OVHcloud. The `.app` ending is fixed to HTTPS (HSTS preload): browsers never open it over HTTP. The gateway automatically obtains the certificates for all hosts from Let's Encrypt. No certificate or hosting from the registrar is necessary.

| Name in the zone | Type                      | Target                                                  | Purpose                                                                   |
| ---------------- | ------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------- |
| (empty)          | A, AAAA if available      | IP of the VPS                                           | `APP_HOST`: app, browser API at `/api`, developer API at `/api/v1`        |
| `www`            | A, AAAA or CNAME          | IP of the VPS or `taleshelf.app.`                       | Permanently redirects to `https://taleshelf.app`                          |
| `auth`           | A, AAAA if available      | IP of the VPS                                           | `IDENTITY_HOST`: sign-in, registration and account security (Keycloak)    |
| `support`        | A, AAAA if available      | IP of the VPS                                           | `SUPPORT_HOST`: help center, tickets and staff area at `/staff`           |
| `mail`           | TXT/MX as shown by Resend | Values from the Resend dashboard                        | Sender domain for mail, not a web service ([RESEND.md](RESEND.md))        |
| (empty)          | CAA (optional)            | `0 issue "letsencrypt.org"` and `0 issue "sectigo.com"` | Only Let's Encrypt and Caddy's fallback CA ZeroSSL may issue certificates |

There is deliberately no separate `api.` subdomain. The browser API runs at the same address as the app (`https://taleshelf.app/api`), so HttpOnly session cookies and CSRF protection work without cross-origin exceptions. The developer API (`https://taleshelf.app/api/v1`) and the OAuth metadata live there as well.

Only set AAAA records if the VPS is reachable over IPv6 and the firewall opens 80/443 for IPv6 as well. Let's Encrypt prefers IPv6 for its check; a dead AAAA record makes the certificate request fail.

**Creating records at OVHcloud:** Control Panel → Web Cloud → Domain names → `taleshelf.app` → tab "DNS zone". Subdomains are not bought or created separately: every record in the zone is one.

1. Change the existing default records of the domain itself and of `www` (A/AAAA to an OVH parking page) to the IP of the VPS with the pencil icon, or delete them. A CNAME from `www` to `taleshelf.app.` can stay. MX and SPF records for OVH mail do no harm; Resend uses its own subdomain `mail`.
2. "Add an entry" → type "A" → enter `auth` under "Subdomain" (leave the field empty for the domain itself) → enter the IPv4 address of the VPS under "Target" → Next → Confirm. Repeat for `support` and `www`, and with type "AAAA" for IPv6.
3. The tab "DNS servers" stays on the OVH servers. DNSSEC can optionally be enabled there.
4. Changes are usually visible after a few minutes, after the displayed TTL at the latest. Check: `nslookup auth.taleshelf.app 1.1.1.1`.

Only start the gateway once all names point at the VPS. Otherwise the certificate request fails, and Let's Encrypt blocks further attempts after five failures per name and hour.

**Callback addresses in production** (register them at the providers in addition to the local ones, details in [IDENTITY_PROVIDERS.md](IDENTITY_PROVIDERS.md)):

- Sign-in: `https://auth.taleshelf.app/realms/taleshelf/broker/google/endpoint`, likewise `…/broker/hardcover/endpoint` and `…/broker/trakt/endpoint`
- Hardcover account connection: `https://taleshelf.app/api/books/hardcover/callback`
- Trakt import and sync: `https://taleshelf.app/api/me/trakt/callback`

## Setting up the VPS (once)

1. **System:** Ubuntu 24.04 LTS. Create a deploy user with an SSH key; set `PasswordAuthentication no` and `PermitRootLogin no` in `/etc/ssh/sshd_config`. Enable `unattended-upgrades`. Create 2 GB of swap and set `vm.overcommit_memory=1` in `/etc/sysctl.d/`.
2. **Firewall:** `ufw` with 22, 80 and 443 only. Docker bypasses `ufw` for published ports; in production, therefore, only the gateway (Caddy) publishes 80/443 and all other services are internal (check `docker ps` after starting). If the host has its own rules against traffic to containers (for example an nftables table with a `forward` hook), they need an exception for 80/443 to the gateway. Otherwise connections time out and Let's Encrypt cannot issue certificates.
3. **Docker:** Docker Engine + Compose plugin from the official Docker repository. The group `docker` is equivalent to root: deploy user only.
4. **DNS:** point the records from [Domain and DNS](#domain-and-dns) at the VPS and wait until they are publicly visible. Caddy obtains TLS certificates automatically (`ACME_EMAIL`).
5. **Configuration:** clone the repository on the server (it provides the Compose files, Caddyfile, realm import and database init) and check out the release tag. Create `.env.production` from `.env.production.example`, `chmod 600`. Create every secret individually with `openssl rand -hex 32` (`SESSION_ENCRYPTION_KEY` exactly 64 hex characters); do not reuse values from development. Fill in `TALESHELF_VERSION`, hosts, SMTP, TMDB, the alpha password (`scripts/beta-password.mjs`, see [Closed alpha](#closed-alpha-password-gate)) and the operator details (`LEGAL_*`). Optionally enter your own profiles as `SOCIAL_<NETWORK>_URL` (Discord, GitHub, Reddit, Bluesky, Mastodon, Instagram, YouTube; HTTPS only): the footer shows them as icons below the logo, empty values hide a network.
6. **Registry:** `docker login ghcr.io` with a token that may only `read:packages`.
7. **First start:**

```sh
alias fc='docker compose -p taleshelf-production --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml'
fc config --quiet
fc pull
fc up -d --no-build --wait
```

8. **Keycloak:** use the bootstrap admin (`KEYCLOAK_ADMIN`) for the initial setup only. Admin, metrics and health paths are blocked on the public identity host; administer through `fc exec identity /opt/keycloak/bin/kcadm.sh …` on the server. Run `scripts/configure-identity.mjs` with the desired providers through a tunnel ([OPERATIONS.md](OPERATIONS.md#google-sign-in)): it enables the second factor and passkeys. Then create personal admin accounts with MFA and delete the bootstrap admin. Check SMTP in the realm with a test mail.
9. **Check:** `node scripts/check-production.mjs` checks the rendered configuration without printing secrets. Verify the password gate on all three hosts, the home page, registration with verification mail, sign-in/sign-out, profile picture upload, a title page with TMDB data, the support portal and complete account deletion.
10. **Owner:** before opening registration, set up the controlled staff account and the production OTP flow for the support client. Then check owner access and the repeated confirmation in the staff panel. The operator details `LEGAL_NAME`, `LEGAL_ADDRESS`, `LEGAL_EMAIL` must be real and complete. The API refuses to start in production if they are missing. [Setting up the staff owner](OPERATIONS.md#setting-up-the-staff-owner)

## Closed alpha (password gate)

As long as `BETA_GATE=on` (default) applies, every device first has to enter one shared password. There is no user name and no separate account for it. Before the gateway forwards a request to the app, sign-in or support host, it asks the API (`forward_auth` to `/api/alpha/check`). Without access, pages lead to `https://<APP_HOST>/alpha` and everything else gets a 401 with `ALPHA_LOCKED`. The check runs on the server, so nothing can be opened with browser tools. Search engines receive `X-Robots-Tag: noindex`.

- **Access:** the right password sets the cookie `__Secure-taleshelf_alpha` (HttpOnly, signed, 180 days) for all three hosts. It contains only its expiry date. All hosts need a common parent domain. The signature depends on the password hash and `SESSION_ENCRYPTION_KEY`: a new password locks every device again.
- **Guessing:** 20 entries per ten minutes and address (IPv6: per /64 network), 1,000 over all addresses. Without Redis nobody gets in. Devices that are already unlocked are not affected.
- **Setting or changing the password:** `node scripts/beta-password.mjs` asks with hidden input and writes the hash as `BETA_PASSWORD_HASH` to `.env.production`. At least 10 characters; a passphrase of several words is better. Apply with `fc up -d --no-build api`. On a server without Node.js, run it on your own computer and copy the line.
- **Native apps:** Android, iOS and desktop load the same website and show the same page once after installation. Sign-in runs in the system browser, which does not share cookies with the app. The app therefore gets a one-time address (`/alpha/enter`, valid for two minutes) that unlocks this browser as well.
- **Exceptions on the app host only:** watch party invitations (`/invite/<token>` including `/api/invites/<token>`) and iCal subscriptions (`/api/calendar/ical/<token>.ics`) work without the password, because the 43-character token is the key itself. In addition the password page, the files the invitation page needs (static Next files, fonts, icon, session query, avatars according to profile visibility), the static installation files of the app (`/manifest.webmanifest`, `/sw.js`, `/offline.html`, `/icons/*.png`) and the desktop update check (`GET /api/apps/desktop/update/<system>/<arch>/<version>`, public release metadata). None of them contains anything personal beyond that.
- **Link previews:** WhatsApp, Signal, Telegram, Slack and others load a shared link without the password. For every locked page they are led to `/alpha`, which carries the Open Graph data (name, short description, picture `/icons/share-preview.png`). The preview is the same for every address and says nothing about the page behind the link. Services keep previews for a while: after a change, use the Facebook Sharing Debugger to refresh Meta's copy, or add something like `?1` to the link.
- **[Developer API](DEVELOPER.md):** the app host opens the OAuth metadata and the fixed machine paths. Taleshelf checks client credentials, grants and scopes there. On the identity host, Keycloak's account API checks its own bearer tokens. Token exchange and back-channel logout run internally.
- `node scripts/test-beta-gate.mjs` verifies password, cookie, ticket, exceptions and bypass attempts against the local stack.
- Public launch: complete the legal notice and privacy policy (`LEGAL_*`, shown publicly at `/imprint`, `/privacy` and `/copyright`) first, and conclude the data processing agreements with the hosting and mail providers named in the privacy policy. The policy names Contabo, Resend and OVHcloud: adapt `apps/web/src/i18n/messages/privacy-policy.ts` when a provider changes. Then `BETA_GATE=off` and `fc up -d --no-build gateway api support-api`.
- **Badges for early accounts:** whoever signs up while `BETA_GATE=on` applies permanently receives the badge "Alpha". With `BETA_GATE=off` and `OPEN_BETA=on` it is "Beta", with `OPEN_BETA=off` none. The badge is stored when the account is created and survives later phase changes. API and support API must restart after every change (`fc up -d --no-build api support-api`), otherwise they keep assigning the old phase.

## Update and rollback

```sh
git fetch --tags && git checkout v<version>   # Compose/Caddy/realm files matching the release
# set TALESHELF_VERSION=<version> in .env.production
fc pull && fc up -d --no-build --wait          # migrate runs before API and worker
fc ps && fc logs --since 10m api worker migrate
```

Create a backup before every update (below). Rollback = enter the previous version and run `pull`/`up` again, but only if the old release can read the new schema; migrations are not reverted. Plan destructive migrations separately.

The public roadmap receives its initial content through the data migrations (`202611120003_support_staff` and `202612260003_roadmap_refresh`). It is available after a first deployment without manual setup. On updates, the production roadmap in the app database is kept. Editorial changes in the local staff panel belong to the local database and are not transferred with the image release. New general initial content can be shipped with a targeted data migration; the team makes further changes in the production staff panel. Details: [Support and staff](SUPPORT.md#faq-roadmap-and-versions).

## Backups and monitoring

- Nightly `pg_dump -Fc` of the app database (`taleshelf`, including images) and the identity database (`keycloak`) through cron, stored encrypted outside the server (e.g. storage box/object storage in the EU) with rotating retention. Regularly test the restore in an isolated copy ([OPERATIONS.md](OPERATIONS.md#backup-and-restore)).
- The core Redis contains sessions and queues. Losing it signs users out and can lose waiting notifications; therefore include Redis AOF and restart in your checks. The import outbox lives in PostgreSQL. Only `redis-cache` is entirely dispensable. App and identity databases must match the same recovery point.
- External uptime check on app and identity; watch disk space, RAM (`docker stats`) and `fc logs`.

## E-mail (sign-in, registration, notifications)

Keycloak (verification, password reset) and worker (notifications, digest) use the same `SMTP_*` values, in production always authenticated through port 587 with STARTTLS. Many hosters (e.g. Hetzner Cloud) block outgoing 25 and 465; 587 to a relay works.

- **Chosen: Resend** (resend.com, USA). Step-by-step setup, test and troubleshooting: [RESEND.md](RESEND.md). SMTP: `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=587` (STARTTLS), `SMTP_USER=resend` (literally), `SMTP_PASSWORD` = API key. Setup: create an account, add a sending subdomain such as `mail.taleshelf.app` in the region **Ireland (eu-west-1)** under "Domains" and set the displayed DNS records (DKIM TXT, SPF TXT and MX for the bounce address) until the domain is "Verified". Then create a separate key with **Sending access** for this domain only under "API Keys"; no full access key on the server. The key is shown only once and belongs exclusively in `.env.production`. Free plan: 100 mails per day (UTC) and 3,000 per month, without overage. If that is not enough for digests and notifications, switch to Pro (50,000/month, no daily limit); check prices before subscribing. The region Ireland only determines the sending location; account and log data are stored in the USA. Resend provides a pre-signed DPA with standard contractual clauses (Dashboard → Documents) and is certified under the EU-US Data Privacy Framework; the privacy policy names Resend accordingly.
- **Domain:** verify your own sender domain with SPF, DKIM and DMARC. For `SMTP_FROM`, only enter an address of the verified domain, for Taleshelf `noreply@mail.taleshelf.app`. Keycloak sets the display name separately. Replies go to the support inbox `support@taleshelf.app` (OVHcloud) through `SMTP_REPLY_TO`. This inbox is also the contact in the privacy policy, copyright/DMCA page and on the about page (`LEGAL_EMAIL`). Its credentials do not belong on the server: automatic mails exclusively use the Resend key, which may only send.
- **Privacy:** the DPA is concluded when the account is opened; file the signed version from the dashboard. If you change the provider, adjust the privacy policy (`privacy-policy.ts`, all languages).
- **Check delivery:** send registration, password reset and a worker notification to real inboxes (e.g. Gmail and Outlook); check the status "Delivered" under "Emails" in the Resend dashboard and `dkim=pass` and `spf=pass` in the mail header.
- Mailpit is for development only (`profiles: [development]`).
- For an existing realm, apply the values from the private production configuration with `scripts/configure-identity.mjs --smtp` through an administrative tunnel. The realm import takes effect on the first setup. In both cases, check delivery from Keycloak and worker separately afterwards.

## For agents

- Releases only through the release workflow, or `scripts/release-images.sh` with a clean working tree; never push images without a version, never build on the VPS or use `--build` in production.
- Always document new runtime configuration in `.env.production.example` and here; never put secrets in Git, logs or images.
- New services: image line following the pattern `${TALESHELF_IMAGE_PREFIX:-taleshelf}-<service>:${TALESHELF_VERSION:-local}`, add the target to the release script; only the gateway may publish ports.
- TMDB access through `TmdbProvider` or `TmdbAccountClient` with `tmdbGate`; expensive metadata read paths through the SWR cache. Do not cache personal TMDB responses.

## TMDB account connection

The account connection uses the existing server-side `TMDB_ACCESS_TOKEN`; no additional client ID is
required. `APP_ORIGIN` determines the return address after the TMDB approval. The additive migration
`202611280004_tmdb_connections` must be applied before the API update. The hardening adds
`202611280005_tmdb_sync_hardening` for priorities, the profile badge and permanent previews/runs.
Processing stays in the API; the worker needs no extended rights. Only API and web have to be rebuilt
for this. Setup and sync: [TMDB accounts](TMDB_ACCOUNTS.md).
