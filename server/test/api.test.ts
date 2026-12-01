import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createPgliteDb, migrate, shouldUseSsl, type Db } from '../src/db.js';
import { DEMO_PASSWORD, seedIfEmpty } from '../src/seed.js';

/**
 * End-to-end API tests: real Express app + real Postgres (PGlite, in-memory).
 * They cover the behaviour that matters most to users: who can see and change what.
 */
let db: Db;
let app: ReturnType<typeof createApp>;

async function signIn(email: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email, password: DEMO_PASSWORD }).expect(200);
  return agent;
}

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db);
  await seedIfEmpty(db);
  app = createApp(db);
});

afterAll(async () => {
  await db?.close();
});

describe('authentication', () => {
  it('rejects unauthenticated access to documents', async () => {
    await request(app).get('/api/documents').expect(401);
  });

  it('rejects a wrong password with a generic message', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'alice@folio.test', password: 'nope' })
      .expect(401);
    expect(res.body.error.message).toBe('Incorrect email or password.');
  });

  it('validates the login payload', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'not-an-email', password: 'x' }).expect(400);
    expect(res.body.error.code).toBe('validation_error');
  });
});

describe('document lifecycle and sharing', () => {
  it('enforces owner / viewer / editor permissions end to end', async () => {
    const alice = await signIn('alice@folio.test');
    const bob = await signIn('bob@folio.test');

    // Alice creates a doc
    const created = await alice.post('/api/documents').send({ title: 'Launch plan' }).expect(201);
    const doc = created.body.document;
    expect(doc.role).toBe('owner');
    expect(doc.version).toBe(1);

    // Bob can't see it, and it doesn't leak via a 403 either
    await bob.get(`/api/documents/${doc.id}`).expect(404);
    const bobListBefore = await bob.get('/api/documents').expect(200);
    expect(bobListBefore.body.shared.map((d: { id: string }) => d.id)).not.toContain(doc.id);

    // Bob can't share someone else's document
    await bob.post(`/api/documents/${doc.id}/shares`).send({ email: 'bob@folio.test', role: 'editor' }).expect(404);

    // Alice shares as viewer -> appears under Bob's "shared", read-only
    await alice.post(`/api/documents/${doc.id}/shares`).send({ email: 'bob@folio.test', role: 'viewer' }).expect(201);
    const bobList = await bob.get('/api/documents').expect(200);
    const sharedEntry = bobList.body.shared.find((d: { id: string }) => d.id === doc.id);
    expect(sharedEntry).toMatchObject({ role: 'viewer', owner: { name: 'Alice Chen' } });

    await bob
      .patch(`/api/documents/${doc.id}`)
      .send({ content: '<p>hijack</p>', baseVersion: 1 })
      .expect(403);
    await bob.delete(`/api/documents/${doc.id}`).expect(403);

    // Upgrade Bob to editor -> he can save
    const bobId = (await bob.get('/api/auth/me').expect(200)).body.user.id;
    await alice.patch(`/api/documents/${doc.id}/shares/${bobId}`).send({ role: 'editor' }).expect(200);
    const saved = await bob
      .patch(`/api/documents/${doc.id}`)
      .send({ content: '<h2>Plan</h2><p>Ship it</p>', baseVersion: 1 })
      .expect(200);
    expect(saved.body.document.version).toBe(2);
    expect(saved.body.document.content).toBe('<h2>Plan</h2><p>Ship it</p>');

    // Editors still can't delete; only the owner can
    await bob.delete(`/api/documents/${doc.id}`).expect(403);

    // Revoke -> Bob loses access immediately
    await alice.delete(`/api/documents/${doc.id}/shares/${bobId}`).expect(204);
    await bob.get(`/api/documents/${doc.id}`).expect(404);

    // Owner deletes
    await alice.delete(`/api/documents/${doc.id}`).expect(204);
    await alice.get(`/api/documents/${doc.id}`).expect(404);
  });

  it('refuses to silently overwrite a newer version (409 conflict)', async () => {
    const alice = await signIn('alice@folio.test');
    const { body } = await alice.post('/api/documents').send({ title: 'Conflicts' }).expect(201);
    const id = body.document.id;

    await alice.patch(`/api/documents/${id}`).send({ content: '<p>first</p>', baseVersion: 1 }).expect(200);
    // A second tab still based on version 1 tries to save
    const conflict = await alice
      .patch(`/api/documents/${id}`)
      .send({ content: '<p>stale</p>', baseVersion: 1 })
      .expect(409);
    expect(conflict.body.error.code).toBe('version_conflict');
    expect(conflict.body.error.details.currentVersion).toBe(2);

    const latest = await alice.get(`/api/documents/${id}`).expect(200);
    expect(latest.body.document.content).toBe('<p>first</p>');

    // Renames never conflict with content edits
    await alice.patch(`/api/documents/${id}`).send({ title: 'Renamed' }).expect(200);
    const renamed = await alice.get(`/api/documents/${id}`);
    expect(renamed.body.document).toMatchObject({ title: 'Renamed', version: 2 });
  });

  it('shows who else has a document open, and reflects role changes (presence)', async () => {
    const alice = await signIn('alice@folio.test');
    const bob = await signIn('bob@folio.test');
    const { body } = await alice.post('/api/documents').send({ title: 'Presence' }).expect(201);
    const id = body.document.id;
    await alice.post(`/api/documents/${id}/shares`).send({ email: 'bob@folio.test', role: 'viewer' }).expect(201);

    const first = await alice.post(`/api/documents/${id}/presence`).send({ mode: 'editing' }).expect(200);
    expect(first.body.viewers).toEqual([]); // alone so far
    expect(first.body.role).toBe('owner');

    const bobBeat = await bob.post(`/api/documents/${id}/presence`).send({ mode: 'viewing' }).expect(200);
    expect(bobBeat.body.role).toBe('viewer');
    expect(bobBeat.body.viewers).toEqual([expect.objectContaining({ name: 'Alice Chen', mode: 'editing' })]);

    const aliceAgain = await alice.post(`/api/documents/${id}/presence`).send({ mode: 'editing' }).expect(200);
    expect(aliceAgain.body.viewers).toEqual([expect.objectContaining({ name: 'Bob Martins', mode: 'viewing' })]);

    await bob.delete(`/api/documents/${id}/presence`).expect(204);
    const afterLeave = await alice.post(`/api/documents/${id}/presence`).send({ mode: 'editing' }).expect(200);
    expect(afterLeave.body.viewers).toEqual([]);

    // Someone without access can neither heartbeat nor learn the document exists
    const carol = await signIn('carol@folio.test');
    await carol.post(`/api/documents/${id}/presence`).send({ mode: 'viewing' }).expect(404);
  });

  it('sanitizes stored HTML', async () => {
    const alice = await signIn('alice@folio.test');
    const { body } = await alice
      .post('/api/documents')
      .send({ title: 'XSS', content: '<p onclick="steal()">hi<script>alert(1)</script><img src=x onerror=alert(1)></p>' })
      .expect(201);
    expect(body.document.content).toBe('<p>hi</p>');
  });

  it('validates titles', async () => {
    const alice = await signIn('alice@folio.test');
    const res = await alice.post('/api/documents').send({ title: '   ' }).expect(400);
    expect(res.body.error.message).toMatch(/Title cannot be empty/);
  });

  it('rejects sharing with an unknown user', async () => {
    const alice = await signIn('alice@folio.test');
    const { body } = await alice.post('/api/documents').send({ title: 'Lonely' }).expect(201);
    const res = await alice
      .post(`/api/documents/${body.document.id}/shares`)
      .send({ email: 'ghost@folio.test', role: 'viewer' })
      .expect(404);
    expect(res.body.error.code).toBe('user_not_found');
  });
});

