# HelpDesk Lite: Student Support Ticketing System

CSE362c / CSE5531 · Fall 2026 · Team: Ammar Essam Mohamed Ali El Banna (233789), Muhammed Tareq Mashhour (230183)

Students search a FAQ knowledge base, submit support tickets (Academic, IT, Registration, Facilities) and follow their progress. Support agents work from a queue where they assign, reply to, progress and close tickets.

| Layer | Technology |
|---|---|
| Front end | Semantic HTML, responsive CSS (Grid + Flexbox), vanilla JavaScript ES modules with one explicit `state` object |
| Server | Node.js + Express 5, REST API, JSON |
| Database | SQLite via `better-sqlite3`, stored in `data/helpdesk.db` (persists across restarts) |
| Tests | Built-in Node test runner (`node:test`) + Supertest, 48 tests |
| Security | bcrypt hashing, parameterized SQL, `textContent`-only rendering + `escapeHTML` helper, HttpOnly + SameSite=Strict session cookie (express-session), CSP header |

---

## 1. Run it

Requires **Node.js 20 to 26** (tested on Node 26.15.1 / npm 11.21.3 on Windows 11). No compiler is needed: `better-sqlite3` 12.x and `bcrypt` 6 install prebuilt binaries.

```bash
npm install
npm run seed      # creates data/helpdesk.db with demo users, FAQs and tickets (wipes existing data)
npm start         # http://localhost:3000
npm test          # runs all tests (uses an in-memory DB, does not touch data/helpdesk.db)
npm run evidence  # regenerates evidence/http, evidence/validation and evidence/security on a temporary DB
```

All evidence (HTTP contract, validation, security, quality and diagnosis) is in [`evidence/`](evidence/README.md).

Optional environment variables: `PORT` (default 3000), `DB_FILE` (default `data/helpdesk.db`), `SESSION_SECRET` (signs the session cookie; otherwise a random secret is used. Sessions are kept in server memory, so everyone must log in again after a restart either way; saved data is not affected), `NODE_ENV=production` (adds the `Secure` flag to the cookie, so it needs HTTPS).

## 2. Demo logins (created by `npm run seed`)

| Role | Name | Email | Password |
|---|---|---|---|
| Agent | Mona Khalil | `agent1@helpdesk.test` | `Agent123!` |
| Agent | Youssef Adel | `agent2@helpdesk.test` | `Agent123!` |
| Student | Sara Ahmed | `student1@helpdesk.test` | `Student123!` |
| Student | Omar Hassan | `student2@helpdesk.test` | `Student123!` |

The seed also creates 9 FAQs across all four categories and 5 tickets: Open ×2, In Progress, Resolved and Closed, with replies and full status history. Agent accounts exist **only** through the seed. The register form always creates students.

## 3. User journeys

### J1: Browse / discover
* **FAQs** (`#/faqs`, no login needed): live keyword search plus a category filter. Answers are in `<details>` elements, so they open with Enter or Space.
* **Tickets** (`#/tickets`): a **student sees only their own tickets**; an **agent sees the full queue**. Filters: keyword, category, status, plus (agents only) "Assigned to me" or "Unassigned".
* **Detail** (`#/tickets/:id`): status stepper, description, replies and the full status history. A student who opens someone else's ticket gets **403**.
* **Responsive**: single-column cards on phones, a 2- or 3-column grid on wider screens, and a two-column detail page from 900 px.
* **Keyboard**: skip link, real `<a>` and `<button>` elements everywhere (no clickable divs), a high-contrast `:focus-visible` outline, `<label for>` on every input, focus moved to the page heading on navigation, and an `aria-live` region for confirmations.

### J2: Create / submit (students)
Labeled form with title, category, priority (radio group) and description, plus character counters. `POST /api/tickets` validates on the server:

