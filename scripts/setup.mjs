import { randomBytes } from 'node:crypto';
import { readFile, writeFile, access } from 'node:fs/promises';
try {
  await access('.env');
  let current = await readFile('.env', 'utf8');
  for (const name of [
    'SUPPORT_DB_PASSWORD',
    'SUPPORT_REDIS_PASSWORD',
    'SUPPORT_OIDC_CLIENT_SECRET',
    'SUPPORT_SESSION_ENCRYPTION_KEY',
  ]) {
    const pattern = new RegExp('^' + name + '=(.*)$', 'm');
    const found = current.match(pattern);
    if (!found?.[1]?.trim()) {
      const entry = name + '=' + randomBytes(32).toString('hex');
      current = found ? current.replace(pattern, entry) : current + '\n' + entry + '\n';
    }
  }
  if (!/^SUPPORT_ORIGIN=/m.test(current)) current += '\nSUPPORT_ORIGIN=http://localhost:4185\n';
  await writeFile('.env', current, { mode: 0o600 });
  console.log(
    'Existing configuration preserved; missing support settings added without printing secrets.',
  );
} catch {
  let template = await readFile('.env.example', 'utf8');
  const values = Object.fromEntries(
    [
      'POSTGRES_PASSWORD',
      'MIGRATOR_DB_PASSWORD',
      'APP_DB_PASSWORD',
      'SUPPORT_DB_PASSWORD',
      'WORKER_DB_PASSWORD',
      'IDENTITY_DB_PASSWORD',
      'REDIS_PASSWORD',
      'SUPPORT_REDIS_PASSWORD',
      'OIDC_CLIENT_SECRET',
      'SUPPORT_OIDC_CLIENT_SECRET',
      'SUPPORT_SESSION_ENCRYPTION_KEY',
      'SESSION_ENCRYPTION_KEY',
      'KEYCLOAK_ADMIN_PASSWORD',
    ].map((name) => [name, randomBytes(32).toString('hex')]),
  );
  for (const [name, value] of Object.entries(values))
    template = template.replace(new RegExp('^' + name + '=$', 'm'), name + '=' + value);
  template = template.replace(
    /^DATABASE_URL=$/m,
    'DATABASE_URL=postgresql://taleshelf_app:' +
      values.APP_DB_PASSWORD +
      '@localhost:4183/taleshelf',
  );
  template = template.replace(
    /^REDIS_URL=$/m,
    'REDIS_URL=redis://:' + values.REDIS_PASSWORD + '@localhost:4184',
  );
  await writeFile('.env', template, { mode: 0o600, flag: 'wx' });
  console.log('Created .env with independent random local secrets. Credentials are not printed.');
}
console.log('Start: docker compose up -d --build --wait');
console.log(
  'Taleshelf: http://localhost:4180 | Support: http://localhost:4185 | Identity: http://localhost:4181 | Mail: http://localhost:4182',
);
