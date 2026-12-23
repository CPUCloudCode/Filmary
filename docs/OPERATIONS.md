# Operations and verification

## Production configuration

Fill in `.env.production.example` as your own `.env.production`, which is never committed. Create every secret independently with a password manager or a cryptographic generator; the session keys need exactly 64 hex characters. The public APP_ORIGIN/IDENTITY_ORIGIN must use HTTPS and match the DNS names. Otherwise the API refuses to start in production.

Images are never built on the server. They are pushed to GHCR by the release workflow (or `scripts/release-images.sh`) and pulled from there. Setup, release, update and rollback: [DEPLOYMENT.md](DEPLOYMENT.md).

```sh
docker compose -p taleshelf-production --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml config --quiet
docker compose -p taleshelf-production --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml pull
docker compose -p taleshelf-production --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml up -d --no-build --wait
```

DNS points at the host, ports 80/443 are open, database/Redis/API stay internal. Caddy issues the TLS certificates. Keycloak starts optimized in production mode and trusts proxy headers only behind the internal gateway. Keycloak's admin, management and health paths are blocked on the public identity host; administration goes through a secured tunnel or VPN. After the initial configuration, replace the bootstrap admin with individual admin accounts protected by MFA.

SMTP is mandatory in production; never publish the local Mailpit. Configure social login in Keycloak under Identity Providers; the callback is `https://<identity>/realms/taleshelf/broker/<alias>/endpoint`. The Taleshelf app holds no privileged IdP service identity. Set up TOTP/WebAuthn through Keycloak authentication flows; the realm does not invent its own password security.

For existing realms, `scripts/configure-identity.mjs --smtp` applies the authenticated STARTTLS settings from `SMTP_*`. Optionally, `--google` sets up the Google broker with `GOOGLE_OIDC_CLIENT_ID` and `GOOGLE_OIDC_CLIENT_SECRET`. Both options are independent and can be combined. The script signs in through `IDENTITY_ADMIN_ORIGIN`. Use an administrative tunnel for it and load the values from the private configuration. `IDENTITY_ORIGIN` remains the public HTTPS address for the Google callback. After the setup, separately check registration and password reset by mail as well as the first Google sign-in and linking an existing account.

After the initial setup, the process can take a short-lived token of an MFA-protected admin session through `KEYCLOAK_ADMIN_ACCESS_TOKEN`. Provide the token to the running process only.

Before going public, complete the TMDB license and the approved logo in the credits section, add provider and privacy notices, review all container and dependency scans and perform a real restore. This delivery is a verified local foundation, not a blanket security certification.

## Google sign-in

Google is an identity provider in Keycloak. Taleshelf itself only sees the Keycloak account; `(issuer, subject)` stays the same. Use a separate OAuth client for local use and for production.

**Google Cloud (once):** create a project in the Google Cloud Console and, under "Google Auth Platform", set the branding details (app name, support e-mail; for production the home page, the privacy URL `https://<app>/privacy` and the authorized domain) and the audience "External". Scopes: only `openid`, `email`, `profile`. They count as non-sensitive and need no Google review. While the app is in the status "Testing", only registered test users can sign in.

**Local:**

1. Under "Clients", create a client of type "Web application" with the redirect URI `http://localhost:4181/realms/taleshelf/broker/google/endpoint`. Copy client ID and secret immediately; the secret is shown only once.
2. Under "Audience", add your own Google account as a test user.
3. Enter `GOOGLE_OIDC_CLIENT_ID` and `GOOGLE_OIDC_CLIENT_SECRET` in the local `.env`.
4. Run `node --env-file=.env scripts/configure-identity.mjs --google`. The script prints the callback URL; it must match the redirect URI exactly.
5. Check: sign out, choose "Google" on the sign-in page and pick a username on first login. Also sign in with an existing password account that uses the same e-mail: Keycloak links them only after confirmation by password or mail.

**Production:**

1. Create a second client with the redirect URI `https://<identity-host>/realms/taleshelf/broker/google/endpoint`.
2. Before enabling it, add the section on Google sign-in to the privacy policy (Google Ireland Ltd. as provider; name, e-mail and Google identifier are transmitted).
3. Enter the values in the private `.env.production`. Keycloak is not published, so tunnel through SSH: on the server, `docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' taleshelf-production-identity-1` returns the internal address; locally, `ssh -N -L 14181:<address>:8080 <server>`.
4. In the repository at the release version: `IDENTITY_ADMIN_ORIGIN=http://localhost:14181 node --env-file=<private .env.production> scripts/configure-identity.mjs --google`. If the bootstrap admin has already been deleted, pass a short-lived token through `KEYCLOAK_ADMIN_ACCESS_TOKEN`.
5. In "Google Auth Platform → Audience", publish to "In production"; otherwise sign-in stays limited to test users. Then check the first sign-in and linking an existing account with a real account.

