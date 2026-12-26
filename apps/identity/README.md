# Taleshelf Identity

Independent Keycloak deployment, separate PostgreSQL database. No seed users, static passwords or privileged app service account.
The confidential web client requires Authorization Code + S256 PKCE, disables implicit/password grants and includes the taleshelf-api access-token audience.
Keycloak owns registration, verification, password reset, social federation, TOTP and WebAuthn configuration. SMTP points to local Mailpit for development. Configure real SMTP and federated providers in production.
Realm import runs only for a new realm. Existing configuration is not overwritten on restart; apply reviewed changes through the admin console/API and mirror them here.
The `taleshelf` login theme replaces Keycloak's page layout (`template.ftl`) and ships bespoke `login.ftl`/`register.ftl`; every other login page (password reset/update, e-mail verification, OTP, errors, logout) uses Keycloak's maintained `base` templates rendered into the Taleshelf layout via the class mapping in `theme.properties`. Authentication logic, forms, field ids and security scripts (`authChecker.js`, `passwordVisibility.js`) stay Keycloak's own.

- Texts: `messages/messages_{de,en,fr,es,it}.properties` (custom `rl*` keys plus a few base texts in Taleshelf's voice). Use typographic apostrophes – Keycloak treats `'` as a MessageFormat quote.
- Font: Figtree (SIL OFL) in `resources/fonts`, same as the web app. Light/dark follows the system setting.
- Links to the app use `TALESHELF_APP_ORIGIN` (`appUrl` in `theme.properties`).
- Realm i18n (de, en, fr, es, it) is enabled in `realm.json`; the app passes `ui_locales` so the login opens in the user's language.

## E-mails

The `taleshelf` e-mail theme (`themes/taleshelf/email`) puts every mail of the login server into the same frame as the app's own mails: banner, headline, one button, quiet footer, light and dark. The frame exists twice, here in `html/template.ftl` and for the API and the worker in `packages/utils/src/mail.ts`; `tests/unit/mail-layout.test.ts` fails when they drift apart. Confirmation, password reset, changed address, account linking and requested actions have their own texts in five languages, each also as plain text; Keycloak's rarer mails keep their base text inside the frame. The banner is `apps/web/public/icons/mail-banner.png`, drawn by `scripts/brand-assets.mjs` and loaded from `TALESHELF_APP_ORIGIN`; it is the same address for everyone, so it does not track who opens a mail. `scripts/configure-identity.mjs` switches an existing realm to the theme.

## Sign-in security

External sign-in and account linking for Google, Hardcover and Trakt are configured through the
same realm. See [Identity providers](../../docs/IDENTITY_PROVIDERS.md) for registrations, scopes,
private Trakt broker endpoints and account recovery.

Keycloak's generic account console is disabled; people manage e-mail, password, passkeys, authenticator app, security keys and recovery codes in Taleshelf's settings. The API reads the stored methods from Keycloak's account API with the person's own access token (refreshed on demand, never stored) and starts every change as an application-initiated action (`kc_action`). Those pages are Keycloak's base templates in the Taleshelf layout; their texts live in `messages_*.properties`. Removing a method uses `delete_credential:<id>`, which Keycloak confirms and restricts to the person's own credentials. The browser flow accepts an authenticator app, a security key or a recovery code as second factor; passkeys are offered on the sign-in form. Passkeys and security keys are registered by a Taleshelf override (`webauthn-register.ftl`, `resources/js/taleshelf-passkey-register.js`) instead of Keycloak's `window.prompt`: the optional name is asked before the browser dialog, an empty name becomes "Browser · System", a closed browser dialog or an already registered device stays on the page with a message, and a passkey created while offline is submitted once the connection returns. "Avoid same authenticator registration" is enabled, so one device cannot hold two Taleshelf passkeys. Names are changed in the app through the account API (`PUT /account/credentials/{id}/label` with the person's own token). `scripts/configure-identity.mjs` applies all of this to an existing realm.

## Sessions

The independent support origin uses its own confidential `taleshelf-support` client, PKCE callback, encryption key and host-only cookie (`taleshelf_support_session` locally, `__Host-taleshelf_support` over HTTPS). Keycloak SSO connects it to Taleshelf without copying browser sessions. New BFF sessions are bound to their creating client; legacy sessions remain valid in the main app only. Apply the support client to an existing realm with `node --env-file=.env scripts/configure-support-identity.mjs`; this updates only that client and does not restart the IdP. Set `SUPPORT_ORIGIN` to the actual public origin and keep its callback/redirect allowlist exact.

The login form offers "Remember me". Without it, Keycloak and app sessions end after 8 hours at the latest and the app cookie ends with the browser session; with it, sessions last 30 days of inactivity and 90 days at most. The API derives its session lifetime from the refresh token expiry and revalidates every five minutes, so role changes and disabled or deleted accounts take effect without a new login. `scripts/configure-identity.mjs` applies these lifetimes to an existing realm as well.

Sign-ins through Google, Hardcover and Trakt never pass that form, so Keycloak would always end them after 8 hours. A small own authenticator (`providers/`, id `taleshelf-remember-login`) is the last step of the post-broker flow "Taleshelf broker sign-in", after a configured second factor. It asks "Stay signed in?" (`taleshelf-remember.ftl`) and marks the sign-in as "Remember me" only after a "Yes": cookies that outlive the browser need the person's own choice, and the checkbox on the sign-in form says so as well. It is compiled in the image build against the Keycloak version in use. Keycloak calls this extension point internal: check `tests/e2e/external-sign-in.spec.ts` when updating Keycloak.

## Profile picture on the sign-in page

Steps that name the account (second factor, confirming the password) show its Taleshelf picture instead of the initial. The page asks `GET /api/auth/device-avatar?name=<SHA-256 of the name>`; the API only answers with a picture if its sealed cookie `taleshelf_device` (`__Host-` in production, HttpOnly, 90 days) says that this very name last signed in on this browser. Names and handles can differ, so the public profile is never looked up by name, and other devices learn nothing about an account. The cookie is only set by a sign-in that is meant to last ("Remember me" or "Yes" after an external sign-in); any other sign-in removes it.

## Registration fields

Registration asks for a username and verified email address. First name is optional; surname is hidden from end-user registration and account forms. Login accepts username or email. Existing identities, passwords and application profiles are preserved.

The profile policy is maintained in user-profile.json and embedded in realm.json for new realm imports. Imports do not update existing realms. Apply this policy to an already running local realm without restarting Keycloak:

    node --env-file=.env scripts/configure-identity.mjs

The script uses admin credentials only for this configuration command; the application receives no administrative IdP access. For a secured administrative tunnel use IDENTITY_ADMIN_ORIGIN. It preserves unrelated custom profile attributes.

For new application profiles, the IdP username supplies the initial handle and the optional first name supplies the display name. Legacy email login names are never exposed as public handles. Existing application profiles are not overwritten on login.
