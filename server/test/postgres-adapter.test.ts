import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createPostgresDb, migrate, type Db } from '../src/db.js';
import { DEMO_PASSWORD, seedIfEmpty } from '../src/seed.js';

/**
 * Production runs on the node-postgres adapter (DATABASE_URL). This suite exercises that exact
 * code path over the real Postgres wire protocol, using PGlite's socket server as the database,
 * so the deployed configuration is tested without needing a Postgres install.
 */
let pglite: PGlite;
let server: PGLiteSocketServer;
let db: Db;

beforeAll(async () => {
  pglite = await PGlite.create();
  const port = 15432 + Math.floor(Math.random() * 1000);
  server = new PGLiteSocketServer({ db: pglite, port, host: '127.0.0.1', maxConnections: 10 });
  await server.start();
  db = await createPostgresDb(`postgres://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable`);
  await migrate(db);
  await seedIfEmpty(db);
});

afterAll(async () => {
  await db?.close();
  await server?.stop();
  await pglite?.close();
});

describe('node-postgres adapter (production path)', () => {
  it('serves the seeded workspace and sharing data over the wire protocol', async () => {
    const app = createApp(db);
    const bob = request.agent(app);
    await bob.post('/api/auth/login').send({ email: 'bob@folio.test', password: DEMO_PASSWORD }).expect(200);
    const { body } = await bob.get('/api/documents').expect(200);
    expect(body.owned.map((d: { title: string }) => d.title)).toContain('Sprint 14 — Engineering notes');
    const roadmap = body.shared.find((d: { title: string }) => d.title.startsWith('Q1 Roadmap'));
    expect(roadmap).toMatchObject({ role: 'editor', owner: { name: 'Alice Chen' } });
    expect(typeof roadmap.updatedAt).toBe('string'); // timestamps serialize as ISO strings
    expect(Array.isArray(roadmap.collaborators)).toBe(true); // json_agg parsed into objects

    const saved = await bob
      .patch(`/api/documents/${roadmap.id}`)
      .send({ content: '<p>estimates: 3 weeks</p>', baseVersion: roadmap.version })
      .expect(200);
    expect(saved.body.document.version).toBe(roadmap.version + 1);
    await bob.patch(`/api/documents/${roadmap.id}`).send({ content: '<p>stale</p>', baseVersion: roadmap.version }).expect(409);
  });

  it('survives the database dropping idle connections (e.g. Neon scale-to-zero) and reconnects', async () => {
    const pg2 = await PGlite.create();
    const port = 17432 + Math.floor(Math.random() * 1000);
    const url = `postgres://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable`;
    let srv = new PGLiteSocketServer({ db: pg2, port, host: '127.0.0.1' });
    await srv.start();
    const flaky = await createPostgresDb(url);
    try {
      expect(await flaky.query('SELECT 1 AS ok')).toEqual([{ ok: 1 }]); // leaves an idle pooled client

      await srv.stop(); // server goes away under the idle client -> pool 'error' event
      await new Promise((r) => setTimeout(r, 300)); // an unhandled 'error' would crash the process here

      srv = new PGLiteSocketServer({ db: pg2, port, host: '127.0.0.1' });
      await srv.start();
      expect(await flaky.query('SELECT 2 AS ok')).toEqual([{ ok: 2 }]); // fresh connection, no restart needed
    } finally {
      await flaky.close();
      await srv.stop();
      await pg2.close();
    }
  });

  it('rolls back a failed transaction', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.query(`INSERT INTO users (id, email, name, password_hash, color) VALUES ('u_tmp', 'tmp@x.test', 'Tmp', 'x', '#000')`);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const rows = await db.query(`SELECT id FROM users WHERE id = 'u_tmp'`);
    expect(rows).toHaveLength(0);
  });
});