describe('file import', () => {
  it('turns a Markdown upload into a formatted, editable document', async () => {
    const alice = await signIn('alice@folio.test');
    const md = '# Meeting notes\n\nWe agreed on **three** things:\n\n- Scope\n- Timeline\n\n1. First\n2. Second\n';
    const res = await alice
      .post('/api/documents/import')
      .attach('file', Buffer.from(md), 'meeting_notes.md')
      .expect(201);
    expect(res.body.document.title).toBe('meeting notes');
    expect(res.body.document.content).toContain('<h1>Meeting notes</h1>');
    expect(res.body.document.content).toContain('<strong>three</strong>');
    expect(res.body.document.content).toContain('<ul>');
    expect(res.body.document.content).toContain('<ol>');
  });

  it('turns plain text into paragraphs and escapes markup', async () => {
    const alice = await signIn('alice@folio.test');
    const res = await alice
      .post('/api/documents/convert')
      .attach('file', Buffer.from('Hello <b>world</b>\n\nSecond para'), 'note.txt')
      .expect(200);
    expect(res.body.html).toBe('<p>Hello &lt;b&gt;world&lt;/b&gt;</p><p>Second para</p>');
  });

  it('converts a real Word (.docx) file, preserving headings, bold and lists', async () => {
    const alice = await signIn('alice@folio.test');
    const docx = readFileSync(fileURLToPath(new URL('../../samples/quarterly_review.docx', import.meta.url)));
    const res = await alice.post('/api/documents/import').attach('file', docx, 'quarterly_review.docx').expect(201);
    expect(res.body.document.content).toBe(
      '<h1>Quarterly Review</h1><p>Revenue grew <strong>18%</strong> quarter over quarter.</p>' +
        '<h2>Highlights</h2><ul><li>New enterprise logos</li><li>Churn down 2 points</li></ul>',
    );
  });

  it('reports a corrupt .docx instead of crashing', async () => {
    const alice = await signIn('alice@folio.test');
    const res = await alice
      .post('/api/documents/import')
      .attach('file', Buffer.from('not a zip'), 'broken.docx')
      .expect(422);
    expect(res.body.error.code).toBe('unreadable_file');
  });

  it('rejects unsupported file types with a clear message', async () => {
    const alice = await signIn('alice@folio.test');
    const res = await alice
      .post('/api/documents/import')
      .attach('file', Buffer.from('MZ...'), 'virus.exe')
      .expect(415);
    expect(res.body.error.message).toMatch(/Supported: \.txt, \.md, \.docx/);
  });
});

describe('database SSL selection', () => {
  it('uses SSL for public hosts and skips it for local / private hosts', () => {
    expect(shouldUseSsl('postgres://u:p@ep-cool-123.us-east-2.aws.neon.tech/db', '')).toBe(true);
    expect(shouldUseSsl('postgres://u:p@localhost:5432/db', '')).toBe(false);
    expect(shouldUseSsl('postgres://u:p@dpg-abc123-a/db', '')).toBe(false); // Render internal URL
    expect(shouldUseSsl('postgres://u:p@db.example.com/db?sslmode=disable', '')).toBe(false);
    expect(shouldUseSsl('postgres://u:p@dpg-abc123-a/db', 'true')).toBe(true);
  });
});
