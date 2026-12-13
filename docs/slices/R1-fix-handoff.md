# R1-fix – Fix pass for the data-integrity review: handoff

- **Date:** 2026-12-13
- **Commit:** `fix: R1-fix data integrity findings`
- **Per-slice plan:** [docs/plans/2026-12-13-r1-fix.md](../plans/2026-12-13-r1-fix.md)

## What was built

All 22 findings of [the R1 review](../reviews/2026-12-13-R1-data-integrity.md) are fixed, each with
a regression test; its "Fix pass" lines say how. The consumer-visible changes:

- A log or `add` input that is not UTF-8 is an error (`encoding-invalid`), never decoded lossily.
- `logged-future` uses the latest date anywhere (UTC + 14 h); `--base` compares with the merge base
  and reports `baseline.commit` in `--json`; an explicit `--base` that cannot run is exit 2.
- `version`/`next_id` must be plain decimal; `status:` without a value is no longer made `open`.
- New entries quote YAML 1.1 look-alikes (`yes`, `12:30`) and use prettier's quote style.
- The writer handles comments at the `-` column, `...` markers and empty `todos` values on other
  lines; `resolve` normalises blank lines per gap; read-back refusals name what differed.
- Lock directory `<tmp>/offscope-<user>/locks` (0700); serialised takeovers; dead temporary files
  are cleaned up; a closed output pipe ends quietly; `todo.yaml` is named, not ignored.

## Deviations from the plan

Spec decisions 21–29. Decided by the user: 21 (F3), 22 (F4), 23 (F20).

## Layout changes

`src/io/process.ts` (`processAlive`, shared by the lock and the temp-file cleanup);
`src/write/errors.ts` (`LayoutError`, re-exported from `layout.ts`); `scripts/test.mjs` (the
`npm test` launcher).

## For the next slices

- `readLogFile` returns `{ text, encoding }`; pass both to `checkLog` (`encoding` set means the
  text is empty and `encoding-invalid` is the only diagnostic). Never read the log with
  `readFileSync(path, 'utf8')`.
- `ValidateInput.today` is now `latestDate` (from `latestDate(ctx.now)`); `add` still writes
  `localDate(ctx.now)`.
- Library messages that may quote the file go through `sanitize()`; values through `show()`.
- `editLog`'s `PlannedEdit.index` marks a new entry, so that a read-back mismatch blames the input.
- `LockOptions.create` is a test seam; `takeOver` is exported for tests.
- Writing tests through the session's tools can turn `\uXXXX` escapes into literal characters
  (it happened again here; lint's `no-irregular-whitespace` caught a byte order mark). Check new
  test files for non-ASCII before the gate.

## Open questions and logged findings

- No open questions.
- Resolved: TODO-2 (F11), TODO-3 (F14). Logged: TODO-4 (the review's property test and a
  failed-replace CLI test), TODO-5 (PowerShell 5.1 pipes damage non-ASCII input – for S6's guide).

## Verification

- Gate green on Windows (Node 26): 549 tests, also run from a working directory spelled `e:\…`.
- The EPIPE test was run against the old `bin.ts` and failed with the stack trace, as expected.
- By hand: the F19 input (control character and a one-space line) is refused naming "finding".
- Not verified: Linux and macOS (the lock directory mode and ownership checks, the
  case-sensitive skips of the F13/F21 tests); CI has still never run (O1).
