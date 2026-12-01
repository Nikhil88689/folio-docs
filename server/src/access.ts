import type { Db } from './db.js';
import { forbidden, notFound } from './errors.js';

export type Role = 'owner' | 'editor' | 'viewer';

const RANK: Record<Role, number> = { viewer: 1, editor: 2, owner: 3 };

/** The caller's role on a document, or null if they have no access at all. */
export async function getRole(db: Db, documentId: string, userId: string): Promise<Role | null> {
  const rows = await db.query<{ owner_id: string; role: 'viewer' | 'editor' | null }>(
    `SELECT d.owner_id, s.role
       FROM documents d
       LEFT JOIN document_shares s ON s.document_id = d.id AND s.user_id = $2
      WHERE d.id = $1`,
    [documentId, userId],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.owner_id === userId) return 'owner';
  return row.role ?? null;
}

/**
 * Single choke point for authorization. Every document route calls this before doing work.
 * No access => 404 (the document's existence is not revealed). Insufficient role => 403.
 */
export async function requireRole(db: Db, documentId: string, userId: string, min: Role): Promise<Role> {
  const role = await getRole(db, documentId, userId);
  if (!role) throw notFound('Document not found, or you do not have access to it.');
  if (RANK[role] < RANK[min]) {
    throw forbidden(
      min === 'owner' ? 'Only the document owner can do that.' : 'You have view-only access to this document.',
    );
  }
  return role;
}
