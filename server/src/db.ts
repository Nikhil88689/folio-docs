import { mkdirSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

/**
 * The whole app talks to storage through this one method. Two backends implement it:
 *  - PGlite (embedded Postgres compiled to WASM) for zero-setup local dev and tests
 *  - node-postgres for a real hosted Postgres in production (DATABASE_URL)
 * Both speak the same SQL dialect, so there is no "works locally, breaks in prod" gap.
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function createPgliteDb(dataDir?: string): Promise<Db> {
  // dataDir undefined => purely in-memory (used by tests).
  // PGlite only creates the leaf directory, so make sure parents exist on a fresh checkout.
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  // Loaded on demand: production (DATABASE_URL / serverless) never pays for the 27 MB WASM engine.
  const { PGlite } = await import('@electric-sql/pglite');
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  await client.waitReady;
  const wrap = (q: Pick<PGlite, 'query'>): Db => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await q.query<T>(sql, params);
      return res.rows;
    },
    async transaction(fn) {
      return client.transaction((tx) => fn(wrap(tx)));
    },
    close: () => client.close(),
  });
  return wrap(client);
}

/**
 * SSL on by default for public hosts (Neon, Supabase, Render external URLs), off for
 * localhost and private hostnames without dots (e.g. Render's internal `dpg-xxxx-a`).
 * DATABASE_SSL=true|false overrides the guess.
 */
export function shouldUseSsl(connectionString: string, override = process.env.DATABASE_SSL): boolean {
  if (override === 'true') return true;
  if (override === 'false') return false;
  if (/sslmode=disable/.test(connectionString)) return false;
  const host = new URL(connectionString).hostname;
  return host.includes('.') && host !== '127.0.0.1';
}

export async function createPostgresDb(connectionString: string): Promise<Db> {
  const needsSsl = shouldUseSsl(connectionString);
  const pool = new pg.Pool({
    connectionString,
    // Serverless instances multiply; keep each one's pool tiny so Neon's connection limit isn't exhausted.
    max: process.env.VERCEL ? 2 : 5,
    ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
  });
  // Serverless Postgres (e.g. Neon) suspends idle compute and drops idle connections.
  // Without this listener that drop is an unhandled 'error' event and crashes the process;
  // with it, the pool just discards the dead client and opens a new one on the next query.
  pool.on('error', (err) => console.warn('[db] idle client error (will reconnect):', err.message));
  const db: Db = {
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await pool.query(sql, params);
      return res.rows as T[];
    },
    async transaction(fn) {
      const conn = await pool.connect();
      const tx: Db = {
        query: async <T>(sql: string, params: unknown[] = []) => (await conn.query(sql, params)).rows as T[],
        transaction: (inner) => inner(tx),
        close: async () => {},
      };
      try {
        await conn.query('BEGIN');
        const out = await fn(tx);
        await conn.query('COMMIT');
        return out;
      } catch (err) {
        await conn.query('ROLLBACK');
        throw err;
      } finally {
        conn.release();
      }
    },
    close: () => pool.end(),
  };
  return db;
}

/** Idempotent schema setup; runs on every boot. */
export async function migrate(db: Db): Promise<void> {
  const statements = [
    `CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      email         TEXT NOT NULL UNIQUE,
      name          TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      color         TEXT NOT NULL,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS documents (
      id           TEXT PRIMARY KEY,
      owner_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title        TEXT NOT NULL,
      content_html TEXT NOT NULL DEFAULT '',
      version      INTEGER NOT NULL DEFAULT 1,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_by   TEXT REFERENCES users(id) ON DELETE SET NULL
    )`,
    `CREATE INDEX IF NOT EXISTS documents_owner_idx ON documents(owner_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS document_shares (
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role        TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (document_id, user_id)
    )`,
    `CREATE INDEX IF NOT EXISTS document_shares_user_idx ON document_shares(user_id)`,
    `CREATE TABLE IF NOT EXISTS document_presence (
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mode        TEXT NOT NULL,
      last_seen   TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (document_id, user_id)
    )`,
  ];
  for (const sql of statements) await db.query(sql);
}
