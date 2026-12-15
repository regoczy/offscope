# PF-fix – Fix pass for the plugin-first onboarding review: handoff

- **Date:** 2026-12-15
- **Commit:** `fix: PF-fix plugin-first onboarding findings`
- **Per-step plan:** the review document itself,
  [2026-12-15-PF-review-plugin-first-onboarding.md](../reviews/2026-12-15-PF-review-plugin-first-onboarding.md)

## What was built

All 9 findings are fixed; the review's "Fix pass" lines say how. The user decided F2 (refuse),
F3.3 (fill an empty rule file), F4 (check and note) and F9 (`docs/setup.md`). Consumer-visible:

- `/offscope:init` step 5: after exit 0, the session that ran it follows the log skill from then on.
- `init --claude` refuses in a directory without a log and without `.git` when the nearest log
  above is an offscope log; notes the errors of an existing log; refuses a non-UTF-8 `TODO.yaml`
  in the words of `check`; fills an empty rule file; fails (exit 2) on a non-file at the rule
  file's path; names the directory (and the file in its way) that could not be created.
- `init` and `init --claude` create new files atomically (`createFile` in `src/io/files.ts`).
- An empty one-line `enabledPlugins` object gets its parent's separators.
- The guide, the log skill and the HTML copy prompt name `npx --yes offscope`; `guide --help`
  points Claude Code at `init --claude`.
- `docs/setup.md`: "Claude Code before 2.1.292", linked from the README.

## Deviations from the plan

Spec decisions 109–114. Decided by the user: 109 (F2), 110 (F4), 112 (F3.3), 114 (F9).

## Layout changes

None.

## For the next steps

- **PF-P (the user):** unchanged – set the date in `CHANGELOG.md`, tag, push. `CHANGELOG.md` was
  not touched: its 0.2.0 section describes `init --claude` in general terms, which still hold.
- `createFile` leaves a temporary file only when the process is killed between writing and
  linking; the next `createFile` or `replaceFile` on that path removes it (`removeLeftovers`).
- The anchor `#claude-code-before-21292` in `docs/setup.md` is GitHub's slug; renaming the
  heading breaks the README's link (not tested).

## Open questions and logged findings

- No open questions. Nothing logged; TODO-16 (named by the hook for `docs/spec.md`) is unrelated.

## Verification

- Gate green on Windows (Node 26).
- By hand with the built CLI: the F2 refusal in a subdirectory; `guide --help`.
- Not verified: Linux and macOS (the `.claude/rules`-is-a-file test expects the same message there;
  CI will tell); a write that fails half-way (only the success path and an existing path are
  tested); the hard-link fallback on a file system without hard links; a real Claude Code session
  for F1.
