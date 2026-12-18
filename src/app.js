import express from 'express';
import session from 'express-session';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadUser } from './middleware/auth.js';
import { HttpError } from './validation.js';
import { authRouter } from './routes/auth.js';
import { faqsRouter } from './routes/faqs.js';
import { ticketsRouter, agentsRouter } from './routes/tickets.js';
import { CATEGORIES, PRIORITIES, STATUS_FLOW, LIMITS } from './constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

/**
 * Build the Express app around a database handle. Tests pass an in-memory DB.
 * @param {{ db: import('better-sqlite3').Database, sessionSecret?: string, secureCookies?: boolean }} opts
 */
export function createApp({ db, sessionSecret, secureCookies = false }) {
  const app = express();
  app.disable('x-powered-by');

  // Basic security headers (a strict CSP means injected inline scripts will not run).
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });

  app.use(express.json({ limit: '20kb' }));

  app.use(session({
    name: 'helpdesk.sid',
    secret: sessionSecret || process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,     // JavaScript in the page cannot read the cookie
      sameSite: 'strict', // the browser will not send it on cross-site requests (CSRF defence)
      secure: secureCookies,
      maxAge: 1000 * 60 * 60 * 8, // 8 hours
    },
  }));

  app.use(loadUser(db));

  // Extra CSRF defence: state-changing API calls must be JSON (a cross-site HTML form cannot send that).
  app.use('/api', (req, _res, next) => {
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) && !req.is('application/json')) {
      return next(new HttpError(415, 'Requests must use Content-Type: application/json.'));
    }
    next();
  });

  // API
  app.get('/api/meta', (_req, res) => res.json({
    categories: CATEGORIES, priorities: PRIORITIES, statuses: STATUS_FLOW, limits: LIMITS,
  }));
  app.use('/api/auth', authRouter(db));
  app.use('/api/faqs', faqsRouter(db));
  app.use('/api/tickets', ticketsRouter(db));
  app.use('/api/agents', agentsRouter(db));
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'API endpoint not found.')));

  // Front end (single page; hash-based routing, so only index.html is needed)
  app.use(express.static(PUBLIC_DIR, { index: 'index.html' }));

  // Controlled JSON errors: never leak stack traces or SQL.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Request body is not valid JSON.' });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body is too large.' });
    }
    if (process.env.NODE_ENV !== 'test') console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
  });

  return app;
}
