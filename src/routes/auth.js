import { Router } from 'express';
import bcrypt from 'bcrypt';
import { BCRYPT_ROUNDS, ROLES } from '../constants.js';
import { HttpError, validateRegistration } from '../validation.js';
import { nowIso } from '../db.js';

// A real hash of a random string, compared against when the email is unknown so
// that "no such user" and "wrong password" take about the same time.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-' + Math.random(), BCRYPT_ROUNDS);

/** Regenerate the session id on login (prevents session fixation). */
function startSession(req, userId) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = userId;
      req.session.save((err2) => (err2 ? reject(err2) : resolve()));
    });
  });
}

export function authRouter(db) {
  const router = Router();
  const findByEmail = db.prepare('SELECT id, name, email, role, password_hash FROM users WHERE email = ?');
  const insertUser = db.prepare(
    'INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)'
  );

  // POST /api/auth/register: students only. Any "role" in the body is ignored.
  router.post('/register', async (req, res) => {
    const { value, errors } = validateRegistration(req.body);
    if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
    if (findByEmail.get(value.email)) {
      throw new HttpError(409, 'An account with this email already exists.', { email: 'This email is already registered.' });
    }
    const hash = await bcrypt.hash(value.password, BCRYPT_ROUNDS);
    const info = insertUser.run(value.name, value.email, hash, ROLES.STUDENT, nowIso());
    const id = Number(info.lastInsertRowid);
    await startSession(req, id);
    res.status(201).json({ user: { id, name: value.name, email: value.email, role: ROLES.STUDENT } });
  });

  // POST /api/auth/login
  router.post('/login', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) {
      throw new HttpError(400, 'Email and password are required.', {
        ...(email ? {} : { email: 'Email is required.' }),
        ...(password ? {} : { password: 'Password is required.' }),
      });
    }
    const user = findByEmail.get(email);
    const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok) throw new HttpError(401, 'Incorrect email or password.');
    await startSession(req, user.id);
    res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  });

  // POST /api/auth/logout
  router.post('/logout', (req, res, next) => {
    req.session.destroy((err) => {
      if (err) return next(err);
      res.clearCookie('helpdesk.sid');
      res.status(204).end();
    });
  });

  // GET /api/auth/me: who am I? (null when logged out)
  router.get('/me', (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
