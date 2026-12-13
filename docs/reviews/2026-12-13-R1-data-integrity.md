# R1 – Review: data integrity (S1–S2)

- **Date:** 2026-12-13
- **Step:** R1 of the [master plan](../plans/2026-12-13-OFFSCOPE_MASTER_PLAN.md#r1--review-data-integrity-s1s2)
- **Addressed to:** the fresh session that runs R1-fix. The user may veto findings before that by
  editing this document.
- **Result:** 22 findings – 1 high, 5 medium, 16 low. No case was found in which `add` or `resolve`
  writes a log that reads back differently from what was intended; the read-back verification
  (spec decision 15) held under every attack. The high finding is about bytes *outside* the parsed
  value.

## How to use this document (R1-fix)

1. Read the "Review steps" section of the master plan and `docs/reviews/README.md`, then this file.
2. **Run the gate from a working directory spelled with an upper-case drive letter** until F6 is
   fixed: use the PowerShell tool, or in Git Bash `cd` into the repository with a capital drive
   letter (`cd /C/…`) first. From a directory spelled `c:\…` every test file fails before a single
   test runs. That is F6, not a broken checkout.
3. For every finding: fix it with a regression test, or record under its **Fix pass** line why it
   is not fixed – *rejected* (with the reason) or *deferred* (with the id of the `TODO.yaml` entry).
4. F3, F4 and F20 change behaviour that the plan or the spec defines. The user decided all three
   on 2026-12-13: option (a) in each case. Implement that option and record it in the spec's
   decisions table; the other options are kept below for the record only.
5. Two findings are already entries of this repository's `TODO.yaml`: F11 is TODO-2 and F14 is
   TODO-3. Fixing them means `node dist/offscope.mjs resolve TODO-2 TODO-3` in the same change.
6. Every behaviour change needs its line in `docs/spec.md`; a new diagnostic code needs a row in
   the spec's diagnostics table (a test enforces it).

Suggested order: F6 first (it makes the gate usable from any shell), then F1–F5, then the low
findings. F2, F7, F15 and F16 all live in `src/write/` and are best done together.

## Scope

- Slices S1 and S2: commits `269e4c4` (S1) and `2444389` (S2), reviewed at `2444389`.
- Everything that validates or rewrites a log file: `src/core`, `src/write`, `src/io`,
  `src/commands`, `src/cli.ts`, `src/bin.ts`, and the tests in `test/`.
- Reviewed against `docs/spec.md`, the master plan (§1–§10, S1, S2, R1) and `CLAUDE.md`.

## Verification

All experiments ran on Windows 11 with Node 26 and git 2.48, against `dist/offscope.mjs` built
from `2444389`, in temporary directories outside the repository.

**Verified**

- The gate: green from PowerShell (453 tests, self-check ok); red from a lower-case drive letter
  (F6).
- All source files of the scope were read in full; the tests were read for what they assert.
- Hostile YAML through `check`: duplicate keys, tab indentation, several documents, a non-mapping
  root, an alias bomb (stopped at 100 expansions), merge keys, flow-style entries, unknown tags,
  directives, 20 000 levels of nesting, a UTF-16 file, a byte order mark, binary content. Each ends
  in a diagnostic or a one-line message, except where a finding says otherwise.
- Ids and numbers: leading zeros, numbers beyond 2^53, other prefixes, `next_id` at 2^53 − 1 (`add`
  refuses cleanly), hexadecimal and exponent spellings (F17).
- Byte preservation: a randomised property test of the pure writer – 16 000 generated logs (LF and
  CRLF, with and without a byte order mark and a final newline, three indentation styles, block
  and flow `blocked_by`, comments before, between, inside and after entries, 0–2 blank lines
  between entries), each with a random `resolve` followed by an `add`. Checked: the result reads
  back as intended, line endings and the byte order mark stay, every result line that is not a
  rewritten one comes from the original in order, comments outside deleted entries survive. The
  deviations found are F2 and F16.
- New-entry serialisation: 40 000 `add` inputs built from awkward fragments (YAML indicators,
  quotes, control characters, long words, runs of spaces, Unicode line separators, lone
  surrogates). No input produced a wrong write; one class is refused (F19).
- Concurrency: 12 and 40 parallel `add` processes on one log, 35 rounds, with and without a stale
  lock of a dead process in place. No duplicate id, no lost entry, no leftover lock or temporary
  file. One spurious failure (F8).
- Atomicity: `add` while another process holds the log open without sharing write access
  (Windows). The rename is retried for about 1.5 s, then the command fails with
  `cannot write TODO.yaml: permission denied; it is unchanged.` (exit 2); the log is unchanged and
  no temporary file is left. The S2 handoff listed this as not verified.
- Git: no repository, an untracked file, a repository without commits, detached HEAD, a shallow
  clone (`--depth 1`), a log in a subdirectory, directory names with spaces and non-ASCII
  characters, a differently spelled working directory on a case-insensitive file system, an
  unresolvable `--base`. All behave as the spec says, apart from F4 and F13.
- Binary planting: a `git.exe` placed in the log file's directory was **not** executed in place
  of git (Node 26).
- Dates: `add` and `check` under different `TZ` values (F3).
- Size: `check` on 5 000 entries takes 0.9 s and on 50 000 entries 6.6 s; `add` takes 2.5 s and
  22 s, `resolve` 27 s on 50 000. The last two are close to the 30 s after which a lock counts as
  stale. Realistic logs are far smaller; this is noted, not a finding.
- Tests: the byte-level goldens of `test/unit/write-add.test.ts` and `write-resolve.test.ts` are
  written by hand and do not call the code under test to build their expectations; the validation
  table asserts codes and subjects per rule. The tests assert behaviour. What they do not cover is
  listed under each finding.

**Not verified**

- Linux and macOS: nothing ran there. F10 is derived from the code only. Node 22 and 24 were not
  run; CI has never run (no remote yet, open point O1).
- Durability after a power loss, a log reached through a symbolic link, network file systems,
  file names in decomposed Unicode form on macOS.
- The lock takeover race of F9 was not reproduced.

## Findings

| Id | Severity | Summary |
|---|---|---|
| F1 | high | Editing a log that is not valid UTF-8 silently rewrites bytes outside the edit |
| F2 | medium | A comment at the column of the list's `-` after the last item makes `add` and `resolve` refuse the file |
| F3 | medium | `logged-future` fails valid entries across time zones |
| F4 | medium | `--base <ref>` reports false errors when the ref is ahead of the checked-out commit |
| F5 | medium | Text from the file reaches the terminal unescaped through `yaml-invalid` |
| F6 | medium | The gate fails when the working directory is spelled with a lower-case drive letter |
| F7 | low | Internal error "overlapping edits" when an empty `todos` value is not on the key's line |
| F8 | low | Spurious "cannot create the lock file" on Windows under contention |
| F9 | low | A stale-lock takeover can let two processes hold the lock |
| F10 | low | The lock directory is shared between users of one machine |
| F11 | low | Stack overflow on a long `blocked_by` chain (TODO-2) |
| F12 | low | Stack trace when the reader of stdout closes the pipe |
| F13 | low | The git baseline is skipped silently in two cases where the user asked for it |
| F14 | low | Quoted values in messages do not escape quotes and backslashes (TODO-3) |
| F15 | low | A document end marker `...` is deleted by `resolve` and blocks `add` |
| F16 | low | Blank lines and the final newline after `resolve` when a comment sits between deleted entries |
| F17 | low | `check` accepts number spellings that the writer refuses or that the spec excludes |
| F18 | low | `add` turns `status:` without a value into `open` |
| F19 | low | The style promises for a new entry do not hold for some inputs |
| F20 | low | Plain scalars that YAML 1.1 readers do not read as text |
| F21 | low | `init` and `check` disagree about a differently cased `todo.yaml` |
| F22 | low | Atomic replace: a single `writeSync` call, and temporary files after a kill |

"Established" is one of: **reproduced** (the behaviour was observed), **confirmed by reading**,
**plausible** (derived, not observed).

---

### F1 – Editing a log that is not valid UTF-8 silently rewrites bytes outside the edit

- **Severity:** high
- **Where:** `src/io/files.ts:22` (read), `src/io/files.ts:53` (write), `src/commands/write.ts:87`
  (the "did the file change" comparison), `src/bin.ts:12` (standard input)
- **Established:** reproduced

The log is read with `readFileSync(path, 'utf8')`, which replaces every byte sequence that is not
valid UTF-8 with U+FFFD, and the edited string is written back as UTF-8. A log with a Latin-1 byte
in a comment passes `check`; the next `add` or `resolve` then replaces that byte with `EF BF BD` –
in a line the edit never touched, without a message. The original character cannot be recovered
from the file.

```
printf '# caf\xe9\nversion: 1\nnext_id: 1\ntodos: []\n' > TODO.yaml
offscope check        # ok
offscope add < entry  # exit 0; the comment now holds EF BF BD instead of E9
```

This is not exotic on Windows: the header that `init` writes contains `·` (U+00B7), so any tool
that saves the file in the ANSI code page (Windows PowerShell 5.1 `Set-Content`, older editors)
produces exactly such a file. The spec promises "every other byte stays as it is" and that the
file is UTF-8, but nothing enforces the second. The same lossy decoding applies to the entry read
from standard input or `--from`: invalid bytes are stored as U+FFFD.

A UTF-16 file is refused, but with a misleading `root-not-mapping` message that quotes mojibake.

**Fix direction:** read bytes, decode strictly (a fatal `TextDecoder` that keeps the byte order
mark – verify the options against the Node documentation), and treat a failure as an error:
`check` reports a file-level diagnostic (a new code, for example `encoding-invalid`, rule 1, with a
remedy "save the file as UTF-8"; detect a UTF-16 byte order mark and say so), so `add` and
`resolve` refuse through the existing "log has errors" path. Decode the `add` input strictly too
and refuse invalid input. The pure core keeps taking a string; the adapter in `src/io` decides.
Regression tests: a log with a lone `0xE9` in a comment (check fails, `add` leaves the bytes
unchanged), a UTF-16 log, an `add` input with an invalid byte.

**Fix pass:** fixed. The log and the `add` input are decoded strictly (`decodeUtf8` in `src/io/files.ts`, a fatal `TextDecoder` that keeps the byte order mark); a log that is not UTF-8 gets the new file-level diagnostic `encoding-invalid` (rule 1, with the line of the first bad byte, or "UTF-16" for a UTF-16 byte order mark), so `add` and `resolve` refuse through the "log has errors" path; invalid `add` input is refused (exit 1). Spec decision 24. Tests: `check` with a lone `0xE9` and a UTF-16 log, `add` leaving such a log byte-for-byte unchanged, invalid `add` input, a byte order mark kept by `add`.

---

### F2 – A comment at the column of the list's `-` after the last item makes `add` and `resolve` refuse the file

- **Severity:** medium
- **Where:** `src/write/layout.ts:106-114` (`dashOffsets`, the throw at line 111); callers
  `src/write/layout.ts:117`, `src/write/add.ts:105`, `src/write/resolve.ts:145`
- **Established:** reproduced

```yaml
todos:
  - id: TODO-1
    …
    logged: 2026-12-01
  # a comment at the column of the "-"
```

`check` accepts this file. Every `add` and every `resolve` on it fails with
`cannot edit TODO.yaml safely: a list item has no "-".` (exit 1). The yaml CST gives the block
sequence a last item that holds only the comment; `dashOffsets` expects a `-` in every item. The
same happens with a blank line before the comment, and for a comment at the end of a list inside
an entry:

```yaml
    files:
      - a.ts
      # more to come
    finding: …
```

Here `add` fails although it does not touch that entry (`entryStyle` inspects the first nested
list it finds). A comment at column 0 or at the field column does not trigger it, which is why the
golden tests pass.

`resolve` produces this state itself: resolving the **last** entry keeps a comment that stood
above it (by design, spec decision 16), which is then a trailing comment at the `-` column – the
next `add` is refused. Resolving every entry in such a file also leaves the comment indented under
`todos: []`.

**Fix direction:** in `dashOffsets`, skip CST items that have no `-` and no value (check the yaml
CST documentation for the exact shape), and keep the count check against `seq.items`. Then such a
comment lies after the last entry's region, and `add` inserts before it, as the spec says for
comments after the list. Regression tests (LF and CRLF goldens): `add` and `resolve` with a
trailing comment at the `-` column, with and without a blank line before it; a trailing comment
inside `files` and inside a block `blocked_by`; `resolve` of the last entry followed by `add`.

**Fix pass:** fixed. `dashOffsets` skips CST items without a `-` and without a value; such a comment now lies after the last entry, and `add` inserts before it. Goldens (LF and CRLF): a trailing comment at the `-` column with and without a blank line, at the end of `files` and of a block `blocked_by`, `resolve` of the last entry before such a comment, and `resolve` of the last entry followed by `add`.

---

### F3 – `logged-future` fails valid entries across time zones

- **Severity:** medium – **decided by the user (2026-12-13): option (a)**; the rule comes from
  plan §5 rule 7
- **Where:** `src/core/validate.ts:440`; "today" from `src/commands/check.ts:36` and
  `src/commands/write.ts:51` via `src/core/dates.ts:18`
- **Established:** reproduced

`add` writes the local date; `check` compares it with the local date of whoever runs it. An entry
added where the next day has already begun is "in the future" everywhere else:

```
TZ=Pacific/Kiritimati offscope add < entry   # logged: 2026-12-14
TZ=UTC offscope check                        # error … "logged" is 2026-12-14, which is after
                                             # today (2026-12-13, local date). [logged-future]
```

A developer in UTC+10 who logs a finding in the morning and pushes gets a red CI job (runners use
UTC), and until the date catches up every `add` and `resolve` of colleagues further west is
refused, because the log "has errors". Two calendar dates can be valid at the same instant, and
with UTC−12 three.

**Options:** (a) report `logged-future` only when the date is later than the latest calendar date
that exists anywhere at that instant – the UTC date of now + 14 hours. A typo such as `2027-…`
is still caught; a real entry never fails. (b) Make `logged-future` a warning. (c) Keep it and
document the limitation.

**Decision:** (a), accepted by the user. The command computes the bound from `ctx.now` and
passes it into the core next to `today`, so the core stays pure; the message says "after today's
date anywhere (2026-12-14)". Spec rule 7 and the diagnostics table change; add a decisions-table
line.
Regression tests: an entry dated tomorrow relative to `today` but not after the bound passes; one
day later fails; an integration test that runs `add` and `check` with different `TZ` values.

**Fix pass:** fixed with option (a). `latestDate(now)` (`src/core/dates.ts`) is the UTC date 14 hours later; the core takes it instead of `today`. Spec rule 7, diagnostics table, decision 21. Tests: `latestDate` around the boundary, an entry on the bound passes and one day later fails, and `add` under `TZ=Pacific/Kiritimati` followed by `check --strict` under `TZ=Etc/GMT+12`.

---

### F4 – `--base <ref>` reports false errors when the ref is ahead of the checked-out commit

- **Severity:** medium – **decided by the user (2026-12-13): option (a)**; the rule comes from
  plan §5 rule 9 ("CI can pass the target branch")
- **Where:** `src/io/git.ts:54-66` (the base is the tip of the ref), `src/core/baseline.ts:43`
  and `src/core/baseline.ts:58`
- **Established:** reproduced

The baseline compares the file with the tip of `<ref>`. When the target branch has moved on since
the feature branch was cut, the feature branch looks as if it had undone that progress:

```
main:     adds TODO-3 (next_id 4), resolves TODO-1
feature:  cut before that; touches no log entry
on feature:  offscope check --base main
  error: next_id is 3, lower than 4 at main - next_id only ever increases. [baseline-next-id-lowered]
  error TODO-1: this id is below next_id (4) at main but is not in the file at main … [baseline-id-reused]
```

Both errors are false: the branch is behind, not wrong. GitHub's `pull_request` runs happen to
check out a merge commit and are not affected, but a job that checks out the branch head (other CI
systems, `push` builds of feature branches, a local run before opening a pull request) fails
whenever the target branch received a log change.

**Options:** (a) compare with the merge base: resolve `git merge-base <ref> HEAD` and read the
file there; no merge base (unrelated histories, a shallow clone that lacks it) is the same usage
error as an unresolvable ref, with the same "fetch more history" hint. (b) Keep the tip and
document that `--base` must name an ancestor of the checked-out commit.

**Decision:** (a), accepted by the user. `--json` should report the commit that was used. The
default (`HEAD`) is unchanged. Regression test: the scenario above in a temporary repository
passes; a lowered `next_id` on the feature branch itself still fails; a ref without a merge base
is exit 2.

**Fix pass:** fixed with option (a). An explicit `--base` reads the file at `git merge-base <ref> HEAD`; no merge base is a usage error with the fetch hint; messages say "at the merge base with main"; `--json` reports the commit used (`baseline.commit`). Spec decision 22. Tests: the scenario above passes, a `next_id` lowered on the branch itself still fails, a ref with unrelated history is exit 2.

---

### F5 – Text from the file reaches the terminal unescaped through `yaml-invalid`

- **Severity:** medium
- **Where:** `src/core/validate.ts:713`, `src/core/document.ts:40` and `:48`;
  `src/commands/add.ts:32`
- **Established:** reproduced

The spec says that messages are single-line ASCII and that "hostile entry text cannot reach the
terminal". Values pass through `show()`, but the yaml library's error message is copied as it is,
and several of its messages quote the source. A log that contains

```
x: >␛[2J␛[31mPWN
```

(`␛` is the byte `0x1B`) makes `check` print
`… Block scalar header includes extra characters: >␛[2J␛[31mPWN. [yaml-invalid]` with the raw
escape sequences on stderr – here "clear the screen, switch to red". Non-ASCII text passes the
same way. `add` prints the library message of an invalid input unescaped too. `--json` output is
not affected (JSON escapes control characters). This matters more once the S6 hook forwards
diagnostics to the agent.

Related, same lines: when the alias limit is exceeded the message reads
`the file is not valid YAML: ReferenceError: Excessive alias count indicates a resource exhaustion attack.`
with the remedy "Fix the YAML syntax at that line" although there is no line.

**Fix direction:** one sanitising function in `src/core/diagnostics.ts` (the escaping of `show()`
without the quotes and with a length limit), applied to every library message – in `parseLog`,
so that `validateLog`, `readBase` and `add` all get it. Give the alias-limit case its own wording.
Extend the existing test "keeps messages and remedies on one ASCII line, also for hostile values"
to a document that fails to parse, and add the `add` input case.

**Fix pass:** fixed. `sanitize()` in `src/core/diagnostics.ts` (the escaping of `show()` without the quotes, at most 200 characters) is applied to every parser message in `parseLog`, so `check`, `readBase` and `add` all get it. The alias limit has its own message and a remedy without "at that line". Tests: the hostile-message test now includes a document that fails to parse with escape sequences; the alias case; the `add` input case.

---

### F6 – The gate fails when the working directory is spelled with a lower-case drive letter

- **Severity:** medium (it blocks the "gate green before a step starts" rule for every session
  whose shell starts that way; it is not a product defect)
- **Where:** `package.json:12` (`"test": "vitest run"`), `vitest.config.ts`
- **Established:** reproduced

On Windows, when the process working directory is `c:\…\offscope` instead of `C:\…\offscope`,
`vitest run` fails every test file at collection:
`TypeError: Cannot read properties of undefined (reading 'config')`, "Test Files 12 failed (12),
Tests no tests". Shells started by an editor integration often have this spelling; in Git Bash a
`cd` to the same directory does not change it, a `cd /C/…` does. The S2 handoff saw this once and
could not reproduce it. `vitest run --root <upper-case path>` does not help. Starting vitest with
`cwd: realpathSync.native(process.cwd())` does: with that the tests pass from the lower-case
directory.

**Fix direction:** make `npm test` independent of the spelling – for example a small
`scripts/test.mjs` that starts vitest from the real-cased directory – and check the vitest
documentation and issue tracker for a configuration-level answer first. Add a sentence to the
"Gate" section of `CLAUDE.md` if any precondition remains.

**Fix pass:** fixed. `npm test` runs `scripts/test.mjs`, which starts vitest with the working directory and vitest's own path in their real spelling (`realpathSync.native`) – both are needed. The vitest documentation and issue tracker offered no configuration-level fix for vitest 5.1.2. No precondition remains, so `CLAUDE.md` is unchanged. Verified: `npm test` from a working directory spelled `e:\…` passes. Spec decision 29.

---

### F7 – Internal error "overlapping edits" when an empty `todos` value is not on the key's line

- **Severity:** low
- **Where:** `src/write/add.ts:60-72`, `src/write/lines.ts:95`; reported by `src/cli.ts:223-227`
- **Established:** reproduced

```yaml
todos:
  []
```

or `todos: [` with `]` on the next line. `check` passes; `add` ends with

```
offscope: internal error: overlapping edits
This is a bug in offscope; please report it with the command that caused it.
```

(exit 2, the file is unchanged). The edit that removes the value and the insertion after the
key's line overlap. `todos:` followed by an indented `null` or `~` behaves the same.

**Fix direction:** when the value does not end on the key's line, either extend the removal to
the whole value region and insert at its start, or refuse with a `LayoutError` like the other
unsupported layouts. `applyEdits` should not be able to surface as an internal error: throw
`LayoutError` there. Golden tests for the layouts above.

**Fix pass:** fixed. A value on the lines below `todos:` is replaced by the list; a value that starts on the key's line and ends later is removed and the list starts after its last line; a value that shares its line with other text is refused with a `LayoutError`. `applyEdits` now throws `LayoutError` (moved to `src/write/errors.ts`), so overlapping edits are a refusal, never an internal error. Goldens: `todos:\n  []`, `todos: # c\n  null`, `todos: [\n]`, `todos:\n  []` without a final newline, and the refused layout.

---

### F8 – Spurious "cannot create the lock file" on Windows under contention

- **Severity:** low
- **Where:** `src/io/lock.ts:143-151`
- **Established:** reproduced (1 of 480 parallel `add` calls, 40 at a time)

Creating the lock treats every error except `EEXIST` as fatal. On Windows, creating a file whose
previous instance is still being deleted by another process fails with a permission error instead
of `EEXIST`. One of 40 concurrent `add` processes then exits 2 with
`offscope: cannot create the lock file <path>.` although waiting would have worked. Nothing is
written.

**Fix direction:** treat `EPERM`, `EACCES` and `EBUSY` from the exclusive create like "held":
retry until the deadline, and report them only then (with the error text). Keep failing fast for
errors that cannot go away (`ENOENT` of the directory, `ENOSPC`). A unit test can inject the
error through a small seam around the create call.

**Fix pass:** fixed. `EPERM`, `EACCES` and `EBUSY` from the exclusive create are waited out like a held lock and reported with the error text only at the deadline; other errors (`ENOSPC`, a missing directory) fail at once. Tests through a new `create` seam in `LockOptions`.

---

### F9 – A stale-lock takeover can let two processes hold the lock

- **Severity:** low
- **Where:** `src/io/lock.ts:96-116` (`takeOver`), `src/io/lock.ts:152-156`
- **Established:** plausible (not reproduced in 27 rounds with a stale lock and 12–40 processes)

Process B reads a stale lock L0 and decides to take it over. Before B renames it, process A has
taken L0 over and created its own lock L1 at the same path. B's rename moves **L1** aside; B
notices the token differs and writes it back – but between the rename and the write-back the path
is free, and a process C can create its lock. A and C now both run. The re-read before the
replace (spec decision 17) turns most such overlaps into a refusal; if both re-read before either
renames, one `add` is lost and two calls print the same id.

It needs a stale lock (a killed process), at least three concurrent callers and tight timing.

**Fix direction:** serialise takeovers: take a second exclusive file (`<lock>.takeover`), read
the lock again inside it, and delete it only if it still carries the stale token; a takeover
marker older than a few seconds is itself removed. Or record in this document why the present
window is accepted. If changed, add a test that interleaves two takeovers through injected steps.

**Fix pass:** fixed. Takeovers are serialised through `<lock>.takeover` (exclusive create); its holder reads the lock again and deletes it only if it is still stale, so a fresh lock is never deleted; a marker older than 5 s is removed. The rename-aside scheme is gone. Tests of `takeOver`: a fresh lock survives, a stale one goes, a busy marker blocks and a dead one is cleared. The residual window (a holder older than 30 s that is still alive and releases its lock at the very moment of a takeover) is accepted. The race was not reproduced before or after.

---

### F10 – The lock directory is shared between users of one machine

- **Severity:** low
- **Where:** `src/io/lock.ts:37-39` and `:136`
- **Established:** confirmed by reading (Linux and macOS only; not run)

Locks live in `<os temp>/offscope/locks`. On Linux that is `/tmp/offscope/locks` for everyone.
The first user who runs `add` creates both directories with their own ownership and the default
mode; any other user (a second account, `sudo`, a container user sharing `/tmp`) then cannot
create lock files there and every `add` and `resolve` fails with exit 2. A user who wants to
block others can create the directory first. On Windows the temp directory is per user.

**Fix direction:** make the directory per user – for example `<os temp>/offscope-<uid>/locks`
created with mode `0700` (use `os.userInfo()`; fall back to the user name on Windows) – and say
so in the spec's "Lock" section.

**Fix pass:** fixed. The lock directory is `<os temp>/offscope-<uid>/locks` (the user name on Windows), created with mode 0700; on POSIX systems a directory owned by another user is refused with a one-line message. Spec "Lock" section, decision 27. Tested on Windows only (directory name); the mode and ownership checks run only on Linux and macOS, where nothing was run in this session.

---

### F11 – Stack overflow on a long `blocked_by` chain (TODO-2)

- **Severity:** low
- **Where:** `src/core/validate.ts:650` (`visit`), `src/core/validate.ts:689` (`search`)
- **Established:** reproduced

A chain of 2 000 entries, each blocked by the next, checks fine; with 5 000 `check` ends with
`offscope: internal error: Maximum call stack size exceeded` (exit 2) instead of diagnostics. A
5 000-entry cycle does the same. `cyclePath` additionally copies the path at every step
(quadratic memory on a long cycle). This is `TODO.yaml` entry TODO-2.

**Fix direction:** as the entry says – rewrite both with an explicit stack, test with a
20 000-entry chain and a 20 000-entry cycle, and resolve TODO-2 with the CLI.

**Fix pass:** fixed. Tarjan's algorithm uses an explicit stack; the cycle path is a breadth-first search (linear memory) and a cycle of more than 11 entries is shortened in the message. Test: a 20 000-entry chain and a 20 000-entry cycle. TODO-2 resolved with the CLI.

---

### F12 – Stack trace when the reader of stdout closes the pipe

- **Severity:** low
- **Where:** `src/bin.ts:4-6` and `:15-21`
- **Established:** reproduced

`offscope check --json | head -2` on a log with many diagnostics prints Node's
`Unhandled 'error' event … Error: EPIPE: broken pipe, write` with a stack trace. `CLAUDE.md`
rules out stack traces for any input.

**Fix direction:** handle `error` on `process.stdout` and `process.stderr` in `src/bin.ts`: on
`EPIPE` stop quietly (set the exit code, do not print). An integration test can spawn the CLI and
destroy its stdout after the first chunk.

**Fix pass:** fixed. `src/bin.ts` ignores `error` events on stdout and stderr and stops writing to a destroyed stream; the exit code stays the command's. Test: an integration test destroys the CLI's stdout after the first chunk; it failed with the EPIPE stack trace before the fix.

---

### F13 – The git baseline is skipped silently in two cases where the user asked for it

- **Severity:** low
- **Where:** `src/io/git.ts:47-52`; `src/commands/paths.ts:9`
- **Established:** reproduced

1. An explicit `--base <ref>` outside a git work tree (`offscope check --base main` in a plain
   directory) exits 0; only `--json` shows `"reason": "not inside a git work tree"`. Spec decision
   1 made an unresolvable explicit ref a usage error precisely because a silent skip switches the
   check off unnoticed in CI; the same reasoning applies when git is missing or the directory is
   not a work tree (for example after git refuses a checkout owned by another user).
2. On a case-insensitive file system, `--file todo.yaml` for a tracked `TODO.yaml` reads the file
   but reports "the log file is not tracked by git", so `check`, `add` and `resolve` run without
   the baseline – the protection of spec decision 14 is off.

**Fix direction:** (1) with an explicit `--base`, "git is not available" and "not inside a git
work tree" become usage errors (exit 2); the untracked and the absent-at-ref cases stay silent
skips (a first pull request that adds the log). (2) Use the file's real name for the git calls
(the base name of `realpathSync.native(file)`). Tests for both; the second only runs on a
case-insensitive file system.

**Fix pass:** fixed. (1) With an explicit `--base`, a missing git and a directory outside a work tree are usage errors (exit 2); untracked and absent-at-base stay silent skips. Spec decision 26. (2) Git runs in the directory of the file's real path, with its real name. Tests for both; the second runs only on a case-insensitive file system (it ran on Windows).

---

### F14 – Quoted values in messages do not escape quotes and backslashes (TODO-3)

- **Severity:** low
- **Where:** `src/core/diagnostics.ts:105-120`; visible for example through
  `src/commands/resolve.ts:45`
- **Established:** reproduced

`resolve` prints the title `Fix "x" and a\nb` (a literal backslash and `n`) as
`Resolved TODO-1: "Fix "x" and a\nb"`: the end of the value cannot be told from a quote inside
it, and a literal backslash sequence looks like an escaped line break. Truncation can also cut an
escape sequence in half and drops the closing quote. This is `TODO.yaml` entry TODO-3.

**Fix direction:** escape `"` and `\` together with the control characters, truncate on whole
characters before adding `..."`, and resolve TODO-3 with the CLI. Extend the `show` tests.

**Fix pass:** fixed. `show()` escapes `"` and `\` with the control characters, and shortens on whole characters (a surrogate pair is one) before adding `..."`. Tests extended. TODO-3 resolved with the CLI.

---

### F15 – A document end marker `...` is deleted by `resolve` and blocks `add`

- **Severity:** low
- **Where:** `src/write/layout.ts:124` (the list ends at the end of the file) and
  `src/write/layout.ts:145-152` (`lastLine`)
- **Established:** reproduced

In a log that ends with the YAML document end marker `...`, the marker line counts as the last
line of the last entry. `resolve` of that entry deletes the marker with it (the value is
unchanged, so the verification passes – but a line outside the entry is gone). `add` inserts the
new entry *after* the marker and is then refused with
`the result would not read back as intended (anchors, aliases and "|+" scalars next to the change are not supported)`,
which names causes that are not present.

**Fix direction:** end the list before a `...` or `---` line at column 0 (or refuse such files
with a `LayoutError` that says so). More generally, make the read-back refusal say what differed
(for example the first differing path) instead of guessing a cause; see also F19.

**Fix pass:** fixed. The list ends before a `...` or `---` line at column 0, so `resolve` keeps the marker and `add` inserts before it. The read-back refusal now names the first value that differs (`todos[3].finding differs`, or "it is not valid YAML"), and blames the input's field when the difference is in the new entry of `add` (see F19). Goldens for both commands; in-process tests of the message.

---

### F16 – Blank lines and the final newline after `resolve` when a comment sits between deleted entries

- **Severity:** low
- **Where:** `src/write/resolve.ts:177-191` (junctions), `src/write/resolve.ts:81` (final newline)
- **Established:** reproduced (with `resolveEntries` in the property test)

Each run of deleted lines is normalised on its own, so a kept comment between two deleted
entries splits one gap into two:

- The first three entries deleted, a column-0 comment between the first and the second, one or
  two blank lines between entries: the result has three blank lines between the comment and the
  next entry, where the original never had more than two in a row.
- Every entry deleted in a file without a final newline, a comment between two of them: the
  result is `todos: []`, two blank lines, the comment, a blank line – and now ends with a line
  break. The spec says a file without a final newline keeps having none; only one trailing line
  break is removed.

Nothing but blank lines is affected.

**Fix direction:** normalise per gap between kept *entries* (treating kept comment lines as part
of the gap), and when the list becomes empty drop the blank lines that only separated entries;
strip the final line breaks back to the original state. Add both cases as goldens.

**Fix pass:** fixed. Blank lines are normalised per gap between kept entries, with kept comments as part of the gap: blank runs brought together become the later one, a run that touched a deleted entry goes at the start and the end of the list; a file without a final newline loses all trailing line breaks again. Both cases are goldens.

---

### F17 – `check` accepts number spellings that the writer refuses or that the spec excludes

- **Severity:** low
- **Where:** `src/core/validate.ts:167` and `:201-206`; `src/write/layout.ts:43` and `:70`
- **Established:** reproduced

`next_id: 0x10` and `next_id: 1e1` pass `check`, but `add` and `resolve` refuse the file
("next_id is not written as a plain number") – `resolve` although it never edits `next_id`.
`version: 1.0` passes although the spec asks for the integer `1`.

**Fix direction:** decide once and say it in the spec: either `check` requires the plain decimal
spelling for `version` and `next_id` (the scalar's source is available through the document), or
the writer accepts what `check` accepts. The first is simpler and keeps one canonical form.
`resolve` should not depend on the spelling of a value it does not edit.

**Fix pass:** fixed, the first way. `check` requires the plain decimal spelling for `version` and `next_id` (via the scalar's source, `ParsedLog.sourceOf`); `0x10`, `1e1`, `016`, `+5`, `10.0` and `version: 1.0` are reported (`next-id-invalid`, `version-invalid`). `resolve` therefore never meets another spelling. Spec decision 25.

---

### F18 – `add` turns `status:` without a value into `open`

- **Severity:** low
- **Where:** `src/commands/add.ts:47` (`??=`)
- **Established:** reproduced

The spec says a field present with no value is an error, not an absent field. An `add` input
with a bare `status:` (or `status: null`) is accepted and stored as `open`.

**Fix direction:** default only when the key is absent (`Object.hasOwn`); a null status then gets
the normal `entry-invalid-field` report. One more row in the input-error test table.

**Fix pass:** fixed. `status` defaults only when the key is absent; `status:` gets the usual `entry-invalid-field` report. One more row in the input-error tests.

---

### F19 – The style promises for a new entry do not hold for some inputs

- **Severity:** low
- **Where:** `src/write/serialize.ts:38-49`; refusal text in `src/commands/write.ts:80-83`
- **Established:** reproduced

1. Free text that contains a control character (for instance terminal output with `ESC[31m`
   pasted into `finding`) is written as a double-quoted scalar, not as the block scalar the spec
   promises ("always"). The yaml library cannot put such characters into a block scalar.
2. If that text also has a line that consists of a single space, the library's double-quoted
   folding does not round-trip; the verification catches it and `add` refuses – with the message
   about anchors, aliases and `|+` scalars in the *log*, although the cause is the input.
3. A title that needs quotes and contains both quote characters (`it's 'a' "x": y`) is written
   in double quotes with `\"`; prettier with default options rewrites it in single quotes. The
   S2 acceptance criterion ("unchanged by `prettier --check`") does not hold for it.

**Fix direction:** (1) state the exception in the spec, or reject control characters other than
tab and line break in entry text in `check` (a format decision – then ask the user). (2) and the
message: when the read-back fails, tell whether the new entry or the existing text differs, and
for `add` name the field. (3) choose the quote style the way prettier's YAML printer does (read
its rule in the prettier source or documentation; the observed case suggests single quotes
whenever the text contains a double quote) or narrow the claim in the spec. Add the three inputs
as tests.

**Fix pass:** fixed. (1) The exception is stated in the spec (decision 28): free text with control characters is written double-quoted; control characters are not rejected – that would be a format decision for the user. (2) When the read-back fails, the message names the new entry's field for `add` ("its field "finding" cannot be written so that it reads back exactly as given"), otherwise the path that differs. (3) Strings that need quotes and contain both quote characters are written in single quotes, as prettier's YAML printer does (its rule: single quotes when the text contains a double quote, unless escapes are needed). Tests: the three inputs, and five quote cases checked against `prettier.format`.

---

### F20 – Plain scalars that YAML 1.1 readers do not read as text

- **Severity:** low – **decided by the user (2026-12-13): option (a)**; format interoperability
- **Where:** `src/write/serialize.ts:38` (the document is created with the 1.2 core schema only)
- **Established:** reproduced (the output), confirmed by reading (the consequence)

`add` writes `title: yes`, `title: 12:30` and `title: 1_000` unquoted. That is correct YAML 1.2,
but YAML 1.1 readers – still the default of widely used libraries – read them as a boolean, a
base-60 number and an integer. The tool is meant to be stack-agnostic, and other
tools of a consumer repository may read the log.

**Options:** (a) quote strings that a YAML 1.1 reader would resolve to another type (the yaml
library has a compatibility option for stringifying – verify it in its documentation); (b) leave
it and state in the spec that readers must use the YAML 1.2 core schema.

**Decision:** (a), accepted by the user; it costs a pair of quotes in rare titles. `logged` stays
a plain date by the format's design – mention in the spec that 1.1 readers see a date object
there.

**Fix pass:** fixed with option (a). New entries are stringified with the yaml library's `compat: 'yaml-1.1'` schema option (checked in `yaml`'s `SchemaOptions` typings), so `yes`, `On`, `12:30`, `1_000` and date-like text are quoted; `logged` is exempt and stays a plain date. Spec "Style of a new entry" and decision 23. Tests parse the result as YAML 1.1.

---

### F21 – `init` and `check` disagree about a differently cased `todo.yaml`

- **Severity:** low
- **Where:** `src/commands/init.ts:17-21`, `src/io/discover.ts:31`
- **Established:** reproduced (Windows)

In a directory that holds `todo.yaml` on a case-insensitive file system, `check` says
`no TODO.yaml found … Run "offscope init"`, and `init` answers
`TODO.yaml already exists; nothing was changed.` Each message sends the user to the other
command.

**Fix direction:** when discovery finds no exact match but a name that differs only in case,
say so and name the file ("found todo.yaml; the log must be named TODO.yaml – rename it");
`init` can give the same hint on `EEXIST` when the directory listing has no exact match.

**Fix pass:** fixed. Discovery that finds only a name differing in case stops with `found todo.yaml, but the log must be named TODO.yaml (exact case); rename it.` (exit 2); `init` adds the same hint to its refusal. Tested; the `init` part runs only on a case-insensitive file system.

---

### F22 – Atomic replace: a single `writeSync` call, and temporary files after a kill

- **Severity:** low
- **Where:** `src/io/files.ts:53`; `src/io/files.ts:46-49`
- **Established:** plausible (first point), confirmed by reading (second point)

1. `writeSync(fd, content)` may write fewer bytes than given; its return value is ignored. A
   short write without an error is rare for a regular file, but the result would be a truncated
   log renamed over the real one. `writeFileSync(fd, content)` loops until everything is written.
2. A process that is killed between creating the temporary file and the rename leaves
   `.TODO.yaml.offscope-<pid>-<random>.tmp` in the repository directory, where `git add --all`
   picks it up. Nothing removes old ones.

**Fix direction:** (1) use `writeFileSync` on the descriptor. (2) Before writing, remove
temporary files of this log whose process no longer runs (the pid is in the name), or at least
document the name pattern so that a consumer can ignore it; S7's README is the place for the
latter.

**Fix pass:** fixed. (1) The temporary file is written with `writeFileSync` on the descriptor. (2) Before writing, `replaceFile` removes temporary files of this log whose process no longer runs; the name pattern is in the spec (step 7). Test: a leftover of a dead process goes, one of a live process and one of another file stay.

---

## Observations that are not findings

- **Unknown YAML tags and directives** only produce library warnings, which `check` ignores:
  `todos: !custom []` is a valid log. The value is read as if the tag were absent. Harmless for
  integrity; mention it in the spec if the format should be stricter.
- **A comment directly above a resolved entry is kept** and then stands above the next entry
  (spec decision 16). This is a recorded decision; it is the reason `resolve` can produce the
  layout of F2.
- **Windows PowerShell 5.1 pipes** replace non-ASCII characters with `?` before `add` reads
  them (`$OutputEncoding` defaults to ASCII). The tool cannot see this; the S6 `guide` text
  should recommend `--from <file>` there.
- **Lock age and very large logs:** see "Size" under Verification. If logs of tens of thousands
  of entries ever matter, the lock holder should refresh its timestamp while it works.

## Test coverage to add with the fixes

**Fix pass:** step 6 of the write sequence is now tested in-process (`test/integration/edit.test.ts`:
a plan that changes the file meanwhile is refused and the file keeps the other program's change);
`add` and `check` under differing time zones are tested (F3). Deferred as TODO-4: the permanent
property test with a fixed seed, and a failed replace through the CLI.


Beyond the regression tests named per finding, the suite has no test for: step 6 of the write
sequence (the file changes between the check and the replace – inject it through a seam or a
second writer), a failed replace through the CLI (exit 2, log unchanged, no temporary file),
and `add`/`check` under differing time zones. The property test used for this review (random
layouts, `resolve` then `add`, the checks listed under Verification) would be a useful permanent
unit test with a fixed seed.
