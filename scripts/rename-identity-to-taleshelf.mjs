// One-time move of an existing Keycloak realm from "filmary" to "taleshelf": renames the realm, its
// clients, the API audience, the default role and the support login flows in place. Accounts,
// passwords, passkeys and linked providers stay. Safe to run again.
//
// Run it before the identity container starts with the new realm import, otherwise Keycloak creates
// an empty "taleshelf" realm first. The full order is in docs/OPERATIONS.md.
//
//   node --env-file=.env scripts/rename-identity-to-taleshelf.mjs
const origin = new URL(
  process.env.IDENTITY_ADMIN_ORIGIN ?? process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181',
);
if (origin.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
  throw new Error('Identity administration requires HTTPS or loopback.');

async function login() {
  const username = process.env.KEYCLOAK_ADMIN;
  const password = process.env.KEYCLOAK_ADMIN_PASSWORD;
  if (!username || !password)
    throw new Error('KEYCLOAK_ADMIN and KEYCLOAK_ADMIN_PASSWORD are required.');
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
  if (!result.ok) throw new Error('Identity admin authentication failed (' + result.status + ').');
  return (await result.json()).access_token;
}
let token = process.env.KEYCLOAK_ADMIN_ACCESS_TOKEN || (await login());

async function request(path, method = 'GET', body) {
  const result = await fetch(new URL('/admin/realms/' + path, origin), {
    method,
    headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: globalThis.AbortSignal.timeout(30000),
  });
  if (result.status === 404 && method === 'GET') return null;
  if (!result.ok) throw new Error(method + ' ' + path + ' failed (' + result.status + ').');
  const text = await result.text();
  return text ? JSON.parse(text) : null;
}

const [from, to] = ['filmary', 'taleshelf'];
const [former, present] = await Promise.all([request(from), request(to)]);
if (former && present)
  throw new Error(
    'Both realms exist. "' +
      to +
      '" was probably imported by a container start before this script ran. Check that it holds no accounts, delete it in the admin console and run this again.',
  );
if (!former && !present) throw new Error('Neither realm "' + from + '" nor "' + to + '" exists.');
if (former) {
  await request(from, 'PUT', { realm: to });
  console.log('Realm renamed: ' + from + ' -> ' + to);
  // Admin permissions are tied to the realm's management client, which was renamed with it.
  if (!process.env.KEYCLOAK_ADMIN_ACCESS_TOKEN) token = await login();
}

for (const [oldId, newId] of [
  ['filmary-web', 'taleshelf-web'],
  ['filmary-support', 'taleshelf-support'],
]) {
  const [old] = await request(to + '/clients?clientId=' + oldId);
  if (old) {
    await request(to + '/clients/' + old.id, 'PUT', { ...old, clientId: newId });
    console.log('Client renamed: ' + oldId + ' -> ' + newId);
  }
  const [client] = await request(to + '/clients?clientId=' + newId);
  // Keycloak ignores a new name on an existing mapper, so the mapper is replaced.
  const mappers = client?.protocolMappers ?? [];
  const outdated = mappers.filter(
    (mapper) =>
      mapper.config?.['included.custom.audience'] === 'filmary-api' ||
      /^(?:filmary|reelio)-api-audience$/.test(mapper.name),
  );
  if (!outdated.length) continue;
  const path = to + '/clients/' + client.id + '/protocol-mappers/models';
  if (!mappers.some((mapper) => mapper.name === 'taleshelf-api-audience')) {
    await request(path, 'POST', {
      ...outdated[0],
      id: undefined,
      name: 'taleshelf-api-audience',
      config: { ...outdated[0].config, 'included.custom.audience': 'taleshelf-api' },
    });
  }
  for (const mapper of outdated) await request(path + '/' + mapper.id, 'DELETE');
  console.log('Audience of ' + newId + ': taleshelf-api');
}

// Keycloak names the default role after the realm it was created with and keeps that name.
const { defaultRole } = await request(to);
const roleName = 'default-roles-' + to;
if (defaultRole && defaultRole.name !== roleName) {
  const role = await request(to + '/roles-by-id/' + defaultRole.id);
  await request(to + '/roles-by-id/' + defaultRole.id, 'PUT', { ...role, name: roleName });
  console.log('Default role renamed: ' + defaultRole.name + ' -> ' + roleName);
}

// Login flows of scripts/configure-support-identity.mjs: it looks them up by alias. Subflows are
// only listed as executions of their parent.
const flows = (await request(to + '/authentication/flows')) ?? [];
for (const flow of flows.filter((entry) => entry.alias.startsWith('Filmary '))) {
  const executions = await request(
    to + '/authentication/flows/' + encodeURIComponent(flow.alias) + '/executions',
  );
  const ids = [flow.id, ...executions.map((entry) => entry.flowId).filter(Boolean)];
  for (const id of ids) {
    const current = await request(to + '/authentication/flows/' + id);
    if (!current?.alias.startsWith('Filmary ')) continue;
    const alias = current.alias.replace('Filmary ', 'Taleshelf ');
    await request(to + '/authentication/flows/' + id, 'PUT', { ...current, alias });
    console.log('Login flow renamed: ' + current.alias + ' -> ' + alias);
  }
}

const clients = await request(to + '/clients');
const check = (id) => {
  const client = clients.find((entry) => entry.clientId === id);
  return client?.protocolMappers?.some(
    (mapper) => mapper.config?.['included.custom.audience'] === 'taleshelf-api',
  );
};
if (!check('taleshelf-web') || clients.some((entry) => entry.clientId.startsWith('filmary-')))
  throw new Error('Verification failed: clients or API audience are not on the new names.');
console.log('Identity uses the Taleshelf names. Next: scripts/rename-database-to-taleshelf.sh.');
