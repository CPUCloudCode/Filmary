import { readFile } from 'node:fs/promises';
const realm = JSON.parse(
  await readFile(new URL('../apps/identity/realm.json', import.meta.url), 'utf8'),
);
const adminOrigin = new URL(
  process.env.IDENTITY_ADMIN_ORIGIN ?? process.env.IDENTITY_ORIGIN ?? 'http://localhost:4181',
);
const supportOrigin = new URL(process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185').origin;
if (
  adminOrigin.protocol !== 'https:' &&
  !['localhost', '127.0.0.1', '[::1]'].includes(adminOrigin.hostname)
)
  throw new Error('Identity administration requires HTTPS or loopback.');
if (
  !process.env.KEYCLOAK_ADMIN ||
  !process.env.KEYCLOAK_ADMIN_PASSWORD ||
  !process.env.SUPPORT_OIDC_CLIENT_SECRET
)
  throw new Error('Identity administration and support client configuration are required.');
const token = await fetch(new URL('/realms/master/protocol/openid-connect/token', adminOrigin), {
  method: 'POST',
  body: new globalThis.URLSearchParams({
    client_id: 'admin-cli',
    grant_type: 'password',
    username: process.env.KEYCLOAK_ADMIN,
    password: process.env.KEYCLOAK_ADMIN_PASSWORD,
  }),
  signal: globalThis.AbortSignal.timeout(10000),
});
if (!token.ok) throw new Error('Identity admin authentication failed.');
const access = (await token.json()).access_token;
const headers = { Authorization: 'Bearer ' + access, 'content-type': 'application/json' };
const template = realm.clients.find((c) => c.clientId === 'filmary-support');
if (!template) throw new Error('Support client template missing.');
const client = JSON.parse(
  JSON.stringify(template)
    .replaceAll('${FILMARY_SUPPORT_ORIGIN}', supportOrigin)
    .replaceAll('${FILMARY_SUPPORT_CLIENT_SECRET}', process.env.SUPPORT_OIDC_CLIENT_SECRET),
);
async function request(path, method = 'GET', body) {
  const result = await fetch(new URL('/admin/realms/' + realm.realm + path, adminOrigin), {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: globalThis.AbortSignal.timeout(10000),
  });
  if (!result.ok) throw new Error('Support identity configuration failed (' + result.status + ').');
  return result.status === 204 || result.status === 201 ? null : result.json();
}
const [existing] = await request('/clients?clientId=filmary-support');
if (existing) await request('/clients/' + existing.id, 'PUT', { ...existing, ...client });
else await request('/clients', 'POST', client);
const [saved] = await request('/clients?clientId=filmary-support');
if (
  !saved?.redirectUris?.includes(supportOrigin + '/api/auth/callback') ||
  saved.publicClient !== false ||
  saved.directAccessGrantsEnabled !== false
)
  throw new Error('Support identity verification failed.');
console.log('Support OIDC client configured. Existing clients, accounts and sessions preserved.');