| Rule | Response |
|---|---|
| Any required field missing or not text | **400** |
| Title not 5–100 characters, or description not 10–2000 characters (`LIMITS` in `src/constants.js`) | **400** |
| Category not in Academic/IT/Registration/Facilities, or priority not in Low/Medium/High | **400** |
| Student already has 5 unfinished tickets (anything not Resolved/Closed), so a 6th is rejected | **422** |
| Success: saved as `Open` with `created_at`/`updated_at` and a history row | **201** `{ id, message, ticket }` + `Location` header |

Errors come back as `{ "error": "...", "details": { "field": "message" } }`, with no stack traces. The UI shows each message under its field (`aria-invalid`, `aria-describedby`) and in a focused error summary. On success the student lands on their ticket list with a confirmation banner and the new ticket highlighted.

### J3: Review / update (agents only)
In the queue, an agent opens a ticket, then uses **Assign to me** (or picks any agent), **posts a reply**, and presses **Move to "next status"**.

Business rules (from the approved proposal):
* The status moves **one step at a time**: Open → In Progress → Resolved → Closed. Skipping a step or moving backwards returns **422**.
* A ticket **cannot be closed until an agent has replied** (a student reply doesn't count): **422**.
* Closed tickets cannot be changed or replied to: **422**.
* The assignee must be an agent: **422**. A badly formed `assignee_id` or `status` returns **400**.
* Moving an unassigned ticket to In Progress assigns it to the agent who did it.
* Every status change writes a `ticket_history` row and updates `updated_at`.
* Students get **403** on `PATCH`, even for their own ticket. They *may* reply to their own ticket (to add detail), but not to anyone else's.

The updated status and replies appear both in the agent's queue and in the student's ticket view.

### Delete: withdraw a ticket (students)
On their own ticket a student can press **Withdraw ticket**, confirm in the page, and the ticket is deleted with its replies and history (`DELETE /api/tickets/:id`, `ON DELETE CASCADE`). They land on their list with a confirmation.

* Only while the ticket is still **Open**. Once an agent has started work it stays on record: **422**.
* Only the student who owns it: another student or any agent gets **403**, a logged-out user **401**.
* Withdrawing frees a slot under the 5 open-ticket limit.

Together with J2 (create), J1 (read) and J3 (update), this completes CRUD.

## 4. REST API

All bodies are JSON. State-changing requests must send `Content-Type: application/json` (otherwise 415, a CSRF defence).

| Method & path | Who | Purpose | Codes |
|---|---|---|---|
| `POST /api/auth/register` | anyone | `{name,email,password}`, always creates a student and logs in | 201, 400, 409 |
| `POST /api/auth/login` | anyone | `{email,password}` | 200, 400, 401 |
| `POST /api/auth/logout` | logged in | ends the session | 204 |
| `GET /api/auth/me` | anyone | current user or `null` | 200 |
| `GET /api/meta` | anyone | categories, priorities, statuses, limits | 200 |
| `GET /api/faqs?q=&category=` | anyone | FAQ search | 200, 400 |
| `GET /api/tickets?q=&category=&status=&assignee=me\|unassigned` | logged in | student: own tickets; agent: all | 200, 400, 401 |
| `POST /api/tickets` | student | create a ticket | 201, 400, 401, 403, 422 |
| `GET /api/tickets/:id` | owner or agent | `{ticket, history, replies, nextStatus}` | 200, 400, 401, 403, 404 |
| `PATCH /api/tickets/:id` | agent | `{status?, assignee_id?}` | 200, 400, 401, 403, 404, 422 |
| `DELETE /api/tickets/:id` | the owning student | withdraw a ticket while it is Open (send `{}` as the JSON body) | 204, 400, 401, 403, 404, 415, 422 |
| `POST /api/tickets/:id/replies` | agent, or the owning student | `{body}` (1–2000 characters) | 201, 400, 401, 403, 404, 422 |
| `GET /api/agents` | agent | list of agents for the assign menu | 200, 401, 403 |

`status` filters are case-insensitive and accept `open`, `in_progress`, `in-progress` or `In Progress`.

### Evidence commands (curl)
```bash
curl -s "localhost:3000/api/faqs?q=password&category=IT"
curl -s -c jar -H "Content-Type: application/json" \
     -d '{"email":"agent1@helpdesk.test","password":"Agent123!"}' localhost:3000/api/auth/login
curl -s -b jar "localhost:3000/api/tickets?status=open&category=IT"
curl -s -b jar -X PATCH -H "Content-Type: application/json" -d '{"status":"Closed"}' localhost:3000/api/tickets/1   # 422: skips a step
sqlite3 data/helpdesk.db "SELECT id,status,assignee_id,updated_at FROM tickets;"   # before/after rows
```
**Restart check:** create a ticket in the UI, stop the server (Ctrl+C), `npm start` again, and the ticket is still there. The test `a submitted ticket survives a server restart` automates this with a temporary database file.

## 5. Security controls and their tests

| Control | Where | Test (in `tests/`) |
|---|---|---|
| bcrypt password hashing (cost 10) | `src/routes/auth.js` | `auth.test.js`: hash format checked, plain text never stored or returned |
| Parameterized SQL everywhere (`?` placeholders, `LIKE … ESCAPE`) | all of `src/` | `security.test.js`: `' OR 1=1 --` and `DROP TABLE` payloads; a static scan for request values in SQL strings |
| XSS output escaping | `public/js/dom.js` (`h()` uses text nodes only; `escapeHTML` helper) | `security.test.js`: `escapeHTML` unit test; scan proving no `innerHTML`/`outerHTML`/`insertAdjacentHTML` in front-end code; payload stored and returned as plain text |
| HttpOnly + SameSite session cookie | `src/app.js` | `auth.test.js`: checks the `Set-Cookie` flags |
| Role checked on the server from the session | `src/middleware/auth.js` loads the user (and role) from the DB by session id | `auth.test.js` (`role:"agent"` at register is ignored), `j3-update.test.js` (student PATCH gets 403) |
| Session fixation | `req.session.regenerate()` on login and register | (behavioural) |
| CSP, nosniff, frame-deny, no `X-Powered-By` | `src/app.js` | `security.test.js` |
| Controlled errors (no stack traces) | error handler in `src/app.js` | `j2-submit.test.js`: malformed JSON |

## 6. Project structure
```
src/
  server.js           starts Express on PORT with the file database
  app.js              createApp({db}): middleware, routes, error handler
  db.js               opens SQLite, creates the schema
  constants.js        categories, priorities, status flow, LIMITS
  validation.js       request validation helpers + HttpError
  seed.js             demo data (used by scripts/seed.js and tests)
  middleware/auth.js  loadUser / requireAuth / requireRole
  routes/auth.js      register, login, logout, me
  routes/faqs.js      FAQ search
  routes/tickets.js   ticket list/detail/create/update/withdraw/replies, agents list
scripts/seed.js       npm run seed
scripts/collect-evidence.js  npm run evidence (replays all scenarios, writes evidence/*)
evidence/             HTTP, validation, security, quality, diagnosis and UI evidence
docs/report.md        project report
docs/demo-script.md   10-minute demo script and individual-defense checklist
public/
  index.html          app shell (header, nav, live region, <main>)
  css/styles.css      responsive styles
  js/app.js           state object, hash router, views
  js/api.js           fetch wrapper
  js/dom.js           safe DOM builder h(), escapeHTML, helpers
tests/                auth, j1-browse, j2-submit, j3-update, delete, security
data/helpdesk.db      created at runtime (git-ignored)
```

## 7. Data model
`users(id, name, email UNIQUE, password_hash, role, created_at)` ·
`faqs(id, question, answer, category)` ·
`tickets(id, student_id, title, category, priority, description, status, assignee_id NULL, created_at, updated_at)` ·
`replies(id, ticket_id, author_id, body, created_at)` ·
`ticket_history(id, ticket_id, from_status, to_status, changed_by, changed_at)`.
Foreign keys are on. `CHECK` constraints mirror the allowed categories, priorities, statuses and roles.

## 8. Out of scope (as in the proposal)
Email or SMS notifications, file attachments, live chat, analytics dashboards, payments, cloud hosting, and AI features.
