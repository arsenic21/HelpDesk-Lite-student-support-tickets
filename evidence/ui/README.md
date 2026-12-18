# UI evidence

Screenshots from the running app (Claude desktop browser pane, Chromium, 1211×908, 2026-12-18), taken while the Delete journey was checked by hand. Each picture is backed by reproducible HTTP and database evidence in [`../http`](../http/http-contract.md); the rubric says screenshots alone do not count.

| File | What it shows | Matching HTTP evidence |
|---|---|---|
| [01-student-my-tickets.jpg](01-student-my-tickets.jpg) | J1: Sara (student) after login sees only her own 3 tickets, with status, priority and category badges and filters | "J1: a student sees only their own tickets" |
| [02-withdraw-confirmation.jpg](02-withdraw-confirmation.jpg) | Delete: Sara's Open ticket #1 with the in-page confirmation ("This cannot be undone", Yes, withdraw / Cancel) | "Delete: student withdraws their own Open ticket" |
| [03-after-withdraw-list.jpg](03-after-withdraw-list.jpg) | After confirming: a success banner "Ticket #1 was withdrawn and deleted" and the list now shows 2 tickets | same as above (row and history gone, then 404) |

## Manual check steps (to repeat for the demo)

1. `npm run seed`, `npm start`, open http://localhost:3000.
2. Log in as `student1@helpdesk.test` / `Student123!`. **My tickets** shows #1, #2, #3.
3. Open #1 (Open). In the side panel press **Withdraw ticket**, then **Yes, withdraw**. You land on the list with a confirmation and #1 is gone.
4. Open #2 (In Progress). There is no Withdraw panel, because the ticket is no longer Open.

Still to add (accessibility and compatibility step): the agent queue and J3 actions, the phone-width (375 px) layout, keyboard-only navigation, and Lighthouse/axe reports.
