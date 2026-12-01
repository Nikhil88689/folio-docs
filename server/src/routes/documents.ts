import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireRole, type Role } from '../access.js';
import { currentUser } from '../auth.js';
import type { Db } from '../db.js';
import { badRequest, HttpError, notFound } from '../errors.js';
import { convertUpload, MAX_UPLOAD_BYTES } from '../lib/convert.js';
import { newId } from '../lib/ids.js';
import { sanitizeDocHtml, toSnippet } from '../lib/sanitize.js';
import type { PresenceTracker } from '../presence.js';

const MAX_CONTENT_CHARS = 2_000_000;

const title = z.string().trim().min(1, 'Title cannot be empty').max(200, 'Title must be 200 characters or fewer');
const content = z.string().max(MAX_CONTENT_CHARS, 'Document is too large');
const role = z.enum(['viewer', 'editor']);

const createSchema = z.object({ title: title.optional(), content: content.optional() });
const updateSchema = z
  .object({
    title: title.optional(),
    content: content.optional(),
    // Optimistic concurrency: a content save must say which version it was based on.
    baseVersion: z.number().int().positive().optional(),
  })
  .refine((b) => b.title !== undefined || b.content !== undefined, 'Nothing to update')
  .refine((b) => b.content === undefined || b.baseVersion !== undefined, {
    message: 'baseVersion is required when saving content',
    path: ['baseVersion'],
  });
const shareSchema = z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email address'), role });
const shareUpdateSchema = z.object({ role });
const presenceSchema = z.object({ mode: z.enum(['editing', 'viewing']).default('viewing') });

interface DocRow {
  id: string;
  title: string;
  content_html: string;
  version: number;
  created_at: Date;
  updated_at: Date;
  role: Role;
  owner_id: string;
  owner_name: string;
  owner_email: string;
  owner_color: string;
  updated_by_name: string | null;
  collaborators: Array<{ id: string; name: string; email: string; color: string; role: 'viewer' | 'editor' }>;
}

const DOC_SELECT = `
  SELECT d.id, d.title, d.content_html, d.version, d.created_at, d.updated_at,
         CASE WHEN d.owner_id = $1 THEN 'owner' ELSE s.role END AS role,
         o.id AS owner_id, o.name AS owner_name, o.email AS owner_email, o.color AS owner_color,
         ub.name AS updated_by_name,
         COALESCE((
           SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'email', u.email, 'color', u.color, 'role', ds.role)
                           ORDER BY ds.created_at)
             FROM document_shares ds JOIN users u ON u.id = ds.user_id
            WHERE ds.document_id = d.id
         ), '[]'::json) AS collaborators
    FROM documents d
    JOIN users o ON o.id = d.owner_id
    LEFT JOIN document_shares s ON s.document_id = d.id AND s.user_id = $1
    LEFT JOIN users ub ON ub.id = d.updated_by`;

function toSummary(row: DocRow) {
  return {
    id: row.id,
    title: row.title,
    // Skip a leading H1: it usually repeats the title shown right above the snippet.
    snippet: toSnippet(row.content_html.replace(/^\s*<h1[^>]*>[\s\S]*?<\/h1>/, '')),
    version: row.version,
    role: row.role,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by_name,
    owner: { id: row.owner_id, name: row.owner_name, email: row.owner_email, color: row.owner_color },
    collaborators: row.collaborators,
  };
}

const toDetail = (row: DocRow) => ({ ...toSummary(row), content: row.content_html });

async function loadDoc(db: Db, documentId: string, userId: string) {
  const rows = await db.query<DocRow>(`${DOC_SELECT} WHERE d.id = $2`, [userId, documentId]);
  if (!rows[0]) throw notFound('Document not found.');
  return rows[0];
}

async function createDoc(db: Db, ownerId: string, docTitle: string, html: string) {
  const id = newId();
  await db.query(
    `INSERT INTO documents (id, owner_id, title, content_html, updated_by) VALUES ($1, $2, $3, $4, $2)`,
    [id, ownerId, docTitle, sanitizeDocHtml(html)],
  );
  return id;
}