To remove it, delete the provider `google` in Keycloak under "Identity Providers". Accounts that are already linked keep their password if they have set one.

## Persistence, migrations and roles

App Postgres, identity Postgres and Redis have their own volumes. The migration service runs with a DDL role, the API with a role without CREATE/SUPERUSER. The worker gets metadata rights, aggregate views and narrowly limited functions for transfers, calendar and mail; it has no direct access to user tables. The initial roles are only created on the first start of an empty app database. Changing a password in the env later does not change existing PostgreSQL roles.

After the migration, `support-db-access` sets up the separate login `taleshelf_support` and its permissions for the support portal. For a restore, the role must exist before the dump is loaded. On new volumes the initialization creates it. The support API can only change staff roles through the database function intended for it, which stores the audit entry atomically with the role change. When adding new `User` columns, check which column privileges the app roles need for them. Verify the permissions with `tests/database/support.sql`.

On upgrades, create `SUPPORT_REDIS_PASSWORD` independently of `REDIS_PASSWORD`. The Redis start script restricts the support user to the key range `taleshelf-support:*`. Redis applies the ACL when it restarts with the existing volume. The main app can still sign out both session types across devices. When moving to the new Redis key range, support creates a new support session through Keycloak SSO.

Create new migrations against a separate development database and review the SQL; no `db push` deployments. `migrate deploy` runs before API and worker. Before rolling back a release, check whether the old binary can read the new schema; plan destructive migrations separately.

## Renewing support secrets

`node scripts/rotate-support-secrets.mjs <env file>` replaces the client secret, session key, database password and Redis password of the support service with fresh random values. It prints names only. The session key only protects support and staff sessions, so no stored data is lost; everyone signs in to support once more. Before the first start of an installation, nothing else is needed. For a running one, apply the values with the usual Compose files and project name:

1. `docker compose stop support-api`
2. `docker compose up -d --no-deps --wait redis` (reads the new password; the main app reconnects by itself)
3. `docker compose up --no-deps --force-recreate support-db-access` (sets the database password)
4. `node --env-file=.env scripts/configure-support-identity.mjs` (sets the client secret in Keycloak)
5. `docker compose up -d --no-deps --wait support-api`

## Moving an installation from the former name Filmary

Since the change to Taleshelf, everything carries the new name: the Compose project, containers, images, sign-in theme, app ID of the native apps, operating variables (`TALESHELF_*`), the Keycloak realm (`taleshelf`) with its clients (`taleshelf-web`, `taleshelf-support`) and the API audience (`taleshelf-api`), and also the database `taleshelf`, its roles `taleshelf_*`, SQL functions and migrations, session cookies, Redis keys and queues and calendar UIDs (`…@taleshelf`). **The former name is still understood** where people may have kept something: `filmary.json` archives can be imported, links with `source=filmary` open the Taleshelf ranking, and the app takes over browser settings (`filmary-…`) on the first visit. `filmary` also stays reserved as a profile and community name. Calendar apps that subscribed to a feed replace its events on the next refresh; events imported once from a downloaded file would appear twice if the file is imported again.

New installations need none of this. An existing one moves without losing data; everyone has to sign in once afterwards:

