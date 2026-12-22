# Taleshelf developer API

The developer panel is under **Settings → Developer**. The public introduction is at `/developers`. OAuth registration, test invitations and approvals use the same Taleshelf account as the library. The API runs on the app origin: data endpoints at `https://taleshelf.app/api/v1`, OAuth at `https://taleshelf.app/api/oauth`. A separate developer subdomain could later bundle documentation, changelog and support once the scope justifies its own entry point.

## Apps and consent

- **DEV** gives access to the owner and nine invited Taleshelf accounts. Invitations reserve a place, expire after 24 hours and can be redeemed once. HTTPS also works in DEV mode. HTTP is allowed for exactly registered addresses on `localhost`, `127.0.0.1` and `[::1]`.
- **PROD** uses its own client ID and HTTPS callbacks. Every Taleshelf account with access can agree on the consent page. Environment and client type are fixed at registration.
- Public clients use PKCE S256. Confidential clients additionally use a secret that is shown once. An app has up to five exact callback URLs and at least one scope.
- The consent page shows the owner, the Taleshelf account, the target URL and the requested permissions with a description of their fields. DEV apps carry a test mode notice there. The selected scopes include private entries. Members can revoke their approvals in the developer panel.

## Developer panel

- **New app** opens a dialog with option cards for environment and client type. Callback URLs are checked line by line (`developerRedirectProblem` in `@taleshelf/contracts`) before anything is sent. After creation, a dialog shows the client ID and, if applicable, the one-time secret with a link to the quickstart.
- Every app card shows creation date, number of connected members, environment and type. Expanded: credentials with a prefilled example authorization URL, configuration (read view; editing with a notice of how many members have to consent again after a callback or scope change), test accounts with the number of places, and deletion.
- **Connected apps** shows owner, scopes, "approved on", "last active" and the end of the grant for each approval. "Last active" is derived from the latest access token issued (`accessExpiresAt` minus ten minutes); individual API calls are not logged additionally.
- **Personal access tokens** have their own section between apps and connected apps (see below).
- `/developers` is the public documentation with quickstart, tables of parameters, errors and limits, and copyable examples (cURL, JavaScript). Its content is in English; the page title follows the app language.

## OAuth 2.0

| Method and path                               | Function                                                                                                                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /.well-known/oauth-authorization-server` | Metadata according to RFC 8414                                                                                                                                                 |
| `GET /api/oauth/authorize`                    | Browser authorization with `response_type=code`, `client_id`, exact `redirect_uri`, `scope`, `code_challenge` and `code_challenge_method=S256`. Clients send and check `state` |
| `POST /api/oauth/token`                       | Form POST with `grant_type=authorization_code`, `code`, `redirect_uri` and `code_verifier`, or with `grant_type=refresh_token` and `refresh_token`                             |
| `POST /api/oauth/revoke`                      | Form POST with `token`; revokes the associated access including the refresh token                                                                                              |

Public clients send the `client_id` in the form. Confidential clients use `client_secret_basic` or `client_secret_post`. In the callback, clients also check `iss` against the expected Taleshelf origin. The result is returned in query parameters. Web apps call the machine endpoints without Taleshelf cookies. CORS is open for these endpoints and the metadata.

Codes are single-use and valid for two minutes. Access tokens expire after ten minutes at the latest. Refresh tokens rotate with every exchange. Reusing a refresh token revokes the associated access. The grant expires 30 days after the first token exchange. Clients store tokens confidentially and run refresh calls serially per grant.

The API implements OAuth for delegated data access. Keycloak remains Taleshelf's own identity provider. External apps get no Keycloak client registration, realm roles or OIDC identity tokens. The browser endpoints use Taleshelf's existing HttpOnly session and CSRF check. Opaque external credentials are stored as hashes and only accepted by their own bearer endpoints. Changes to callbacks or scopes, secret rotation, app deletion and removing a test account invalidate the affected grants. Self-service limits registration to twelve clients per account. Active account sanctions stop delegated access for both the app owner and the approving account.

## User data

| Method and path          | Scope          | Fields                                                                                                                                               |
| ------------------------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/me/library` | `library:read` | `id`, `mediaId`, `status`, `rating` (1–100 or null), `favorite`, `updatedAt`                                                                         |
| `GET /api/v1/me/history` | `history:read` | `id`, `mediaId`, `episodeId` (null for movies), `watchedAt`, `datePrecision` (`DAY`, `MONTH`, `YEAR`), `backfill` (added later without a known date) |

Both routes require `Authorization: Bearer <access_token>` and derive the account ID from the grant. Both return `{ items, next_cursor }`. `limit` accepts 1 to 100 and defaults to 50. For further pages, pass `next_cursor` as `cursor`. Movies and shows can be opened in the Taleshelf web app at `/media/<mediaId>`. All IDs are Taleshelf IDs.

Catalog search, titles, images, TMDB IDs, raw provider data, private free-text notes and data of other accounts are outside the API contract. External use of the catalog needs its own suitable license. The TMDB FAQ describes non-commercial use with attribution. The publicly reproduced terms restrict sublicensing API access and content. Passing on metadata would need an explicit clarification with TMDB as a separate step. [TMDB developer FAQ](https://developer.themoviedb.org/docs/faq) · [Reproduction of the TMDB API terms](https://apis.io/api-terms/tmdb/tmdb-terms-of-service/#redistribution)

OAuth suits apps that work on behalf of Taleshelf members. Public API keys for catalog access serve a different purpose and are not required for this scope.

## Personal access tokens

Since migration `202612110001_developer_tokens` there are personal access tokens (`DeveloperToken`) for your own scripts. They only read the data of your own account through the same endpoints `/api/v1/me/*`.

- Format `fpat_` plus 43 characters. Only the SHA-256 hash, the first six characters for recognition, scopes, expiry and `lastUsedAt` are stored. The token appears once after creation.
- Lifetime 7, 30, 90 or 365 days, never unlimited. At most ten active tokens per account; expired ones are removed on creation and hourly.
- `GET/POST /api/developer/tokens`, `DELETE /api/developer/tokens/:id` (session and CSRF like the rest of the panel). The bearer path in `OAuthService.resource` recognizes the prefix, checks expiry, account sanctions and scope and writes `lastUsedAt` at most every five minutes.
- Revocation takes effect immediately. The privacy policy names the tokens in the section "Connected developer apps".

## Operation

The release first needs the additive Prisma migration, then API, web and the updated Caddy configuration. The password of the closed alpha stays on registration, sign-in, consent and the documentation. The narrowly limited metadata, token and data interfaces have their own protocol and bearer checks. The worker needs no additional access rights. OAuth follows [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html).
