import { HttpError } from '../validation.js';

/**
 * Loads the logged-in user from the database on every request, using only the
 * user id stored in the server-side session. The role therefore always comes from
 * the database, never from anything the browser sends.
 */
export function loadUser(db) {
  const stmt = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?');
  return (req, _res, next) => {
    req.user = null;
    const id = req.session?.userId;
    if (id) {
      const user = stmt.get(id);
      if (user) req.user = user;
      else delete req.session.userId; // user was deleted
    }
    next();
  };
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in to continue.'));
  next();
}

export function requireRole(role) {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Please log in to continue.'));
    if (req.user.role !== role) return next(new HttpError(403, 'You do not have permission to do that.'));
    next();
  };
}
