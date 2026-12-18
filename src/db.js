import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DB_FILE = path.join(__dirname, '..', 'data', 'helpdesk.db');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('student', 'agent')),
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS faqs (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  answer   TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Academic', 'IT', 'Registration', 'Facilities'))
);

CREATE TABLE IF NOT EXISTS tickets (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT    NOT NULL,
  category    TEXT    NOT NULL CHECK (category IN ('Academic', 'IT', 'Registration', 'Facilities')),
  priority    TEXT    NOT NULL CHECK (priority IN ('Low', 'Medium', 'High')),
  description TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'Open'
                      CHECK (status IN ('Open', 'In Progress', 'Resolved', 'Closed')),
  assignee_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tickets_student ON tickets(student_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status  ON tickets(status);

CREATE TABLE IF NOT EXISTS replies (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id  INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT    NOT NULL,
  created_at TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_replies_ticket ON replies(ticket_id);

CREATE TABLE IF NOT EXISTS ticket_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id   INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  from_status TEXT    NULL,
  to_status   TEXT    NOT NULL,
  changed_by  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  changed_at  TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_ticket ON ticket_history(ticket_id);
`;

/**
 * Open (or create) the SQLite database and make sure the schema exists.
 * @param {string} file path to the database file, or ':memory:' for tests
 */
export function openDb(file = process.env.DB_FILE || DEFAULT_DB_FILE) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  if (file !== ':memory:') db.pragma('journal_mode = WAL');
  db.exec(SCHEMA);
  return db;
}

export const nowIso = () => new Date().toISOString();
