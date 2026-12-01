import { Router } from 'express';
import { currentUser } from '../auth.js';
import type { Db } from '../db.js';

/** Small team directory, used to suggest people in the share dialog. */
export function userRoutes(db: Db) {
  const r = Router();
  r.get('/', async (req, res) => {
    const me = currentUser(req);
    const users = await db.query('SELECT id, name, email, color FROM users WHERE id <> $1 ORDER BY name', [me.id]);
    res.json({ users });
  });
  return r;
}
