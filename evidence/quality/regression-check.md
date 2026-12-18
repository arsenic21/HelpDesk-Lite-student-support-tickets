# Regression check: adding the Delete feature

**Question:** did adding `DELETE /api/tickets/:id` (commit `071c6d5`) break anything that worked before?

**Method:** run the full automated suite at the commit just before the change (`960505a`) and at the current version, then compare the list of passing tests by name.

| Version | Tests | Pass | Fail | Raw output |
|---|---|---|---|---|
| `960505a` (before Delete) | 43 | 43 | 0 | [test-run-before-delete-960505a.txt](test-run-before-delete-960505a.txt) |
| current (with Delete) | 48 | 48 | 0 | [test-run-current.txt](test-run-current.txt) |

**Comparison** (passing test names, timings removed, `diff before after`):

```diff
+   ✔ bad id 400, unknown id 404, non-JSON request 415 (CSRF defence)
+   ✔ business rule: a ticket that is no longer Open cannot be withdrawn (422) and is kept
+   ✔ only the owner may withdraw: other student 403, agent 403, anonymous 401; ticket unchanged
+   ✔ owner withdraws an Open ticket: 204, and the ticket, its replies and history are gone from the database
+   ✔ withdrawing a ticket frees a slot under the 5 open-ticket limit
```

No line is removed: all 43 earlier tests still pass, and the only change is the 5 new Delete tests.

**Result:** no regression. The HTTP-level evidence (`npm run evidence`) was also re-run after the change and all 31 scenario checks pass.

## How to reproduce

```powershell
git switch --detach 960505a
npm test
git switch main
npm test
```

## When to repeat this

Before every commit that changes `src/` or `public/`, run `npm test` and `npm run evidence`. Both must pass with no failures before the change is pushed.
