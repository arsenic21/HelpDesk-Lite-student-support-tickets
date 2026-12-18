import { Router } from 'express';
import { CATEGORIES } from '../constants.js';
import { HttpError, likePattern, queryString } from '../validation.js';

export function faqsRouter(db) {
  const router = Router();

  // GET /api/faqs?q=password&category=IT  (public: FAQs need no login)
  router.get('/', (req, res) => {
    const q = queryString(req.query.q);
    const category = queryString(req.query.category);
    if (category && !CATEGORIES.includes(category)) {
      throw new HttpError(400, `Category must be one of: ${CATEGORIES.join(', ')}.`);
    }

    // Build the WHERE clause from fixed fragments only; every user value is a bound parameter.
    const where = [];
    const params = [];
    if (q) {
      where.push("(question LIKE ? ESCAPE '\\' OR answer LIKE ? ESCAPE '\\')");
      const pattern = likePattern(q);
      params.push(pattern, pattern);
    }
    if (category) {
      where.push('category = ?');
      params.push(category);
    }
    const sql = `SELECT id, question, answer, category FROM faqs
                 ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                 ORDER BY category, id`;
    const faqs = db.prepare(sql).all(...params);
    res.json({ faqs, count: faqs.length });
  });

  return router;
}
