# Evidence

Everything here is reproducible from the repository. Generated files say which command made them, when, and on which commit.

| Folder | Contents | How it is produced |
|---|---|---|
| [`http/`](http/http-contract.md) | HTTP contract for J1, J2, J3, Delete and restart persistence: each request, the response (status, headers, body) and the **stored database rows before and after** | `npm run evidence` |
| [`validation/`](validation/server-validation.md) | Server-side validation (400) and business rules (422), each showing the stored data is **unchanged** after the rejected request | `npm run evidence` |
| [`security/`](security/security-controls.md) | Cookie flags, bcrypt storage, role escalation, session fixation, SQL injection, stored XSS, security headers, CSRF, login error messages | `npm run evidence` |
| [`quality/`](quality/regression-check.md) | Full test runs and the regression check before and after the Delete feature; [accessibility and compatibility checks](quality/accessibility-compatibility.md); [open defects and next actions](quality/open-defects.md) | `npm test`, plus the manual steps listed in each file |
| [`diagnosis/`](diagnosis/) | [D1](diagnosis/D1-npm-install-fails.md): a defect diagnosed and fixed, with before/after logs. [D2](diagnosis/D2-seed-exit-255.md): an insufficient-evidence diagnosis | manual investigation, steps inside each file |
| [`ui/`](ui/README.md) | Screenshots of the running app, each linked to its HTTP evidence | manual (steps listed) |

## Regenerate

```powershell
npm ci
npm test            # 48 automated tests
npm run evidence    # replays every scenario on a temporary database (data/helpdesk.db is not touched)
```

`npm run evidence` exits with code 1 if any check fails, so it also works as a second regression check.

## Summary at the last run

| Evidence | Checks |
|---|---|
| Automated tests (`npm test`) | 48 / 48 pass |
| HTTP contract | 11 / 11 pass |
| Validation and business rules | 11 / 11 pass |
| Security controls | 9 / 9 pass |
