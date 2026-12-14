# R2-fix – Fix pass for the read-side review: handoff

- **Date:** 2026-12-14
- **Commit:** `fix: R2-fix read side, html and history findings`
- **Per-slice plan:** [docs/plans/2026-12-14-r2-fix.md](../plans/2026-12-14-r2-fix.md)

## What was built

All 14 findings of [the R2 review](../reviews/2026-12-14-R2-read-side.md) are handled; its "Fix
pass" lines say how. F4 is documented, not changed in code (the user's decision). The
consumer-visible changes:

- The history read and `related` never make git fetch (`GIT_NO_LAZY_FETCH=1`, git 2.45+); a
  partial clone's history is incomplete, with `missing` and a note. `check --base` may fetch.
- The view model's `history` has two new keys, `missing` and `shallow`.
- `related` respells an existing path in another case; `related ""` is exit 2.
- `check --json` is ASCII like every other JSON output; `render -o .` names `.`.
- `view` opens pages under non-ASCII directories on Windows.
- Page: filter note counts only log entries; selected areas stay visible across tabs; `area` is
  repeated in the hash; control borders 3:1, empty chips muted, a hidden `h2` per tab; long ids
  and file names fit.

## Deviations from the plan

Spec decisions 59–66. Decided by the user: 59 (F2), 61 (F4), 62 (F9).

## Layout changes

None. New: `test/unit/style.test.ts` (contrast and layout rules read from `style.css`).

## For the next slices

- `readGitHistory(file, onBlob)` hands each distinct blob to a callback and keeps no bytes;
  `buildHistory` takes `versions` (parsed with one shared `VersionCache`), not texts. Old
  versions share their unchanged `LenientEntry` objects: never mutate one.
- `GIT_ENV` (`src/io/history.ts`) is the environment for git on the read side; `readBaseVersion`
  deliberately uses the plain environment.
- `historyNotes` keys off `shallow` and `missing`, not `complete`.
- Correction to the S5 note: the case "branch forked before a rename" was *not* in the spec; it is
  now, under "Renames", with the rename-delete-re-add limit.
- S6 hook: `related` now needs a non-empty path; a path from the session is respelled only below
  the root (TODO-9 for macOS above it).
- Colours of controls go through `--control-border`; `style.test.ts` fails if a theme change drops
  a pair below 4.5:1 (text) or 3:1 (boundaries).

## Open questions and logged findings

- No open questions. TODO-4 stays open (outside this review's scope).
- Resolved: TODO-6 (F13), TODO-8 (F12). Logged: TODO-9 (macOS: directories above the root in
  another case count as outside).

## Verification

- Gate green on Windows (Node 26, git 2.48): 875 tests.
- By hand: `view` from a directory `José dir` opened the page in Chrome; Chromium over loopback
  HTTP at 390 px (no horizontal scroll, long `--file` path) and 1280 px (`FINDING-123456` does not
  reach its title); 3,000 commits of a 79 KB log, old and new build: 1,116 → 292 MB peak, 5.1 →
  4.1 s, identical output.
- Not verified: Linux and macOS (CI has never run, O1); git older than 2.45 (the partial-clone
  test skips there); a screen reader.
