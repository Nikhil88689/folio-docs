import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createPgliteDb, createPostgresDb, migrate } from './db.js';
import { seedIfEmpty } from './seed.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..'); // works from both server/src (tsx) and dist/server (node)

async function main() {
  const port = Number(process.env.PORT ?? 3000);
  const databaseUrl = process.env.DATABASE_URL;
  const dataDir = process.env.PGLITE_DIR ?? path.join(root, '.data', 'pglite');

  const db = databaseUrl ? await createPostgresDb(databaseUrl) : await createPgliteDb(dataDir);
  console.log(databaseUrl ? '[db] using Postgres (DATABASE_URL)' : `[db] using embedded Postgres (PGlite) at ${dataDir}`);

  await migrate(db);
  if (await seedIfEmpty(db)) console.log('[db] seeded demo users and documents');

  const app = createApp(db, {
    demoMode: process.env.DEMO_MODE !== 'false',
    staticDir: path.join(root, 'client', 'dist'),
  });

  const server = app.listen(port, () => console.log(`[folio] listening on http://localhost:${port}`));

  const shutdown = async () => {
    server.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[folio] failed to start', err);
  process.exit(1);
});
