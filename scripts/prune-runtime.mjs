import { readdirSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';

// Prisma's optional CLI peer drags Studio/dev compilers into pnpm deploy --prod.
// Generated clients use @prisma/client/runtime and the adapter, never that CLI.
for (const input of process.argv.slice(2)) {
  const root = resolve(input);
  if (!['/runtime/api', '/runtime/worker', '/runtime/database'].includes(root))
    throw new Error('Only isolated Docker deployment directories may be pruned.');
  const cli = root !== '/runtime/database';
  const prefixes = [
    '@typescript+typescript-',
    ...(cli ? ['prisma@', '@prisma+dev@', '@prisma+config@', 'typescript@', 'tsx@'] : []),
  ];
  const directory = join(root, 'node_modules/.pnpm');
  for (const entry of readdirSync(directory, { withFileTypes: true }))
    if (entry.isDirectory() && prefixes.some((prefix) => entry.name.startsWith(prefix)))
      rmSync(join(directory, entry.name), { recursive: true });
}