export function documentRoutes(db: Db, presence: PresenceTracker) {
  const r = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

  // ---- Listing & CRUD ------------------------------------------------------------------

  r.get('/', async (req, res) => {
    const user = currentUser(req);
    const rows = await db.query<DocRow>(
      `${DOC_SELECT} WHERE d.owner_id = $1 OR s.user_id IS NOT NULL ORDER BY d.updated_at DESC`,
      [user.id],
    );
    const docs = rows.map(toSummary);
    res.json({
      owned: docs.filter((d) => d.role === 'owner'),
      shared: docs.filter((d) => d.role !== 'owner'),
    });
  });

  r.post('/', async (req, res) => {
    const user = currentUser(req);
    const body = createSchema.parse(req.body ?? {});
    const id = await createDoc(db, user.id, body.title ?? 'Untitled document', body.content ?? '<p></p>');
    res.status(201).json({ document: toDetail(await loadDoc(db, id, user.id)) });
  });

  // Upload a .txt / .md / .docx and turn it into a brand-new editable document.
  r.post('/import', upload.single('file'), async (req, res) => {
    const user = currentUser(req);
    if (!req.file) throw badRequest('Choose a file to upload (field name "file").');
    const converted = await convertUpload(req.file.originalname, req.file.buffer);
    const id = await createDoc(db, user.id, converted.title, converted.html);
    res.status(201).json({ document: toDetail(await loadDoc(db, id, user.id)) });
  });

  // Convert a file to HTML without creating a document (used for "import into this doc").
  r.post('/convert', upload.single('file'), async (req, res) => {
    currentUser(req);
    if (!req.file) throw badRequest('Choose a file to upload (field name "file").');
    res.json(await convertUpload(req.file.originalname, req.file.buffer));
  });

  r.get('/:id', async (req, res) => {
    const user = currentUser(req);
    await requireRole(db, req.params.id, user.id, 'viewer');
    res.json({ document: toDetail(await loadDoc(db, req.params.id, user.id)) });
  });

  r.patch('/:id', async (req, res) => {
    const user = currentUser(req);
    const id = req.params.id;
    await requireRole(db, id, user.id, 'editor');
    const body = updateSchema.parse(req.body);

    if (body.content !== undefined) {
      // Compare-and-swap on version: if someone else saved since we loaded, refuse rather
      // than silently overwrite their work. The client then offers reload / overwrite.
      const updated = await db.query<{ id: string }>(
        `UPDATE documents
            SET content_html = $1, title = COALESCE($2, title), version = version + 1,
                updated_at = now(), updated_by = $3
          WHERE id = $4 AND version = $5
          RETURNING id`,
        [sanitizeDocHtml(body.content), body.title ?? null, user.id, id, body.baseVersion],
      );
      if (updated.length === 0) {
        const current = await loadDoc(db, id, user.id);
        throw new HttpError(409, `${current.updated_by_name ?? 'Someone'} saved a newer version of this document.`, 'version_conflict', {
          currentVersion: current.version,
          updatedBy: current.updated_by_name,
          updatedAt: current.updated_at,
        });
      }
    } else {
      // Renames don't touch the body, so they never conflict with content edits.
      await db.query(`UPDATE documents SET title = $1, updated_at = now(), updated_by = $2 WHERE id = $3`, [
        body.title,
        user.id,
        id,
      ]);
    }
    res.json({ document: toDetail(await loadDoc(db, id, user.id)) });
  });

  r.delete('/:id', async (req, res) => {
    const user = currentUser(req);
    await requireRole(db, req.params.id, user.id, 'owner');
    await db.query('DELETE FROM documents WHERE id = $1', [req.params.id]);
    res.status(204).end();
  });

  // ---- Sharing -------------------------------------------------------------------------

  r.post('/:id/shares', async (req, res) => {
    const user = currentUser(req);
    const id = req.params.id;
    await requireRole(db, id, user.id, 'owner');
    const { email, role: shareRole } = shareSchema.parse(req.body);

    const [target] = await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]);
    if (!target) throw new HttpError(404, `No teammate found with the email ${email}.`, 'user_not_found');
    if (target.id === user.id) throw badRequest('You already own this document.');

    // Upsert so re-sharing with a different role simply updates it.
    await db.query(
      `INSERT INTO document_shares (document_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (document_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [id, target.id, shareRole],
    );
    res.status(201).json({ document: toDetail(await loadDoc(db, id, user.id)) });
  });

  r.patch('/:id/shares/:userId', async (req, res) => {
    const user = currentUser(req);
    const { id, userId } = req.params;
    await requireRole(db, id, user.id, 'owner');
    const { role: shareRole } = shareUpdateSchema.parse(req.body);
    const updated = await db.query(
      'UPDATE document_shares SET role = $1 WHERE document_id = $2 AND user_id = $3 RETURNING user_id',
      [shareRole, id, userId],
    );
    if (updated.length === 0) throw notFound('That person does not have access to this document.');
    res.json({ document: toDetail(await loadDoc(db, id, user.id)) });
  });

  // Owners can revoke anyone; collaborators can remove themselves ("leave document").
  r.delete('/:id/shares/:userId', async (req, res) => {
    const user = currentUser(req);
    const { id, userId } = req.params;
    await requireRole(db, id, user.id, userId === user.id ? 'viewer' : 'owner');
    await db.query('DELETE FROM document_shares WHERE document_id = $1 AND user_id = $2', [id, userId]);
    presence.leave(id, userId);
    res.status(204).end();
  });

  // ---- Presence / change polling ---------------------------------------------------------

  // Heartbeat while a doc is open. Returns who else is here plus the latest version so the
  // client can pull in remote changes (or warn) without a websocket.
  r.post('/:id/presence', async (req, res) => {
    const user = currentUser(req);
    const id = req.params.id;
    const role = await requireRole(db, id, user.id, 'viewer');
    const { mode } = presenceSchema.parse(req.body ?? {});
    const [meta] = await db.query<{ version: number; title: string; updated_at: Date; updated_by_name: string | null }>(
      `SELECT d.version, d.title, d.updated_at, u.name AS updated_by_name
         FROM documents d LEFT JOIN users u ON u.id = d.updated_by WHERE d.id = $1`,
      [id],
    );
    res.json({
      viewers: presence.heartbeat(id, user, mode).map(({ id: uid, name, color, mode: m }) => ({ id: uid, name, color, mode: m })),
      // Role is echoed so a permission change by the owner takes effect live (e.g. editor -> viewer).
      role,
      version: meta.version,
      title: meta.title,
      updatedAt: meta.updated_at,
      updatedBy: meta.updated_by_name,
    });
  });

  r.delete('/:id/presence', (req, res) => {
    const user = currentUser(req);
    presence.leave(req.params.id, user.id);
    res.status(204).end();
  });

  return r;
}
