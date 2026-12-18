# D2: `npm run seed` exits with code 255 and prints no error (insufficient-evidence diagnosis)

| | |
|---|---|
| **Status** | Resolved: not an application defect. Kept as the insufficient-evidence case. |
| **Seen** | 2026-12-18, while restarting the app after adding the Delete feature |
| **Environment** | Windows 11, PowerShell 5.1, Node 26.15.1, npm 11.21.3 |

## 1. What was observed

The server had just been stopped, and the database was reset with this command:

```powershell
npm run seed 2>&1 | Select-Object -First 4
```

The full output was:

```text
> helpdesk-lite@1.0.0 seed
> node scripts/seed.js
```

The exit code was **255**. There was no error message, no stack trace and no "Seeded …" line. Running `node scripts/seed.js` straight afterwards worked normally.

## 2. Why this evidence was not enough

An exit code with no message cannot identify a cause. At least three explanations fitted what we saw:

| Hypothesis | Fits the evidence because… |
|---|---|
| **H1: the database file was still locked** by the server that had just been stopped | the failure came right after stopping the server, and the retry a moment later worked |
| **H2: the process was killed from outside** | no error was printed at all, and 255 is how Windows reports exit code -1, which normally means terminated rather than crashed |
| **H3: a crash in the native SQLite module** | native crashes can exit without a JavaScript stack trace |

The first idea was H1, because of the timing. But nothing in the evidence could tell the three apart: the output had no error text, and the retry could not show what was different the first time.

## 3. Further evidence needed

To decide, we needed:

1. **The complete output**, not a truncated view: did the script print an error that was simply not shown?
2. **The seed run while the server is definitely holding the same database file** (tests H1 directly).
3. **The exact original command run again under controlled conditions** (temporary database, no server), with and without the `Select-Object -First 4` part (tests H2).
4. Whether the database had been changed by the failed run. A killed process would stop before seeding; a lock error would happen while writing.

## 4. Evidence collected

| # | Experiment | Exit code | Observation |
|---|---|---|---|
| E1 | Server **running** on `data/helpdesk.db`, then `node scripts/seed.js` on the same file, full output | **0** | `Seeded …` printed, all 8 lines shown |
| E2 | The original command `npm run seed 2>&1 \| Select-Object -First 4`, temporary DB, no server | **-1 (255)** | Same 4 lines as the incident; **the database file was never created** |
| E3 | Same as E2 **without** `Select-Object` | **0** | 12 lines, seeded normally |
| E4 | `node scripts/seed.js 2>&1 \| Select-Object -First 2` | **-1 (255)** | Killed after 2 lines |

## 5. Conclusion

* **H1 is false.** The seed succeeds while the server holds the same file (E1). SQLite in WAL mode lets a second connection write, and the server was idle.
* **H3 is not supported.** The same script exits 0 every time it is not cut off (E1, E3).
* **H2 is confirmed.** `Select-Object -First N` stops the pipeline as soon as it has N lines, and PowerShell then terminates the program that is still running. That gives exit code -1 (shown as 255) and no error message. E2 reproduces the incident exactly, and because no database was created, the script was killed before it reached the seeding code.

The "failure" came from how the command was run (the output truncation), not from the application. No code change was needed.

## 6. What we changed

* When checking a script's result, capture the **full output and the exit code** first (`node scripts/seed.js; $LASTEXITCODE`), and only shorten the output afterwards.
* Recorded as a known pitfall for the team: in PowerShell, `Select-Object -First` / `-Last` on a running program can change its exit code. Use `Tee-Object` or save the output to a file instead.

## 7. Lesson

Timing ("it failed right after we stopped the server") suggested a cause, but timing is not evidence of cause. Only a controlled experiment that changed one thing at a time (E1–E4) could separate the hypotheses.
