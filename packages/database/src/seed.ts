import { createDatabase } from './index.js';
const url = process.env.DATABASE_URL;
if (!url)
  throw new Error('DATABASE_URL is required. Run with node --env-file=.env or inside Compose.');
const db = createDatabase(url);
try {
  // No demo identities or fabricated viewing history. Metadata is imported only through TMDB.
  await db.$queryRaw`SELECT 1`;
  console.log('Database ready. No synthetic user or media records inserted.');
} finally {
  await db.$disconnect();
}
