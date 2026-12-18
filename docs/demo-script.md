# HelpDesk Lite: demo script (about 10 minutes)

Two presenters: **A** drives the browser, **B** drives the terminal and explains the server side. Swap roles halfway if both need to show code. Each step says **Do** (what to click or type) and **Say** (the point to make). Every claim is backed by something on screen: the page, the **Network** tab, or a database query.

## Before the demo (5 minutes, not timed)

1. Terminal 1, in the project folder:
   ```powershell
   npm run seed
   npm start
   ```
   Leave it running.
2. Terminal 2, in the same folder: keep this **database query** ready (it lists every ticket as stored):
   ```powershell
   node -e "const D=require('better-sqlite3');console.table(new D('data/helpdesk.db',{readonly:true}).prepare('SELECT id, status, assignee_id, updated_at FROM tickets ORDER BY id').all())"
   ```
3. Chrome → `localhost:3000` → **F12** → **Network** tab, filter **Fetch/XHR**, tick **Preserve log**. Make the window wide enough to show the page and DevTools side by side.
4. Logins (shown in the README): student **Sara** `student1@helpdesk.test` / `Student123!`; agent **Mona** `agent1@helpdesk.test` / `Agent123!`.
5. In the DevTools **Console**, type `allow pasting` and press Enter once. Chrome blocks pasting code into the console until you do this.
6. Optional backup: a recording of a full run, in case the projector or laptop fails.

---

## 1. Introduction (0:00–0:30), B

**Say:** "HelpDesk Lite lets students search a FAQ, submit support tickets and follow them, while support agents work a shared queue. It is a vanilla JavaScript front end, an Express REST API and a SQLite database. We will show the three journeys (browse, submit, update) plus delete, and for each one the HTTP request and the stored data, not just the screen."

## 2. J1 Browse (0:30–1:30), A

**Do:** On **FAQs** (no login), type `password` in the search box, then choose category **IT**.
**Say:** "The list updates as I type. Each change sends `GET /api/faqs?q=password&category=IT`." Point at the request in **Network**: status **200**, JSON response.
**Do:** Click a question to open its answer (it is a `<details>` element: it also opens with Enter).

## 3. J2 Submit (1:30–3:30), A then B

**Do:** Log in as **Sara**. Point out that *My tickets* shows **only her 3 tickets**. Click **New ticket**, then **Submit ticket** with the form empty.
**Say:** "Validation happens on the server. The browser checks are only hints." Point at **Network**: `POST /api/tickets` → **400**, and the response's `details` with one message per field. The page shows each message under its field, and focus jumps to the error summary.

**Do:** Fill in:

* Title `Wi-Fi drops in the library`
* Category **IT**, priority **High**
* Description `Every 10 minutes the connection to MSA-Students drops on the second floor.`

Submit.
**Say:** "**201 Created**, with a `Location` header pointing at the new ticket." The list opens with the new card marked **New** and a confirmation banner.

**B, Do:** Run the **database query**.
**Say:** "Here is the stored row: ticket 6, status **Open**, no assignee yet, with timestamps. The server also wrote a history row in the same transaction."

## 4. J3 Review and update (3:30–6:30), A then B

**Do:** **Log out**, log in as **Mona** (agent). The *Ticket queue* shows all students' tickets. Set the **Assignee** filter to **Unassigned**. Open **#6**.
**Do:** **Assign to me**, then post a reply `We are checking the access point on floor 2.`, then **Move to "In Progress"**, **Move to "Resolved"**, **Move to "Closed"**.
**Say:** "Each step is a `PATCH /api/tickets/6` returning **200**. The status can only move one step at a time, which is why there is only ever one button." Point at the stepper and the **Status history**, which shows who changed what and when.

**B, Do:** Run the **database query**. Ticket 6 is now **Closed**, `assignee_id` is Mona's id, and `updated_at` has moved forward.

**Business rule: no closing without an agent reply.**
**Do:** Open **#4** (Open, no replies). Click **Move to "In Progress"**, then **Move to "Resolved"**. A warning says an agent reply is needed. Click **Move to "Closed"** anyway.
**Say:** "The server refuses with **422**. The request is well formed, but it breaks a business rule." Show the red message and the 422 in **Network**.

