import { Router } from 'express';
import { z } from 'zod';
import {
  clearSessionCookie,
  createSession,
  currentUser,
  destroySession,
  requireUser,
  SESSION_COOKIE,
  setSessionCookie,
  verifyPassword,
  type User,
} from '../auth.js';
import type { Db } from '../db.js';
import { HttpError } from '../errors.js';
import { DEMO_PASSWORD, DEMO_USERS } from '../seed.js';

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export function authRoutes(db: Db, opts: { demoMode: boolean }) {
  const r = Router();

  // Lets the login screen offer one-click demo accounts so reviewers can test sharing fast.
  r.get('/demo-accounts', (_req, res) => {
    if (!opts.demoMode) return res.json({ accounts: [] });
    res.json({
      password: DEMO_PASSWORD,
      accounts: DEMO_USERS.map(({ email, name, color, title }) => ({ email, name, color, title })),
    });
  });

  r.post('/login', async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const rows = await db.query<User & { password_hash: string }>(
      'SELECT id, email, name, color, password_hash FROM users WHERE email = $1',
      [email],
    );
    const row = rows[0];
    // Same message for unknown email and wrong password: don't reveal which accounts exist.
    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new HttpError(401, 'Incorrect email or password.', 'invalid_credentials');
    }
    const token = await createSession(db, row.id);
    setSessionCookie(res, token);
    const { password_hash: _omit, ...user } = row;
    res.json({ user });
  });

  r.post('/logout', async (req, res) => {
    await destroySession(db, req.cookies?.[SESSION_COOKIE]);
    clearSessionCookie(res);
    res.status(204).end();
  });

  r.get('/me', requireUser, (req, res) => {
    res.json({ user: currentUser(req) });
  });

  return r;
}
