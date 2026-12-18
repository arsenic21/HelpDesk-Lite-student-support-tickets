# Accessibility and compatibility checks

Checked 2026-12-18 on the running app (`npm start`, demo data from `npm run seed`) in the Claude desktop browser pane (Chromium engine, the same engine as Google Chrome and Microsoft Edge).

## 1. Automated page audit (16 page states)

A small script run in the browser console checked every page in each role against these rules:

* every form field has a label
* every button and link has an accessible name
* every image has alt text
* no duplicate ids, no positive `tabindex`
* every `aria-describedby` points to an element that exists
* exactly one `h1`, and no skipped heading levels
* `lang` is set, and the `header`, `nav` and `main` landmarks exist
* text contrast meets WCAG 2.1 AA (4.5:1 for normal text, 3:1 for large text)

| Role | Page state | Text elements checked | Issues |
|---|---|---|---|
| anonymous | FAQs | 46 | 0 |
| anonymous | Log in | 16 | 0 |
| anonymous | Log in, after submitting the empty form | 21 | 0 (focus moves to the error summary) |
| anonymous | Register | 17 | 0 |
| student | My tickets | 48 | 0 |
| student | New ticket | 31 | 0 |
| student | New ticket, after submitting it empty | 38 | 0 (3 fields marked `aria-invalid`; focus moves to the error summary) |
| student | Ticket #1 (Open) | 47 | 0 |
| student | Ticket #1, withdraw confirmation open | 49 | 0 (focus moves to the question) |
| student | Ticket #2 (In Progress) | 52 | 0 |
| agent | Ticket queue | 75 | 0 |
| agent | Ticket #1, #2, #5 (three different statuses) | 51 / 59 / 63 | 0 |

**Limit:** this is a rule check written for this project, not a full tool such as Lighthouse or axe, and no screen reader (NVDA/VoiceOver) was used. See open defect OD-2.

## 2. Keyboard-only use

On the agent's ticket page the Tab key was pressed 14 times, recording each focused element:

* Every control is reachable in a sensible order: reply box → Post reply → Assigned to → Save assignee → Assign to me → Move to "In Progress" → (wraps) Skip to main content → logo → FAQs → Ticket queue → Log out → Back to queue.
* Every focused control shows a visible 2.4 px solid amber outline.
* Pressing **Enter** on "Move to In Progress" changes the status and announces "Status changed to In Progress." in the live region.

**Defect found and fixed (A11Y-1):** after that keyboard action, focus was lost (it fell back to `<body>`), so a keyboard or screen-reader user lost their place on the page. Cause: the code moved focus to the "Agent actions" / "Replies" headings, but headings cannot take focus unless they have `tabindex="-1"`. Fix: added `tabindex: '-1'` to those two headings in `public/js/app.js`.

| After… | Focus before the fix | Focus after the fix |
|---|---|---|
| Enter on "Move to …" | `BODY` (lost) | `#act-h` "Agent actions", visible outline |
| Posting a reply with the keyboard | `BODY` (lost) | `#conv-h` "Replies (1)", plus "Reply posted." announced |

`npm test` still passes 48/48 after the fix.

## 3. Narrow and wide layouts

| Width | Pages | Result |
|---|---|---|
| 375 px (phone) | FAQs, Tickets, Ticket detail | No horizontal scrolling (`scrollWidth` = 375). Lists become a single column (343 px). Every control sits inside the screen (e.g. Log out ends at 359 px). No button or field is under 24 px tall. |
| ~1211 px (desktop) | all | 2–3 column ticket grid, two-column detail page (see the [ui screenshots](../ui/README.md)) |

## 4. Browser compatibility

| Browser | Engine | Status |
|---|---|---|
| Chromium (Claude browser pane) | Blink | ✅ all checks above |
| Google Chrome (latest) | Blink | ⬜ to confirm by the team: run the demo steps in [ui/README.md](../ui/README.md) |
| Microsoft Edge (latest) | Blink | ⬜ to confirm by the team |
| Firefox (latest) | Gecko | ⬜ not yet tested: see OD-1 |

The front end uses only standard features that all current browsers support (ES modules, `fetch`, CSS Grid/Flexbox, `<details>`) and no browser-specific APIs.

## How to repeat

1. `npm run seed`, `npm start`, open http://localhost:3000 in Chrome.
2. Press **Tab** through each page: every control must show the amber outline and work with Enter or Space.
3. DevTools (F12) → device toolbar (Ctrl+Shift+M) → 375 px: there must be no sideways scrolling.
4. DevTools → **Lighthouse** → Accessibility → Analyze, on the FAQs, My tickets, New ticket and ticket pages. Save each report in this folder.