**Business rule: no skipping steps.** The page never offers a skip, so we call the API directly.
**Do:** In DevTools **Console**, paste:
```js
fetch('/api/tickets/1', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'Closed' }) }).then(async r => console.log(r.status, await r.json()))
```
**Say:** "**422**: Open can only go to In Progress. The rule is enforced on the server, not just hidden in the page."

## 5. The student sees the result (6:30–7:00), A

**Do:** Log out, log in as **Sara**, open **#6**.
**Say:** "Sara sees the same Closed status and Mona's reply. Both roles read the same stored data."

## 6. Delete: withdraw a ticket (7:00–7:45), A then B

**Do:** Open Sara's **#1** (Open) → **Withdraw ticket** → **Yes, withdraw**.
**Say:** "`DELETE /api/tickets/1` → **204**. Only the owner can do this, and only while the ticket is Open. Its replies and history are deleted with it." Then open **#2** (In Progress): there is no Withdraw option.
**B, Do:** Run the **database query**: ticket 1 is gone.

**Security: role check on the server.**
**Do:** Still as Sara, in the **Console**:
```js
fetch('/api/tickets/2', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'Resolved', role: 'agent' }) }).then(r => console.log(r.status))
```
**Say:** "**403**. The role comes from the database through the session, so sending `role: agent` does nothing."

## 7. Persistence across a restart (7:45–8:30), B

**Do:** Terminal 1: **Ctrl+C**, then `npm start` again. In Chrome, refresh and log in as Sara again.
**Say:** "Ticket 6 and the withdrawal of ticket 1 are still there. Data is in the SQLite file. You have to log in again because sessions are kept in server memory: that is a known limitation (OD-3)."

## 8. Tests and evidence (8:30–9:30), B

**Do:** Terminal 2:
```powershell
npm test
```
**Say:** "48 tests, all passing. They cover positive and negative cases, every business rule and the security controls."
**Do:**
```powershell
npm run evidence
```
**Say:** "This starts the real app on a temporary database and replays every journey over HTTP, recording the request, the response and the stored rows before and after: 31 checks, all passing." Open `evidence/http/http-contract.md` on GitHub to show one entry.

## 9. Wrap-up (9:30–10:00), A or B

**Say:**

* "**Diagnosis:** our install failed on a clean machine. The first explanation was wrong. Controlled experiments showed npm compiles better-sqlite3 13 when installing from a lockfile. We pinned version 12 and proved it with a clean install. That is D1 in `evidence/diagnosis`."
* "**Open defects:** Firefox not yet tested, no screen-reader test, sessions are in memory, and there is no login rate limit. Each has a next action in `open-defects.md`."
* "The submitted version is tag **v1.0**, commit `_______`."

---

## If something goes wrong

| Problem | Fix |
|---|---|
| Port 3000 already in use | Close the other terminal running the app, or run `$env:PORT=3001; npm start` and use `localhost:3001` |
| Tickets look different from this script | Stop the server, `npm run seed`, start it again (the ticket numbers above assume fresh seed data) |
| "Please log in" after a restart | Expected: sessions are in memory. Log in again. |
| The database query says "unable to open database file" | Run it from the project folder (where `package.json` is) |

## Individual defense: be ready to explain

Each member should be able to trace **one journey across every layer** without notes, using the file names. For J2 (submit a ticket):

1. **Event:** `submitTicket()` in `public/js/app.js` reads the form and sets `state.newTicket.submitting`.
2. **Request:** `api.createTicket()` in `public/js/api.js` sends `POST /api/tickets` (JSON + session cookie).
3. **Who is asking:** `loadUser` in `src/middleware/auth.js` loads the user and role from the database; `requireRole('student')`.
4. **Validation:** `validateTicket()` in `src/validation.js` gives 400 with per-field details.
5. **Rule + storage:** the route in `src/routes/tickets.js` counts open tickets (422 if 5) and inserts the ticket and a history row in one transaction, using `?` placeholders.
6. **Response:** 201 + `Location`; the error handler in `src/app.js` turns errors into JSON.
7. **Render:** the state updates (`highlightId`, `flash`), the router shows *My tickets*, `h()` in `public/js/dom.js` builds the cards with text nodes only.

Also be ready for: why a server-side session and not JWT; why `textContent` stops XSS; why 400 vs 422; what `ON DELETE CASCADE` does on withdraw; and how D1 and D2 were diagnosed.
