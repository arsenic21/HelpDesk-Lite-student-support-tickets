# HelpDesk Lite: Student Support Ticketing System

**Project report** · CSE362c / CSE5531 · Fall 2026

| | |
|---|---|
| Team | Ammar Essam Mohamed Ali El Banna (233789) · Muhammed Tareq Mashhour (230183) |
| Repository | https://github.com/arsenic21/HelpDesk-Lite-student-support-tickets |
| Submitted version | tag `v1.0`, commit `__________` *(fill in after tagging, see §12)* |
| Run it | `npm ci` → `npm run seed` → `npm start` → http://localhost:3000 (Node.js 20–26) |

---

## 1. Scope

**Problem.** Students who need help (a grade appeal, a portal login problem, a broken projector, a registration hold) have no single place to ask, and no way to see what happened to their request. Support staff have no shared queue.

**Users and roles.**

* **Student:** searches the FAQ, submits tickets, follows their progress, replies to add detail, withdraws a ticket opened by mistake.
* **Support agent:** works the queue of all tickets: assigns, replies and moves each ticket forward to Closed.

**User journeys (the required J1–J3).**

| Journey | What the user does | Main endpoints |
|---|---|---|
| **J1 Browse / discover** | Search and filter FAQs (no login). Browse tickets by keyword, category, status and (agents) assignee, and open a ticket to see status, replies and history | `GET /api/faqs`, `GET /api/tickets`, `GET /api/tickets/:id` |
| **J2 Create / submit** | A student fills in a labelled form (title, category, priority, description); the server validates it and saves a persistent ticket | `POST /api/tickets` |
| **J3 Review / update** | An agent assigns the ticket, replies, and moves it Open → In Progress → Resolved → Closed | `PATCH /api/tickets/:id`, `POST /api/tickets/:id/replies` |
| **Delete** (completes CRUD) | The owning student withdraws a ticket while it is still Open | `DELETE /api/tickets/:id` |

**Business rules** (enforced on the server, each with a test):

1. Status moves **one step at a time**; skipping or going backwards is rejected (422).
2. A ticket **cannot be closed until an agent has replied** (422).
3. A student may hold at most **5 unfinished tickets** (anything not Resolved/Closed); a 6th is rejected (422).
4. **Closed tickets are read-only** (422).
5. Only the owner may withdraw a ticket, and **only while it is Open** (403 / 422).

**Out of scope** (as in the approved proposal): email/SMS notifications, attachments, live chat, analytics dashboards, payments, cloud hosting, AI features.

---

## 2. System structure

```
 Browser (public/)                       Server (src/)                          Database
 ┌──────────────────────────┐   JSON    ┌────────────────────────────────┐     ┌───────────────────┐
 │ index.html  app shell    │  over     │ server.js   start + shutdown   │     │ SQLite file       │
 │ js/app.js   state, router│  HTTP     │ app.js      middleware chain,  │ SQL │ data/helpdesk.db  │
 │             views, events│ ────────► │             error handler      │ ──► │                   │
 │ js/api.js   fetch wrapper│ ◄──────── │ middleware/auth.js  user+role  │ ◄── │ users, faqs,      │
 │ js/dom.js   safe h()     │  cookie   │ routes/  auth · faqs · tickets │     │ tickets, replies, │
 │ css/styles.css           │  session  │ validation.js · constants.js   │     │ ticket_history    │
 └──────────────────────────┘           │ db.js  schema · seed.js  demo  │     └───────────────────┘
                                        └────────────────────────────────┘
```

| Layer | Technology | Responsibility |
|---|---|---|
| Front end | Semantic HTML, CSS Grid/Flexbox, vanilla JavaScript ES modules | Render state; send user actions to the API; never trusted for rules |
| Server | Node.js + Express 5 | Routing, sessions, role checks, validation, business rules, controlled errors |
| Data | SQLite through `better-sqlite3` (synchronous, prepared statements) | Persistent storage with foreign keys and CHECK constraints |
| Tests | `node:test` + Supertest | 48 automated tests on an in-memory database |

**The request pipeline in `app.js`, in order:** security headers → JSON body parser (20 kB limit) → session → `loadUser` (reads the user and role from the database using the session id) → JSON-only check for state-changing calls → routers → 404 → error handler (turns every error into `{ error, details }` JSON, never a stack trace).

### 2.1 One complete cross-layer journey (J2: submit a ticket)

