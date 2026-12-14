# R3-fix – Fix pass for the plugin, packaging and project review: handoff

- **Date:** 2026-12-14
- **Commit:** `fix: R3-fix plugin, packaging and project findings`
- **Per-slice plan:** [docs/plans/2026-12-14-r3-fix.md](../plans/2026-12-14-r3-fix.md)

## What was built

All 14 findings of [the R3 review](../reviews/2026-12-14-R3-plugin-packaging-project.md) are
handled; its "Fix pass" lines say how. F1 was the user's decision (recorded, nothing changed); F8
is documented, not guarded; F13.6 and F13.8 are rejected as cosmetic. The consumer-visible changes:

- Hook: an edit of `todo.yaml` that is really `TODO.yaml` is checked; an edit that emptied the
  log or removed both marker keys is checked when `HEAD` had a marker; at most 20 errors and 20
  notice entries, then a count; the notice record is per agent within a session.
- The bundle is 684 kB (zod imported as a namespace).
- The log skill's description starts with "Only for a repository with an offscope TODO.yaml".
- The internal-error message names the issue tracker.
- `plugin.json` has `icon`; `prepublishOnly` checks `CHANGELOG.md`.
- README: a PowerShell variant of the quick start's `add`; `render --all` in the command table.

## Deviations from the plan

Spec decisions 85–92. Decided by the user: 85 (F1), 86 (F3), 88 (F7), 89 (F5).

## Layout changes

None. New: `scripts/check-changelog.mjs` (+ `.d.mts`), `test/unit/cli.test.ts`,
`test/unit/changelog.test.ts`, `test/unit/write-property.test.ts`,
`test/integration/replace-failure.test.ts`.

## For the next steps

- **P (the user):** `npm publish` now refuses while `CHANGELOG.md` says "0.1.0 – unreleased" –
  set the date first. The trusted publisher can only be configured once the package exists; a new
  one allows only `npm stage publish` until "allow `npm publish`" is ticked, and expires unless it
  publishes within 2 days.
- The icon commit `8200c3f` (outside the step sequence) resolved TODO-12; since then the package
  has 12 files (the S7 note's 11 files / 242 kB are of their day).
- Hook limits live in `HOOK_LIST_LIMIT` (`src/core/hook.ts`); record keys go through `noticeKey`.
- `checkEditedLog` now takes a path and reads the file itself; the baseline read decides whether
  an unmarked file is a log, so a foreign `TODO.yaml` costs a few git calls per edit.
- The property test is seeded: a failing seed is reproducible as is; widen `SEEDS` to search more.
- `replace-failure.test.ts` relies on a read-only file refusing a rename on Windows (about 1.4 s
  of retries per run) and a read-only directory on POSIX; the POSIX half has not run yet.

## Open questions and logged findings

- No open questions.
- Resolved: TODO-1 (F5), TODO-4 (F9), TODO-10 (F6), TODO-11 (F10). TODO-9 rewritten (F12), still
  open. Nothing new logged.

## Verification

- Gate green on Windows (Node 26): 967 tests.
- By hand: a 300-error log edited → 42 lines, 2,609 characters on stderr (was 69,152); Node 20.12
  runs the new bundle (`--version`, `check`, `list`, both hook events); the README's `add --from`
  snippet in Windows PowerShell 5.1; `claude plugin validate .` passes with only the known
  root-`CLAUDE.md` warning; `node scripts/check-changelog.mjs` fails on today's changelog.
- Not verified: Linux and macOS (CI has never run); a real Claude Code session with a subagent
  (whether `session_id` is shared – the per-agent key is correct either way); `paths` in a skill.
