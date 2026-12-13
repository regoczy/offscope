# offscope – Specification

This document is normative: it describes what offscope does. Where it and the
[master plan](plans/2026-12-13-OFFSCOPE_MASTER_PLAN.md) disagree, this document wins; every
deliberate deviation from the plan is listed under [Decisions](#decisions). Each slice updates it for
the behaviour it adds or changes.

- **Implemented:** `init`, `check` (S1).
- **Planned:** `add`, `resolve` (S2) · `list`, `related`, `schema`, `render --format md` (S3) ·
  `render --format html`, `view` (S4) · `history` (S5) · `guide`, `hook` (S6).

## Terminology

| Term | Meaning |
|---|---|
| **log file** | The `TODO.yaml` an invocation works on. |
| **root** | The directory containing the log file. Paths in `files` are relative to it. |
| **entry** | One item of the `todos` list. |
| **v1** | The format defined below. |

## File format v1

```yaml
# Out-of-scope findings log, managed by offscope.
# Add: `offscope add` · Fixed: `offscope resolve <id>` · After hand edits: `offscope check`
# There is no "done" status: resolving an entry deletes it (git history is the record).
version: 1
next_id: 4
todos:
  - id: TODO-1
    title: Export button stays enabled while an export is running
    type: bug
    status: open
    severity: medium
    area: web
    files:
      - src/app/export/export-button.component.ts
    finding: >-
      A second click starts a parallel export; both finish and the later one overwrites the
      download.
    trigger: The next change to the export flow, or the first user report.
    notes: Disable the button while the request is pending.
    logged: 2026-12-01
  - id: TODO-3
    title: Retry policy is duplicated in two HTTP clients
    type: improvement
    status: blocked
    blocked_by:
      - TODO-1
    blocked_reason: Both clients are rewritten as part of the export fix.
    severity: low
    area: api
    files: []
    finding: The same back-off constants are defined in two places and already differ by one value.
    trigger: When either client is touched again.
    logged: 2026-12-09
```

The file is YAML 1.2 (core schema), UTF-8, one document. LF and CRLF line endings are both
accepted; a leading byte order mark is ignored. Anchors and aliases are resolved (at most 100 alias
expansions); merge keys (`<<`) are not supported and are read as an ordinary – hence unknown – key.

### Top-level keys

| Key | Required | Meaning |
|---|---|---|
| `version` | yes | Format version, the integer `1`. |
| `id_prefix` | no | Default `TODO`. Must match `^[A-Z][A-Z0-9]*$`. |
| `next_id` | yes | Integer ≥ 1: the number the next new entry gets. Only ever increases; deleting an entry never frees its id. |
| `todos` | yes | List of entries. An empty log is `todos: []`; a bare `todos:` (null) is accepted as empty. |

Unknown top-level keys are errors. The leading comment is free text and is never parsed.

### Entry fields

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | `<id_prefix>-N`, N ≥ 1 without leading zeros, at most 2^53 − 1. Assigned by `add`, never reused. |
| `title` | yes | One line of text (not blank). |
| `type` | yes | `bug` – something behaves incorrectly today. `improvement` – it works as intended but should be better (missing capability, tech debt, cleanup, hardening). |
| `status` | yes | `open` \| `blocked` \| `wontfix`. There is no `done`. `wontfix` is a decision, not a work item (see Lifecycle). |
| `severity` | yes | `low` \| `medium` \| `high` – how much it matters if left as is. |
| `area` | yes | Short single-line label: a project, module or feature name, or a cross-cutting label such as `tooling`. |
| `files` | yes | Root-relative paths (files or directories) involved in the finding; may be `[]`. See [Paths](#paths). |
| `finding` | yes | What is true today and why it matters. |
| `trigger` | yes | The condition that makes this worth doing. On a `wontfix` entry: the condition that would reopen the question. |
| `notes` | no | Remediation direction or context for whoever picks it up. |
| `logged` | yes | `YYYY-MM-DD`, the local date the entry was added. Assigned by `add`. |
| `blocked_by` | only when `blocked` | Non-empty list of ids that must be resolved first. |
| `blocked_reason` | only when `blocked` | Why it cannot proceed until then. |
| `resolution` | only when `wontfix` | Why the finding is deliberately left as it is. |

Text fields (`finding`, `trigger`, `notes`, `blocked_reason`, `resolution`) must be strings with at
least one non-whitespace character; any YAML scalar style is fine. A field present with no value
(`notes:`) is an error, not an absent field. Unknown entry fields are errors, and so is a
status-dependent field on the wrong status. Field order is not validated; `add` writes the order of
the example above (the status-dependent fields directly after `status`).

### Paths

A path in `files`:

- is relative to the root and uses forward slashes – no backslash;
- is not absolute (`/x`, `C:/x`, `C:x`);
- has no `.`, `..` or empty segments – so no leading `./`, no `//`, and no trailing `/`
  (a directory is written without one);
- contains no `*` or `?` (globs are not supported); `[` and `]` are allowed, since they occur in
  real file names;
- contains no line break or tab.

Existence is checked with **exact case** on every platform: `Src/a.ts` does not match `src/a.ts`,
even on a case-insensitive file system, so Windows and Linux report the same result.

### Lifecycle

- Fixing an entry means deleting it with `offscope resolve <id>`, in the same change as the fix.
  The commit that fixes a finding is therefore the commit that removes its entry, and git history
  is the record of resolved entries.
- `blocked` → `open` happens when the last blocker is resolved (`resolve` does this automatically).
- `wontfix` records a decision: the finding was examined and is deliberately left as it is. Its
  entry stays, so later sessions do not log or investigate the same thing again.
- Only the user, or the documented outcome of a review, makes an entry `wontfix`. An agent never
  sets it on its own judgement. When the entry's `trigger` comes true, it goes back to `open`.
- Text edits and status changes are made by hand; `check` validates the result.

Known limitation: two parallel branches take the same next id. After the merge `check` reports the
duplicate (`id-duplicate`), and one entry is renumbered by hand.

## Validation rules

`check` reports **errors** (exit code 1) and **warnings** (exit code 0 unless `--strict`). Every
diagnostic has a stable code (see [Diagnostics](#diagnostics)), names the entry it concerns, and
says what to do about it.

Errors:

1. The file is not valid YAML (syntax, duplicate keys, more than one document, tab indentation,
   excessive aliases), or the root is not a mapping with exactly the keys above – an unknown key,
   a missing `next_id` or `todos`, an invalid `id_prefix`, `next_id` or `todos` value.
2. `version` is missing or not `1`. A higher integer means the file was written by a newer offscope:
   `version-newer` is then the only diagnostic, because nothing else can be judged.
3. An entry violates the entry schema: not a mapping, unknown field, missing required field,
   status-dependent field on the wrong status, invalid value. When `status` itself is invalid, the
   status-dependent fields are neither required nor rejected.
4. An id that is malformed (`id-invalid`), carries another prefix than `id_prefix`
   (`id-prefix-mismatch`), or is used by more than one entry (`id-duplicate`, reported on every
   later occurrence).
5. `next_id` is not greater than the highest id in the file (reported once).
6. `blocked_by` (checked on `blocked` entries only; on other entries the field is reported as
   misplaced): an item that is not an id of this log; a self-reference; the same id listed twice; a
   reference to an id that was never issued (≥ `next_id`); a reference to an id that no longer
   exists; a reference to a `wontfix` entry; a cycle (reported once per cycle, on its lowest id,
   with the cycle spelled out). An entry that exists but has errors of its own still counts as
   existing.
7. `logged` is not an existing calendar date in `YYYY-MM-DD` form, or lies after today's local date.
8. A `files` path violates the [path syntax](#paths).
9. Git baseline – see below.

Warnings:

1. A `files` path does not exist under the root (exact case).

### Git baseline (rule 9)

The log file is compared with its version at a base ref: `HEAD`, or the ref given with
`--base <ref>` (CI can pass the target branch). Errors:

- `next_id` is lower than in the base version (`baseline-next-id-lowered`);
- an id is below the base version's `next_id` but absent from the base version – a reused id
  (`baseline-id-reused`). This comparison is skipped when the base version used another
  `id_prefix`.

The check is skipped silently – no diagnostic, exit code unaffected – when git is not installed,
the root is not inside a git work tree, the log file is not tracked (`git ls-files`), the ref does
not resolve to a commit (for the default `HEAD`: a repository without commits), the file does not
exist at the ref, or the version there is not a readable v1 log (not YAML, no mapping root,
`version` not `1`, invalid `next_id`, `id_prefix` or `todos`). The base version is read leniently:
only `next_id`, `id_prefix` and the ids of the entries matter. `--json` reports whether the
baseline ran and, if not, why. `--no-git` disables it.

An explicit `--base <ref>` that does not resolve to a commit is a usage error (exit 2), not a skip:
in CI that usually means the target branch was not fetched, and a silent skip would switch the check
off unnoticed. A `--base` value starting with `-` is rejected the same way.

Git is run without a shell, with an argument array, in the root directory; the base version is read
with `git show <commit>:./<file name>`.

## Diagnostics

Each diagnostic has: `code`, `severity`, `entry` (the entry's id, when it has a well-formed one),
`index` (the entry's 0-based position in `todos`, when it concerns an entry), `line` (1-based, when
it can be located), `message` and `remedy`. Messages and remedies are single-line ASCII; values
quoted from the file are shortened and their control and non-ASCII characters escaped (`\n`,
`\u00e9`), so hostile entry text cannot reach the terminal. Diagnostics are ordered by line,
file-level ones without a line first.

Human output, on stderr, two lines per diagnostic – location, severity, subject (the id, else
`todos[i]`), message, code; then the remedy:

```
TODO.yaml:8: error TODO-12: blocked_by references TODO-9, which no longer exists - that blocker was resolved. [blocked-by-resolved]
  Remove the reference, and set TODO-12 back to "open" once no blockers remain.
```

| Code | Severity | Rule | Example message | Remedy |
|---|---|---|---|---|
| `yaml-invalid` | error | 1 | the file is not valid YAML: Map keys must be unique. | Fix the YAML syntax at that line. |
| `root-not-mapping` | error | 1 | this is not an offscope log: the file is empty, but it must be a mapping with version, next_id and todos. | Compare with a fresh `offscope init`, or restore the file from git. |
| `root-unknown-key` | error | 1 | unknown top-level key "nextid" - did you mean "next_id"? | Remove it (or rename it). |
| `root-missing-key` | error | 1 | the file has no "next_id" key. | Add it (`next_id`: one more than the highest id ever issued; `todos: []`). |
| `id-prefix-invalid` | error | 1 | "id_prefix" is "todo"; expected capital letters and digits starting with a letter, such as TODO. | Fix it, or remove it to use `TODO`. |
| `next-id-invalid` | error | 1 | "next_id" is "3"; expected a whole number of at least 1. | Set it to one more than the highest id ever issued. |
| `todos-invalid` | error | 1 | "todos" is a mapping; expected a list of entries. | Make it a list, or `todos: []`. |
| `version-missing` | error | 2 | the file has no "version" key. | Add `version: 1`. |
| `version-invalid` | error | 2 | "version" is "1"; expected the number 1. | Set it to the plain number 1. |
| `version-newer` | error | 2 | the file has format version 2; this offscope reads version 1 only - it was written by a newer offscope. | Upgrade offscope. |
| `entry-not-mapping` | error | 3 | the entry is "just text", not a mapping of fields. | Write it as `- id: ...` with its fields. |
| `entry-unknown-field` | error | 3 | unknown field "severty" - did you mean "severity"? | Rename it, or remove it (or move its content into `notes`). |
| `entry-missing-field` | error | 3 | required field "type" is missing. | Add the field; field-specific hint. |
| `entry-misplaced-field` | error | 3 | "resolution" belongs to wontfix entries, but the status is "open". | Remove it (or change the status; `wontfix` is the user's decision). |
| `entry-invalid-field` | error | 3 | status is "done", but there is no such status - a fixed entry is deleted, not marked. | Field-specific; for "done": `offscope resolve <id>`. |
| `id-invalid` | error | 4 | the id "TODO-05" is not valid; expected TODO-N with N a whole number from 1 (no leading zeros). | Use the next free id and increase `next_id`, or let `add` assign it. |
| `id-prefix-mismatch` | error | 4 | the id uses the prefix BUG, but this log's ids start with TODO. | Renumber it with the log's prefix; update references. |
| `id-duplicate` | error | 4 | the id is used twice: by todos[0] (line 4) and by todos[3]. | Give one a fresh id from `next_id`. |
| `next-id-too-low` | error | 5 | next_id is 3, but TODO-5 is already in the file; next_id must be greater than every id. | Set `next_id` to the highest id + 1. |
| `blocked-by-invalid` | error | 6 | blocked_by[0] is "soon", which is not an id. | List ids of entries in this log. |
| `blocked-by-self` | error | 6 | blocked_by lists the entry itself. | Remove the reference. |
| `blocked-by-duplicate` | error | 6 | blocked_by lists TODO-2 twice. | Remove the second reference. |
| `blocked-by-unissued` | error | 6 | blocked_by references TODO-12, an id that was never issued (next_id is 10). | Reference an existing entry; log the blocker first. |
| `blocked-by-resolved` | error | 6 | blocked_by references TODO-9, which no longer exists - that blocker was resolved. | Remove the reference; set the entry back to `open` once no blockers remain. |
| `blocked-by-wontfix` | error | 6 | blocked_by references TODO-2, which is wontfix and will never be resolved. | Remove the reference, or ask the user whether this entry is wontfix too. |
| `blocked-by-cycle` | error | 6 | blocked_by forms a cycle: TODO-2 -> TODO-3 -> TODO-2. None of these entries can ever be unblocked. | Remove one reference in the cycle. |
| `logged-invalid` | error | 7 | "logged" is "2026-02-30"; expected an existing calendar date, YYYY-MM-DD. | Set the date the entry was added. |
| `logged-future` | error | 7 | "logged" is 2026-12-14, which is after today (2026-12-13, local date). | Set the date the entry was added. |
| `path-invalid` | error | 8 | the path "src\app" is not valid: it contains a backslash; use forward slashes. | Write it as "src/app" (when a canonical spelling can be derived). |
| `baseline-next-id-lowered` | error | 9 | next_id is 3, lower than 5 at HEAD - next_id only ever increases. | Set it back to at least the base value. |
| `baseline-id-reused` | error | 9 | this id is below next_id (20) at HEAD but is not in the file at HEAD - ids are never reused. | Add the entry with `offscope add` to get a fresh id. |
| `path-missing` | warning | W1 | the path "src/gone.ts" does not exist (paths are matched with exact case). | Update the path; if the finding went away with the file, resolve the entry. |

The codes are a contract: a code is never renamed or reused for another meaning. Message and remedy
wording may change between versions.

## CLI contract

### Log file discovery

The nearest `TODO.yaml` (exact name, also on case-insensitive file systems) walking up from the
working directory; the search ends at the first directory that contains a `.git` entry (directory
or file – worktrees and submodules count). `--file <path>` overrides it; the path is relative to
the working directory. No log file → exit 2 with a hint to run `offscope init`.

### Commands

| Command | Status | Purpose |
|---|---|---|
| `init [--file <path>]` | S1 | Create an empty v1 log – the header comment, `version: 1`, `next_id: 1`, `todos: []`, LF line endings – at `TODO.yaml` in the working directory, or at `--file`. Never overwrites: an existing file → exit 1, nothing changed. A missing parent directory → exit 2. |
| `check [--strict] [--base <ref>] [--no-git] [--json]` | S1 | Validate the log file (see Validation rules). `--base` and `--no-git` exclude each other. |
| `add [--from <file>]` | S2 | Planned. |
| `resolve <id>…` | S2 | Planned. |
| `list`, `related`, `schema`, `render --format md` | S3 | Planned. |
| `render --format html`, `view` | S4 | Planned. |
| `history` | S5 | Planned. |
| `guide`, `hook` | S6 | Planned. |

Global options: `--file <path>`, `-h`/`--help` (also per command: `offscope check --help`),
`--version`. Options may precede the command (`offscope --file x.yaml check`). Unknown commands,
unknown options, missing option values and unexpected arguments are usage errors.

### Exit codes and streams

| Exit code | Meaning |
|---|---|
| `0` | Success; warnings allowed (unless `check --strict`). |
| `1` | Validation errors (or warnings with `--strict`), or a refused operation (`init` on an existing file). |
| `2` | Usage error, no or unreadable log file, internal error. |

Results go to stdout, diagnostics to stderr. Exit-2 failures print one line,
`offscope: <message>`, to stderr – never a stack trace.

### `check` output

Human: the diagnostics on stderr (format under [Diagnostics](#diagnostics)), then a summary line.
On success it goes to stdout: `TODO.yaml: ok - 4 open (1 blocked), 2 wontfix.` – "open" counts the
open work, `open` and `blocked` entries together – or `TODO.yaml: ok with 1 warning - …`. On
failure it goes to stderr: `TODO.yaml: 2 errors, 1 warning.` The file is named relative to the
working directory, with forward slashes.

`--json`: one JSON object on stdout and nothing on stderr (exit-2 failures excepted):

```json
{
  "file": "TODO.yaml",
  "ok": false,
  "strict": false,
  "errors": 1,
  "warnings": 0,
  "entries": { "total": 2, "open": 2, "blocked": 0, "wontfix": 0 },
  "baseline": { "ref": "HEAD", "checked": false, "reason": "not inside a git work tree" },
  "diagnostics": [
    {
      "code": "id-duplicate",
      "severity": "error",
      "entry": "TODO-1",
      "index": 1,
      "line": 15,
      "message": "the id is used twice: by todos[0] (line 4) and by todos[1].",
      "remedy": "Give one of them a fresh id from next_id and increase next_id by one. ..."
    }
  ]
}
```

- `ok` is false exactly when the exit code is 1.
- `entries` counts entries by valid status (`total` counts all list items); `null` when the file is
  not a readable log (invalid YAML, no mapping root, newer version).
- `baseline.ref` is `null` with `--no-git`; `reason` is `null` when `checked` is true.
- `entry`, `index` and `line` are `null` when not applicable.

## Decisions

Deviations from the master plan and interpretations of points it leaves open. One line each, with
the reason.

| # | Slice | Decision | Why |
|---|---|---|---|
| 1 | S1 | An explicit `--base <ref>` that does not resolve to a commit is a usage error (exit 2); the plan skips silently whenever the base version is unavailable. A ref that resolves but lacks the file still skips silently. | In CI an unfetched target branch would otherwise switch the check off without anyone noticing. |
| 2 | S1 | Path syntax: `.` segments, empty segments and a trailing `/` are errors; of the glob characters only `*` and `?` are rejected. | One canonical spelling per path keeps `related` matching (S3) simple; `[ ]` occur in real file names (route segments). |
| 3 | S1 | Path existence (W1) is checked with exact case on every platform. | Otherwise a log passes on Windows and warns on Linux CI. |
| 4 | S1 | Diagnostic codes are kebab-case names (`blocked-by-resolved`), not numbers. | Readable in output and in `--json` consumers without a lookup table. |
| 5 | S1 | CLI output is ASCII only (`-` instead of `–`); quoted values are escaped. | Legacy Windows consoles garble UTF-8, and entry text is untrusted. |
| 6 | S1 | `version-newer` suppresses every other diagnostic. | The rules of a newer format are unknown; other diagnostics would be noise. |
| 7 | S1 | Unknown keys and fields get a "did you mean" suggestion when one is close. | Misspelled field names were a problem of the hand-made validators. |
| 8 | S1 | `init` honours `--file`. | `--file` is a global option; refusing it would be surprising. |
| 9 | S1 | TypeScript 6.0 instead of the current 7.0. | typescript-eslint 8.75 supports TypeScript < 6.1 only. |
| 10 | S1 | Prettier does not format Markdown. | It pads every table cell, turning each edit of a wide table into a whole-table diff. |
| 11 | S1 | Impure adapters (file system, git) live in `src/io/`; the executable's entry is `src/bin.ts`. | Keeps `src/core` pure and `src/cli.ts` importable without side effects. |
