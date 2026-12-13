# S2 – Write path: `add`, `resolve`: handoff

- **Date:** 2026-12-13
- **Commit:** `feat: S2 add and resolve`
- **Per-slice plan:** [docs/plans/2026-12-13-s2-add-resolve.md](../plans/2026-12-13-s2-add-resolve.md)

## What was built

- `offscope add [--from <file>]` (`src/commands/add.ts`): one YAML/JSON mapping from stdin or a
  file; `id`/`logged` rejected, `status` defaults to `open`, text trimmed; prints only the id.
- `offscope resolve <id>…` (`src/commands/resolve.ts`): deletes entries, unblocks dependents,
  one stdout line per change; any absent id refuses the whole call.
- `src/commands/write.ts` – `editLog()`, the one sequence both go through: git base → lock → read →
  `checkLog` (errors refuse) → plan → verify (read back + `isDeepStrictEqual` + `checkLog`) →
  re-read (concurrent change refuses) → atomic replace.
- `src/write/` (pure): `lines.ts` (line model, `applyEdits`), `layout.ts` (where entries and fields
  are, from yaml ranges and CST `seq-item-ind` tokens), `serialize.ts` (fixed entry style),
  `add.ts`, `resolve.ts`.
- `src/io/lock.ts` (cross-process lock in `<os tmp>/offscope/locks`), `replaceFile` in
  `src/io/files.ts`, `RefusedError` (exit 1) in `src/io/errors.ts`; `CommandContext.readStdin`.
- `cli.ts`: the two commands; every string option's value is skipped when finding the command name
  (`offscope --from x add` and `--base` before the command now work).

## Deviations from the plan

Spec decisions 12–20. Consumer-visible: free text always `>-`/`|-` (#12, the user's choice);
trimming (#13); baseline errors refuse writes (#14); unsupported layouts refused, not handled (#15,
#16); exit 2 for a malformed `resolve` argument (#18).

## Layout changes

`src/write/` is pure (text in, text out); lock and atomic replace live in `src/io/`, not
`src/write/` as §7 suggests (#19).

## For the next slices

- Any new command that writes the log must go through `editLog()`; never write the file directly.
- The read-back verification is the safety net: if an edit is refused with "would not read back as
  intended", the fix is in `src/write`, not in loosening the check.
- S3's "shares a path" note for `add` belongs in `commands/add.ts` after `editLog()` returns (the
  plan wants it on stderr; stdout must stay only the id).
- `formatDiagnostic()` and `plural()` are exported from `commands/check.ts` for reuse.
- Integration tests pipe stdin through `runCli(args, cwd, env, input)`; stdin is always closed.
- The Write tool of a session may turn `\uXXXX` escapes in test sources into literal characters –
  check with `grep -nP "[^\x00-\x7F]"` (a literal U+202E broke lint once).
- `npm run gate` failed once with all test files reporting "Cannot read properties of undefined
  (reading 'config')" when started from Git Bash; it did not reproduce (Git Bash or PowerShell).

## Open questions and logged findings

- No open questions.
- Logged: TODO-3 (`show()` does not escape double quotes inside quoted values – for R1).

## Verification

- Gate green on Windows (Node 26): 453 tests. Byte-level goldens for `add` (12 layouts) and
  `resolve` (17 layouts), each on LF and generated CRLF; 8 parallel `add` processes → TODO-1…8;
  `init` + `add` output unchanged by `prettier.format` with default options; `git diff` of an `add`
  shows only the `next_id` line and the entry; stale-lock takeover by dead pid and by age.
- By hand: `|+` scalars and aliases next to an edit are refused with the file unchanged; TODO-3 of
  this repo was added with the built CLI (diff: `next_id` line + entry only).
- Not verified: CI on Linux (no remote yet; O1); the Windows rename retry under a real file lock.
