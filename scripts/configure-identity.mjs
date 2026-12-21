import { readFile } from 'node:fs/promises';
const realm = JSON.parse(
  await readFile(new URL('../apps/identity/realm.json', import.meta.url), 'utf8'),
);
const profile = JSON.parse(
  await readFile(new URL('../apps/identity/user-profile.json', import.meta.url), 'utf8'),
);
const origin = new URL(
  process.env.IDENTITY_ADMIN_ORIGIN ?? process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181',
);
const localHosts = ['localhost', '127.0.0.1', '[::1]'];
if (origin.protocol !== 'https:' && !localHosts.includes(origin.hostname))
  throw new Error('Use HTTPS or a local tunnel for identity administration.');
const username = process.env.KEYCLOAK_ADMIN;
const password = process.env.KEYCLOAK_ADMIN_PASSWORD;
const adminToken = process.env.KEYCLOAK_ADMIN_ACCESS_TOKEN;
if (!adminToken && (!username || !password))
  throw new Error('KEYCLOAK_ADMIN and KEYCLOAK_ADMIN_PASSWORD are required.');

function required(name) {
  const value = process.env[name];
  if (!value?.trim()) throw new Error(name + ' is required for the selected identity settings.');
  return value;
}

const smtp = process.argv.includes('--smtp')
  ? {
      host: required('SMTP_HOST'),
      port: process.env.SMTP_PORT || '587',
      from: required('SMTP_FROM'),
      user: required('SMTP_USER'),
      password: required('SMTP_PASSWORD'),
      auth: 'true',
      starttls: 'true',
      ssl: 'false',
    }
  : null;
if (smtp) {
  const sender = smtp.from.trim();
  const display = /^(.*?)\s*<([^<>]+)>$/.exec(sender);
  smtp.from = (display?.[2] ?? sender).trim();
  smtp.fromDisplayName = display?.[1]?.trim() || 'TaleShelf';
  if (
    /^(?:mailpit|localhost|127\.0\.0\.1)$/i.test(smtp.host) ||
    !/^[1-9]\d{0,4}$/.test(smtp.port) ||
    Number(smtp.port) > 65535 ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(smtp.from)
  )
    throw new Error('Configure an authenticated production SMTP relay and valid sender.');
}

const google = process.argv.includes('--google')
  ? {
      clientId: required('GOOGLE_OIDC_CLIENT_ID'),
      clientSecret: required('GOOGLE_OIDC_CLIENT_SECRET'),
    }
  : null;
const publicIdentityOrigin = google ? new URL(required('IDENTITY_ORIGIN')) : null;
// Google accepts plain HTTP redirect URIs only for localhost development.
if (
  publicIdentityOrigin &&
  publicIdentityOrigin.protocol !== 'https:' &&
  !localHosts.includes(publicIdentityOrigin.hostname)
)
  throw new Error('Google login requires HTTPS for the public identity origin.');

async function authenticateAdmin() {
  const response = await fetch(new URL('/realms/master/protocol/openid-connect/token', origin), {
    method: 'POST',
    body: new globalThis.URLSearchParams({
      client_id: 'admin-cli',
      grant_type: 'password',
      username,
      password,
    }),
    signal: globalThis.AbortSignal.timeout(10000),
  });
  if (!response.ok)
    throw new Error('Identity admin authentication failed (' + response.status + ').');
  return (await response.json()).access_token;
}
const accessToken = adminToken || (await authenticateAdmin());
const headers = { Authorization: 'Bearer ' + accessToken, 'content-type': 'application/json' };
async function request(path, method = 'GET', data) {
  const response = await fetch(
    new URL('/admin/realms/' + encodeURIComponent(realm.realm) + path, origin),
    {
      method,
      headers,
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      signal: globalThis.AbortSignal.timeout(10000),
    },
  );
  if (!response.ok)
    throw new Error('Identity configuration request failed (' + response.status + ').');
  if (response.status === 204 || method !== 'GET') return;
  return response.json();
}
const providersPath = '/identity-provider/instances';
const existingGoogle = google
  ? (await request(providersPath)).find((provider) => provider.alias === 'google')
  : undefined;
if (existingGoogle && existingGoogle.providerId !== 'google')
  throw new Error('The identity provider alias google is already used by another provider.');
