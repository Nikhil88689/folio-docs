import { hashPassword } from './auth.js';
import type { Db } from './db.js';
import { newId } from './lib/ids.js';

export const DEMO_PASSWORD = 'demo1234';

export const DEMO_USERS = [
  { id: 'u_alice', email: 'alice@folio.test', name: 'Alice Chen', color: '#4f46e5', title: 'Product Lead' },
  { id: 'u_bob', email: 'bob@folio.test', name: 'Bob Martins', color: '#0d9488', title: 'Engineer' },
  { id: 'u_carol', email: 'carol@folio.test', name: 'Carol Diaz', color: '#db2777', title: 'Designer' },
] as const;

const WELCOME = `
<h1>Welcome to Folio 👋</h1>
<p>Folio is a lightweight collaborative editor for internal docs. This document is a quick tour — feel free to edit it; it saves automatically.</p>
<h2>Formatting</h2>
<p>Use the toolbar or shortcuts: <strong>bold</strong> (Ctrl/⌘+B), <em>italic</em> (Ctrl/⌘+I), <u>underline</u> (Ctrl/⌘+U), and <s>strikethrough</s>. Markdown shortcuts work too — type <code>## </code> for a heading or <code>- </code> for a list.</p>
<ul><li>Bulleted lists</li><li>With nested ideas</li></ul>
<ol><li>Numbered lists</li><li>For step-by-step plans</li></ol>
<blockquote><p>Quotes for callouts and decisions.</p></blockquote>
<h2>Sharing</h2>
<p>Click <strong>Share</strong> to invite a teammate as an <strong>Editor</strong> or <strong>Viewer</strong>. Shared documents show up under <em>Shared with me</em> for them.</p>
<h2>Import</h2>
<p>Drop a <code>.txt</code>, <code>.md</code> or <code>.docx</code> file on the home screen to turn it into a new document, or use <strong>Import</strong> in the editor menu to pull a file into this one.</p>
`;

const ROADMAP = `
<h1>Q1 Roadmap — Internal Tools</h1>
<p style="text-align: center"><em>Draft for review · owner: Alice</em></p>
<h2>Goals</h2>
<ol><li>Cut time-to-first-draft for team docs by 50%</li><li>Make sharing a doc with a teammate a two-click action</li><li>Ship a reliable import path for existing Word files</li></ol>
<h2>Open questions</h2>
<ul><li>Do we need comments before real-time co-editing?</li><li>Which teams pilot first?</li></ul>
<p><strong>Bob</strong> — you have edit access, please add the engineering estimates below.</p>
<h3>Engineering estimates</h3>
<p></p>
`;

const RESEARCH = `
<h1>Design research notes</h1>
<p>Five interviews with ops and sales teams about how they draft shared documents today.</p>
<h2>Key findings</h2>
<ul><li><strong>Ownership is unclear</strong> when docs are forwarded as attachments.</li><li>People want to know <em>who else is looking</em> at a doc right now.</li><li>Most docs start life as a pasted Word file.</li></ul>
<p>Carol has view access to this doc.</p>
`;

const SPRINT = `
<h1>Sprint 14 — Engineering notes</h1>
<h2>Done</h2>
<ul><li>Autosave with conflict detection</li><li>File import (.txt / .md / .docx)</li></ul>
<h2>Next</h2>
<ul><li>Version history</li><li>Comments</li></ul>
`;

/** Seeds demo users and a few documents (with shares) the first time the database is empty. */
export async function seedIfEmpty(db: Db): Promise<boolean> {
  const [{ count }] = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM users');
  if (count > 0) return false;

  await db.transaction(async (tx) => {
    const hash = hashPassword(DEMO_PASSWORD);
    for (const u of DEMO_USERS) {
      await tx.query('INSERT INTO users (id, email, name, password_hash, color) VALUES ($1, $2, $3, $4, $5)', [
        u.id,
        u.email,
        u.name,
        hash,
        u.color,
      ]);
    }
    const doc = async (owner: string, title: string, html: string, minutesAgo: number) => {
      const id = newId();
      await tx.query(
        `INSERT INTO documents (id, owner_id, title, content_html, updated_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $2, now() - make_interval(mins => $5), now() - make_interval(mins => $5))`,
        [id, owner, title, html.trim(), minutesAgo],
      );
      return id;
    };
    const share = (documentId: string, userId: string, role: 'viewer' | 'editor') =>
      tx.query('INSERT INTO document_shares (document_id, user_id, role) VALUES ($1, $2, $3)', [documentId, userId, role]);

    await doc('u_alice', 'Welcome to Folio', WELCOME, 5);
    const roadmap = await doc('u_alice', 'Q1 Roadmap — Internal Tools', ROADMAP, 42);
    const research = await doc('u_alice', 'Design research notes', RESEARCH, 60 * 26);
    const sprint = await doc('u_bob', 'Sprint 14 — Engineering notes', SPRINT, 90);
    await doc('u_bob', 'Welcome to Folio', WELCOME, 6);
    await doc('u_carol', 'Welcome to Folio', WELCOME, 7);

    await share(roadmap, 'u_bob', 'editor');
    await share(roadmap, 'u_carol', 'viewer');
    await share(research, 'u_carol', 'viewer');
    await share(sprint, 'u_alice', 'editor');
  });
  return true;
}
