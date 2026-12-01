import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app.js';
import { createPostgresDb, migrate } from './db.js';
import { seedIfEmpty } from './seed.js';

/**
 * Serverless entry point (Vercel). Vercel serves the built client from CDN and routes /api/*
 * here; the Express app is built once per warm function instance and reused across requests.
 */
let ready: Promise<ReturnType<typeof createApp>> | undefined;

function boot() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set. Add your Postgres connection string in the Vercel project settings.');
  return (async () => {
    const db = await createPostgresDb(url);
    await migrate(db);
    try {
      await seedIfEmpty(db);
    } catch (err) {
      // Two cold starts can race to seed an empty database; the loser hits a unique violation, which is fine.
      console.warn('[db] seed skipped:', (err as Error).message);
    }
    return createApp(db, { demoMode: process.env.DEMO_MODE !== 'false' });
  })();
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    ready ??= boot();
    const app = await ready;
    app(req, res);
  } catch (err) {
    ready = undefined; // allow a retry on the next request (e.g. database was waking up)
    console.error('[folio] startup failed', err);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: { code: 'unavailable', message: 'The server is starting up or cannot reach its database. Please retry in a few seconds.' } }));
  }
}
