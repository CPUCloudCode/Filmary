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
if (!process.env.SUPPORT_OIDC_CLIENT_SECRET)
  throw new Error('Identity administration and support client configuration are required.');
let access = process.env.KEYCLOAK_ADMIN_ACCESS_TOKEN;
if (!access) {
  if (!process.env.KEYCLOAK_ADMIN || !process.env.KEYCLOAK_ADMIN_PASSWORD)
    throw new Error('Provide a short-lived access token or the local Keycloak admin credentials.');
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
  access = (await token.json()).access_token;
}
const headers = { Authorization: 'Bearer ' + access, 'content-type': 'application/json' };
const template = realm.clients.find((c) => c.clientId === 'taleshelf-support');
if (!template) throw new Error('Support client template missing.');
const client = JSON.parse(
  JSON.stringify(template)
    .replaceAll('${TALESHELF_SUPPORT_ORIGIN}', supportOrigin)
    .replaceAll('${TALESHELF_SUPPORT_CLIENT_SECRET}', process.env.SUPPORT_OIDC_CLIENT_SECRET),
);
async function request(path, method = 'GET', body) {
  const result = await fetch(new URL('/admin/realms/' + realm.realm + path, adminOrigin), {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: globalThis.AbortSignal.timeout(10000),
  });
  if (!result.ok)
    throw new Error(
      'Support identity configuration failed at ' +
        method +
        ' ' +
        path +
        ' (' +
        result.status +
        ').',
    );
  return result.status === 204 || result.status === 201 ? null : result.json();
}
const [existing] = await request('/clients?clientId=taleshelf-support');
const acr = process.env.STAFF_STEP_UP_ACR;
if (acr && acr !== '2') throw new Error('The managed MFA flow uses ACR 2.');
let browserFlow;
if (acr === '2') {
  const browser = 'Taleshelf Support Browser';
  const credentials = 'Taleshelf Support Credentials';
  const password = 'Taleshelf Support Level 1';
  const mfa = 'Taleshelf Support Level 2';
  const flows = '/authentication/flows';
  const endpoint = (alias) => flows + '/' + encodeURIComponent(alias) + '/executions';
  const direct = async (alias) =>
    (await request(endpoint(alias))).filter((entry) => entry.level === 0);
  const ensureStep = async (parent, name, requirement, subflow = false) => {
    const locate = async () =>
      (await direct(parent)).find((entry) =>
        subflow
          ? entry.authenticationFlow && entry.displayName === name
          : entry.providerId === name,
      );
    if (!(await locate()))
      await request(
        endpoint(parent) + (subflow ? '/flow' : '/execution'),
        'POST',
        subflow
          ? { alias: name, provider: 'basic-flow', type: 'basic-flow', description: '' }
          : { provider: name },
      );
    const step = await locate();
    if (!step?.id) throw new Error('Missing execution in the support login flow.');
    if (step.requirement !== requirement)
      await request(endpoint(parent), 'PUT', { ...step, requirement });
    return step;
  };
  if (!(await request(flows)).some((flow) => flow.alias === browser))
    await request(flows, 'POST', {
      alias: browser,
      providerId: 'basic-flow',
      topLevel: true,
      builtIn: false,
    });
  await ensureStep(browser, 'auth-cookie', 'ALTERNATIVE');
  await ensureStep(browser, 'identity-provider-redirector', 'ALTERNATIVE');
  await ensureStep(browser, credentials, 'ALTERNATIVE', true);
  for (const [alias, level, maxAge, provider] of [
    [password, '1', '28800', 'auth-username-password-form'],
    [mfa, '2', '0', 'auth-otp-form'],
  ]) {
    await ensureStep(credentials, alias, 'CONDITIONAL', true);
    const condition = await ensureStep(alias, 'conditional-level-of-authentication', 'REQUIRED');
    const config = {
      alias: alias + ' condition',
      config: { 'loa-condition-level': level, 'loa-max-age': maxAge },
    };
    if (condition.authenticationConfig)
      await request('/authentication/config/' + condition.authenticationConfig, 'PUT', config);
    else await request('/authentication/executions/' + condition.id + '/config', 'POST', config);
    await ensureStep(alias, provider, 'REQUIRED');
  }
  browserFlow = (await request(flows)).find((flow) => flow.alias === browser)?.id;
  if (!browserFlow) throw new Error('Support MFA flow could not be verified.');
}
const settings = {
  ...existing,
  ...client,
  attributes: { ...existing?.attributes, ...client.attributes },
  ...(browserFlow && {
    authenticationFlowBindingOverrides: {
      ...existing?.authenticationFlowBindingOverrides,
      browser: browserFlow,
    },
  }),
};
if (existing) await request('/clients/' + existing.id, 'PUT', settings);
else await request('/clients', 'POST', settings);
const [saved] = await request('/clients?clientId=taleshelf-support');
if (
  !saved?.redirectUris?.includes(supportOrigin + '/api/auth/callback') ||
  saved.publicClient !== false ||
  saved.directAccessGrantsEnabled !== false ||
  (browserFlow && saved.authenticationFlowBindingOverrides?.browser !== browserFlow)
)
  throw new Error('Support identity verification failed.');
console.log('Support OIDC client configured. Existing clients, accounts and sessions preserved.');