1. **Browser event.** The student presses *Submit ticket*. `submitTicket()` (`public/js/app.js`) stops the normal form post, reads the fields, sets `state.newTicket.submitting = true` and disables the button.
2. **HTTP request.** `api.createTicket()` sends `POST /api/tickets` with `Content-Type: application/json` and the HttpOnly session cookie.
3. **Server: who is asking.** `loadUser` loads the user from the `users` table by the session's user id. `requireRole('student')` rejects anyone else (401 if logged out, 403 if an agent).
4. **Server: validation.** `validateTicket()` checks every field: present, text, length limits, category and priority from the allowed lists. Any failure gives **400** with one message per field.
5. **Server: business rule and storage.** Inside one database transaction: count the student's unfinished tickets (≥ 5 gives **422**), `INSERT` the ticket as `Open` with `created_at`/`updated_at`, and `INSERT` a `ticket_history` row (`NULL → Open`). All SQL uses `?` placeholders.
6. **Response.** **201 Created**, a `Location: /api/tickets/{id}` header, and `{ id, message, ticket }`.
7. **Updated interface.** The front end stores `highlightId`, sets a success flash message, announces "Ticket N submitted." in the `aria-live` region, and navigates to *My tickets*, where the new card is marked **New**. On error it shows each server message under its field (`aria-invalid`, `aria-describedby`) and moves focus to the error summary.

Evidence for every step, including the stored row before and after: [`evidence/http/http-contract.md`](../evidence/http/http-contract.md) ("J2: student submits a ticket").

---

## 3. Interaction and state

The front end keeps **one explicit `state` object** (`public/js/app.js`) as the single source of truth:

| Slice | Holds |
|---|---|
| `user`, `meta` | The logged-in user (from `GET /api/auth/me`) and the allowed categories, priorities, statuses and limits (from `GET /api/meta`) |
| `route` | The current page, parsed from the URL hash (`#/tickets/12` → `{ name: 'ticket', id: 12 }`) |
| `faqs`, `tickets` | The filter values, the loaded items, `loading`/`error`, and `highlightId` for a new ticket |
| `ticket` | The open ticket's detail, `busy`, `actionError`, `replyErrors`, `confirmWithdraw` |
| `newTicket`, `auth` | Form errors and the submitting flag |
| `flash` | A one-time confirmation shown on the next page |

**The cycle is always event → state → derived data → render:**

| Event | State change | Derived data | Rendered result |
|---|---|---|---|
| Typing in ticket search (debounced 300 ms) | `tickets.q` | Server-filtered list | Card list and "N tickets" count |
| Typing in FAQ search | `faqs.q` | Server-filtered FAQs | Answer list; "N answers found" announced to screen readers |
| Choosing a status filter | `tickets.status` | Same | Same |
| *Move to "Resolved"* (agent) | `ticket.busy`, then `ticket.data` from the PATCH response | `nextStatus`, the "agent reply needed" hint | Stepper, badges, history, buttons; focus to "Agent actions" |
| *Withdraw ticket* → *Yes, withdraw* | `ticket.confirmWithdraw`, then `flash` | — | Confirmation box, then the list with a success banner |
| Hash change | `route` | Route guards (login needed, students only) | The matching view; focus to its `h1` |

Rendering only uses the safe DOM builder `h()` (`public/js/dom.js`), which creates elements and **text nodes**. No HTML strings are ever assigned to the page.

---

## 4. Key decisions

| Decision | Alternatives considered | Why |
|---|---|---|
| Vanilla JavaScript with one state object and a hash router | React/Vue | The course assesses event → state → render directly; no build step; nothing hidden by a framework |
| Express 5 REST API returning JSON | Server-rendered pages | A clear HTTP contract (methods, status codes) that can be tested and shown with evidence |
| SQLite file through `better-sqlite3` | JSON file, an in-memory array, PostgreSQL | Real SQL with constraints and transactions; survives restarts; no database server to install for graders |
| `better-sqlite3` **12.11.1**, not 13.2.0 | Keep 13.2.0 and install C++ build tools | 13.2.0 fails to install from a lockfile on machines without a compiler (defect D1, §9) |
| Server-side session cookie (HttpOnly, SameSite=Strict) | JWT in localStorage | JavaScript cannot read the cookie (limits XSS damage); SameSite blocks cross-site requests; logout really ends the session |
| Role loaded from the database on every request | Role kept in the cookie or sent by the browser | A user can never claim a different role |
| State-changing calls must be JSON (else 415) | CSRF tokens | Together with SameSite=Strict this blocks cross-site form posts, with no token handling |
| Status as a strict one-step state machine | Free status choice | Matches the approved business rule and keeps the history meaningful |
| Withdraw (delete) only while Open | Agents may delete; soft delete | Once an agent has worked on a ticket the record must stay; students can still remove mistakes |

---

## 5. API and validation

