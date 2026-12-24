import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/client.js';
export { Prisma, PrismaClient } from './generated/client.js';
export type { DeveloperClient } from './generated/client.js';
export * from './generated/enums.js';
export function createDatabase(connectionString: string): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    }),
  });
}
export { refreshMediaStats } from './media-stats.js';
export { listenToChannel } from './listen.js';