1. Create a backup as described below.
2. Stop the app services, keep databases and identity running: `docker compose -p filmary stop web api worker support support-api staff`.
3. Rename the realm **before** Keycloak starts with the new configuration, otherwise it imports an empty second realm: `node --env-file=.env scripts/rename-identity-to-taleshelf.mjs`. Accounts, passwords, passkeys and linked providers stay.
4. Rename the database: `COMPOSE="docker compose -p filmary" sh scripts/rename-database-to-taleshelf.sh`. The script renames the database, roles, SQL functions and triggers in place (all rows and passwords stay), points the accounts at the new issuer, so that the next sign-in does not create empty accounts, and records the renamed migrations. It stops without changing anything if app services are still connected.
5. In `.env`, set `OIDC_ISSUER=…/realms/taleshelf`, `OIDC_CLIENT_ID=taleshelf-web` and, in `DATABASE_URL`, the user `taleshelf_app` and the database `taleshelf` (the password stays). In `.env.production`, rename `FILMARY_IMAGE_PREFIX`/`FILMARY_VERSION` to `TALESHELF_IMAGE_PREFIX`/`TALESHELF_VERSION` and all other `FILMARY_*` values likewise. New releases are published under `TALESHELF_IMAGE_PREFIX=ghcr.io/cpucloudcode/taleshelf`.
6. Change the callback addresses at Google, Hardcover and Trakt from `/realms/filmary/` to `/realms/taleshelf/` ([Identity providers](IDENTITY_PROVIDERS.md)).
7. Compose names volumes after the project, so the new project would start with empty ones. Stop the old project (`docker compose -p filmary down`, volumes stay; in production `docker compose -p filmary-production … down`) and copy them: `sh scripts/rename-volumes-to-taleshelf.sh`, or `sh scripts/rename-volumes-to-taleshelf.sh filmary-production taleshelf-production`. The old volumes remain as a backup. If you skip this step, keep passing `-p filmary` to every Compose command.
8. Start the new project (`docker compose up -d --build --wait`, or the production commands with `-p taleshelf-production`), then run `node --env-file=.env scripts/configure-identity.mjs`.
9. Once everything works, remove the old volumes (`docker volume rm filmary_postgres-data …`).

## Moving an installation from the former name Reelio

Up to 0.13, the Compose project, volumes, database (`reelio`), roles (`reelio_*`), SQL functions, Keycloak realm and clients were still named after Reelio. An existing state first moves to the Filmary names, then on with the section above. Everyone has to sign in again afterwards:

