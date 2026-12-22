import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Read-only. Compose output contains credentials: inspect it in memory, never print it.
const root = fileURLToPath(new URL('../', import.meta.url));
const envFile = process.env.TALESHELF_ENV_FILE ?? '.env.production';
let config;
try {
  config = JSON.parse(
    execFileSync(
      'docker',
      [
        'compose',
        '-p',
        'taleshelf-production',
        '--env-file',
        envFile,
        '-f',
        'docker-compose.yml',
        '-f',
        'docker-compose.prod.yml',
        'config',
        '--format',
        'json',
      ],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ),
  );
} catch {
  console.error(
    'FAIL: Production Compose cannot be rendered. Check the private environment configuration locally.',
  );
  process.exit(1);
}
const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};
for (const [name, service] of Object.entries(config.services)) {
  if (service.profiles?.includes('development') || service.profiles?.includes('tools')) continue;
  if (name !== 'gateway') check(!service.ports?.length, name + ': must not publish ports');
  check(service.logging?.driver === 'local', name + ': bounded logging is missing');
  check(Number(service.mem_limit) > 0, name + ': memory ceiling is missing');
  if (service.build)
    check(
      !/:(?:latest|local|production)$/.test(service.image ?? ''),
      name + ': release image tag is not immutable',
    );
}
const api = config.services.api?.environment ?? {};
const support = config.services['support-api']?.environment ?? {};
const worker = config.services.worker?.environment ?? {};
const identity = config.services.identity?.environment ?? {};
for (const key of [
  'LEGAL_NAME',
  'LEGAL_ADDRESS',
  'LEGAL_EMAIL',
  'TMDB_ACCESS_TOKEN',
  'SMTP_HOST',
  'SMTP_FROM',
])
  check(Boolean(api[key]), 'api: ' + key + ' is required');
check(
  api.BETA_GATE === 'off' ||
    /^scrypt\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/.test(api.BETA_PASSWORD_HASH ?? ''),
  'BETA_GATE=on requires a password hash: node scripts/beta-password.mjs',
);
check(
  config.services.gateway?.environment?.BETA_GATE === api.BETA_GATE,
  'Gateway and API must use the same BETA_GATE',
);
for (const key of ['APP_ORIGIN', 'SUPPORT_ORIGIN', 'OIDC_ISSUER']) {
  try {
    const url = new URL(api[key]);
    check(url.protocol === 'https:', key + ': HTTPS is required');
    check(
      !/(?:^|\.)(?:localhost|example\.com|example\.org|example\.net)$|\.(?:test|example|local)$/.test(
        url.hostname,
      ),
      key + ': placeholder hostname',
    );
  } catch {
    failures.push(key + ': invalid public URL');
  }
}
check(
  [api, support, worker].every((env) => env.NODE_ENV === 'production'),
  'Both APIs and worker must use production mode',
);
check(Boolean(worker.SMTP_USER && worker.SMTP_PASSWORD), 'worker: SMTP credentials are required');
check(worker.SMTP_TLS === 'starttls', 'worker: production STARTTLS is required');
check(
  identity.TALESHELF_SMTP_AUTH === 'true' &&
    identity.TALESHELF_SMTP_STARTTLS === 'true' &&
    identity.TALESHELF_SMTP_SSL === 'false',
  'Keycloak: authenticated STARTTLS is required',
);
for (const key of ['HOST', 'PORT', 'FROM', 'USER', 'PASSWORD'])
  check(
    Boolean(worker['SMTP_' + key]) && worker['SMTP_' + key] === identity['TALESHELF_SMTP_' + key],
    'Mail configuration differs between Worker and Keycloak: SMTP_' + key,
  );
check(!/^mailpit$/i.test(worker.SMTP_HOST), 'Production requires a real SMTP relay');
check(
  /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(worker.SMTP_FROM ?? ''),
  'SMTP_FROM must be a bare verified sender address for Keycloak',
);
try {
  const appDatabase = new URL(api.DATABASE_URL);
  const supportDatabase = new URL(support.DATABASE_URL);
  check(
    appDatabase.username === 'taleshelf_app' &&
      supportDatabase.username === 'taleshelf_support' &&
      appDatabase.password !== supportDatabase.password,
    'Support API must have a separate restricted database login and password',
  );
} catch {
  failures.push('Application database configuration is incomplete');
}
try {
  const appRedis = new URL(api.REDIS_URL);
  const supportRedis = new URL(support.REDIS_URL);
  check(
    appRedis.host !== new URL(api.CACHE_REDIS_URL).host,
    'TMDB cache must use a separate Redis instance',
  );
  check(
    supportRedis.username === 'support' &&
      Boolean(supportRedis.password) &&
      supportRedis.password !== appRedis.password &&
      !support.CACHE_REDIS_URL,
    'Support API must use its own restricted Redis login and password',
  );
} catch {
  failures.push('Redis connection configuration is incomplete');
}
check(
  Boolean(support.STAFF_STEP_UP_ACR) && !['0', '1'].includes(support.STAFF_STEP_UP_ACR),
  'Support API requires a staff MFA level',
);
check(
  config.services.identity?.command?.includes('--optimized'),
  'Keycloak optimized production mode is missing',
);
const ports = config.services.gateway?.ports ?? [];
check(
  ports.length === 2 && ports.every((p) => ['80', '443'].includes(String(p.published))),
  'Gateway must publish only TCP 80 and 443',
);
if (failures.length) {
  for (const message of failures) console.error('FAIL: ' + message);
  process.exitCode = 1;
} else {
  console.log(
    'PASS: Production configuration, port isolation, release tags, resource ceilings and log rotation.',
  );
  console.log(
    'Still verify on the VPS: DNS/TLS, SMTP delivery, firewall, owner/MFA, alerts and an offsite restore.',
  );
}
