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
      // Replies to Keycloak mails (verification, password reset) go to a person.
      ...(process.env.SMTP_REPLY_TO?.trim() ? { replyTo: process.env.SMTP_REPLY_TO.trim() } : {}),
    }
  : null;
if (smtp) {
  const sender = smtp.from.trim();
  const display = /^(.*?)\s*<([^<>]+)>$/.exec(sender);
  smtp.from = (display?.[2] ?? sender).trim();
  smtp.fromDisplayName = display?.[1]?.trim() || 'Taleshelf';
  if (
    /^(?:mailpit|localhost|127\.0\.0\.1)$/i.test(smtp.host) ||
    !/^[1-9]\d{0,4}$/.test(smtp.port) ||
    Number(smtp.port) > 65535 ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(smtp.from)
  )
    throw new Error('Configure an authenticated production SMTP relay and valid sender.');
}

const pkce = { pkceEnabled: 'true', pkceMethod: 'S256' };
const providers = [];
if (process.argv.includes('--google'))
  providers.push({
    alias: 'google',
    providerId: 'google',
    displayName: 'Google',
    // Google has already confirmed the address, so no second e-mail for it. An address changed
    // during registration and one that belongs to an existing account are still checked.
    trustEmail: true,
    config: {
      clientId: required('GOOGLE_OIDC_CLIENT_ID'),
      clientSecret: required('GOOGLE_OIDC_CLIENT_SECRET'),
      // Without an own value, Keycloak passes on the prompt=create of our registration link,
      // which Google refuses with "invalid_request".
      prompt: 'select_account',
    },
  });
if (process.argv.includes('--hardcover'))
  providers.push({
    alias: 'hardcover',
    providerId: 'oidc',
    displayName: 'Hardcover',
    config: {
      clientId: required('HARDCOVER_OIDC_CLIENT_ID'),
      clientSecret: required('HARDCOVER_OIDC_CLIENT_SECRET'),
      clientAuthMethod: 'client_secret_post',
      issuer: 'https://api.hardcover.app',
      authorizationUrl: 'https://hardcover.app/oauth2/authorize',
      tokenUrl: 'https://api.hardcover.app/oauth2/token',
      userInfoUrl: 'https://api.hardcover.app/oauth2/userinfo',
      jwksUrl: 'https://api.hardcover.app/.well-known/jwks.json',
      useJwksUrl: 'true',
      validateSignature: 'true',
      defaultScope: 'openid profile email',
      ...pkce,
    },
  });
if (process.argv.includes('--trakt'))
  providers.push({
    alias: 'trakt',
    providerId: 'oauth2',
    displayName: 'Trakt',
    config: {
      clientId: required('TRAKT_LOGIN_CLIENT_ID'),
      clientSecret: '',
      clientAuthMethod: 'client_secret_post',
      authorizationUrl: 'https://auth.trakt.tv/oauth/authorize',
      tokenUrl: 'http://api:4000/internal/identity/trakt/token',
      userInfoUrl: 'http://api:4000/internal/identity/trakt/userinfo',
      userIDClaim: 'sub',
      userNameClaim: 'preferred_username',
      defaultScope: '',
      ...pkce,
    },
  });
