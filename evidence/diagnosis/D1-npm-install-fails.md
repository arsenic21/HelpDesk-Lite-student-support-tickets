# D1: `npm install` fails on a clean Windows machine (diagnosed and fixed)

| | |
|---|---|
| **Status** | Fixed in commit `8ec0f25` (better-sqlite3 pinned to `^12.11.1`) |
| **Found** | 2026-12-18, first setup on a new machine (Windows 11, Node 26.15.1, npm 11.21.3) |
| **Severity** | High: the app cannot be installed, so nothing can be run or graded |
| **Logs** | [before](logs/D1-before-npm-ci-better-sqlite3-13.2.0.log) · [after](logs/D1-after-npm-ci-better-sqlite3-12.11.1.log) |

## 1. Symptom

Following the README (`npm install`) on a machine with no C++ build tools failed while installing `better-sqlite3@13.2.0`:

```text
npm error path ...\node_modules\better-sqlite3
npm error command C:\Windows\system32\cmd.exe /d /s /c node-gyp rebuild
npm error gyp ERR! find Python You need to install the latest version of Python.
npm error gyp ERR! configure error
npm error gyp ERR! not ok
```

npm rolled the install back, so `node_modules` was empty and `npm start`, `npm run seed` and `npm test` could not run.

## 2. First hypothesis, and why it was wrong

**Hypothesis H1:** "better-sqlite3 13.2.0 ships no prebuilt binary, so it must be compiled from C++ source."
It fitted the log (npm ran `node-gyp rebuild`), and `npm view better-sqlite3@13.2.0 scripts` showed no install script that would download a binary.

**Evidence against H1** (gathered while writing this up):

* Installing `better-sqlite3@13.2.0` alone in an empty folder **succeeded** and the module loaded, with no compiler.
* The package contains `prebuilds/win32-x64.node` (and 7 other platforms), and its `package.json` says `"gypfile": false`, meaning "do not run node-gyp".

So binaries do exist. H1 explained the log but not this new evidence, and it was rejected. The log alone was **not enough** to find the cause: it only showed *what* npm ran, not *why*.

## 3. Isolating the cause

The original `package.json` and `package-lock.json` were kept, so the exact failing install could be replayed in a clean folder, then one variable changed at a time:

| Experiment | Lockfile used? | npm ran `node-gyp`? | Result |
|---|---|---|---|
| Original files, `npm ci` | yes | yes | **fails** (reproduced) |
| Only better-sqlite3 13.2.0, fresh lockfile, `npm ci` | yes | yes | **fails** |
| Original `package.json`, no lockfile, `npm install` | no | no | works |
| better-sqlite3 + bcrypt, no lockfile | no | no | works |
| better-sqlite3 + express, no lockfile | no | no | works |

The lockfile entries were compared byte for byte with a freshly generated one: they are identical (same version, URL and integrity hash). So the lockfile is not corrupt. The difference is **whether npm installs from a lockfile at all**.

## 4. Root cause

npm runs `node-gyp rebuild` by default for any package that contains a `binding.gyp` file, unless the package's manifest says `"gypfile": false`.

* When npm resolves a package **from the registry**, it reads the full manifest, sees `gypfile: false`, and skips the build. The bundled prebuilt binary is used.
* When npm installs **from `package-lock.json`** (`npm ci`, or `npm install` when a lockfile exists), it does not have that field (the lockfile does not record it), sees `binding.gyp`, and runs `node-gyp rebuild`. Without Python and Visual Studio C++ tools, that fails.

Our repository ships a lockfile (as it should), so **every clone** hits the failing path. That includes the marker's machine.

## 5. Fix

Pin `better-sqlite3` to `^12.11.1` (commit `8ec0f25`). Version 12 declares an explicit install script, `prebuild-install || node-gyp rebuild --release`, which downloads the matching prebuilt binary and works the same with or without a lockfile. Its API is the same as 13.x for everything this project uses, and it supports Node 20 to 26 (README and `engines` updated to match).

Also recorded in `package.json` → `allowScripts`: npm 11 warns about dependency install scripts that have not been reviewed, and a future release will block them. bcrypt and better-sqlite3 need theirs, so they are approved explicitly.

Alternatives considered:

* Install Python + Visual Studio Build Tools: several GB, admin rights, and every marker would need it too. Rejected.
* Keep 13.2.0 and tell people to delete the lockfile: breaks reproducible installs. Rejected.
* Switch to Node's built-in `node:sqlite`: larger code change, and it is not available on Node 20. Rejected for now.

## 6. Before / after evidence

| | Before (`^13.2.0`) | After (`^12.11.1`, commit `071c6d5`) |
|---|---|---|
| Clean folder, `npm ci` | exit 1, `gyp ERR! not ok` | exit 0, `added 130 packages` |
| `npm test` | cannot run (no node_modules) | **48 / 48 pass** |
| Full log | [D1-before…log](logs/D1-before-npm-ci-better-sqlite3-13.2.0.log) | [D1-after…log](logs/D1-after-npm-ci-better-sqlite3-12.11.1.log) |

## 7. How to reproduce

```powershell
# before: in an empty folder, with the old dependency (no C++ tools installed)
npm init -y
npm install better-sqlite3@13.2.0   # works: no lockfile yet
Remove-Item -Recurse node_modules
npm ci                              # fails: installs from the lockfile and runs node-gyp

# after: a clean clone of the repository
npm ci
npm test
```

## 8. Lessons

* A log shows what a tool did, not why. Test the explanation against new evidence before accepting it.
* "Works on my machine" can hide this kind of defect: it only appears on a clean machine and only when installing from the lockfile. The setup instructions are now tested with `npm ci` in a clean folder.
