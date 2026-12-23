# Taleshelf · Sign-in through external services

Keycloak still manages all sign-in identities. Every external sign-in leads to a Keycloak account and
thus to the existing unique `(issuer, subject)` mapping in Taleshelf. The provider has to identify
itself unambiguously on first login. If the e-mail or username already exists, Keycloak explicitly
asks for confirmation or a new sign-in to the existing account. An existing library is never taken
over automatically based on the e-mail address.

Every account needs a verified e-mail address. Google has already confirmed its addresses, so
Taleshelf accepts them without a second e-mail (`trustEmail`). Keycloak still sends one if Google
marks the address as unconfirmed or if it was typed in during registration. Addresses from Hardcover
are always confirmed by e-mail, as Hardcover does not document that it verifies them. Trakt provides
none, so people enter theirs and confirm it.

People who already have a Taleshelf account sign in there first and add further providers under
**Settings → Account → Linked sign-in methods**. Keycloak confirms the external identity through
`idp_link`; Taleshelf starts the action with a one-time transaction bound to the session and checks
the original Keycloak subject on return. Sign-in through other services also works in the native
apps, in the system browser. Configured second factors are checked by the post-broker flow.

## Registering the OAuth applications

Sign-in needs its own callback addresses at the providers. In production, public addresses must use
HTTPS. `IDENTITY_ORIGIN` is the public Keycloak origin.

| Provider  | Registration                                    | Callback                                                       | Variables                                                  |
| --------- | ----------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------- |
| Google    | OAuth web client                                | `<IDENTITY_ORIGIN>/realms/taleshelf/broker/google/endpoint`    | `GOOGLE_OIDC_CLIENT_ID`, `GOOGLE_OIDC_CLIENT_SECRET`       |
| Hardcover | Developer app with `openid`, `profile`, `email` | `<IDENTITY_ORIGIN>/realms/taleshelf/broker/hardcover/endpoint` | `HARDCOVER_OIDC_CLIENT_ID`, `HARDCOVER_OIDC_CLIENT_SECRET` |
| Trakt     | OAuth app with PKCE S256 (secret optional)      | `<IDENTITY_ORIGIN>/realms/taleshelf/broker/trakt/endpoint`     | `TRAKT_LOGIN_CLIENT_ID`, `TRAKT_LOGIN_CLIENT_SECRET`       |

The realm was called `filmary` until December 2026. Registrations from that time still contain
`/realms/filmary/…`; providers compare the address exactly, so sign-in fails there until the callback
has been changed.

Hardcover has no separate app type for OIDC: every developer app is an OIDC client as soon as it
grants `openid`, `profile` and `email` (discovery at
`https://api.hardcover.app/.well-known/openid-configuration`). Separate login registrations for
Hardcover and Trakt are recommended, so that revoking a sync credential does not affect the other
OAuth app. If the provider allows several callback addresses and the right scopes, the same
registration can be used. The existing sync configuration (`HARDCOVER_OAUTH_*`, `TRAKT_CLIENT_*`)
stays independent. Another OAuth app cannot provide an e-mail scope that a provider does not support.

Trakt returns a unique user UUID in `/users/settings`, but no documented e-mail permission. Users
therefore enter their address in Keycloak. The generic Keycloak OAuth broker reaches the Trakt
integration through two private API endpoints in the Docker network. They only accept the configured
client, the exact Keycloak callback and PKCE, or a Trakt bearer token. The data boundary returns the
UUID and username only. No slug is accepted as a sign-in identity. Keycloak stores no permanent
provider tokens for sign-in. Hardcover's signed ID tokens are verified through JWKS, issuer and
client ID.

## Enabling providers in an existing environment

1. Create or extend the OAuth registrations at the provider according to the table. Trakt development
   apps are limited to the developer and up to 16 invited people. A larger alpha test needs production
   access.
2. Store the credentials in the local or production environment. The API container needs the Trakt
   login variables. Only the administrative configuration script uses the Hardcover and Google login
   secrets.
3. Update API, web and identity with the regular release images. Locally, for example,
   `docker compose up -d --build --no-deps api web identity` (no database resets).
4. In a running identity environment, configure the desired providers explicitly:

   ```sh
   node --env-file=.env scripts/configure-identity.mjs --google --hardcover --trakt
   ```

   The flags can be used individually. Only selected providers are created or updated. The sign-in
   screen shows the providers that are actually enabled in Keycloak.

   The script also sets up the shared flow after an external sign-in: a configured second factor is
   asked for, then the sign-in counts as "Remember me" (30 days of inactivity, 90 days at most).
   This needs the identity image of the same version. After an update that changes the flow, run the
   command again with the providers in use.

5. For each provider, first test registration, e-mail verification, signing in again, linking an
   existing account and removing an additional sign-in method.

## Disconnecting, revocation and recovery

- Data sync and sign-in are independent. Removing a sign-in provider deletes neither the sync
  connection nor imported user data. Sync can still be paused or disconnected.
- The last external sign-in method can only be removed if there is a password or another active
  provider. When removing a broker link, Keycloak 26.8.2 currently does not count passkeys alone as a
  replacement. Passkeys remain available as a regular sign-in option.
- If the external account is deleted or blocked, the next external sign-in cannot succeed. An
  existing Keycloak session can continue until it expires. The Taleshelf account, personal data and
  recovery through the verified e-mail address remain available independently. An expired or revoked
  sync permission is treated as a connection error at the next sync.

Provider documentation: [Hardcover OIDC](https://hardcover.app/blog/hardcover-report-for-november-2026),
[Trakt OAuth](https://developer.trakt.tv/docs/authentication-oauth),
[Trakt app registration](https://developer.trakt.tv/docs/create-an-app),
[Keycloak account linking](https://www.keycloak.org/docs/latest/server_development/index.html#client-initiated-account-linking).