const publicIdentityOrigin = providers.length ? new URL(required('IDENTITY_ORIGIN')) : null;
// Providers require HTTPS for public callbacks. Development registrations may allow localhost.
if (
  publicIdentityOrigin &&
  publicIdentityOrigin.protocol !== 'https:' &&
  !localHosts.includes(publicIdentityOrigin.hostname)
)
  throw new Error('External login requires HTTPS for the public identity origin.');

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
const existingProviders = providers.length ? await request(providersPath) : [];
for (const provider of providers) {
  const existing = existingProviders.find((item) => item.alias === provider.alias);
  if (existing && existing.providerId !== provider.providerId)
    throw new Error(
      'The identity provider alias ' + provider.alias + ' is already used by another provider.',
    );
}
// The browser flow does not continue after an external login. Reuse its configured second
// factors through a conditional post-broker flow, so adding a provider cannot bypass MFA.
async function configureBrokerFlow() {
  const alias = 'Taleshelf broker sign-in';
  const conditional = 'Taleshelf broker configured MFA';
  const path = (name) => '/authentication/flows/' + encodeURIComponent(name) + '/executions';
  const flows = await request('/authentication/flows');
  if (!flows.some((flow) => flow.alias === alias))
    await request('/authentication/flows', 'POST', {
      alias,
      description: 'Second factor after external sign-in',
      providerId: 'basic-flow',
      topLevel: true,
      builtIn: false,
    });
  if (!(await request(path(alias))).some((item) => item.displayName === conditional))
    await request(path(alias) + '/flow', 'POST', {
      alias: conditional,
      type: 'basic-flow',
      provider: 'basic-flow',
      description: 'If configured',
    });
  const setRequirement = async (flow, item, requirement) => {
    if (item.requirement !== requirement)
      await request(path(flow), 'PUT', { ...item, requirement });
  };
  const subflow = (await request(path(alias))).find((item) => item.displayName === conditional);
  if (!subflow) throw new Error('Broker MFA subflow not found.');
  await setRequirement(alias, subflow, 'CONDITIONAL');
  const steps = [
    ['conditional-user-configured', 'REQUIRED'],
    ['auth-otp-form', 'ALTERNATIVE'],
    ['webauthn-authenticator', 'ALTERNATIVE'],
    ['auth-recovery-authn-code-form', 'ALTERNATIVE'],
  ];
  for (const [provider, requirement] of steps) {
    if (!(await request(path(conditional))).some((item) => item.providerId === provider))
      await request(path(conditional) + '/execution', 'POST', { provider });
    const execution = (await request(path(conditional))).find(
      (item) => item.providerId === provider,
    );
    if (!execution) throw new Error('Broker MFA execution not found: ' + provider);
    await setRequirement(conditional, execution, requirement);
  }
  // Keycloak's "Remember me" only exists on its own form: external sign-ins last as long as one
  // with the tick. Own step from apps/identity/providers, part of the identity image.
  const remember = 'taleshelf-remember-login';
  const rememberStep = async () =>
    (await request(path(alias))).find((item) => item.providerId === remember);
  if (!(await rememberStep()))
    await request(path(alias) + '/execution', 'POST', { provider: remember }).catch(() => {
      throw new Error('Start the identity image of this version first (missing ' + remember + ').');
    });
  await setRequirement(alias, await rememberStep(), 'REQUIRED');
  return alias;
}
const brokerFlow = providers.length ? await configureBrokerFlow() : null;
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
// Display name, login theme, e-mail theme and mail sender name follow realm.json, so a realm
// imported under an earlier product name shows the current one. The realm and client ids are not
// renamed here: rename-identity-to-taleshelf.mjs does that once for installations from before the
// rename.
const sender =
  smtp ??
  (currentRealm.smtpServer?.fromDisplayName &&
  currentRealm.smtpServer.fromDisplayName !== realm.smtpServer.fromDisplayName
    ? { fromDisplayName: realm.smtpServer.fromDisplayName }
    : null);
await request('', 'PUT', {
  displayName: realm.displayName,
  loginTheme: realm.loginTheme,
  emailTheme: realm.emailTheme,
  registrationEmailAsUsername: realm.registrationEmailAsUsername,
  loginWithEmailAllowed: realm.loginWithEmailAllowed,
  editUsernameAllowed: realm.editUsernameAllowed,
  verifyEmail: realm.verifyEmail,
  resetPasswordAllowed: realm.resetPasswordAllowed,
  duplicateEmailsAllowed: realm.duplicateEmailsAllowed,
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
for (const desired of providers) {
  const existing = existingProviders.find((item) => item.alias === desired.alias);
  const provider = {
    ...existing,
    // Hardcover does not document that it verifies addresses, Trakt has none.
    trustEmail: false,
    ...desired,
    enabled: true,
    linkOnly: false,
    hideOnLogin: false,
    storeToken: false,
    addReadTokenRoleOnCreate: false,
    firstBrokerLoginFlowAlias: 'first broker login',
    postBrokerLoginFlowAlias: existing?.postBrokerLoginFlowAlias || brokerFlow,
    config: {
      ...existing?.config,
      ...desired.config,
      syncMode: 'IMPORT',
      storeTokenInSession: 'false',
    },
  };
  await request(
    existing ? providersPath + '/' + desired.alias : providersPath,
    existing ? 'PUT' : 'POST',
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
// own application-initiated actions, rendered in the Taleshelf login theme.
const selfServiceActions = [
  'UPDATE_PASSWORD',
  'UPDATE_EMAIL',
  'CONFIGURE_TOTP',
  'webauthn-register',
  'webauthn-register-passwordless',
  'CONFIGURE_RECOVERY_AUTHN_CODES',
  'delete_credential',
  'idp_link',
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
  savedRealm.emailTheme !== realm.emailTheme ||
  savedRealm.registrationEmailAsUsername !== false ||
  savedRealm.loginWithEmailAllowed !== true ||
  savedRealm.verifyEmail !== true ||
  savedRealm.resetPasswordAllowed !== true ||
  savedRealm.duplicateEmailsAllowed !== false ||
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
for (const provider of providers) {
  const saved = await request(providersPath + '/' + provider.alias);
  if (
    !saved.enabled ||
    saved.trustEmail !== (provider.trustEmail ?? false) ||
    saved.storeToken ||
    saved.config?.clientId !== provider.config.clientId
  )
    throw new Error(provider.displayName + ' identity provider verification failed.');
  console.log(
    provider.displayName +
      ' broker callback: ' +
      new URL(
        '/realms/' + realm.realm + '/broker/' + provider.alias + '/endpoint',
        publicIdentityOrigin,
      ).href,
  );
}
if (smtp) console.log('Realm SMTP updated. Test registration and password reset with the relay.');
console.log(
  'Identity updated: username and email required; first name optional; no surname field; "Remember me" sessions enabled; self-service login deletion enabled; password, email, authenticator app, passkeys and recovery codes managed from the app; account console disabled. Existing accounts and sessions preserved.',
);
