# S2 – Write path: `add`, `resolve`: implementation plan

- **Date:** 2026-12-13
- **Slice:** S2 of the [master plan](2026-12-13-OFFSCOPE_MASTER_PLAN.md#s2--write-path-add-resolve)
- **Starting state:** S1 ticked; `npm run gate` green (334 tests, self-check ok).

## Decided with the user

- Free-text fields of a new entry (`finding`, `trigger`, `notes`, `blocked_reason`, `resolution`)
  are **always** block scalars: `>-` folded at 80 columns, or `|-` when the text contains line
  breaks – also when the text is short. The plan's §4 example is hand-written; `add` does not
  imitate its plain one-liners.

## Layout

```
src/write/lines.ts      line model of a text: offsets, EOL style, indentation, blank/comment lines
src/write/layout.ts     where things are in a parsed log: next_id, todos, entries (dash lines,
                        regions), pairs inside entries – from yaml node ranges and CST tokens
src/write/serialize.ts  a new entry in the fixed style, at a given indentation
src/write/add.ts        addEntry(text, fields, today) -> new text + id (pure)
src/write/resolve.ts    resolveEntries(text, ids) -> new text + changes (pure)
src/write/edits.ts      apply non-overlapping text edits
src/io/lock.ts          cross-process lock in <os tmp>/offscope/locks
src/io/files.ts         + replaceFile: temp file in the same directory, fsync, rename (retries)
src/commands/add.ts, resolve.ts, write.ts (the shared lock/check/verify/replace sequence)
```

`src/write` is pure like `src/core`: text in, text out.

## Design

- **Sequence (both commands):** read the git base (as `check` does, default `HEAD`) → take the lock
  → read the log → `checkLog` it; any error → print the diagnostics, refuse (exit 1) → compute the
  new text → verify → re-read the file and make sure it did not change meanwhile → replace it
  atomically → release the lock → report. The base is read before the lock to keep it short.
- **Verification** of every edit, so a writer bug cannot lose data: the new text must parse to
  exactly the expected value (`isDeepStrictEqual` with the old value plus or minus the change) and
  `checkLog` must report no error on it. Otherwise nothing is written.
- **Minimal diff:** edits are offset splices on the original string; only the touched lines change.
  New text uses the file's EOL (the first line break; LF when there is none); a missing final
  newline stays missing; a BOM stays.
- **Entry region** (for deletion): from the line of its `-` (CST `seq-item-ind` token) to the last
  line before the next item (or the next root key, or EOF) that is not blank and not a comment
  indented at or left of the `-`. Comments outside that region are kept. After deletion, blank
  lines at the junction are normalised: a run above and a run below → the one above goes; at the
  start of the list the run below goes; at the end the run above goes. A list emptied completely
  becomes `todos: []`.
- **add:** input is one mapping, parsed with the log's YAML settings (JSON is YAML 1.2). `id` and
  `logged` are rejected; `status` defaults to `open`; text fields, `title` and `area` are trimmed
  and CRLF becomes LF. The entry is serialised field by field with `yaml` (`FIELD_ORDER`, unknown
  keys last so that `check` reports them), prefixed with the file's indentation: the `-` column of
  the last entry (else the `todos` key + 2) and the nested-list style of existing entries (else
  indented). Separation: the blank lines between the last two entries (else none). `todos: []`,
  `todos:` and `todos: null` become a block list; a non-empty flow list is refused. Diagnostics of
  the would-be file that concern the new entry are reported as input problems (source `stdin` or the
  `--from` path, no line). Warnings (missing path) are printed; the entry is added.
- **resolve:** every id must be in the log, else nothing is written (malformed id → usage error,
  exit 2; absent id → exit 1, saying whether it was resolved already or never issued). Entries are
  deleted; their ids are removed from other entries' `blocked_by` (block list: the item's lines;
  flow list: rewritten as `[A, B]`); an entry left without blockers gets `status: open` and loses
  `blocked_by` and `blocked_reason`. Edits that line-based editing cannot do safely (a flow-style
  entry, a pair on the `-` line) are refused with a hint to edit by hand. Output on stdout, one
  line per change.
- **Lock:** `<os tmp>/offscope/locks/<sha256 of the lowercased real path>.lock`, created with `wx`,
  content `{pid, hostname, created, token}`. Stale when the pid is dead (same host) or older than
  30 s; taken over by renaming it away and checking the renamed content is the stale one. Waits up
  to 20 s, then exit 2 naming the lock file.
- **Atomic replace:** temp file `.<name>.offscope-<pid>-<random>.tmp` next to the log (same file
  system), written with `wx`, mode copied, fsync'd, then renamed over the real path of the log;
  rename retried briefly on Windows `EPERM`/`EBUSY`; the temp file is removed on any failure.
- **Exit codes:** input problems, a log with errors, unknown ids, unsafe layouts → 1 (`RefusedError`,
  one line `offscope: …`); no input, a TTY stdin, unreadable `--from`, a lock timeout → 2.
- **Repo tooling:** `.prettierrc.json` gets a YAML override with `singleQuote: false`, so this
  repo's `TODO.yaml` – written by `add` and checked by the gate – formats like prettier's defaults
  (the acceptance criterion).

## Tests

- Unit (`src/write`): byte-level goldens for add and resolve on LF and generated CRLF; hand-styled
  files (`>`/`>-` scalars, entries with and without blank lines, comments between and inside
  entries, non-indented lists, no final newline, BOM); first entry into `todos: []`, `todos:`,
  `todos: null`; cascading unblock; flow `blocked_by`; deleting the first, last, middle, adjacent
  and all entries; refusals; serialisation of awkward strings (quotes, `: `, `#`, leading `-`,
  numbers-as-text, long words, multi-line text) with a round trip.
- Integration (built CLI): `add` from stdin and `--from`, JSON input, input errors, refusing a log
  with errors, git baseline refusal, `resolve` reports and exit codes, nothing written on failure,
  stale-lock takeover, 8 parallel `add` processes → 8 consecutive ids, `init` + `add` output
  unchanged by `prettier.check` with default options, the diff of an `add` touches only the new
  entry and the `next_id` line.

## Out of this slice

Editing existing fields through the CLI, reformatting entries, `list`/`related` (S3 – including
the "shares a path" note of `add`), JSON output for `add`/`resolve`.
