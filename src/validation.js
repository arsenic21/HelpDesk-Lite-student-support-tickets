import { CATEGORIES, PRIORITIES, LIMITS } from './constants.js';

/** Thrown by route handlers; turned into a controlled JSON response by the error handler. */
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
    this.expose = true;
  }
}

const isBlank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

function checkText(errors, body, field, label, min, max) {
  const value = body[field];
  if (isBlank(value)) {
    errors[field] = `${label} is required.`;
    return;
  }
  if (typeof value !== 'string') {
    errors[field] = `${label} must be text.`;
    return;
  }
  const len = value.trim().length;
  if (len < min || len > max) {
    errors[field] = `${label} must be between ${min} and ${max} characters (currently ${len}).`;
  }
}

function checkChoice(errors, body, field, label, allowed) {
  const value = body[field];
  if (isBlank(value)) {
    errors[field] = `${label} is required.`;
  } else if (typeof value !== 'string' || !allowed.includes(value)) {
    errors[field] = `${label} must be one of: ${allowed.join(', ')}.`;
  }
}

/** Validate the ticket form. Returns { value, errors }; errors is {} when valid. */
export function validateTicket(body = {}) {
  const errors = {};
  checkText(errors, body, 'title', 'Title', LIMITS.TITLE_MIN, LIMITS.TITLE_MAX);
  checkChoice(errors, body, 'category', 'Category', CATEGORIES);
  checkChoice(errors, body, 'priority', 'Priority', PRIORITIES);
  checkText(errors, body, 'description', 'Description', LIMITS.DESCRIPTION_MIN, LIMITS.DESCRIPTION_MAX);
  return {
    errors,
    value: {
      title: typeof body.title === 'string' ? body.title.trim() : body.title,
      category: body.category,
      priority: body.priority,
      description: typeof body.description === 'string' ? body.description.trim() : body.description,
    },
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateRegistration(body = {}) {
  const errors = {};
  checkText(errors, body, 'name', 'Name', LIMITS.NAME_MIN, LIMITS.NAME_MAX);
  if (isBlank(body.email)) errors.email = 'Email is required.';
  else if (typeof body.email !== 'string' || body.email.length > LIMITS.EMAIL_MAX || !EMAIL_RE.test(body.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }
  if (isBlank(body.password)) errors.password = 'Password is required.';
  else if (typeof body.password !== 'string'
    || body.password.length < LIMITS.PASSWORD_MIN
    || Buffer.byteLength(body.password, 'utf8') > LIMITS.PASSWORD_MAX) {
    errors.password = `Password must be ${LIMITS.PASSWORD_MIN}–${LIMITS.PASSWORD_MAX} characters.`;
  }
  return {
    errors,
    value: {
      name: typeof body.name === 'string' ? body.name.trim() : '',
      email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : '',
      password: body.password,
    },
  };
}

export function validateReply(body = {}) {
  const errors = {};
  checkText(errors, body, 'body', 'Reply', LIMITS.REPLY_MIN, LIMITS.REPLY_MAX);
  return { errors, value: { body: typeof body.body === 'string' ? body.body.trim() : '' } };
}

/** Parse a positive integer route/query id. Returns null when invalid. */
export function parseId(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  if (!/^\d+$/.test(String(raw))) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Read an optional single string query parameter, trimmed and length-capped. */
export function queryString(value, max = LIMITS.SEARCH_MAX) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

/** Escape LIKE wildcards so user input is matched literally. Used with ESCAPE '\\'. */
export function likePattern(term) {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
