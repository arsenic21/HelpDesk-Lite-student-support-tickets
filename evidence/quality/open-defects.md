# Open defects and next actions

Last updated 2026-12-18. Fixed defects are kept at the bottom for the record.

## Open

| ID | Defect / gap | Impact | Next action | Owner |
|---|---|---|---|---|
| OD-1 | Not yet tested in Firefox (or Safari) | Low: only standard web features are used, but this is unconfirmed | Run the demo steps in Firefox and fill in the compatibility table in [accessibility-compatibility.md](accessibility-compatibility.md) | team |
| OD-2 | Accessibility checked with a project script, not with Lighthouse/axe or a screen reader | Medium: some issues (e.g. reading order for screen readers) may be missed | Run Chrome DevTools → Lighthouse → Accessibility on the 4 main pages and save the reports; try the J2 form with NVDA | team |
| OD-3 | Sessions are stored in server memory | Low: everyone is logged out when the server restarts (tickets and other data are kept) | Accept for a local app (documented in the README). If it is ever hosted, use a persistent session store. | — |
| OD-4 | No limit on failed login attempts | Medium if hosted: passwords can be guessed by brute force | Out of scope for local use. Add rate limiting before any hosting. | — |

## Fixed

| ID | Defect | Fix | Evidence |
|---|---|---|---|
| D1 | `npm install` failed on a clean machine (better-sqlite3 13.2.0 compiled from source when installing from the lockfile) | Pinned better-sqlite3 `^12.11.1` (commit `8ec0f25`) | [diagnosis/D1](../diagnosis/D1-npm-install-fails.md) |
| A11Y-1 | Keyboard focus lost after an agent action or posting a reply | `tabindex="-1"` on the two headings that receive focus | [accessibility-compatibility.md §2](accessibility-compatibility.md#2-keyboard-only-use) |
| DOC-1 | README said `SESSION_SECRET` keeps logins across restarts (not true: sessions are in memory) | README wording corrected | this file, OD-3 |
