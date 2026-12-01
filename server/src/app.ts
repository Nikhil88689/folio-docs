import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { loadUser, requireUser } from './auth.js';
import type { Db } from './db.js';
import { errorHandler, notFound } from './errors.js';
import { PresenceTracker } from './presence.js';
import { authRoutes } from './routes/auth.js';
import { documentRoutes } from './routes/documents.js';
import { userRoutes } from './routes/users.js';

export interface AppOptions {
  /** Expose one-click demo accounts on the login screen. */
  demoMode?: boolean;
  /** Directory of the built React app to serve (production). */
  staticDir?: string;
}

export function createApp(db: Db, opts: AppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '3mb' }));
  app.use(cookieParser());
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  app.get('/api/health', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ ok: true });
  });

  app.use('/api', loadUser(db));
  app.use('/api/auth', authRoutes(db, { demoMode: opts.demoMode ?? true }));
  app.use('/api/users', requireUser, userRoutes(db));
  app.use('/api/documents', requireUser, documentRoutes(db, new PresenceTracker(db)));
  app.use('/api', (_req, _res, next) => next(notFound('Unknown API route.')));

  if (opts.staticDir && fs.existsSync(opts.staticDir)) {
    app.use(express.static(opts.staticDir, { index: false, maxAge: '1h' }));
    // SPA fallback: any non-API GET serves index.html so client-side routes deep-link.
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(opts.staticDir!, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
