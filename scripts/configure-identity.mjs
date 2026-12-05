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
if (origin.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
  throw new Error('Use HTTPS or a local tunnel for identity administration.');
const username = process.env.KEYCLOAK_ADMIN;
const password = process.env.KEYCLOAK_ADMIN_PASSWORD;
if (!username || !password)
  throw new Error('KEYCLOAK_ADMIN and KEYCLOAK_ADMIN_PASSWORD are required.');
const tokenResponse = await fetch(new URL('/realms/master/protocol/openid-connect/token', origin), {
  method: 'POST',
  body: new globalThis.URLSearchParams({
    client_id: 'admin-cli',
    grant_type: 'password',
    username,
    password,
  }),
  signal: globalThis.AbortSignal.timeout(10000),
});
if (!tokenResponse.ok)
  throw new Error('Identity admin authentication failed (' + tokenResponse.status + ').');
const accessToken = (await tokenResponse.json()).access_token;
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
  return response.status === 204 ? undefined : response.json();
}
const existing = await request('/users/profile');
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
await request('', 'PUT', {
  registrationEmailAsUsername: realm.registrationEmailAsUsername,
  loginWithEmailAllowed: realm.loginWithEmailAllowed,
  editUsernameAllowed: realm.editUsernameAllowed,
  ...sessionSettings,
});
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
const currentRealm = await request('');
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
const [savedRealm, savedProfile] = await Promise.all([request(''), request('/users/profile')]);
const firstName = savedProfile.attributes.find((attribute) => attribute.name === 'firstName');
const lastName = savedProfile.attributes.find((attribute) => attribute.name === 'lastName');
if (
  savedRealm.registrationEmailAsUsername !== false ||
  savedRealm.loginWithEmailAllowed !== true ||
  firstName?.required?.roles?.includes('user') ||
  lastName?.permissions?.view?.includes('user') ||
  Object.entries(sessionSettings).some(([name, value]) => savedRealm[name] !== value)
)
  throw new Error('Identity configuration verification failed.');
console.log(
  'Identity updated: username and email required; first name optional; no surname field; "Remember me" sessions enabled; self-service login deletion enabled. Existing accounts and sessions preserved.',
);