1. Create a backup as described below and verify the restore. Prefer this logical backup for a move. If you copy volumes instead: first **cleanly stop the entire old Compose project including both PostgreSQL services, identity and Redis** and verify that it has stopped. Only then copy the idle volumes (`reelio_*` or `reelio-production_*`) to new `filmary…` volumes. Never copy running PostgreSQL or Redis data directories with `cp -a`. Keep the old volumes as a fallback; never start both projects on the same volumes at the same time.
2. Stop the app services, keep database and identity running: `docker compose stop web api worker support support-api staff`.
3. `sh scripts/rename-to-filmary.sh` renames database, roles and functions in place (passwords stay valid), moves the accounts to the new issuer and records the renamed migrations.
4. In `.env`, replace the `reelio…` values with `filmary…` (`DATABASE_URL`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `KEYCLOAK_ADMIN`), then run `node --env-file=.env scripts/rename-identity-to-filmary.mjs`: realm, clients, API audience and sign-in theme are renamed; an admin account `filmary-admin` with the same password replaces `reelio-admin`.
5. Continue with step 3 of [Moving from Filmary](#moving-an-installation-from-the-former-name-filmary). The app takes over browser settings such as theme and views on the first visit.

## Backup and restore

- Back up app and identity daily with `pg_dump -Fc`; keep secrets in the secret manager and store backups encrypted and offsite.
- Never pass passwords as CLI arguments. Example from the repo: `docker compose exec -T postgres pg_dump -U postgres -d taleshelf -Fc --file=/tmp/taleshelf.dump`, then `docker compose cp postgres:/tmp/taleshelf.dump ./taleshelf.dump`. The dump contains personal data and belongs outside the repository.
- Only restore into a newly created, isolated database/Compose project copy with its own ports and volumes. Create the roles through the init step first. **Before the app restore**, run `scripts/prepare-database-restore.sql` on exactly this copy with `psql -v ON_ERROR_STOP=1 -v isolated_restore=1 -U postgres -d taleshelf` through stdin. Then run `pg_restore --clean --if-exists --exit-on-error --no-owner --role=taleshelf_migrator` and check the migration status. The preparation step removes the broad default app grants of a fresh initialization: otherwise a restore can inherit additional rights that the dump does not grant. The saved object ACLs and default ACLs are restored from the dump. Afterwards run **all** `tests/database/*.sql` against the copy; in particular, `taleshelf_app` must not be able to delete the owner mapping and `taleshelf_worker` must not read user tables. Restore identity separately and check the issuer and client configuration.
- Then test readiness, sign-in, a profile change and the existing library. A successful dump alone does not prove a restore.
- Redis holds sessions and queue state; losing it signs users out. The metadata cache is replaceable. The database remains the source of truth for personal data.

## Observability and limits

API liveness checks the process. Readiness checks PostgreSQL and a short-lived Redis write/read probe and fails from 90 % Redis memory usage. The worker writes its heartbeat only after a successful database/Redis check and with running queue consumers; Docker checks its age. Keycloak has its own management health check. A Docker health check alone does not restart a container: alert externally and investigate the cause. Structured logs redact secret calendar and year links. Auth error responses never include a raw provider response.

Session lifetimes come from Keycloak: without "Remember me" at most eight hours; with it, and after signing in through Google, Hardcover or Trakt, 30 days of inactivity or 90 days at most (`realm.json`; existing realms through `scripts/configure-identity.mjs`). The API checks sessions against Keycloak with the refresh token at most every five minutes; revoking a session takes effect immediately through backchannel logout. If the IdP is down, normal sessions remain usable for up to 24 hours, while staff rights need a successful identity check no older than ten minutes. Local sign-out works even if the IdP is unreachable.

Users manage sign-in and security under Settings › Account & privacy: e-mail, password, passkeys, authenticator app, security keys and recovery codes. The app only shows the state that the API reads from Keycloak's account API with the user's own access token (`GET /api/auth/security`, without admin access, secrets or hash parameters). Every change starts as a Keycloak action (`kc_action`, e.g. `UPDATE_PASSWORD`, `CONFIGURE_TOTP`, `webauthn-register-passwordless`, `delete_credential:<id>`) and runs in the Taleshelf sign-in theme; Keycloak asks for the password again if necessary. The generic account console is disabled and blocked at the production proxy; the API reaches the account API internally. Update existing realms once with `scripts/configure-identity.mjs`: it enables the required actions, WebAuthn and recovery codes as a second factor and passkeys at sign-in, and disables `account-console`. Then verify the flow with `tests/e2e/sign-in-security.spec.ts`.

After confirmation of the handle, account deletion removes the app data and sessions and then leads to Keycloak's own deletion confirmation. Support requests and the staff audit are detached from the account and follow the [retention periods](SUPPORT.md#retention). If the user cancels, the app explicitly shows that the sign-in identity remains. Fresh realms enable the required action `delete_account` and its account role. Update existing realms once with `scripts/configure-identity.mjs` through local admin access or a tunnel, then test the complete browser flow. The realm import does not update an existing realm. New mail jobs are bound to the recipient ID; before sending, the worker checks whether address and account still belong together. Account deletion removes waiting mail jobs; failed mails are removed after seven days, at the latest by the regular 15-minute cleanup. Old unbound jobs are discarded on upgrade.

Sessions, rate limits and BullMQ stay in the persistent Redis with `noeviction`. The replaceable TMDB cache lives separately in `redis-cache` with `allkeys-lru`, its own memory limit and no persistence. `CACHE_REDIS_URL` is mandatory in production and must not use the same instance as `REDIS_URL`. A cache outage uses the provider fallback and does not end sessions. Redis memory, queue age and errors, RAM and disk space must be monitored. The production Compose file sets container limits and rotates logs; adjust the limits to the measured VPS capacity.

## Setting up the staff owner

Existing owner mappings are kept on upgrades. For a new installation, first create a controlled account in Keycloak, verify its e-mail, enable MFA and sign in to Taleshelf once. Verify the issuer and the immutable user ID (`sub`) in the Keycloak administration.

```powershell
Get-Content -Raw -Encoding utf8 scripts/staff-owner.sql |
  docker compose exec -T postgres psql -X -U postgres -d taleshelf `
    -v owner_issuer='http://localhost:4181/realms/taleshelf' -v owner_subject='ID-FROM-KEYCLOAK'
```

The script checks the verified profile, assigns the owner once and logs the change. For a planned change or a lost account, state the expected mapping explicitly with `-v previous_owner_id='PREVIOUS-TALESHELF-USER-ID'`. Then check `/api/staff/me` and an MFA-protected action in the staff panel with the new account. Sign the old account out in Keycloak, block it after a security incident and revoke separate admin roles where applicable.

For the production support client, set up the MFA flow with `STAFF_STEP_UP_ACR=2` through `scripts/configure-support-identity.mjs`. Use a short-lived `KEYCLOAK_ADMIN_ACCESS_TOKEN` obtained through the secured admin access. Test the flow with a staff account that has OTP configured. Secure the second factor of the owner account and the recovery of Keycloak access separately.
