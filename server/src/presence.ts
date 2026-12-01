import type { User } from './auth.js';

/**
 * Lightweight "who else is here" tracking. Clients heartbeat every few seconds while a
 * document is open; anyone not seen for PRESENCE_TTL_MS is considered gone.
 *
 * Deliberately in-memory: it is ephemeral by nature, and losing it on restart is harmless.
 * Scaling past one server instance would move this to Redis or Postgres LISTEN/NOTIFY.
 */
const PRESENCE_TTL_MS = 15_000;

type Viewer = Pick<User, 'id' | 'name' | 'color'> & { lastSeen: number; mode: 'editing' | 'viewing' };

export class PresenceTracker {
  private docs = new Map<string, Map<string, Viewer>>();

  heartbeat(documentId: string, user: User, mode: Viewer['mode'], now = Date.now()): Viewer[] {
    let viewers = this.docs.get(documentId);
    if (!viewers) {
      viewers = new Map();
      this.docs.set(documentId, viewers);
    }
    viewers.set(user.id, { id: user.id, name: user.name, color: user.color, lastSeen: now, mode });
    return this.active(documentId, now).filter((v) => v.id !== user.id);
  }

  leave(documentId: string, userId: string) {
    this.docs.get(documentId)?.delete(userId);
  }

  private active(documentId: string, now: number): Viewer[] {
    const viewers = this.docs.get(documentId);
    if (!viewers) return [];
    for (const [id, v] of viewers) if (now - v.lastSeen > PRESENCE_TTL_MS) viewers.delete(id);
    if (viewers.size === 0) this.docs.delete(documentId);
    return [...viewers.values()];
  }
}
