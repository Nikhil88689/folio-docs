import type { User } from './auth.js';
import type { Db } from './db.js';

/**
 * Lightweight "who else is here" tracking. Clients heartbeat every few seconds while a
 * document is open; anyone not seen for PRESENCE_TTL_SECONDS is considered gone.
 *
 * Stored in Postgres (not process memory) so it is correct on serverless hosts, where
 * consecutive requests can land on different instances. The rows are tiny and ephemeral;
 * a scaled-up deployment could move them to Redis or LISTEN/NOTIFY.
 */
const PRESENCE_TTL_SECONDS = 15;

export interface Viewer {
  id: string;
  name: string;
  color: string;
  mode: 'editing' | 'viewing';
}

export class PresenceTracker {
  constructor(private db: Db) {}

  /** Records this user's heartbeat and returns everyone *else* currently on the document. */
  async heartbeat(documentId: string, user: User, mode: Viewer['mode']): Promise<Viewer[]> {
    await this.db.query(
      `INSERT INTO document_presence (document_id, user_id, mode, last_seen) VALUES ($1, $2, $3, now())
       ON CONFLICT (document_id, user_id) DO UPDATE SET mode = EXCLUDED.mode, last_seen = now()`,
      [documentId, user.id, mode],
    );
    await this.db.query(
      `DELETE FROM document_presence WHERE document_id = $1 AND last_seen < now() - make_interval(secs => $2)`,
      [documentId, PRESENCE_TTL_SECONDS],
    );
    return this.db.query<Viewer>(
      `SELECT u.id, u.name, u.color, p.mode
         FROM document_presence p JOIN users u ON u.id = p.user_id
        WHERE p.document_id = $1 AND p.user_id <> $2
        ORDER BY p.last_seen DESC`,
      [documentId, user.id],
    );
  }

  async leave(documentId: string, userId: string): Promise<void> {
    await this.db.query('DELETE FROM document_presence WHERE document_id = $1 AND user_id = $2', [documentId, userId]);
  }
}