const [existing, currentRealm] = await Promise.all([request('/users/profile'), request('')]);
const managed = new Set(profile.attributes.map((attribute) => attribute.name));
const updated = {
  ...existing,
  attributes: [
    ...profile.attributes,
    ...(existing.attributes ?? []).filter((attribute) => !managed.has(attribute.name)),
  ],
};
await request('/users/profile', 'PUT', updated);
// Session lifetimes: without "Remember me" at most 8 hours, with it 30 days idle / 90 days max.
const sessionSettings = {
  rememberMe: realm.rememberMe,
  ssoSessionIdleTimeout: realm.ssoSessionIdleTimeout,
  ssoSessionMaxLifespan: realm.ssoSessionMaxLifespan,
  ssoSessionIdleTimeoutRememberMe: realm.ssoSessionIdleTimeoutRememberMe,
  ssoSessionMaxLifespanRememberMe: realm.ssoSessionMaxLifespanRememberMe,
};
// Display name, login theme and mail sender name follow realm.json, so a realm imported under an
// earlier product name shows the current one; realm and client ids stay (issuer, sessions).
const sender =
  smtp ??
  (currentRealm.smtpServer?.fromDisplayName &&
  currentRealm.smtpServer.fromDisplayName !== realm.smtpServer.fromDisplayName
    ? { fromDisplayName: realm.smtpServer.fromDisplayName }
    : null);
await request('', 'PUT', {
  displayName: realm.displayName,
  loginTheme: realm.loginTheme,
  registrationEmailAsUsername: realm.registrationEmailAsUsername,
  loginWithEmailAllowed: realm.loginWithEmailAllowed,
  editUsernameAllowed: realm.editUsernameAllowed,
  ...sessionSettings,
  ...(sender ? { smtpServer: { ...currentRealm.smtpServer, ...sender } } : {}),
});
for (const client of realm.clients ?? []) {
  const [current] = await request('/clients?clientId=' + encodeURIComponent(client.clientId));
  if (current && client.name && current.name !== client.name)
    await request('/clients/' + encodeURIComponent(current.id), 'PUT', {
      ...current,
      name: client.name,
    });
}
if (google) {
  const provider = {
    ...existingGoogle,
    alias: 'google',
    providerId: 'google',
    displayName: existingGoogle?.displayName || 'Google',
    enabled: true,
    trustEmail: false,
    storeToken: false,
    config: { syncMode: 'IMPORT', ...existingGoogle?.config, ...google },
  };
  await request(
    existingGoogle ? providersPath + '/google' : providersPath,
    existingGoogle ? 'PUT' : 'POST',
    provider,
  );
}
// Registration creates both required actions. Verification has to run before password setup.
const verifyEmail = await request('/authentication/required-actions/VERIFY_EMAIL');
const updatePassword = await request('/authentication/required-actions/UPDATE_PASSWORD');
if (updatePassword.priority <= verifyEmail.priority)
  await request('/authentication/required-actions/UPDATE_PASSWORD', 'PUT', {
    ...updatePassword,
    priority: verifyEmail.priority + 1,
  });
// Self-service deletion of the sign-in identity (Keycloak's own, user-confirmed "delete account"
// action started by the app). Needs the required action and the account client's
// `delete-account` role for everyone via the realm's default roles.
const deleteAction = await request('/authentication/required-actions/delete_account');
if (!deleteAction.enabled || deleteAction.defaultAction)
  await request('/authentication/required-actions/delete_account', 'PUT', {
    ...deleteAction,
    enabled: true,
    defaultAction: false,
  });
const [accountClient] = await request('/clients?clientId=account');
if (!accountClient) throw new Error('Keycloak account client not found.');
const deleteRole = await request(
  '/clients/' + encodeURIComponent(accountClient.id) + '/roles/delete-account',
);
// A renamed realm keeps its original default-role name. Use its actual binding so
// upgrades preserve both existing memberships and the default assigned to new users.
const defaultRole = currentRealm.defaultRole?.name;
if (!defaultRole) throw new Error('The realm has no default role binding.');
const defaultComposites = await request(
  '/roles/' +
    encodeURIComponent(defaultRole) +
    '/composites/clients/' +
    encodeURIComponent(accountClient.id),
);
if (!defaultComposites.some((role) => role.name === 'delete-account'))
  await request('/roles/' + encodeURIComponent(defaultRole) + '/composites', 'POST', [deleteRole]);
const [savedDeleteAction, savedComposites] = await Promise.all([
  request('/authentication/required-actions/delete_account'),
  request(
    '/roles/' +
      encodeURIComponent(defaultRole) +
      '/composites/clients/' +
      encodeURIComponent(accountClient.id),
  ),
]);
if (
  !savedDeleteAction.enabled ||
  savedDeleteAction.defaultAction ||
  !savedComposites.some((role) => role.name === 'delete-account')
)
  throw new Error('Account deletion configuration verification failed.');