The full table is in the [README §4](../README.md#4-rest-api). Status-code policy:

| Code | Meaning in this API |
|---|---|
| 200 / 201 / 204 | Success (201 + `Location` on create; 204 with no body on delete and logout) |
| 400 | The request is malformed: missing field, wrong type, length out of range, unknown category/priority/status, bad id, malformed JSON |
| 401 | Not logged in |
| 403 | Logged in, but not allowed (wrong role, or someone else's ticket) |
| 404 | No such ticket or endpoint |
| 409 | Email already registered |
| 415 | A state-changing request that is not JSON (CSRF defence) |
| 422 | Well-formed, but breaks a business rule |

**Validation is done on the server** (`src/validation.js`); the browser's checks are only hints. Limits come from one place (`LIMITS` in `src/constants.js`), and the form reads the same values from `/api/meta` for its hints and character counters. Errors always have the form `{ "error": "...", "details": { "field": "message" } }`.

| Field | Rule |
|---|---|
| Title | required, text, 5–100 characters after trimming |
| Description | required, text, 10–2000 characters |
| Category | one of Academic, IT, Registration, Facilities |
| Priority | one of Low, Medium, High |
| Reply | required, 1–2000 characters |
| Register | name 2–60, valid email ≤ 254, password 8–72 bytes |
| Ids and filters | positive whole numbers; status accepts `open`, `in_progress`, `In Progress`…; search text capped at 100 characters |

Evidence that each rejected request leaves the stored data **unchanged**: [`evidence/validation/server-validation.md`](../evidence/validation/server-validation.md) (11/11 checks).

---

## 6. Data

```
users(id, name, email UNIQUE NOCASE, password_hash, role CHECK(student|agent), created_at)
faqs(id, question, answer, category CHECK)
tickets(id, student_id → users ON DELETE CASCADE, title, category CHECK, priority CHECK,
        description, status CHECK DEFAULT 'Open', assignee_id → users NULL ON DELETE SET NULL,
        created_at, updated_at)
replies(id, ticket_id → tickets ON DELETE CASCADE, author_id → users, body, created_at)
ticket_history(id, ticket_id → tickets ON DELETE CASCADE, from_status NULL, to_status, changed_by → users, changed_at)
```

* **Create:** tickets, replies, users (register). **Read:** FAQs, lists, detail. **Update:** status, assignee, `updated_at`. **Delete:** withdraw a ticket, which removes its replies and history through `ON DELETE CASCADE`.
* Foreign keys are switched on, and `CHECK` constraints repeat the allowed values, so even a bug in the code cannot store an invalid status or category.
* Multi-step changes (create + history row, status + assignee + history row) run in **one transaction**.
* **Persistence:** the database is a file (`data/helpdesk.db`, WAL mode). A test, and the evidence script, stop the server, start it again on the same file, and read the ticket back.
* **Reproducible data:** `npm run seed` creates 4 demo users (2 agents, 2 students), 9 FAQs and 5 tickets covering every status, with replies and history.

---

## 7. Quality

| Check | Result | Where |
|---|---|---|
| Automated tests (`npm test`) | **48 / 48 pass**: auth 7, J1 9, J2 9, J3 10, Delete 5, security 8 | `tests/`, [run log](../evidence/quality/test-run-current.txt) |
| Positive and negative tests | Every endpoint has success and failure cases (400/401/403/404/409/415/422) | same |
| Business-rule tests | One-step status, close needs agent reply, 5-ticket limit, closed is read-only, withdraw only while Open, and a withdrawal frees a slot | `j2-submit`, `j3-update`, `delete` tests |
| Stored-data checks | Tests and evidence read the database rows, not just the status code | e.g. "owner withdraws an Open ticket…" |
| HTTP evidence (`npm run evidence`) | **31 / 31 checks** on a real server and a temporary database | [`evidence/`](../evidence/README.md) |
| Regression | 43/43 before the Delete feature and 48/48 after; no earlier test changed | [regression-check.md](../evidence/quality/regression-check.md) |
| Accessibility | 16 page states with 0 issues (labels, names, headings, landmarks, WCAG AA contrast); keyboard-only check found and fixed one focus defect | [accessibility-compatibility.md](../evidence/quality/accessibility-compatibility.md) |
| Compatibility | Chromium tested; 375 px phone layout with no sideways scrolling; Firefox still open (OD-1) | same |
| Clean install | The zip of the submitted commit, unpacked in an empty folder: `npm ci`, seed, 48/48 tests, 31/31 evidence checks | D1 after-log |

---

## 8. Security

| Threat | Control | Verified by |
|---|---|---|
| Stolen password database | bcrypt hashes (cost 10); plain passwords never stored or returned | `auth.test.js`; evidence "Passwords are bcrypt-hashed…" |
| Account discovery through login | Same 401 message for an unknown email and a wrong password; a dummy hash is compared so the timing is similar | evidence "Login errors do not reveal which accounts exist" |
| SQL injection | Every query uses `?` placeholders; `LIKE … ESCAPE` for search | `security.test.js` (payloads and a static code scan); evidence: tables intact |
| Cross-site scripting (XSS) | Rendering uses text nodes only; `escapeHTML` helper; strict CSP (`script-src 'self'`) | Static scan for `innerHTML`; evidence: payload stored and returned as text |
| Session theft by script | Cookie is `HttpOnly` | `auth.test.js`; evidence "Session cookie flags" |
| Cross-site request forgery | `SameSite=Strict` cookie and JSON-only state changes (415) | `auth.test.js`; evidence "CSRF…" |
| Session fixation | `req.session.regenerate()` on login and register | evidence: a planted session id is not reused |
| Privilege escalation | Role read from the database on every request; `role` in a request body is ignored | `j3-update.test.js` (student PATCH 403); evidence "Role checked on the server" |
| Reading other users' data | Students' queries are always filtered by their own id; others' tickets give 403 | `j1-browse.test.js`; evidence |
| Leaking internals | Error handler returns JSON only, no stack traces; no `X-Powered-By`; nosniff; frame DENY | `security.test.js`, `j2-submit.test.js` (malformed JSON) |
| Secrets in the repository | `.env` ignored; only documented demo passwords in the seed; `.env.example` has placeholders | repository contents |

---

## 9. Diagnosis

**D1: a defect diagnosed and fixed** ([full write-up](../evidence/diagnosis/D1-npm-install-fails.md)). On a clean Windows machine `npm install` failed while compiling `better-sqlite3` 13.2.0. The first explanation ("this version has no prebuilt binary") fitted the log but was **disproved**: the package does contain prebuilt binaries. Replaying the exact install and changing one variable at a time showed the real cause: **when npm installs from a lockfile it does not see the package's `gypfile: false` flag, so it tries to compile it**. Every clone has a lockfile, so every clean machine would fail. **Fix:** pin 12.11.1, which downloads its binary through an explicit install script. **Before:** `npm ci` exit 1. **After:** `npm ci` exit 0 and 48/48 tests.

**D2: a diagnosis where the first evidence was not enough** ([full write-up](../evidence/diagnosis/D2-seed-exit-255.md)). `npm run seed` exited with code 255 and printed no error. Three explanations fitted: a locked database file (it happened right after stopping the server), the process being killed, or a native crash. Exit code and timing could not tell them apart. **Further evidence needed:** the full output, a seed run while the server definitely holds the file, and the original command repeated with and without its output truncation. Four controlled runs showed the locked-file idea was **wrong** (seeding works with the server running) and that the command's `Select-Object -First 4` had killed the process. The application had no defect; the lesson was to capture the full output and exit code before trusting a failure.

---

## 10. Limitations and open defects

From [`open-defects.md`](../evidence/quality/open-defects.md):

* **OD-1** Not yet tested in Firefox or Safari.
* **OD-2** Accessibility was checked with our own rule script and keyboard testing, not with Lighthouse/axe or a screen reader.
* **OD-3** Sessions are kept in server memory, so a restart logs everyone out (saved data is kept).
* **OD-4** No limit on failed login attempts; needed before any public hosting.
* Single server process and a local SQLite file: suitable for this course's local deployment, not for many simultaneous users.
* Agent accounts exist only through the seed; there is no admin screen to manage users.

---

## 11. Individual contributions

> **To be completed by each team member in their own words.** The course requires every student to explain their own work and one complete cross-layer journey. Do not copy the other member's entry.

| Member | Main responsibilities (layers, files, journeys) | Evidence of own work (commits, documents) |
|---|---|---|
| Ammar Essam Mohamed Ali El Banna (233789) | | |
| Muhammed Tareq Mashhour (230183) | | |

**Use of AI tools.** *Check this statement against the current university and course AI-use rules, and edit it so it is accurate.* An AI coding assistant (Claude, Anthropic) was used on 2026-12-18 to: set up the development environment; replace the `better-sqlite3` version and diagnose the install failure (D1, D2); add the Delete feature and its tests; write the evidence script and evidence files; run the accessibility checks and fix the focus defect; and draft this report and the demo script. Commits made with its help carry a `Co-Authored-By: Claude` line. The team reviewed this work and is responsible for it.

---

## 12. Version and reproduction

1. Commit any last changes, then tag the final version:
   ```powershell
   git tag -a v1.0 -m "Final submission"
   git push origin v1.0
   git rev-parse --short v1.0
   ```
2. Write the tag and the short hash in the table at the top of this report, and make sure both members know them.
3. Reproduce from a clean folder:
   ```powershell
   git clone https://github.com/arsenic21/HelpDesk-Lite-student-support-tickets.git
   cd HelpDesk-Lite-student-support-tickets
   git checkout v1.0
   npm ci
   npm run seed
   npm test
   npm run evidence
   npm start
   ```
