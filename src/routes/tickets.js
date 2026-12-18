import { Router } from 'express';
import {
  CATEGORIES, FINISHED_STATUSES, LIMITS, ROLES, STATUS, STATUS_FLOW,
} from '../constants.js';
import {
  HttpError, likePattern, parseId, queryString, validateReply, validateTicket,
} from '../validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { nowIso } from '../db.js';

/** Accept "open", "Open", "in_progress", "in-progress", "In Progress" … and return the canonical status. */
export function normaliseStatus(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const key = raw.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return STATUS_FLOW.find((s) => s.toLowerCase() === key) ?? null;
}

/** The only status a ticket may move to next (or null when it is already Closed). */
export function nextStatus(current) {
  const i = STATUS_FLOW.indexOf(current);
  return i >= 0 && i < STATUS_FLOW.length - 1 ? STATUS_FLOW[i + 1] : null;
}

const TICKET_COLUMNS = `
  t.id, t.student_id, t.title, t.category, t.priority, t.description, t.status,
  t.assignee_id, t.created_at, t.updated_at,
  s.name AS student_name, a.name AS assignee_name`;

export function ticketsRouter(db) {
  const router = Router();
  router.use(requireAuth);

  const stmts = {
    byId: db.prepare(`SELECT ${TICKET_COLUMNS} FROM tickets t
                      JOIN users s ON s.id = t.student_id
                      LEFT JOIN users a ON a.id = t.assignee_id
                      WHERE t.id = ?`),
    countOpen: db.prepare(`SELECT COUNT(*) AS n FROM tickets
                           WHERE student_id = ? AND status NOT IN (${FINISHED_STATUSES.map(() => '?').join(', ')})`),
    insert: db.prepare(`INSERT INTO tickets
                        (student_id, title, category, priority, description, status, assignee_id, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`),
    insertHistory: db.prepare(`INSERT INTO ticket_history (ticket_id, from_status, to_status, changed_by, changed_at)
                               VALUES (?, ?, ?, ?, ?)`),
    history: db.prepare(`SELECT h.id, h.from_status, h.to_status, h.changed_at, h.changed_by,
                                u.name AS changed_by_name, u.role AS changed_by_role
                         FROM ticket_history h JOIN users u ON u.id = h.changed_by
                         WHERE h.ticket_id = ? ORDER BY h.changed_at, h.id`),
    replies: db.prepare(`SELECT r.id, r.body, r.created_at, r.author_id,
                                u.name AS author_name, u.role AS author_role
                         FROM replies r JOIN users u ON u.id = r.author_id
                         WHERE r.ticket_id = ? ORDER BY r.created_at, r.id`),
    agentReplyCount: db.prepare(`SELECT COUNT(*) AS n FROM replies r JOIN users u ON u.id = r.author_id
                                 WHERE r.ticket_id = ? AND u.role = 'agent'`),
    insertReply: db.prepare('INSERT INTO replies (ticket_id, author_id, body, created_at) VALUES (?, ?, ?, ?)'),
    touch: db.prepare('UPDATE tickets SET updated_at = ? WHERE id = ?'),
    setStatus: db.prepare('UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?'),
    setAssignee: db.prepare('UPDATE tickets SET assignee_id = ?, updated_at = ? WHERE id = ?'),
    agentById: db.prepare("SELECT id, name FROM users WHERE id = ? AND role = 'agent'"),
    // Replies and history rows go with it via ON DELETE CASCADE (foreign keys are on).
    deleteTicket: db.prepare('DELETE FROM tickets WHERE id = ? AND student_id = ? AND status = ?'),
  };

  /** Load a ticket and enforce read access: agents see all, students only their own. */
  function loadTicketFor(req) {
    const id = parseId(req.params.id);
    if (!id) throw new HttpError(400, 'Ticket id must be a positive whole number.');
    const ticket = stmts.byId.get(id);
    if (!ticket) throw new HttpError(404, 'Ticket not found.');
    if (req.user.role !== ROLES.AGENT && ticket.student_id !== req.user.id) {
      throw new HttpError(403, 'You can only view your own tickets.');
    }
    return ticket;
  }

  function detail(ticket) {
    return {
      ticket,
      history: stmts.history.all(ticket.id),
      replies: stmts.replies.all(ticket.id),
      nextStatus: nextStatus(ticket.status),
    };
  }

  // ---------- J1: GET /api/tickets?status=open&category=IT&q=wifi[&assignee=me|unassigned] ----------
  router.get('/', (req, res) => {
    const q = queryString(req.query.q);
    const category = queryString(req.query.category);
    const statusRaw = queryString(req.query.status);
    const assignee = queryString(req.query.assignee);

    const errors = {};
    let status = null;
    if (statusRaw) {
      status = normaliseStatus(statusRaw);
      if (!status) errors.status = `Status must be one of: ${STATUS_FLOW.join(', ')}.`;
    }
    if (category && !CATEGORIES.includes(category)) errors.category = `Category must be one of: ${CATEGORIES.join(', ')}.`;
    if (assignee && !['me', 'unassigned'].includes(assignee)) errors.assignee = 'Assignee filter must be "me" or "unassigned".';
    if (Object.keys(errors).length) throw new HttpError(400, 'Invalid filter.', errors);

    const where = [];
    const params = [];
    // Scope: students only ever see their own tickets; this is enforced here, not in the browser.
    if (req.user.role !== ROLES.AGENT) {
      where.push('t.student_id = ?');
      params.push(req.user.id);
    } else if (assignee === 'me') {
      where.push('t.assignee_id = ?');
      params.push(req.user.id);
    } else if (assignee === 'unassigned') {
      where.push('t.assignee_id IS NULL');
    }
    if (status) { where.push('t.status = ?'); params.push(status); }
    if (category) { where.push('t.category = ?'); params.push(category); }
    if (q) {
      where.push("(t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\')");
      const p = likePattern(q);
      params.push(p, p);
    }

    const sql = `SELECT ${TICKET_COLUMNS} FROM tickets t
                 JOIN users s ON s.id = t.student_id
                 LEFT JOIN users a ON a.id = t.assignee_id
                 ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                 ORDER BY CASE t.status WHEN 'Open' THEN 0 WHEN 'In Progress' THEN 1 WHEN 'Resolved' THEN 2 ELSE 3 END,
                          CASE t.priority WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END,
                          t.updated_at DESC, t.id DESC`;
    const tickets = db.prepare(sql).all(...params);
    res.json({ tickets, count: tickets.length });
  });

  // ---------- J2: POST /api/tickets (students only) ----------
  router.post('/', requireRole(ROLES.STUDENT), (req, res) => {
    const { value, errors } = validateTicket(req.body);
    if (Object.keys(errors).length) {
      throw new HttpError(400, 'Please fix the highlighted fields.', errors);
    }

    const create = db.transaction(() => {
      const { n } = stmts.countOpen.get(req.user.id, ...FINISHED_STATUSES);
      if (n >= LIMITS.MAX_OPEN_TICKETS) {
        throw new HttpError(422,
          `You already have ${n} open tickets. The limit is ${LIMITS.MAX_OPEN_TICKETS}; please wait until one is resolved or closed.`,
          { form: 'Open ticket limit reached.' });
      }
      const now = nowIso();
      const info = stmts.insert.run(req.user.id, value.title, value.category, value.priority,
        value.description, STATUS.OPEN, now, now);
      const id = Number(info.lastInsertRowid);
      stmts.insertHistory.run(id, null, STATUS.OPEN, req.user.id, now);
      return id;
    });

    const id = create();
    res.status(201).location(`/api/tickets/${id}`).json({
      id,
      message: `Ticket #${id} submitted.`,
      ticket: stmts.byId.get(id),
    });
  });

  // ---------- J1: GET /api/tickets/:id (status, history, replies) ----------
  router.get('/:id', (req, res) => {
    res.json(detail(loadTicketFor(req)));
  });

  // ---------- J3: PATCH /api/tickets/:id  { status?, assignee_id? } (agents only) ----------
  router.patch('/:id', requireRole(ROLES.AGENT), (req, res) => {
    const ticket = loadTicketFor(req);
    const body = req.body ?? {};
    const hasStatus = Object.hasOwn(body, 'status');
    const hasAssignee = Object.hasOwn(body, 'assignee_id');
    if (!hasStatus && !hasAssignee) {
      throw new HttpError(400, 'Send "status" and/or "assignee_id" to update the ticket.');
    }

    // ---- shape checks (400) ----
    const errors = {};
    let newStatus = null;
    if (hasStatus) {
      newStatus = normaliseStatus(body.status);
      if (!newStatus) errors.status = `Status must be one of: ${STATUS_FLOW.join(', ')}.`;
    }
    let newAssignee;
    if (hasAssignee) {
      if (body.assignee_id === null) newAssignee = null;
      else {
        newAssignee = parseId(body.assignee_id);
        if (!newAssignee) errors.assignee_id = 'assignee_id must be an agent id or null.';
      }
    }
    if (Object.keys(errors).length) throw new HttpError(400, 'Invalid update.', errors);

    // ---- business rules (422) ----
    if (ticket.status === STATUS.CLOSED) {
      throw new HttpError(422, 'This ticket is closed and can no longer be changed.');
    }
    if (newAssignee !== undefined && newAssignee !== null && !stmts.agentById.get(newAssignee)) {
      throw new HttpError(422, 'Tickets can only be assigned to a support agent.', { assignee_id: 'Not an agent.' });
    }
    if (newStatus && newStatus !== ticket.status) {
      const expected = nextStatus(ticket.status);
      if (newStatus !== expected) {
        throw new HttpError(422,
          `Status must move one step at a time: ${ticket.status} → ${expected}. "${ticket.status} → ${newStatus}" is not allowed.`,
          { status: `Next allowed status is "${expected}".` });
      }
      if (newStatus === STATUS.CLOSED && stmts.agentReplyCount.get(ticket.id).n === 0) {
        throw new HttpError(422, 'A ticket cannot be closed until a support agent has replied to it.',
          { status: 'Add an agent reply before closing.' });
      }
    } else if (newStatus && newStatus === ticket.status && !hasAssignee) {
      throw new HttpError(422, `Ticket is already "${ticket.status}".`, { status: 'No change.' });
    }

    const apply = db.transaction(() => {
      const now = nowIso();
      if (newAssignee !== undefined) stmts.setAssignee.run(newAssignee, now, ticket.id);
      if (newStatus && newStatus !== ticket.status) {
        // Starting work on an unassigned ticket assigns it to the agent doing it.
        if (newStatus === STATUS.IN_PROGRESS && ticket.assignee_id === null && newAssignee === undefined) {
          stmts.setAssignee.run(req.user.id, now, ticket.id);
        }
        stmts.setStatus.run(newStatus, now, ticket.id);
        stmts.insertHistory.run(ticket.id, ticket.status, newStatus, req.user.id, now);
      }
    });
    apply();

    res.json(detail(stmts.byId.get(ticket.id)));
  });

  // ---------- J3: POST /api/tickets/:id/replies  { body } ----------
  // Agents may reply to any ticket; students may reply to their own (e.g. to give more detail).
  router.post('/:id/replies', (req, res) => {
    const ticket = loadTicketFor(req);
    const { value, errors } = validateReply(req.body);
    if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields.', errors);
    if (ticket.status === STATUS.CLOSED) {
      throw new HttpError(422, 'This ticket is closed; replies are no longer accepted.');
    }
    const add = db.transaction(() => {
      const now = nowIso();
      const info = stmts.insertReply.run(ticket.id, req.user.id, value.body, now);
      stmts.touch.run(now, ticket.id);
      return Number(info.lastInsertRowid);
    });
    const replyId = add();
    res.status(201).json({ id: replyId, ...detail(stmts.byId.get(ticket.id)) });
  });

  // ---------- DELETE /api/tickets/:id (the owning student withdraws a ticket) ----------
  // Only while the ticket is still Open: once an agent has started work it stays on record.
  // Agents cannot delete tickets, so support history is never erased.
  router.delete('/:id', requireRole(ROLES.STUDENT), (req, res) => {
    const ticket = loadTicketFor(req); // 400 bad id, 404 unknown, 403 someone else's ticket
    if (ticket.status !== STATUS.OPEN) {
      throw new HttpError(422,
        `Only Open tickets can be withdrawn. This ticket is "${ticket.status}", so it stays on record.`,
        { status: 'Ticket is no longer Open.' });
    }
    // The WHERE clause re-checks owner and status, so a ticket that changed meanwhile is not deleted.
    const { changes } = stmts.deleteTicket.run(ticket.id, req.user.id, STATUS.OPEN);
    if (changes !== 1) throw new HttpError(422, 'This ticket changed while you were withdrawing it. Reload and try again.');
    res.status(204).end();
  });

  return router;
}

export function agentsRouter(db) {
  const router = Router();
  const list = db.prepare("SELECT id, name FROM users WHERE role = 'agent' ORDER BY name");
  // GET /api/agents: used by agents to fill the "assign to" list.
  router.get('/', requireRole(ROLES.AGENT), (_req, res) => res.json({ agents: list.all() }));
  return router;
}
