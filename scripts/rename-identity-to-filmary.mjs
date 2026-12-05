// One-time move of an existing Keycloak from the former name "Reelio" to "Filmary": renames the
// realm, its clients, the API audience and the login theme in place, so accounts, passwords and
// identity providers stay. Creates the admin account KEYCLOAK_ADMIN when only the former
// "reelio-admin" exists (same password) and removes the former one. Safe to run again.
//
//   node --env-file=.env scripts/rename-identity-to-filmary.mjs
const origin = new URL(
  process.env.IDENTITY_ADMIN_ORIGIN ?? process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181',
);
if (origin.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
  throw new Error('Identity administration requires HTTPS or loopback.');
const admin = process.env.KEYCLOAK_ADMIN ?? 'filmary-admin';
const legacyAdmin = process.env.LEGACY_KEYCLOAK_ADMIN ?? 'reelio-admin';
const password = process.env.KEYCLOAK_ADMIN_PASSWORD;
if (!password) throw new Error('KEYCLOAK_ADMIN_PASSWORD is required.');

async function login(username) {
  const result = await fetch(new URL('/realms/master/protocol/openid-connect/token', origin), {
    method: 'POST',
    body: new globalThis.URLSearchParams({
      client_id: 'admin-cli',
      grant_type: 'password',
      username,
      password,
    }),
    signal: globalThis.AbortSignal.timeout(10000),
  });
  return result.ok ? (await result.json()).access_token : null;
}
let token = (await login(admin)) ?? (await login(legacyAdmin));
if (!token) throw new Error('Identity admin authentication failed.');

async function request(path, method = 'GET', body) {
  const result = await fetch(new URL('/admin' + path, origin), {
    method,
    headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: globalThis.AbortSignal.timeout(15000),
  });
  if (result.status === 404 && method === 'GET') return null;
  if (!result.ok) throw new Error(method + ' ' + path + ' failed (' + result.status + ').');
  const text = await result.text();
  return text ? JSON.parse(text) : null;
}

// Realm: rename in place (Keycloak keeps users, credentials, sessions storage and keys).
if (!(await request('/realms/filmary'))) {
  if (!(await request('/realms/reelio'))) throw new Error('Neither realm "reelio" nor "filmary".');
  await request('/realms/reelio', 'PUT', { realm: 'filmary' });
  console.log('Realm renamed: reelio -> filmary');
}
const themes = (await request('/serverinfo')).themes?.login?.map((theme) => theme.name) ?? [];
const realm = await request('/realms/filmary');
if (realm.loginTheme !== 'filmary' && themes.includes('filmary')) {
  await request('/realms/filmary', 'PUT', { loginTheme: 'filmary' });
  console.log('Login theme: filmary');
}

// Clients and the API audience mapper.
for (const [from, to] of [
  ['reelio-web', 'filmary-web'],
  ['reelio-support', 'filmary-support'],
]) {
  const [client] = await request('/realms/filmary/clients?clientId=' + from);
  if (client) {
    await request('/realms/filmary/clients/' + client.id, 'PUT', { ...client, clientId: to });
    console.log('Client renamed: ' + from + ' -> ' + to);
  }
  const [current] = await request('/realms/filmary/clients?clientId=' + to);
  for (const mapper of current?.protocolMappers ?? []) {
    const config = mapper.config ?? {};
    if (
      mapper.name !== 'reelio-api-audience' &&
      config['included.custom.audience'] !== 'reelio-api'
    )
      continue;
    await request(
      '/realms/filmary/clients/' + current.id + '/protocol-mappers/models/' + mapper.id,
      'PUT',
      {
        ...mapper,
        name: 'filmary-api-audience',
        config: { ...config, 'included.custom.audience': 'filmary-api' },
      },
    );
    console.log('Audience mapper of ' + to + ': filmary-api');
  }
}

// Admin account: same password under the new name, then retire the former one.
if (admin !== legacyAdmin) {
  const [existing] = await request('/realms/master/users?exact=true&username=' + admin);
  if (!existing) {
    await request('/realms/master/users', 'POST', {
      username: admin,
      enabled: true,
      credentials: [{ type: 'password', value: password, temporary: false }],
    });
    const [created] = await request('/realms/master/users?exact=true&username=' + admin);
    const role = await request('/realms/master/roles/admin');
    await request('/realms/master/users/' + created.id + '/role-mappings/realm', 'POST', [role]);
    console.log('Admin account created: ' + admin);
  }
  token = await login(admin);
  if (!token) throw new Error('New admin account cannot sign in; former account kept.');
  const [legacy] = await request('/realms/master/users?exact=true&username=' + legacyAdmin);
  if (legacy) {
    await request('/realms/master/users/' + legacy.id, 'DELETE');
    console.log('Former admin account removed: ' + legacyAdmin);
  }
}
console.log('Identity uses the Filmary names. Accounts and passwords are unchanged.');