// Security self-service in the app (Settings → Account): every change runs as one of Keycloak's
// own application-initiated actions, rendered in the TaleShelf login theme.
const selfServiceActions = [
  'UPDATE_PASSWORD',
  'UPDATE_EMAIL',
  'CONFIGURE_TOTP',
  'webauthn-register',
  'webauthn-register-passwordless',
  'CONFIGURE_RECOVERY_AUTHN_CODES',
  'delete_credential',
];
for (const alias of selfServiceActions) {
  const action = await request('/authentication/required-actions/' + encodeURIComponent(alias));
  if (!action.enabled || action.defaultAction)
    await request('/authentication/required-actions/' + encodeURIComponent(alias), 'PUT', {
      ...action,
      enabled: true,
      defaultAction: false,
    });
}
// Second factor at sign-in: authenticator app, security key/passkey or a recovery code. The
// conditional 2FA step only asks people who configured one of them.
const browserFlow = currentRealm.browserFlow || 'browser';
const executions = await request(
  '/authentication/flows/' + encodeURIComponent(browserFlow) + '/executions',
);
for (const providerId of ['webauthn-authenticator', 'auth-recovery-authn-code-form']) {
  const execution = executions.find(
    (item) => item.providerId === providerId && item.level > 0 && item.requirement === 'DISABLED',
  );
  if (execution)
    await request(
      '/authentication/flows/' + encodeURIComponent(browserFlow) + '/executions',
      'PUT',
      { ...execution, requirement: 'ALTERNATIVE' },
    );
}
// Passkeys: the sign-in form offers saved passkeys (conditional UI) next to username/password.
const webAuthnSettings = {
  webAuthnPolicyRpEntityName: realm.webAuthnPolicyRpEntityName,
  webAuthnPolicyPasswordlessRpEntityName: realm.webAuthnPolicyPasswordlessRpEntityName,
  webAuthnPolicyPasswordlessPasskeysEnabled: realm.webAuthnPolicyPasswordlessPasskeysEnabled,
  // The browser refuses a second passkey on a device that already holds one for the account.
  webAuthnPolicyAvoidSameAuthenticatorRegister: realm.webAuthnPolicyAvoidSameAuthenticatorRegister,
  webAuthnPolicyPasswordlessAvoidSameAuthenticatorRegister:
    realm.webAuthnPolicyPasswordlessAvoidSameAuthenticatorRegister,
};
await request('', 'PUT', webAuthnSettings);
// Keycloak's generic account console is replaced by the app's own security settings.
const [accountConsole] = await request('/clients?clientId=account-console');
if (accountConsole?.enabled)
  await request('/clients/' + encodeURIComponent(accountConsole.id), 'PUT', {
    ...accountConsole,
    enabled: false,
  });
const [savedActions, savedExecutions] = await Promise.all([
  request('/authentication/required-actions'),
  request('/authentication/flows/' + encodeURIComponent(browserFlow) + '/executions'),
]);
if (
  selfServiceActions.some(
    (alias) => !savedActions.some((action) => action.alias === alias && action.enabled),
  ) ||
  savedExecutions.some(
    (item) =>
      ['webauthn-authenticator', 'auth-recovery-authn-code-form'].includes(item.providerId) &&
      item.level > 0 &&
      item.requirement === 'DISABLED',
  )
)
  throw new Error('Security self-service configuration verification failed.');
const [savedRealm, savedProfile] = await Promise.all([request(''), request('/users/profile')]);
const firstName = savedProfile.attributes.find((attribute) => attribute.name === 'firstName');
const lastName = savedProfile.attributes.find((attribute) => attribute.name === 'lastName');
if (
  savedRealm.registrationEmailAsUsername !== false ||
  savedRealm.loginWithEmailAllowed !== true ||
  firstName?.required?.roles?.includes('user') ||
  lastName?.permissions?.view?.includes('user') ||
  Object.entries(sessionSettings).some(([name, value]) => savedRealm[name] !== value) ||
  Object.entries(webAuthnSettings).some(([name, value]) => savedRealm[name] !== value) ||
  (smtp &&
    Object.entries(smtp).some(
      ([name, value]) => name !== 'password' && savedRealm.smtpServer?.[name] !== value,
    ))
)
  throw new Error('Identity configuration verification failed.');
if (google && publicIdentityOrigin) {
  const saved = await request(providersPath + '/google');
  if (!saved.enabled || saved.config?.clientId !== google.clientId)
    throw new Error('Google identity provider verification failed.');
  console.log(
    'Google broker callback: ' +
      new URL('/realms/' + realm.realm + '/broker/google/endpoint', publicIdentityOrigin).href,
  );
}
if (smtp) console.log('Realm SMTP updated. Test registration and password reset with the relay.');
console.log(
  'Identity updated: username and email required; first name optional; no surname field; "Remember me" sessions enabled; self-service login deletion enabled; password, email, authenticator app, passkeys and recovery codes managed from the app; account console disabled. Existing accounts and sessions preserved.',
);
