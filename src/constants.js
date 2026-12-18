// Central place for every business rule and limit used by the server.
// The front end reads these lists and limits from GET /api/meta (used only for form
// hints and counters; the server is always the authority).

export const ROLES = Object.freeze({ STUDENT: 'student', AGENT: 'agent' });

export const CATEGORIES = Object.freeze(['Academic', 'IT', 'Registration', 'Facilities']);
export const PRIORITIES = Object.freeze(['Low', 'Medium', 'High']);

export const STATUS = Object.freeze({
  OPEN: 'Open',
  IN_PROGRESS: 'In Progress',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
});

// Tickets must move through these steps in order, one step at a time.
export const STATUS_FLOW = Object.freeze([
  STATUS.OPEN,
  STATUS.IN_PROGRESS,
  STATUS.RESOLVED,
  STATUS.CLOSED,
]);

// Statuses that do NOT count towards a student's open-ticket limit.
export const FINISHED_STATUSES = Object.freeze([STATUS.RESOLVED, STATUS.CLOSED]);

export const LIMITS = Object.freeze({
  TITLE_MIN: 5,
  TITLE_MAX: 100,
  DESCRIPTION_MIN: 10,
  DESCRIPTION_MAX: 2000,
  REPLY_MIN: 1,
  REPLY_MAX: 2000,
  NAME_MIN: 2,
  NAME_MAX: 60,
  EMAIL_MAX: 254,
  PASSWORD_MIN: 8,
  PASSWORD_MAX: 72, // bcrypt only uses the first 72 bytes
  SEARCH_MAX: 100,
  MAX_OPEN_TICKETS: 5, // a student may hold at most 5 unfinished tickets
});

export const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS) || 10;
