# offscope – Specification

This document is normative: it describes what offscope does. Where it and the
[master plan](plans/2026-12-13-OFFSCOPE_MASTER_PLAN.md) disagree, this document wins; every
deliberate deviation from the plan is listed under [Decisions](#decisions). Each slice updates it for
the behaviour it adds or changes.

- **Implemented:** `init`, `check` (S1) · `add`, `resolve` (S2) · fixes of the R1 review (R1-fix) ·
  `list`, `related`, `schema`, `render --format md` (S3) · `render --format html`, `view` (S4) ·
  `history` and the Resolved tab (S5) · fixes of the R2 review (R2-fix) · `guide`, `hook` and
  the Claude Code plugin (S6) · the npm package, the plugin marketplace, the schema URL and the
  release workflow (S7) · `init --claude` and the plugin's `init` and `view` skills (PF1).

## Terminology

| Term | Meaning |
|---|---|
| **log file** | The `TODO.yaml` an invocation works on. |
| **root** | The directory containing the log file. Paths in `files` are relative to it. |
| **entry** | One item of the `todos` list. |
| **v1** | The format defined below. |

## File format v1

```yaml
# yaml-language-server: $schema=https://raw.githubusercontent.com/regoczy/offscope/main/schema/offscope.v1.schema.json
# Out-of-scope findings log, managed by offscope.
# Add: `offscope add` | Fixed: `offscope resolve <id>` | After hand edits: `offscope check`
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

The file is YAML 1.2 (core schema), UTF-8, one document. Bytes that are not UTF-8 are an error
(`encoding-invalid`), never replaced, so an edit cannot change bytes it does not touch. LF and CRLF
line endings are both accepted; a leading byte order mark is ignored. Anchors and aliases are resolved (at most 100 alias
expansions); merge keys (`<<`) are not supported and are read as an ordinary – hence unknown – key.

### Top-level keys

| Key | Required | Meaning |
|---|---|---|
| `version` | yes | Format version, the integer `1`, written `1` (not `1.0` or `0x1`). |
| `id_prefix` | no | Default `TODO`. Must match `^[A-Z][A-Z0-9]*$`. |
| `next_id` | yes | Integer ≥ 1, written in plain decimal (`16`, not `0x10`, `1e1` or `016`): the number the next new entry gets. Only ever increases; deleting an entry never frees its id. |
| `todos` | yes | List of entries. An empty log is `todos: []`; a bare `todos:` (null) is accepted as empty. |

Unknown top-level keys are errors. The leading comment is free text and is never parsed. Its first
line, in a log created by `init`, is the modeline that points editors with the YAML language server
at the [JSON Schema](#json-schema); a log works the same without it.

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

1. The file is not UTF-8 (`encoding-invalid`; then the only diagnostic), not valid YAML (syntax,
   duplicate keys, more than one document, tab indentation, excessive aliases), or the root is not
   a mapping with exactly the keys above – an unknown key, a missing `next_id` or `todos`, an
   invalid `id_prefix`, `next_id` or `todos` value (`next_id` in another spelling than plain
   decimal included).
2. `version` is missing, not `1`, or `1` in another spelling (`1.0`). A higher integer means the file was written by a newer offscope:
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
7. `logged` is not an existing calendar date in `YYYY-MM-DD` form, or lies after today's date
   anywhere on Earth – the UTC date 14 hours from now (UTC+14 is the earliest time zone). An entry
   added in any time zone therefore passes everywhere at once, while a typo such as `2027-…` is
   still caught.
8. A `files` path violates the [path syntax](#paths).
9. Git baseline – see below.

Warnings:

1. A `files` path does not exist under the root (exact case).

### Git baseline (rule 9)

The log file is compared with its version at a base: `HEAD`, or – with `--base <ref>` (CI can
pass the target branch) – the merge base of `<ref>` and `HEAD`, the commit the branch started
from. Progress on the target branch since then (entries added or resolved there) therefore does not
count against a branch that is merely behind. Errors:

- `next_id` is lower than in the base version (`baseline-next-id-lowered`);
- an id is below the base version's `next_id` but absent from the base version – a reused id
  (`baseline-id-reused`). This comparison is skipped when the base version used another
  `id_prefix`.

The check is skipped silently – no diagnostic, exit code unaffected – when git is not installed,
the root is not inside a git work tree, the log file is not tracked (`git ls-files`), the ref does
not resolve to a commit (for the default `HEAD`: a repository without commits), the file does not
exist at the base, or the version there is not a readable v1 log (not YAML, no mapping root,
`version` not `1`, invalid `next_id`, `id_prefix` or `todos`). The base version is read leniently:
only `next_id`, `id_prefix` and the ids of the entries matter. `--json` reports whether the
baseline ran and, if not, why. `--no-git` disables it.

With an explicit `--base <ref>` the user asked for the comparison, so the cases that would switch it
off unnoticed in CI are usage errors (exit 2), not skips: git is not installed, the root is not
inside a git work tree, `<ref>` does not resolve to a commit (usually: the target branch was not
fetched), or `<ref>` and `HEAD` have no merge base (unrelated histories, or a shallow clone that
lacks it). A `--base` value starting with `-` is rejected the same way. An untracked log file and a
file absent at the base stay silent skips (a first pull request that adds the log).

Git is run without a shell, with an argument array, in the directory of the log file as the file
system spells it (its real path, so `--file todo.yaml` finds a tracked `TODO.yaml` on a
case-insensitive file system); the base version is read with `git show <commit>:./<file name>`.
In a partial clone (`--filter=blob:none`) that lacks the base version, git fetches it from the
remote: this is the one place where offscope lets git fetch (the read side never does, see
[history](#history)).

## Diagnostics

Each diagnostic has: `code`, `severity`, `entry` (the entry's id, when it has a well-formed one),
`index` (the entry's 0-based position in `todos`, when it concerns an entry), `line` (1-based, when
it can be located), `message` and `remedy`. Messages and remedies are single-line ASCII; values
quoted from the file are shortened (on whole characters) and their quotes, backslashes, control and
non-ASCII characters escaped (`\"`, `\\`, `\n`, `\u00e9`), so hostile entry text cannot reach the
terminal and the end of a quoted value is never ambiguous. The YAML parser's messages, which may
quote the file, are escaped and shortened the same way. Diagnostics are ordered by line,
file-level ones without a line first.

Human output, on stderr, two lines per diagnostic – location, severity, subject (the id, else
`todos[i]`), message, code; then the remedy:

```
TODO.yaml:8: error TODO-12: blocked_by references TODO-9, which no longer exists - that blocker was resolved. [blocked-by-resolved]
  Remove the reference, and set TODO-12 back to "open" once no blockers remain.
```

| Code | Severity | Rule | Example message | Remedy |
|---|---|---|---|---|
| `encoding-invalid` | error | 1 | the file is not valid UTF-8; a program probably saved it in another encoding (such as Windows-1252). A UTF-16 file is named as such. | Save the file as UTF-8 and check the characters on that line, or restore it from git. |
| `yaml-invalid` | error | 1 | the file is not valid YAML: Map keys must be unique. Too many aliases: "its aliases expand to too many nodes". | Fix the YAML syntax at that line. |
| `root-not-mapping` | error | 1 | this is not an offscope log: the file is empty, but it must be a mapping with version, next_id and todos. | Compare with a fresh `offscope init`, or restore the file from git. |
| `root-unknown-key` | error | 1 | unknown top-level key "nextid" - did you mean "next_id"? | Remove it (or rename it). |
| `root-missing-key` | error | 1 | the file has no "next_id" key. | Add it (`next_id`: one more than the highest id ever issued; `todos: []`). |
| `id-prefix-invalid` | error | 1 | "id_prefix" is "todo"; expected capital letters and digits starting with a letter, such as TODO. | Fix it, or remove it to use `TODO`. |
| `next-id-invalid` | error | 1 | "next_id" is "3"; expected a whole number of at least 1. Or: "next_id" is written as "0x10"; expected a plain whole number such as 16. | Set it to one more than the highest id ever issued. |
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
| `logged-future` | error | 7 | "logged" is 2026-12-15, which is after today's date anywhere (2026-12-14). | Set the date the entry was added. |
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
the working directory. No log file → exit 2 with a hint to run `offscope init`. A file whose name
differs only in case (`todo.yaml`) stops the search with exit 2 and a hint to rename it; `init`
names such a file too when it refuses to create `TODO.yaml` over it.

### Commands

| Command | Status | Purpose |
|---|---|---|
| `init [--claude] [--file <path>]` | S1, S7, PF1 | Create an empty v1 log – the header comment (its first line the schema modeline `# yaml-language-server: $schema=<schema URL>`), `version: 1`, `next_id: 1`, `todos: []`, LF line endings – at `TODO.yaml` in the working directory, or at `--file`. Never overwrites: an existing file (or anything else at the path) → exit 1, nothing changed. Created atomically: the content goes to a temporary file in the same directory, which is hard-linked to the path (the link fails when the path exists) and removed, so a failed or interrupted write leaves no partial file; on a file system without hard links the file is written in place, exclusively, and removed again when the write fails. A missing parent directory → exit 2. `--claude` also sets the repository up for Claude Code; see [init --claude](#init---claude). |
| `check [--strict] [--base <ref>] [--no-git] [--json]` | S1 | Validate the log file (see Validation rules). `--base` and `--no-git` exclude each other. |
| `add [--from <file>]` | S2 | Add one entry, read as a YAML or JSON mapping from stdin or `--from`; print the assigned id. See [add](#add). |
| `resolve <id>…` | S2 | Delete entries and unblock the entries that waited on them. See [resolve](#resolve). |
| `list [filters] [--all] [--json]` | S3 | The entries of the log: the open work by default. See [list](#list). |
| `related [<path>…] [--diff[=<ref>]] [--staged] [--json]` | S3 | Entries of every status whose `files` overlap the given or the changed paths. See [related](#related). |
| `render --format md\|html [-o <file>] [filters] [--all] [--[no-]history]` | S3–S5 | The log as Markdown or as the HTML page. See [render](#render). |
| `view [--no-open] [--no-history] [-o <file>]` | S4, S5 | Write the HTML page of the whole log outside the repository and open it. See [view](#view). |
| `history [<id>] [--json]` | S5 | The resolved entries, read from the git history of the log. See [history](#history). |
| `schema` | S3 | Print the JSON Schema of v1. See [JSON Schema](#json-schema). |
| `guide` | S6 | Print the logging convention, written for a coding agent. See [guide](#guide). |
| `hook` | S6 | The entry point of the Claude Code plugin's hooks; reads the hook input on stdin. See [hook](#hook). |

Global options: `--file <path>`, `-h`/`--help` (also per command: `offscope check --help`),
`--version`. Options may precede the command (`offscope --file x.yaml check`). Unknown commands,
unknown options, missing option values and unexpected arguments are usage errors.

### Exit codes and streams

| Exit code | Meaning |
|---|---|
| `0` | Success; warnings allowed (unless `check --strict`). |
| `1` | Validation errors (or warnings with `--strict`), or a refused operation: `init` on an existing file; `init --claude` on a `TODO.yaml` that is not an offscope log or not UTF-8, below a directory whose log serves the working directory, or on a `.claude/settings.json` it cannot change; `add` or `resolve` on a log with errors, with invalid input, with an id that is not in the log, or on a layout they cannot edit safely; `list`, `related`, `render` or `view` on a log with errors; `history` on a log it cannot read at all. Nothing is changed – except with `init --claude`, where the files handled before the refusal stay as they were written, and the output lists them (see [init --claude](#init---claude)). |
| `2` | Usage error (including `init --claude` with `--file`, no input for `add`, an argument of `resolve` that is not an id, an invalid filter value, `related --diff` or `--staged` that cannot run, `history` or an explicit `--history` without git or outside a git work tree), an edit that left the log with errors, reported by `hook` (see [hook](#hook)), no or unreadable log file or input file, the lock not obtained in time, a failed write (the log file is then unchanged; also an output file of `render -o` or `view`), internal error. |

Results go to stdout, diagnostics to stderr. Exit-2 failures print one line,
`offscope: <message>`, to stderr – never a stack trace. An internal error (a bug) adds a second
line that asks for a report and names the issue tracker,
`https://github.com/regoczy/offscope/issues` (package.json `bugs.url`). When the reader of the output goes away
(`offscope check --json | head -2`), the output stops quietly; the exit code is the command's.

Text from the log is untrusted. Diagnostics and the messages of `add` and `resolve` quote it
ASCII-escaped (see [Diagnostics](#diagnostics)). The tables of `list` and `related` and the output
of `history` print it as written, except control characters (C0, DEL, C1), bidi controls (U+061C, U+200E, U+200F,
U+202A–U+202E, U+2066–U+2069), line and paragraph separators and lone surrogates, which appear as
`\uXXXX`. Every JSON output – `--json` of `check`, `list`, `related` and `history`, and `schema` – is
ASCII: other characters are written as JSON `\uXXXX` escapes, which read back exactly. Commit subjects
are untrusted text too and are treated like entry text everywhere. Markdown is UTF-8 (see
[render](#render)).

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
  "baseline": { "ref": "HEAD", "commit": null, "checked": false, "reason": "not inside a git work tree" },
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
- `baseline.ref` is `null` with `--no-git`; `reason` is `null` when `checked` is true. `commit` is
  the commit the base version was read from (with `--base`: the merge base), `null` unless
  `checked`.
- `entry`, `index` and `line` are `null` when not applicable.

### `init --claude`

`offscope init --claude` sets a repository up for Claude Code: installing the plugin and running
this command (through the plugin's `/offscope:init`) is the whole setup, and the files it writes
make every developer's sessions log findings, with or without the plugin. It works in the working
directory – Claude Code reads `.claude/settings.json` and `.claude/rules/` only in the directory a
session starts in – so `--file` is a usage error with it (exit 2). Three files, in this order:

1. **`TODO.yaml`** – created as plain `init` creates it when missing – unless the working
   directory has no `.git` and the nearest `TODO.yaml` above it (the search of
   [Log file discovery](#log-file-discovery), from the parent directory) is an offscope log: the
   CLI and the hooks use that log here, so a new empty one would hide its entries. That is
   refused (exit 1), and nothing is written:
   `offscope: ../TODO.yaml is the log for this directory; nothing was changed. Run "offscope init --claude" in .. to set up that log, or, for a separate log here, create it with "offscope init" first.`
   An existing offscope log (a top-level `version:` or `next_id:` line, as the [hook](#hook)
   recognises one) is kept; when the validation rules (without the baseline) find errors in it,
   stderr gets `Note: TODO.yaml has 2 errors; run "offscope check".` and the setup goes on. A
   file that is not UTF-8 is refused with the words of `check` (`offscope: TODO.yaml cannot be
   read: the file is UTF-16 (…); offscope reads UTF-8 only. Save the file as UTF-8, changing
   nothing else. Nothing was changed.`). Any other `TODO.yaml`, and a file whose name differs only
   in case, is refused as plain `init` refuses it (exit 1), and nothing is written:
   `offscope: TODO.yaml exists but is not an offscope log (it has no top-level "version:" or "next_id:" line); nothing was changed.`
2. **`.claude/settings.json`** – `enabledPlugins` gets `"offscope@offscope": true` and
   `extraKnownMarketplaces` gets `"offscope": {"source": {"source": "github", "repo": "regoczy/offscope"}}`,
   each only when its key is missing. A value that is there is kept: `false` (the team switched
   the plugin off; the output says so), and a marketplace entry `offscope` that points elsewhere.
   A missing file is created (two spaces, LF, final newline). An existing file is changed by
   inserting text, never re-serialised: a new member goes after the last member of its object –
   on a line of its own, indented like that member, when the object's closing brace is on a later
   line, else on the same line with the object's own separators; an empty object is opened over
   lines when its parent spans lines, and otherwise gets the separators of its parent; a value
   over several lines follows the file's indentation step (that of its first top-level member;
   two spaces when there is none) and its line break.
   Every other byte stays as it was – key order, one-line arrays, a byte order mark, a missing
   final newline. The result is parsed and compared with the intended value, then the file is
   replaced atomically (as in [Writing the log](#writing-the-log), step 7). Refused (exit 1, the
   file unchanged): not UTF-8; not valid JSON – comments included – with the parser's line and
   column when it names them; a top level that is not an object; `enabledPlugins` or
   `extraKnownMarketplaces` that is not an object; a plugin value that is not `true` or `false`; a
   marketplace value that is not an object; an object the insertion would edit whose key appears
   twice; a result that does not read back as intended:
   `offscope: .claude/settings.json was not changed: it is not valid JSON (line 3 column 1). Fix it, then run "offscope init --claude" again.`
3. **`.claude/rules/offscope.md`** – created when missing, and filled when it is empty (nothing
   but white space; replaced atomically); any other file is left as it is, whatever it contains
   (the team may have edited it). Something that is not a file at its path (a directory) is a
   failure (exit 2): `offscope: cannot create .claude/rules/offscope.md: something that is not a file is in its place; remove it, then run "offscope init --claude" again.`
   `CLAUDE.md` is never read or written.
   Claude Code loads every Markdown file under `.claude/rules/` without `paths` frontmatter at
   session start, like `CLAUDE.md` (tried in the terminal and in the VS Code extension, in a
   trusted folder; in an untrusted one neither file is loaded). Its text, LF line endings, one
   sentence per line:

```markdown
# Out-of-scope findings

This repository logs out-of-scope findings in `TODO.yaml` with [offscope](https://github.com/regoczy/offscope).
A bug or improvement outside your current task is not fixed on the spot and not dropped: log it with `offscope add` and tell the user.
Fixing an entry means `offscope resolve <id>` in the same change.

If the session started with a message from offscope, run the CLI as that message says.
Without one, run it as `npx --yes offscope <command>`; `npx --yes offscope guide` prints the full convention.

The offscope plugin for Claude Code is optional: it checks `TODO.yaml` after every edit and names the open entries of a file when it is touched.
Install: `claude plugin install offscope@offscope`.
Not wanted: set `"offscope@offscope"` to `false` under `enabledPlugins` in `.claude/settings.local.json` (do not uninstall it: that edits the settings everyone shares).
```

   The second and third lines are the rule as the [hook](#hook)'s session-start text states it,
   from the same constant, with code spans instead of double quotes. Deleting the file switches
   this level off; nothing detects that.

New files are created atomically, as plain `init` creates the log. A directory of `.claude` or
`.claude/rules` that cannot be created is named in the message, and when a file is in the way,
that file: `offscope: cannot create the directory .claude/rules: .claude/rules is a file; move it away, then run "offscope init --claude" again.`
(exit 2).

Each file is reported on stdout as soon as it is handled – `Created <file>…`, `Updated
.claude/settings.json: …`, `Filled .claude/rules/offscope.md, which was empty: …`, `TODO.yaml:
already an offscope log.`, `.claude/settings.json: already set up.`, `.claude/rules/offscope.md:
exists, left as it is.` – so after a refusal (exit 1) or a failed write (exit 2) the output still
lists what was done before the message; running the command again completes the rest. Then, on
stderr, when git is installed and the directory is inside a work tree (git runs without a shell):

- below the top of the work tree (`git rev-parse --show-prefix` is not empty):
  `Note: this directory is not the top of its git work tree. Claude Code reads .claude/settings.json and .claude/rules/ in the directory a session starts in: start sessions here for this setup to apply.`
- when git ignores one of the two files (`git check-ignore`; a tracked file never counts):
  `Note: git ignores .claude/settings.json and .claude/rules/offscope.md, so the other developers will not get them. Commit them with "git add --force", or change the ignore rule.`

The files are written in both cases. When a file was created or changed, the output ends with a
blank line and a paragraph for the commit or pull request that introduces offscope – the first
thing the other developers see:

```text
For the commit or pull request that adds this:
  This repository now logs out-of-scope findings in TODO.yaml with offscope (https://github.com/regoczy/offscope). Claude Code sessions follow the convention from .claude/rules/offscope.md; nothing has to be installed. Optional: the offscope plugin checks the log after every edit and names the open entries of a touched file. After opening the repository in Claude Code once: claude plugin install offscope@offscope
```

A second run on a set-up repository changes nothing and prints no paragraph. Exit 0 when every file
ends up in place.

What a collaborator gets (tried on Windows with Claude Code 2.1.347; see the
[plan's PF0 result](plans/2026-12-14-plugin-first-onboarding.md)): once the folder is trusted,
Claude Code adds the marketplace from `extraKnownMarketplaces` by itself, but neither installs the
plugin nor says anything; `claude plugin install offscope@offscope` installs it in one step. The
rule file works without it.

### `add`

`offscope add [--from <file>]` reads one entry from standard input or from `--from <file>` (relative
to the working directory): a mapping in YAML or JSON (JSON is read as YAML 1.2, with the log file's
parsing rules), as UTF-8. An empty input, or standard input that is a terminal (nothing piped in),
is a usage error (exit 2).

- The input must not contain `id` or `logged`: `add` assigns the id (`<id_prefix>-<next_id>`) and
  today's local date. `status` defaults to `open` when the key is absent (`status:` without a value is
  reported like any empty field); any status is accepted (`blocked` needs
  `blocked_by` and `blocked_reason`, `wontfix` needs `resolution` – and is the user's decision).
- `title`, `area` and the free-text fields are trimmed, and CRLF in them becomes LF. Nothing else
  in the input is changed.
- The entry is appended to `todos` and `next_id` increases by one. The new log must pass `check`;
  diagnostics that concern the new entry are reported as problems of the input – named `stdin` or
  by the `--from` path, without line or subject:
  `stdin: error: required field "type" is missing. [entry-missing-field]`, then the remedy, then
  `offscope: the entry was not added (1 error); TODO.yaml is unchanged.` (exit 1). Warnings
  (a missing path) are printed the same way and the entry is added.
- Other refusals (exit 1, one line `offscope: …`): input that is not UTF-8, not valid YAML or JSON,
  not a mapping, or sets `id`/`logged`; a field whose text cannot be written so that it reads back
  exactly as given (step 5 under "Writing the log" names the field).
- On success stdout holds only the new id and a line break, such as `TODO-7`.
- Existing entries of any status whose `files` overlap the new entry's (as in
  [related](#related)) are named on stderr after a successful add, so that a duplicate is noticed –
  above all of a `wontfix` decision:

```
Note: TODO-7 shares paths with 2 existing entries. If it records the same finding, run "offscope resolve TODO-7" and keep the older entry.
  TODO-3 (open) "Retry policy is duplicated": "src/api/client.ts"
  TODO-2 (wontfix) "Legacy client stays": "src/api" - a wontfix decision: this finding is deliberately left as it is.
```

  The paths listed are the existing entry's; titles and paths are quoted and escaped like values in
  diagnostics. The exit code stays 0.

### `resolve`

`offscope resolve <id>…` deletes the entries with the given ids. In the same edit it removes those
ids from the `blocked_by` of every other entry; an entry left without blockers gets `status: open`
and loses `blocked_by` and `blocked_reason`. Repeated ids count once. A `wontfix` entry can be
resolved too (its decision record is deleted).

- An argument that is not an id (`7`, `todo-7`) or no argument at all is a usage error (exit 2).
- An id that is not in the log refuses the whole call (exit 1), saying why: another prefix than
  the log's, never issued (≥ `next_id`), or resolved already. Nothing is changed.
- Output on stdout, one line per change – the resolved entries in log order, then the unblocked,
  then those still blocked:

```
Resolved TODO-1: "Export button stays enabled while an export is running"
TODO-3 is open now: TODO-1 was its last blocker.
TODO-4 no longer waits for TODO-1; still blocked by TODO-2.
```

  A resolved `wontfix` entry reads `Resolved TODO-5 (a wontfix decision): "…"`. Titles are quoted
  and escaped like values in diagnostics.

### Reading the log

`list`, `related`, `render` and `view` read the log as `check` does, without the git baseline (it says
nothing about the content). A log with errors is refused (exit 1): the errors are printed as `check`
prints them, then `offscope: TODO.yaml has 1 error; fix it first ("offscope check" lists it).`
Nothing goes to stdout then, also with `--json`. Warnings (a missing path) do not refuse and are
not printed; the view model carries them as `missing_files`. `history` is the exception: it reads
the log leniently (see [history](#history)).

### Filters

`list` and `render` take the same filters: `--id <id>`, `--status <status>`, `--type <type>`,
`--severity <level>`, `--area <area>` (exact, case-sensitive). Each may be repeated; the values of
one option are alternatives, different options must all match. A value that is not allowed – a
status other than `open`, `blocked`, `wontfix` (`done` gets a hint), a type, a severity, or an
`--id` that is not an id – is a usage error (exit 2). An id that is not in the log simply matches
nothing.

Open work and decisions are kept apart: by default the `wontfix` entries are left out and counted.
They are included with `--all`, and also when the filter asks for them – `--status wontfix`, or
`--id` naming the entry. Entries keep the order of the log.

### `list`

`offscope list [filters] [--all] [--json]` prints a table on stdout – the open work, then, when
decisions are shown, the decisions as their own group – and a summary line:

```
ID      TYPE         SEVERITY  STATUS   AREA  TITLE
TODO-1  bug          medium    open     web   Export button stays enabled while an export is running
TODO-3  improvement  low       blocked  api   Retry policy is duplicated in two HTTP clients

2 open (1 blocked). 1 wontfix decision not shown; "offscope list --all" includes it.
```

With decisions shown, the groups are headed `Open work:` and `Decisions (wontfix):` and the summary
reads `2 open (1 blocked), 1 wontfix.` Columns are padded to the widest cell (in user-perceived
characters, so an East Asian wide character, which takes two terminal columns, counts as one and
shifts the rest of its row); the title is never cut. Nothing to show: `No open entries.`, or with filters
`No entries match.`

`--json` prints the [view model](#view-model) with the selected entries. It always includes the
decisions (as if `--all` were given); the other filters apply.

### View model

The JSON form of the log, shared by `list --json` and both renderers. It is a contract: keys are
not renamed or removed within a major version; new keys may be added.

```json
{
  "file": "TODO.yaml",
  "version": 1,
  "id_prefix": "TODO",
  "next_id": 4,
  "counts": { "total": 2, "open": 1, "blocked": 1, "wontfix": 0 },
  "entries": [
    {
      "id": "TODO-1",
      "title": "Export button stays enabled while an export is running",
      "type": "bug",
      "status": "open",
      "severity": "medium",
      "area": "web",
      "files": ["src/app/export/export-button.component.ts"],
      "finding": "A second click starts a parallel export; ...",
      "trigger": "The next change to the export flow, or the first user report.",
      "notes": "Disable the button while the request is pending.",
      "logged": "2026-12-01",
      "blocks": ["TODO-3"],
      "missing_files": []
    }
  ]
}
```

- `file` is the log file as output names it (relative to the working directory, forward slashes).
- `id_prefix` is the effective prefix: `TODO` when the file has none.
- `counts` counts the whole log, whatever was selected; `open` counts `open` entries only.
- An entry has its fields as in the file, in the order of the format; optional and
  status-dependent fields that the entry does not have are absent. Two fields are computed:
  `blocks`, the ids of the entries whose `blocked_by` lists this one (log order), and
  `missing_files`, the paths of `files` that do not exist under the root (exact case).
- Two optional keys carry the [history](#history): `history` (what the history read found:
  `available`, `reason`, `commits`, `skipped`, `missing`, `shallow`, `complete`) and `resolved` (the resolved
  entries, newest first). The HTML page has them unless `--no-history`; the Markdown with
  `--history`. `list --json` has neither.

### `related`

`offscope related [<path>…] [--diff[=<ref>]] [--staged] [--json]` names the entries – of every
status, decisions included – whose `files` overlap the queried paths. Two paths overlap when they
are equal or one is a directory that contains the other: `src` overlaps `src/a.ts`, `src/a` does
not overlap `src/ab`. Paths are compared case-sensitively, as git does. The root itself (`.`)
contains every path. The exit code is 0 whether or not anything matches.

The queried paths come from:

- **arguments** – relative to the working directory, absolute paths allowed; a backslash is read
  as a separator on every platform (paths in the log never contain one); then made relative to the
  root. A path that exists is then spelled as the file system spells it, so that on a
  case-insensitive file system `SRC/a.ts` queries `src/a.ts`; a path that does not exist (a
  deleted file) is compared as given. An empty argument is a usage error (exit 2): with an unset
  variable, `related "$FILE"` would otherwise query the root. A path outside the root matches
  nothing: it is named on stderr
  (`Ignored "../x.ts": it is outside the directory of TODO.yaml.`) and listed in `outside`.
- **`--diff[=<ref>]`** – the files that differ between `<ref>` (default `HEAD`) and the working
  tree, staged or not, deleted ones included, plus the untracked files that are not ignored.
  Renames count as a deletion and an addition, so both paths are queried. A ref is given only
  with an equals sign (`--diff=main`); an argument after `--diff` is always a path. In a
  repository without commits, `--diff` (with the default `HEAD`) takes every file in the index and
  the untracked files.
- **`--staged`** – the files whose staged content differs from `HEAD` (in a repository without
  commits: every file in the index).

Changed paths are limited to the root and relative to it; git runs without a shell in the
directory of the log file. `--diff` and `--staged` exclude each other; paths combine with either.
Usage errors (exit 2): no paths and neither option; both options; a ref that is empty, starts with
`-` or does not name a commit; git not installed; the log file not inside a git work tree.

Output: the table of [list](#list) with the decisions as their own group, and the summary line;
no match: `No entries touch these paths.`, `No changed files.`, or – when every given path was
outside the root – `No paths inside the directory of the log file.` `--json`:

```json
{
  "file": "TODO.yaml",
  "paths": ["src/app/export/export-button.component.ts"],
  "outside": [],
  "entries": [{ "id": "TODO-1", "...": "...", "matched_files": ["src/app/export/export-button.component.ts"] }]
}
```

`paths` are the queried paths (root-relative, without duplicates); `entries` are
[view model](#view-model) entries in log order, each with `matched_files` – its own paths that
overlap a queried path.

### `render`

`offscope render --format md|html [-o <file>] [filters] [--all] [--[no-]history]` prints the
selection on stdout, or
writes it to `-o`/`--output <file>` (relative to the working directory; UTF-8, LF, nothing on
stdout). A missing parent directory or an unwritable file (a directory, such as `-o .`, which
the message names `.`) is exit 2; so is an output path that is
the log file itself (same file, also through a link), which is never overwritten. `--format` is
required; another value than `md` or `html` is a usage error.

- `--format md`: Markdown, below. The filters and `--all` select the entries as for `list`.
- `--format html`: the [HTML view](#html-view). The filters narrow the entries on the page, but
  the `wontfix` decisions that pass them are always included – the page keeps them on their own
  tab – so `--all` changes nothing. When the filters leave entries out, the page says how many
  of the log's entries it shows (resolved entries are not counted), and, when it has a history,
  that its resolved entries are filtered the same way.
- **History:** `html` includes the resolved entries of the [history](#history) unless
  `--no-history` is given; when git cannot be asked (not installed, not a work tree) the page
  says why its Resolved tab is empty. `md` includes them only with `--history`, as a section of
  its own. An explicit `--history` that cannot read git is a usage error (exit 2);
  `--history` and `--no-history` together are one too. The filters `--id`, `--type`,
  `--severity` and `--area` also select the resolved entries, by their last content;
  `--status` does not apply to them.

#### Markdown

The output is deterministic – the same log and options give the same bytes:

```markdown
# Out-of-scope findings

2 open (1 blocked). 1 wontfix decision not shown; `offscope render --format md --all` includes it.

## Open work

| ID | Type | Severity | Status | Area | Title |
| --- | --- | --- | --- | --- | --- |
| TODO-1 | bug | medium | open | web | Export button stays enabled while an export is running |

### TODO-1: Export button stays enabled while an export is running

- Type: bug
- Severity: medium
- Status: open
- Blocks: TODO-3
- Area: web
- Files: `src/app/export/export-button.component.ts`
- Logged: 2026-12-01

**Finding:** A second click starts a parallel export; both finish and the later one overwrites the download.

**Trigger:** The next change to the export flow, or the first user report.

**Notes:** Disable the button while the request is pending.
```

- The summary is the one of [list](#list); no entries: `No open entries.` / `No entries match.`
- `## Open work` and `## Decisions (wontfix)` appear when they have entries; each has the table,
  then one `###` section per entry.
- The facts list shows `Status: blocked by TODO-1, TODO-2` for a blocked entry, `Blocks:` only when
  the entry blocks others, `Files: none` for `[]`, and `(missing)` after a path that does not exist.
- Text paragraphs, in this order when present: `Blocked because` (`blocked_reason`), `Resolution`,
  `Finding`, `Trigger`, `Notes`.
- With `--history`, a last section `## Resolved`: the summary of [history](#history)
  (`2 resolved, median 3 days open.`, plus the notes on a shallow clone or skipped versions), or
  `No resolved entries in the git history.`; then a table – ID, Resolved, Days open (`-` when
  unknown), Commit (the short hash as a code span, then the subject), Title (`(no title)` when
  the entry had none). There are no detail sections for resolved entries.

Entry text is untrusted and is escaped so that it renders as the text it is: the characters
`` \ ` * _ [ ] < > | ~ & # $ `` get a backslash everywhere, and a `-`, `+`, `=` or `1.`/`1)` at
the start of a line too – so no link, image, HTML, table cell, heading, list, emphasis or math can
come from an entry. In free text, blank lines separate paragraphs, other line breaks become hard
breaks (a `\` at the end of the line), and leading whitespace of a line is dropped (it would start
a code block). Paths are code spans with a fence longer than any run of backticks in them. The
characters that the tables escape (see [Exit codes and streams](#exit-codes-and-streams)) appear
as `\uXXXX`. Not neutralised: GitHub's automatic references (`@name`, `#123`) and bare URLs, which
render as links to what the text names.

### `view`

`offscope view [--no-open] [--no-history] [-o <file>]` writes the [HTML page](#html-view) of the
whole log – every entry, no filters, and the resolved entries of the [history](#history) unless
`--no-history` (as for `render --format html`, a history that git cannot provide leaves the
Resolved tab empty with the reason) – and prints its absolute path on stdout, then opens it in
the default browser.

- The page goes to `<os temp>/offscope-<user>/view/<name>-<hash>.html`: the per-user directory of
  the [lock](#lock) (mode 0700, owned by the user, checked like the lock directory), `<name>` the
  log directory's name reduced to `A-Z a-z 0-9 . _ -` (at most 40 characters; `log` if nothing is
  left), `<hash>` 12 hex digits of the hash of the log file's real path in lower case. One page per
  log file, replaced on every run; nothing is written into the repository.
- `-o <file>` writes the page there instead (relative to the working directory, refused for the
  log file itself, a missing parent directory is exit 2 – as for `render -o`).
- Opening runs the platform's launcher without a shell, with the page as a `file:` URL:
  `explorer.exe` on Windows, `open` on macOS, `xdg-open` elsewhere; it is started detached and
  not waited for. The URL is percent-encoded (a comma as `%2C`), except that for `explorer.exe`
  characters outside ASCII stay as they are: given their UTF-8 escapes, it opens the Documents
  folder instead of the page. A launcher that cannot be started (not installed) is a note on stderr,
  `Could not open a browser: xdg-open could not be started (not installed). Open the file above yourself.`;
  the exit code stays 0. `--no-open` only writes and prints.
- A log with errors is refused as by the other [read commands](#reading-the-log).

### HTML view

One self-contained HTML file (`render --format html`, `view`), read-only, for reading, searching
and filtering the log and handing an entry to a coding session.

- **Self-contained:** inline CSS and script, the data embedded as JSON, no external reference of
  any kind, works from `file://`. A Content-Security-Policy meta tag allows nothing else:
  `default-src 'none'; script-src 'sha256-…'; style-src 'sha256-…'; img-src data:; base-uri 'none'; form-action 'none'`,
  the hashes taken over the page's own script and style. The icon is `data:,`, so the browser
  requests none.
- **Untrusted text:** the data is one `<script type="application/json">` element: compact JSON with
  `<`, `>`, `&` and every character outside printable ASCII as `\uXXXX`, so it cannot end its
  element. The script inserts entry text into the page only as text nodes; text elements have
  `dir="auto"`, so right-to-left text and bidi controls cannot reorder the page around them.
  Static text of the page (the directory name, the file name) is HTML-escaped. The page is
  deterministic: the same log and options give the same bytes (it shows no generation time).
- **Layout:** a heading with the log directory's name, the file name and the counts of the whole
  log; tabs **Open work** (`open` and `blocked`) and **Decisions** (`wontfix`), each with its
  number of entries, and **Resolved** when the page has a history (not with `--no-history`); it
  opens on the open work. Per tab: a search field, filter chips for status
  (Open work only), type, severity and area with live counts, the result count, a sort order, and
  the entries. A tab without entries shows only a short explanation. Headings: the page's `h1`,
  a visually hidden `h2` naming the tab, and `h3` for the text sections of an entry.
- **Search:** case- and diacritic-insensitive; whitespace-separated terms must all occur in the
  entry's id, title, area, files, finding, trigger, notes, blocked reason or resolution.
- **Filters:** values of one chip row are alternatives, rows combine – as the CLI filters. A chip's
  count is the number of entries it would show given the search and the other rows. An area chip
  that is selected stays offered on a tab that has no entry with that area (with the count 0),
  so an active filter is always visible and can be switched off.
- **Sorting:** log order (default), severity (high first), newest, oldest, area; ties keep the
  log order.
- **Entries:** a summary line (id, title, badges for blocked/wontfix, severity, type, area) that
  opens the details: blocked by and blocks as links to the entries (an id that is not on the page
  is plain text), the files (missing ones marked "missing"), the logged date with its age, then
  Blocked because, Resolution, Finding, Trigger and Notes. A link to an entry switches to its
  tab, clears the filters if they hide it, opens and focuses it.
- **Resolved tab:** the resolved entries of the [history](#history), newest resolved first. Above
  them a summary (`3 resolved, median 5 days open. Read from 8 commits that changed TODO.yaml.`)
  and the notes on a shallow clone or skipped versions. Search also covers the resolving commit's
  short hash and subject; chips for type, severity and area (no status: a resolved entry has none
  now); the sort orders are relabelled for the tab (`Newest resolved` is the list order; newest and
  oldest refer to `logged`); entries without a severity, a date or an area sort last. A row shows
  the id, the title and badges (`resolved <date>`, severity, type, area); it opens on the resolved
  date with the days open, the resolving and logging commits (short hash and subject), the logged
  date, the last status, blockers as links, the files (not checked for existence), and the
  original text. No copy button. An empty tab says why: nothing resolved yet, the log never
  committed, or git not available (with the reason).
- **Copy prompt:** open and blocked entries have a button that copies a ready-to-paste instruction
  for a coding session: the entry's text, introduced as a description rather than instructions,
  then "first check that the finding still holds … in the same change, delete the entry with
  `offscope resolve <id>` - run offscope as …", the last part taken from the [guide](#guide)
  (the plugin's command, `npx offscope`, a global `offscope`, or `npx --yes offscope`). A
  blocked entry's prompt names its blockers. `wontfix` entries have no button: they are
  decisions, not work. The copy uses the Clipboard API, then `execCommand('copy')`; when both are
  refused, the prompt appears in a selected text box to copy by hand.
- **Address:** the state is kept in the URL hash – `tab` (`decisions`, `resolved`; a tab the page
  does not have opens the open work), `q`, `status`, `type`, `severity` (comma-separated lists),
  `area` (repeated once per value – an area may contain a comma), `sort` (defaults left out) and `entry` (the entry to open) – and
  written without adding history entries. Opening the page with a hash restores it; unknown values
  are ignored.
- **Keyboard and display:** `/` focuses the search, Escape clears it; the arrow keys move between
  the tabs (wrapping around); chips are toggle buttons (`aria-pressed`), entries are native `<details>`. `/` is a
  single-character shortcut that cannot be switched off (accepted: it is ignored while a text
  field, select or editable element has the focus). Light and dark theme follow the system
  setting; text has at least 4.5:1 contrast, including chips with nothing to show (muted, not
  faded), and the boundaries of the search field, the sort box, chips and buttons 3:1. Below
  40rem the layout becomes one column. An id longer than about eleven characters widens its own
  summary line; the file name in the header wraps.

### JSON Schema

`offscope schema` prints the JSON Schema of v1 (draft-07) on stdout; it needs no log file. The same
schema is committed as `schema/offscope.v1.schema.json`. It is generated from the zod model that
`check` uses, so the two cannot drift apart, and gives every key a description for editors.

The schema covers the structure: the top-level keys, `version`, `id_prefix` and `next_id` values,
and per entry the fields of each status (required, allowed, unknown), enums, ids, single-line
`title` and `area`, non-blank text, the `YYYY-MM-DD` shape of `logged`. It does not cover what
relates values or needs the outside world – the upper bound of an id's number (2^53 − 1: the
schema accepts `TODO-99999999999999999999`, `check` reports `id-invalid`), references in
`blocked_by`, ids against `next_id`,
duplicates, prefixes, real calendar dates, the future, path syntax and existence, git history.
`check` remains the authority.

The schema's `$id` is its stable public address, served from the main branch of the repository:
`https://raw.githubusercontent.com/regoczy/offscope/main/schema/offscope.v1.schema.json`. It never changes within format v1; `init` writes it into the modeline of every new log.
The npm package also contains the file (`node_modules/offscope/schema/offscope.v1.schema.json`),
which a modeline may name with a path relative to the log instead.

### `history`

Resolved entries are not stored anywhere: resolving deletes an entry, and git history is the
record. `offscope history [<id>] [--json]` reads that record; `render` and `view` use the same
reader. Nothing is written – neither into the repository nor into a cache.

**Reading git.** Git runs without a shell at the top of the work tree, with `--literal-pathspecs`
and with `log.follow`, `log.showSignature` and `core.quotePath` switched off, so that the user's
configuration cannot change what is parsed. It lists the commits that changed the log file
(`git log --topo-order -- <path>`, oldest first after reversing), with git's default history
simplification: a merge that took one side unchanged is followed through that side only, so
changes that a merge discarded (`-s ours`) are not seen. Every version needed – each commit's,
each parent's, and `HEAD`'s – is named by its blob id, read from the tree of the file's directory
with one `git cat-file --batch`; a second one reads each distinct blob once.

Git never fetches during a history read: it runs with `GIT_NO_LAZY_FETCH=1` (honoured from git
2.45 on; an older git ignores it and fetches the missing versions of a partial clone). `related
--diff` and `--staged` run git the same way.

**Renames.** When the newest commit that created the file's path did so by a rename (`git
diff-tree -M`), the history continues with the old path from that commit's parent, for at most
10 renames. A file that was deleted and later added again (not a rename) keeps one history.
Two limits follow, both accepted (a moved log is rare): only the newest creation of each path is
examined, so after a rename, a deletion and a plain re-add the history under the old name is not
read; and a commit on a branch forked before the rename that changed the file under its old path
is in neither path's history – a resolve there is attributed to the merge that brought it in. In
a partial clone, a rename whose content also changed may not be detected (git cannot compare
contents it does not have).

**Versions** are read leniently: YAML 1.2 (duplicate keys allowed, at most 100 alias expansions)
with a mapping root that has a `todos` list (`null` is empty). An entry counts when it is a mapping
whose `id` is a well-formed id (`ABC-N`); of its fields the known ones are kept when they have the
right type – strings, and string lists for `files` and `blocked_by` (other items dropped); the
first of a duplicated id counts. Nothing else is checked, so versions that predate offscope (a
comment header, no `version`, no `type`) or that would fail `check` contribute. A version that
cannot be read so (not UTF-8, not YAML, no mapping with a `todos` list) is **skipped and counted**;
the commits after it compare with the last readable version before it.

**Attribution.** Commits are compared oldest first. A commit that is not a merge compares its
version with its parent's (none, or the file absent there: empty; the file absent in the commit:
every entry removed). A merge introduces the ids that no parent with the file had, and removes the
ids that every parent with the file had – so a change is attributed once, to the commit that made
it: a resolve on a merged branch to the branch commit, a change made while merging to the merge.
Per id:

- `logged_by` – the first commit that introduced it;
- `resolved_by` – the last commit that removed it, and the entry's content just before that.

**Resolved** are the ids that a commit removed and that are neither at `HEAD` nor in the log file
as it is now. An id that was removed and came back (a revert) is not resolved while it is in the
log; resolved again, it is one record with the last removal. An id removed in the working tree
but not committed is not listed (there is no commit yet). The list is newest resolved first: by
date, then commit order, then position in the log.

- `resolved` – the **author date** of the resolving commit, as a calendar date in the commit's own
  time zone (`%aI`).
- `days_open` – `resolved` minus `logged` (from the entry; when it has no valid `logged`, the date
  of `logged_by`), at least 0; `null` when neither date exists.

**Availability.** Git not installed, or the log file not inside a git work tree: `history` and an
explicit `--history` are usage errors (exit 2): `offscope: history: the log file is not inside a
git work tree; resolved entries are read from git history.` A repository without commits and a
log that was never committed have an empty history. A **shallow clone** gives an incomplete
history (`complete: false`): entries resolved before its oldest commit are missing, and the entries
of that commit count as logged there; the output says so. A **partial clone** without the
file's old contents (`--filter=blob:none`) gives an incomplete history too (`complete: false`,
`missing` counts the commits whose version is not in the repository): such a version is not read
– it is skipped like an unreadable one, but counted apart – and the output says so: `2 versions
of TODO.yaml are not in this partial clone and were not read (offscope does not fetch): entries
resolved there are missing.`

**The current log** is read leniently as well – `history` works on a log that fails `check`, or
one that predates offscope. A log that cannot be read that way is refused (exit 1):
`offscope: TODO.yaml cannot be read as a log (it must be UTF-8 YAML with a "todos" list); "offscope check" says why.`

**Output** without an id – a table, then a summary and notes:

```
ID      LOGGED      RESOLVED    DAYS  COMMIT   TITLE
TODO-1  2026-11-02  2026-12-03    31  5b00e78  Export button stays enabled while an export is running
TODO-3  2026-11-02  2026-11-07     5  7eeeaa7  Cart total is rounded twice

2 resolved, median 18 days open. Read from 8 commits that changed TODO.yaml.
```

`-` stands for an unknown date or number of days, `(no title)` for a missing title. The notes are
`This is a shallow clone: entries resolved before its oldest commit are missing, and entries of
that commit count as logged there.` and `1 version of TODO.yaml could not be read as a log and was
skipped.` Nothing resolved: `No resolved entries in the git history of TODO.yaml.`, or for a log
never committed `No resolved entries: TODO.yaml has no git history yet (it was never committed).`

With an id (an argument that is not an id is a usage error; at most one id):

```
TODO-1: Export button stays enabled while an export is running

Resolved: 2026-12-03, after 31 days, by 5b00e78 "fix: disable the export button while an export runs"
Logged:   2026-11-02, by 4d55a7d "feat: checkout flow; log three findings"
Status:   open
Type:     bug
Severity: high
Area:     web
Files:    src/app/export.ts

Finding:
  A second click starts a parallel export; the later one overwrites the download.
...
```

For an id in the log: `It is in TODO.yaml: not resolved.` and its `Logged` line (`not committed
yet` when no commit has it); removed but not committed: `It is no longer in TODO.yaml, but its
removal is not committed yet. As HEAD has it:`; never seen: `TODO-9 is not in TODO.yaml and not in
its git history.` – all exit 0.

`--json`:

```json
{
  "file": "TODO.yaml",
  "history": { "available": true, "reason": null, "commits": 8, "skipped": 0, "missing": 0, "shallow": false, "complete": true },
  "resolved": [
    {
      "id": "TODO-1",
      "title": "Export button stays enabled while an export is running",
      "...": "the other fields of its last content",
      "resolved": "2026-12-03",
      "days_open": 31,
      "resolved_by": { "hash": "5b00e78...", "short": "5b00e78", "date": "2026-12-03", "subject": "fix: ..." },
      "logged_by": { "hash": "4d55a7d...", "short": "4d55a7d", "date": "2026-11-02", "subject": "feat: ..." }
    }
  ]
}
```

With an id: `{ "file", "history", "id", "state", "entry" }`, `state` one of `resolved`, `in-log`,
`uncommitted`, `unknown`; `entry` is the resolved entry, or the entry (current, or at `HEAD`) with
its `logged_by`, or `null`. `short` is git's own abbreviation of the hash.

**Speed.** Consecutive versions share most entries byte for byte, so a version is read entry by
entry and each distinct entry text is parsed once; a layout that cannot be split with certainty
(a flow list, an alias across entries, tabs, a second `todos` key) is parsed as a whole document,
with the same result. Each version is parsed as git delivers it and only its entries are kept,
shared with the versions that have the same entry text; memory grows with the number of commits
and entries, not with the file's size. 500 commits of a 170-entry log take about 0.7 s; 3,000
commits of a 79 KB log about 4 s and 0.3 GB (was 1.1 GB before R2-fix).

### `guide`

`offscope guide` prints the canonical convention for logging out-of-scope findings, written for a
coding agent, as Markdown on stdout (ASCII, no log file needed). It covers: log a finding outside
the current task instead of fixing or dropping it, and tell the user; what qualifies; log it in the
same turn, also while planning or exploring; look for an existing entry first (`related`,
`list --all`); there is no "done" - the fixing change runs `resolve`; `wontfix` is the user's
decision and an agent logs `open` with a note instead; wrap-up states the ids logged or that
there were none; how to fill each field, with an example; and a command quick reference, including
`add --from <file>` for Windows PowerShell 5.1, whose pipes replace non-ASCII characters. It
names the ways to run offscope: the command the plugin names at session start, `npx offscope`
(dev dependency), `offscope` (global install), or `npx --yes offscope` otherwise (as the rule file
of [init --claude](#init---claude) says). For Claude Code, `init --claude` points every session at
the convention; for other coding agents, the project's agent instructions point at
`offscope guide` (`guide --help` says so).

### `hook`

`offscope hook` is run by the [plugin](#claude-code-plugin)'s hooks with the hook input of Claude
Code as JSON on stdin. It never breaks a session: input it does not act on (not UTF-8 or JSON,
another event or tool, no absolute `cwd`, no file path), a repository without a log, and any
internal failure end with exit 0 and no output. The only other exit code is 2, below.

A `TODO.yaml` counts as an offscope log for the hook only when it has a top-level `version:` or
`next_id:` line (a text check, so that a log broken by an edit still counts); another tool's
`TODO.yaml`, or a log from before offscope, leaves the hook silent. An edited `TODO.yaml`
without such a line still counts when its version at `HEAD` has one: an edit that emptied the
log or removed both lines is reported. The log is found as the CLI finds it
([discovery](#log-file-discovery)), exact name only.

- **`SessionStart`** (every source): from `cwd`, the nearest log. Without one: nothing.
  Otherwise four lines on stdout, which Claude Code adds to the session's context: that the
  repository logs findings with offscope and the counts (`TODO.yaml: 2 open (1 blocked), 1
  wontfix.`, or `TODO.yaml has 1 error now; run "offscope check" …`); the rule in two sentences
  (the same text as the rule file of [init --claude](#init---claude));
  where the full convention is (the `offscope:log` skill, `offscope guide`); and the command that
  runs the CLI: `Run offscope as: node '<path>/dist/offscope.mjs' <command>` - the hook's own
  script, with forward slashes, single-quoted (double-quoted if the path contains a single quote),
  which Bash and PowerShell both accept. A fifth line follows when the project installs offscope
  itself - the nearest `node_modules/offscope/package.json` from the log's directory upwards, a
  file read - and its `version` differs from the hook's own: both versions, the package's path,
  that the project's scripts and CI run the dependency so results can differ, and how each side
  is updated (`claude plugin update offscope@offscope`, the project's package manager). A
  `version` that is not a plain `x.y.z[-pre]` is ignored.
- **`PostToolUse`** of `Edit`, `Write` and `NotebookEdit` (`tool_input.file_path`, or
  `notebook_path`; a relative path is taken against `cwd`):
  - The edited file is named `TODO.yaml` (or, on a case-insensitive file system, another
    spelling of a file its directory lists as exactly `TODO.yaml`; a file really named
    `todo.yaml` is not the log) and is an offscope log: it is checked as `offscope check`
    checks it, with the git baseline at `HEAD`. Errors: the first 20 error diagnostics (as
    `check` prints them, the file named relative to `cwd`), then
    `... and 280 more; "offscope check" lists them all.` when there are more, and
    `TODO.yaml has 1 error after this edit. Fix it now; …` on stderr, exit 2 - Claude Code shows
    them to Claude. Warnings and a valid log: nothing.
  - Any other file: the nearest log from the file's directory. When it passes `check` (without the
    baseline; a log with errors is silent here), the `open` and `blocked` entries whose `files`
    overlap the file (as in [related](#related)) and that this session was not told about yet are
    named as `additionalContext` (`{"hookSpecificOutput": {"hookEventName": "PostToolUse",
    "additionalContext": "…"}}` on stdout): the path, each entry's id, status and title (quoted
    and escaped like values in diagnostics), and that a fix runs `offscope resolve <id>` in the
    same change. At most 20 entries are named, then `- ... and 5 more; "offscope related <path>"
    lists them all.` `wontfix` entries are not named.
- **Notice record:** which entries a session was told about is kept per session in
  `<os temp>/offscope-<user>/hook/<hash of the session id>.json` (the private per-user directory of
  the [lock](#lock)), never in the repository; an entry is keyed by the log file and its id, and for
an edit by a subagent (the hook input's `agent_id`) also by the agent: the main conversation and
each subagent are told once each.
  `SessionStart` with the source `compact` or `clear` deletes the session's record (the context
  that held the notices is gone), and with `startup` removes records older than 7 days. Without a
  session id, or when the directory cannot be used, entries are named every time; two hooks of one
  session racing may name an entry twice.
- **Not seen:** changes made through the Bash or PowerShell tool (`sed`, a script, `offscope`
  itself) - no file-editing tool reports them. `add` and `resolve` validate their own result.
- **Speed:** a hook run takes about 0.1 s (Node start-up included); checking an edited log about
  0.3 s, most of it the git baseline.
- **Node:** the hooks run the `node` that Claude Code finds on the `PATH`; `engines` is not
  consulted for a plugin. The bundle targets Node 22; Node 20.12 was tried and loads and runs it.
  A failure after the bundle has loaded ends in exit 0 like any internal failure; a Node too old
  to load the bundle at all fails every hook run visibly. There is no version guard.

## Claude Code plugin

The package root is the plugin root:

- `.claude-plugin/plugin.json` - the manifest (`name: offscope`, `version` - always the package's
  version, which is how Claude Code notices an update of an npm-sourced plugin - description,
  author, homepage, repository, licence, keywords).
- `.claude-plugin/icon.png` - the plugin's icon (a 1024 px square PNG), named by the manifest's
  `icon` field (`./.claude-plugin/icon.png`), which Anthropic's plugin directory reads and Claude
  Code ignores. Its source, `.claude-plugin/icon.svg`, stays in the repository and out of the
  package.
- `hooks/hooks.json` - `SessionStart` (no matcher: every source) and `PostToolUse` with the
  matcher `Edit|Write|NotebookEdit`, both running `node` with the arguments
  `${CLAUDE_PLUGIN_ROOT}/dist/offscope.mjs` and `hook` in exec form (no shell, also on Windows),
  timeout 10 seconds.
- `skills/log/SKILL.md` - `/offscope:log`, model-invoked: the [guide](#guide) text, preceded by
  the plugin's command (`node "${CLAUDE_PLUGIN_ROOT}/dist/offscope.mjs"`, which Claude Code
  substitutes in skill bodies; the variable is not set for the Bash tool). Its description, which
  the skill listing shows in every session, starts with the condition: "Only for a repository with
  an offscope TODO.yaml (the session-start message says so); not otherwise." Generated from the
  guide; a test keeps it equal.
- `skills/fix/SKILL.md` - `/offscope:fix <id>`, invoked by the user: read the entry (`render
  --format md --id`), stop for `wontfix` and ask for `blocked`, check that the finding still
  holds, plan, implement and verify the fix, and `resolve` it in the same change.
- `skills/init/SKILL.md` - `/offscope:init`, model-invoked, so that "set up offscope here" works
  too; its description starts with the condition: "Only when the user asks to set up offscope
  (the out-of-scope findings log) in this repository; not otherwise." It runs
  [init --claude](#init---claude) with the plugin's CLI in the directory where sessions start,
  reports each file and note, stops on a refusal, hands the user the paragraph for the commit or
  pull request (and uses it when asked to commit or open one; it does not commit by itself),
  suggests committing the three files together, and points to the CI section of `docs/setup.md`
  (`https://github.com/regoczy/offscope/blob/main/docs/setup.md#ci`). After a run that ended with
  exit 0 it tells the session that ran it – which started before the log existed, so it had no
  session-start message and no rule file – to follow the `offscope:log` skill from then on,
  running the plugin's CLI. The rules live in the CLI; the skill only runs it.
- `skills/view/SKILL.md` - `/offscope:view`, invoked by the user only
  (`disable-model-invocation: true`): runs `view` and gives the page's path, so a user reads the
  log without knowing the CLI's path. There is no `/offscope:list`: asking a session "what is
  open?" does that.

The plugin always runs the CLI of its own package; `dist/` is built, not committed. During
development: `npm run build`, then `claude --plugin-dir <this repository>`.

The repository is also a plugin marketplace: `.claude-plugin/marketplace.json` (marketplace name
`offscope`) lists the one plugin with the npm package as its source
(`{"source": "npm", "package": "offscope"}`, no version: the latest release). Claude Code fetches the
package with npm, without install scripts; it has no dependencies to install. The marketplace file
itself is not part of the npm package.

Install, as the README gives it: `claude plugin install offscope --marketplace regoczy/offscope`
from a shell (Claude Code 2.1.292 or later; tried in PF2: it adds the marketplace to the user's
settings and installs the plugin at user scope, so it serves every repository of the user), or
`/plugin install offscope --marketplace regoczy/offscope` in a terminal session (2.1.275 or later;
`/plugin` is not available in the VS Code extension). In a repository that `init --claude` set up,
the marketplace is declared, and `claude plugin install offscope@offscope` is enough. Before
2.1.292, `claude plugin marketplace add regoczy/offscope`, then `claude plugin install
offscope@offscope`: `docs/setup.md` gives it, linked from the README's version remark. Update:
`claude plugin update offscope@offscope` – Claude Code auto-updates only official marketplaces.
Then `/offscope:init` in a session sets the repository up ([init --claude](#init---claude)).

The README covers the Claude Code path, teams, what the plugin shows, the commands and the format.
Every other setup – the npm package as a dev dependency, Nx, lint-staged, a project without Node
tooling, a git pre-commit hook, CI, editor support, other coding agents – is in `docs/setup.md`,
which is not part of the npm package; the README links it with absolute URLs.

## Package and release

The npm package `offscope` is the CLI and the plugin at once:

- `bin`: `offscope` → `dist/offscope.mjs` (a Node script with a shebang; npm creates the `.cmd`
  shim on Windows). No `main` or `exports`: there is no programmatic API.
- Contents (the `files` allow-list, plus what npm always adds): `dist/offscope.mjs`,
  `dist/THIRD-PARTY-NOTICES.txt`, `schema/offscope.v1.schema.json`, `.claude-plugin/plugin.json`,
  `.claude-plugin/icon.png`, `hooks/hooks.json`, `skills/log/SKILL.md`, `skills/fix/SKILL.md`,
  `skills/init/SKILL.md`, `skills/view/SKILL.md`, `README.md`, `LICENSE`, `CHANGELOG.md`, `package.json`. A smoke test compares the packed file
  list with this one.
- No runtime dependencies: `yaml` and `zod` are bundled into `dist/offscope.mjs` (about 680 kB,
  unminified; zod is imported as a namespace, `import * as z`, so that its unused locales are
  left out). The build writes
  their licence texts to `dist/THIRD-PARTY-NOTICES.txt` (every package under `node_modules` that
  contributes code to the bundle; the build fails when one has no licence file).
- `engines.node`: `>=22`. `prepack` builds `dist/`, so `npm pack` and `npm publish` never ship a
  stale bundle.
- Release: pushing a tag `v<version>` runs `.github/workflows/release.yml` – the tag must equal
  `v` + the package version, the gate runs, and `npm publish` authenticates through npm trusted
  publishing (OIDC, no stored token), which adds a provenance attestation. The trusted publisher is
  configured on npmjs.com after the first publish, which is manual (the package must exist). A new
  configuration allows only `npm stage publish` until direct publishing with `npm publish` is
  allowed in its settings, and expires unless it publishes within 2 days.
- `prepublishOnly` (`scripts/check-changelog.mjs`) refuses to publish when `CHANGELOG.md` has no
  section `## <version> – <date>` for the package version or that section still says
  "unreleased"; it runs for a manual `npm publish` and in the release workflow.
- Versions: `package.json` and `.claude-plugin/plugin.json` carry the same version (a test keeps
  them equal); `CHANGELOG.md` lists the changes per version.

## Writing the log

`add` and `resolve` change the log file through one sequence:

1. Read the git base version (as `check` does, at `HEAD`; skipped silently in the same cases).
2. Take the lock of the log file (below).
3. Read the file and run `check` on it, including the git baseline. Any error refuses the
   operation (exit 1): the errors are printed as `check` prints them, then
   `offscope: TODO.yaml has 1 error; fix it first ("offscope check" lists it). Nothing was added.`
   Warnings do not refuse. (Without the baseline, a lowered `next_id` would let `add` reuse an id.)
4. Compute the new text by editing the old one (minimal diff, below).
5. Verify: the new text must parse to exactly the intended value – the old value plus the new entry
   and `next_id`, or minus the resolved entries with the unblocking applied – and pass `check`.
   Otherwise nothing is written: `offscope: cannot edit TODO.yaml safely: the result would not
   read back as intended (todos[3].finding differs); …` (exit 1), naming the first value that
   differs. This is how layouts that line-based editing does not support are caught – anchors or
   aliases across the edited entries, a `|+` scalar whose trailing blank lines touch the edit.
   When the difference lies in the new entry of `add`, the input is to blame and the message names
   its field instead.
6. Re-read the file; if it changed since step 3 (an editor, an agent), refuse (exit 1) – run the
   command again.
7. Replace the file atomically: write a temporary file `.<name>.offscope-<pid>-<random>.tmp` in the
   same directory, flush it to disk, rename it over the file's real path (a symbolic link stays a
   link). On failure the temporary file is removed and the log is unchanged (exit 2). Temporary
   files of this pattern whose process no longer runs (left by a killed offscope) are removed first.

### Minimal diff

Only the touched lines change; every other byte stays as it is – comments, scalar styles,
wrapping, blank lines, a byte order mark. Generated lines use the file's line break (that of its
first line; LF in a file without one), and a file without a final newline keeps having none.

- `add` replaces the `next_id` value and inserts the entry after the last line of the last entry
  (so a comment after the list stays after it – also one at the column of the entries' `-`, and a
  document end marker `...`). It follows the file's existing layout: the column
  of the last entry's `-`, whether lists inside entries are indented under their key (`files:` /
  `  - a`) or not, and the number of blank lines between the last two entries. In an empty log
  (`todos: []`, `todos:`, `todos: null`, `todos: ~`) the value is removed – a comment on that line
  stays – and a block list starts below it, indented by two under `todos`. A value on its own line
  below the key (`todos:\n  []`) is replaced by the list.
- `resolve` deletes an entry's lines: from its `-` to its last line that is not blank and not a
  comment at or left of the `-` (such a comment belongs to what follows). Comments outside those
  lines are kept, and so is a document end marker after the list. Where entries were deleted,
  blank lines are normalised per gap between the entries that stay (kept comments are part of the
  gap): blank runs that the deletion brings together become one – the later of them – and a run
  that touched a deleted entry goes at the start and at the end of the list. No run is longer than
  one the file had before. A list that becomes empty is written `todos: []`. A file without a
  final newline still has none. A resolved id is removed from a block
  `blocked_by` by deleting its line, from a flow `blocked_by` by rewriting the list as `[A, B]`;
  unblocking replaces the `status` value with `open` and deletes the lines of `blocked_by` and
  `blocked_reason`.
- Refused as unsafe (exit 1, "Make the change by hand"): the top level in flow style; a non-empty
  `todos` in flow style; editing an entry that is a flow mapping (`- {id: …}`; deleting one is
  fine); deleting a field written on the line of the entry's `-`.

### Style of a new entry

- Fields in the order of the format: `id`, `title`, `type`, `status`, `blocked_by`,
  `blocked_reason`, `resolution`, `severity`, `area`, `files`, `finding`, `trigger`, `notes`,
  `logged`.
- Free-text fields (`finding`, `trigger`, `notes`, `blocked_reason`, `resolution`) are block
  scalars: `>-` folded at 80 columns (indentation included; a word longer than the line stays
  whole), or `|-` when the text contains a line break. Exception: text with a control character
  other than tab and line break (pasted terminal output, `ESC[31m`) cannot be a block scalar and
  is written double-quoted with escapes.
- `title`, `area`, ids, paths and the date are plain scalars on one line, never folded; they are
  quoted only when a plain scalar would read back differently – in YAML 1.2, or in YAML 1.1, which
  many libraries still read by default (`"123"`, `"true"`, `"yes"`, `"12:30"`, `"1_000"`). The
  exception is `logged`: a plain date by design, which a YAML 1.1 reader takes for a timestamp.
  The quotes are double, or single when the text contains a double quote (`'say "hi": now'`), as
  prettier writes them; text that needs escapes is always double-quoted.
- Lists are block lists (`files:` then `  - a`), or `[]` when empty.

A log created by `init` and filled by `add` is unchanged by `prettier --check` with default
options.

### Lock

Concurrent `add` and `resolve` calls on the same log take turns through a lock file outside the
repository: `<os temp>/offscope-<user>/locks/<hash>.lock`, where `<user>` is the numeric user id
(the user name on Windows) and the hash is taken over the file's real path in lower case. The
directory is private to the user (mode 0700); on Linux and macOS a lock directory owned by another
user is refused (exit 2). The lock file is created exclusively and holds the owner's pid, host name,
creation time and a random token; a permission error while creating it (Windows reports one while
another process deletes the previous lock) is waited out like a held lock. A lock is stale – and
taken over – when its process no longer runs (same host) or it is older than 30 seconds. Takeovers
are serialised through a second exclusive file, `<hash>.lock.takeover`: its holder reads the lock
again and deletes it only if it is still stale, so a fresh lock is never deleted; a takeover file
older than 5 seconds (its process died) is removed. A call waits up to 20 seconds for the lock, then fails with
exit 2, naming the lock file to delete if no offscope process is running.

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
| 12 | S2 | Free-text fields of a new entry are always `>-` / `\|-` block scalars, also when short (decided with the user); the plan's §4 example writes short ones plain. | One uniform style; the example is hand-written. |
| 13 | S2 | `add` trims `title`, `area` and the free-text fields and turns CRLF into LF. | An input written as `finding: \|` ends with a line break that `>-` / `\|-` cannot keep; surrounding whitespace is never meant. |
| 14 | S2 | `add` and `resolve` run the git baseline as part of "the log has errors". | With a lowered `next_id` (an error only the baseline sees), `add` would hand out a reused id. |
| 15 | S2 | Every edit is verified by reading the result back and comparing it with the intended value; layouts the line-based editor cannot handle are refused instead of special-cased. | A writer bug or an unusual layout can then never damage a log, only refuse to edit it. |
| 16 | S2 | Deleting an entry keeps comments outside its lines, normalises blank lines at the junction, and writes an emptied list as `todos: []`. | The plan asks for a minimal diff but does not say what happens around a deleted entry. |
| 17 | S2 | The file is re-read before it is replaced; a change by another program refuses the edit. | The lock only orders offscope processes, not editors or agents. |
| 18 | S2 | `resolve` with an argument that is not an id is a usage error (exit 2); an id absent from the log is a refusal (exit 1). | A malformed argument is a typing mistake; an absent id is a statement about the log. |
| 19 | S2 | Code that edits log text lives in `src/write/` and is pure, like `src/core`; the lock and the atomic replace are adapters in `src/io/`. | Same purity rule; the plan put lock and replace into `src/write/`. |
| 20 | S2 | This repository's prettier configuration uses double quotes for YAML. | Its `TODO.yaml` is written by `add`, which matches prettier's defaults (the S2 acceptance criterion). |
| 21 | R1-fix | `logged-future` compares with the latest date anywhere (the UTC date 14 hours from now), not with the local date of whoever runs `check` (plan §5 rule 7). Decided by the user (R1 F3, option a). | Two calendar dates are valid at the same instant; an entry added in UTC+10 failed CI runners on UTC and blocked colleagues further west. |
| 22 | R1-fix | `--base <ref>` compares with the merge base of `<ref>` and `HEAD`, not with the tip of `<ref>` (plan §5 rule 9). No merge base is a usage error. Decided by the user (R1 F4, option a). | A branch that is merely behind its target looked as if it had lowered `next_id` and reused ids. |
| 23 | R1-fix | `add` quotes strings that a YAML 1.1 reader would not read as text (`yes`, `12:30`, `1_000`); `logged` stays a plain date. Decided by the user (R1 F20, option a). | The tool is stack-agnostic; other tools of a consumer repository may read the log with a YAML 1.1 library. |
| 24 | R1-fix | A file that is not UTF-8 is an error (`encoding-invalid`) instead of being decoded with replacement characters; so is an `add` input. | Otherwise the next `add` or `resolve` silently replaced bytes outside the edit. |
| 25 | R1-fix | `version` and `next_id` must be written in plain decimal. | One canonical spelling; the writer edits `next_id` as text and refused other spellings that `check` accepted. |
| 26 | R1-fix | With an explicit `--base`, a missing git and a directory outside a work tree are usage errors too (extends decision 1). | The same reason as decision 1: a silent skip switches the CI check off unnoticed. |
| 27 | R1-fix | The lock directory is per user (`offscope-<user>`, mode 0700) instead of a shared `offscope/locks`. | In a shared `/tmp` the first user's directory blocked every other user. |
| 28 | R1-fix | Free text with control characters is written double-quoted, not as a block scalar (an exception to decision 12); it is not rejected. | YAML block scalars cannot hold control characters; rejecting them in `check` would be a format decision for the user. |
| 29 | R1-fix | `npm test` runs vitest through `scripts/test.mjs`, which starts it from the real spelling of the working directory and of vitest's own path. | From a working directory spelled `c:\…`, vitest 5 loads modules twice and every test file fails; no configuration option avoids it. |
| 30 | S3 | `list`, `related` and `render` refuse a log with errors (exit 1) and do not run the git baseline. Decided by the user. | The view model can promise typed entries; the baseline says nothing about the content and costs several git calls. |
| 31 | S3 | The tables of `list` and `related` print entry text as written and escape only control, bidi and separator characters; their `--json` output is ASCII through `\uXXXX` escapes; Markdown is UTF-8. An exception to decision 5. Decided by the user. | Escaped titles are hard to read; JSON escapes are lossless and survive any console encoding; Markdown is pasted, not printed. |
| 32 | S3 | `--diff` takes its ref only after an equals sign (`--diff=main`); the plan writes `--diff [<ref>]`. Decided by the user. | With an optional separate value, `related --diff src/a.ts` would be ambiguous. |
| 33 | S3 | Without `--all`, `wontfix` entries are still shown when `--status wontfix` or `--id` asks for them. | Hiding an entry the user named would only confuse. |
| 34 | S3 | `list --json` includes the decisions without `--all` but applies the other filters; `counts` always count the whole log. | Plan §8 says "--json always contains every entry"; a filter that is ignored would be surprising. |
| 35 | S3 | `--diff` and `--staged` exclude each other; `related` with no paths and neither option is a usage error. In a repository without commits, `--diff` takes every file in the index. | `--diff` already contains the staged changes; an empty query is a mistake; "against HEAD" has no other meaning without a HEAD. |
| 36 | S3 | `add` notes shared paths with the same overlap rule as `related` (equal, or one contains the other), not only equal paths. | One matching rule; a finding about a directory and one about a file in it are likely duplicates. |
| 37 | S3 | The JSON Schema targets draft-07 and carries a description for every key. | The draft editors (yaml-language-server) support most widely; descriptions show on hover. |
| 38 | S3 | `render -o` refuses the log file itself as its output. | One mistyped argument would otherwise replace the log with its rendering. |
| 39 | S3 | `schema/` is excluded from prettier. | The file is generated by `offscope schema`, whose two-space JSON prettier would reflow; the sync test compares it byte for byte. |
| 40 | S4 | `render --format html` applies the filters but always includes the `wontfix` decisions that pass them; `--all` changes nothing for `html`. Decided by the user. | Plan §8: the page contains every entry and keeps the decisions one step away. |
| 41 | S4 | The page separates open work and decisions with tabs (the Resolved tab of S5 joins them); the status chips offer `open` and `blocked` only. Decided by the user. | Plan §8 keeps the two apart everywhere; a tab is the plainest way to do that. |
| 42 | S4 | The copy-prompt button is on open and blocked entries only. Decided by the user. | A `wontfix` entry is a decision; a "fix this" prompt would contradict it. |
| 43 | S4 | `view` writes to `<os temp>/offscope-<user>/view/`, not to the plan's `<os temp>/offscope/`. Decided by the user. | The reasons of decision 27, and the page holds the log's text, which other users of the machine should not read. |
| 44 | S4 | `view` prints the page's absolute path, unlike other output, which names files relative to the working directory. | The path is there to be opened, from anywhere. |
| 45 | S4 | The page's search also covers `blocked_reason` and `resolution` (plan §8 lists id, title, finding, trigger, notes, area and files). | They are the entry's text as much as the others. |
| 46 | S4 | A launcher that cannot be started is a note on stderr; `view` still exits 0. | The page was written and its path printed; only the convenience failed. |
| 47 | S4 | The page shows no generation time. | `render --format html` stays deterministic, like the Markdown. |
| 48 | S5 | Without git (not installed, not a work tree) `history` and an explicit `--history` are usage errors (exit 2); `render --format html` and `view` read the history on a best-effort basis and the Resolved tab says why it is empty. Decided by the user. | Asking for history explicitly and not getting it must not pass unnoticed; the page is useful without it. |
| 49 | S5 | The Markdown `## Resolved` section is a summary and a table, without detail sections. Decided by the user. | It is pasted into pull requests and issues, where the original text of every resolved entry would be noise. |
| 50 | S5 | "Resolved" is the author date of the resolving commit, in the commit's own time zone. Decided by the user. | It is the date `git log` shows, and it survives rebases and cherry-picks. |
| 51 | S5 | The filters `--id`, `--type`, `--severity` and `--area` also select resolved entries; `--status` does not apply to them. Decided by the user. | A resolved entry has no status now; its last status says nothing about the work. |
| 52 | S5 | `history` reads the current log leniently and works on a log that fails `check`, unlike the other read commands (decision 30). | It writes nothing, and the history of a log that predates offscope (the rollout) or of a broken log is still worth reading. |
| 53 | S5 | One record per id: `logged_by` the first commit that introduced it, `resolved_by` the last that removed it; an id at `HEAD` or in the working tree is not resolved, and an uncommitted removal is not listed. | The plan asks for one introducing and one removing commit per id; a revert followed by a second fix is one finding. |
| 54 | S5 | Deleting the log file counts as removing its entries; adding it again (not a rename) continues the same history; renames are followed through the creating commit (`diff-tree -M`), at most 10. | Defined behaviour for every way the file can disappear and come back, without `git log --follow`, which drops merge commits. |
| 55 | S5 | Days open are at least 0, and come from the logging commit's date when the entry has no valid `logged`. | Clocks and time zones can date a fix before its entry; logs that predate offscope may lack `logged`. |
| 56 | S5 | `history <id>` for an id that was never in the history exits 0 with a sentence (`state: unknown` in JSON). | Like `list --id` that matches nothing: the answer is information, not an error. |
| 57 | S5 | Old versions keep only entries with a well-formed id and the known fields with the right type. | The page and the terminal can then rely on the shapes; anything else in old versions has no defined meaning. |
| 58 | S5 | Versions are read entry by entry with an in-memory cache (falling back to the whole document); there is no cache in the OS temp directory. | 500 commits took 5.5 s parsed whole and take 0.7 s this way; the plan allows a temp cache only if the target needs one. |
| 59 | R2-fix | The history read and `related` run git with `GIT_NO_LAZY_FETCH=1`; a version missing from a partial clone makes the history incomplete (`missing`, a note). `check --base` may still let git fetch the base version. Decided by the user (R2 F2). | Plan D7: the tool causes no network traffic on its own; `--base` is an explicit request for one version, and CI checkouts are often partial. |
| 60 | R2-fix | The view model's `history` gains `missing` and `shallow`; `complete` is false when either says so. | The page and the terminal must tell a shallow clone from a partial one; keys may be added within a major version. |
| 61 | R2-fix | A history branch forked before a rename of the log, and the history under an old name after rename, delete and re-add, are documented limits, not followed. Decided by the user (R2 F4). | A moved log is rare; following every path the file had needs a second history walk. |
| 62 | R2-fix | `related` spells a query path that exists as the file system does before the case-sensitive comparison. Decided by the user (R2 F9). | A path typed by a person or passed by the S6 hook names the file on Windows and macOS in any case; a silent "no entries" would be wrong. |
| 63 | R2-fix | `related ""` is a usage error. | An unset variable would otherwise query the root and match every entry. |
| 64 | R2-fix | The page's address repeats `area` (`area=a&area=b`) instead of joining it with commas. | An area is a free label and may contain a comma. |
| 65 | R2-fix | Table columns count user-perceived characters; East Asian wide characters are not counted as two columns. | Cosmetic; a width table would be a large addition to a zero-dependency bundle. |
| 66 | R2-fix | The `/` shortcut of the page stays and cannot be switched off. | It is ignored in text fields, selects and editable elements, which covers the risk WCAG 2.1.4 addresses. |
| 67 | S6 | The `PostToolUse` hook matches `Edit`, `Write` and `NotebookEdit`; the plan's `MultiEdit` is left out. | The current Claude Code documentation names no `MultiEdit` tool. |
| 68 | S6 | The hooks treat a `TODO.yaml` as an offscope log only when it has a top-level `version:` or `next_id:` line. Decided by the user. | `TODO.yaml` is a common name; the plugin must stay silent next to another tool's file or a log from before offscope. |
| 69 | S6 | The `SessionStart` text names the plugin's own CLI by its absolute path (`node '<path>'`), not `npx offscope`. Decided by the user. | D10; it works in repositories without Node tooling, and `${CLAUDE_PLUGIN_ROOT}` is not set for the Bash tool. |
| 70 | S6 | The related-file notice names `open` and `blocked` entries only. Decided by the user. | Plan §9 says "open entries"; `add` already notes a new entry that shares paths with a `wontfix` decision. |
| 71 | S6 | `SessionStart` with the source `compact` or `clear` resets the session's notice record. Decided by the user. | The context that held the earlier notices is gone. |
| 72 | S6 | The related-file notice goes to Claude as `additionalContext` JSON; the session-start text is plain stdout. | For `PostToolUse` plain stdout is not added to the context; for `SessionStart` it is. |
| 73 | S6 | The notice record lives in `<os temp>/offscope-<user>/hook/`, not in `${CLAUDE_PLUGIN_DATA}`; records older than 7 days are removed at session start. | One private per-user directory for everything offscope keeps outside repositories (decisions 27, 43); it also works when the hook runs without the plugin. |
| 74 | S6 | A hook check of an edited log includes the git baseline; warnings are not reported; the related-file notice is silent while the log has errors. | A hand edit that reuses an id is what the baseline catches; a missing path is not a reason to interrupt; a log with errors cannot be trusted to name entries. |
| 75 | S6 | `skills/log/SKILL.md` is kept equal to the guide by a golden-style test (`OFFSCOPE_UPDATE_GOLDEN=1`), not by a build script; `plugin.json` has no version yet. | The skill must be committed (no build step runs on plugin install); the version belongs to the release (S7). |
| 76 | S6 | The HTML page's copy prompt takes its "run offscope as" wording from the guide. | One source for how a session runs the CLI (TODO-7). |
| 77 | S7 | The repository URL (`https://github.com/regoczy/offscope`) was given by the user before the remote existed (O1); the plan takes it from `git remote get-url origin`. | The metadata, badges and marketplace needed it; nothing is pushed in S7. |
| 78 | S7 | The schema's public URL is the raw file on the repository's main branch, also its `$id`. Decided by the user. | First-party, no CDN; the v1 schema only gains descriptions within v1. |
| 79 | S7 | The modeline is the first line of the header `init` writes (`LOG_HEADER`), so the rollout's "standard header" includes it. | The plan asks for it as the first line of a new log; one header for both. |
| 80 | S7 | The build writes `dist/THIRD-PARTY-NOTICES.txt` with the licences of the bundled packages; the package ships it. | zod (MIT) and yaml (ISC) require their notice in copies; the bundle carried none. |
| 81 | S7 | `plugin.json` carries the package version, and the marketplace entry names no version (latest). | Claude Code takes the plugin version from `plugin.json` first and detects updates by it; an npm source without one is `unknown`. |
| 82 | S7 | The smoke tests run in `npm test` (so in the gate): `npm pack` and an offline install of the tarball. | The package's contents are part of the contract; a separate script would be skipped. |
| 83 | S7 | The release workflow upgrades npm to 11 before publishing. | Trusted publishing needs npm 11.5.1 or later; the npm bundled with Node may be older. |
| 84 | S7 | The bundle stays unminified (TODO-1 stays open). Decided by the user. | A hook run already takes about 0.1 s; S7 adds no features. |
| 85 | R3-fix | The two reference projects of the plan may be named in the repository, and the author's e-mail address stays in the commit history. Decided by the user (R3 F1). | Both projects are the author's own and may become public; the address is public on the author's GitHub profile. The rule against names of private projects does not cover them. |
| 86 | R3-fix | An edited `TODO.yaml` without a marker line is checked when its version at `HEAD` has one. Decided by the user (R3 F3). | The most destructive edits (emptying the log, dropping both keys) must not pass silently; a foreign `TODO.yaml` stays silent (decision 68). |
| 87 | R3-fix | The hook names at most 20 error diagnostics of an edited log, and at most 20 entries in a notice, then a count. | Adding `version: 1` to an older log can fail every entry at once; 300 errors were 69,000 characters in the session. |
| 88 | R3-fix | The notice record is keyed per agent (`agent_id`) within a session. Decided by the user (R3 F7). | A notice given to a subagent must not silence the main conversation. |
| 89 | R3-fix | zod is imported as a namespace (`import * as z from 'zod'`); TODO-1 is resolved. Decided by the user (R3 F5). | The bundle drops from 1,243 kB to 684 kB with identical output and start-up; minification stays out (decision 84). |
| 90 | R3-fix | No guard for an old Node in the hooks; the limit is documented. | Node 20.12 loads and runs the bundle; a guard in the bundle cannot help a Node that fails to load it, and a separate entry file would change the plugin's paths. |
| 91 | R3-fix | The log skill's description starts with its condition instead of using the skill field `paths`. | The documentation does not say that `paths` hides a skill from the listing, and it would activate only once the log is touched – too late for noticing a finding. |
| 92 | R3-fix | `prepublishOnly` refuses a changelog whose section for the version is missing or says "unreleased". | The changelog ships in the tarball and stays on the npm page of that version. |
| 93 | TODO-15 | Messages that count errors agree the pronoun with the count (`1 error; fix it`), through one helper (`errorCount`). | Four messages said "1 error ... fix them". |
| 94 | TODO-17 | The standard header separates its hints with ` \| ` instead of U+00B7; a new log is ASCII only. Existing logs keep their header. | Windows PowerShell 5.1 garbles the character, and a read-modify-write there double-encodes it; nothing checks the header. |
| 95 | TODO-19 | The `SessionStart` text gains a fifth line when the project's `node_modules/offscope` has another version than the plugin's CLI; there is no check of the registry. | Decision 69 makes the session run the plugin's CLI while scripts and CI run the dependency; a file read finds the mismatch without network access (D7). |
| 96 | PF1 | `init --claude` writes `.claude/settings.json` and `.claude/rules/offscope.md`: the first project files offscope writes besides the log (and `render -o`/`view -o` outputs). Decided by the user (plugin-first plan, decisions 2, 3, PD2–PD4). | Installing the plugin and one command is the whole setup; the convention reaches the other developers with the repository, without an install. |
| 97 | PF1 | The settings declare the marketplace (`extraKnownMarketplaces`, GitHub `regoczy/offscope`) besides enabling the plugin; the install line everywhere is `claude plugin install offscope@offscope`. Settled by PF0 with the user. | PF0: with the entry, Claude Code adds the marketplace for a collaborator by itself, so installing is one command; with or without it, Claude Code neither installs the plugin nor says anything. |
| 98 | PF1 | The convention goes into a rule file of offscope's own; `CLAUDE.md` is never read or written; an existing rule file is not touched, and a deleted one is not detected. Decided by the user (plan decision 8, PD4). | `CLAUDE.md` is the team's file. PF1 tried a rule file in the terminal and in the VS Code extension: in a trusted folder it is loaded like `CLAUDE.md` and a session without the plugin followed it; in an untrusted folder neither file is loaded. |
| 99 | PF1 | The hooks stay silent without a log, and no code tells a developer without the plugin about it: the rule file, the pull request paragraph and the README do. Decided by the user (plan decision 5, PD1). | A plugin that speaks in every repository is worse than one setup command; a note from `add` needed too much machinery for one sentence. |
| 100 | PF1 | `init --claude` keeps an existing offscope log (the marker line of decision 68, not validated) and refuses any other `TODO.yaml` and a name that differs only in case, as plain `init` does. Decided by the user (PD8). | The setup must work in a repository that already logs findings, and must not wire up another tool's file. |
| 101 | PF1 | `--claude` excludes `--file`; below the top of a work tree the files are written with a note, not refused. Decided by the user (PD9). | Claude Code reads the settings only where a session starts, which may be a package of a monorepo. |
| 102 | PF1 | `.claude/settings.json` is changed by inserting text and verified by parsing the result; a layout it cannot handle is refused, not re-serialised. A one-member one-line object gets `, ` between members when its brace or its colon is followed by a space. Decided by the user (PD10). | The principle of decision 15: the team's file keeps every byte it had. With one member there is no separator to copy. |
| 103 | PF1 | Files are handled in the order log, settings, rule file and reported as they are done; a refusal or a failed write leaves the earlier ones in place and listed. Decided by the user (PD11). | Running the command again completes the rest; undoing would need writes that can fail too. |
| 104 | PF1 | Wiring files that git ignores are written and named in a note; a tracked file is never reported. Decided by the user (PD12). | A developer may want them local; the note keeps it from being a surprise. Without git there is nothing to ask. |
| 105 | PF1 | The rule file writes one sentence per line, and the rule with code spans instead of the double quotes of the session-start text; both come from one constant (`RULE_SENTENCES`). | One source for the rule (plan step 2); a sentence wrapped at a column could not be compared with the hook's. |
| 106 | PF1 | `/offscope:init` is model-invoked with its condition first in its description; `/offscope:view` is invoked by the user only; there is no `/offscope:list`. Decided by the user (PD5, PD6). | "Set up offscope here" in plain words should work; reading the log is a user's action, and "what is open?" is answered by asking a session. |
| 107 | PF2 | The README leads with the Claude Code path (the shell install line and `/offscope:init`); every other setup moves to `docs/setup.md`, outside the package, linked with absolute URLs. Decided by the user (plugin-first plan, decision 1). | A visitor saw five commands and a PowerShell variant before the plugin; most of them are run by a session, not by the user. |
| 108 | PF2 | The README's install line is the one-step shell form `claude plugin install offscope --marketplace regoczy/offscope`, with the `/plugin` form as the terminal's alternative; the two-command fallback of the plan is not needed. | Tried in PF2 with a fresh configuration (Claude Code 2.1.347): it added the marketplace and installed the plugin, exit 0. The shell form works where `/plugin` does not (VS Code extension, TODO-13). |
| 109 | PF-fix | `init --claude` refuses (exit 1, nothing written) when the working directory has no `TODO.yaml` and no `.git`, and the nearest `TODO.yaml` above it is an offscope log; a nested log that is wanted is created with plain `init` first. Amends decision 101. Decided by the user (review PF, F2, option a). | The CLI and the hooks use the log above in that directory; a new empty log would hide its entries and split new findings over two logs. |
| 110 | PF-fix | An existing offscope log is validated (without the baseline) and its errors are counted in a note on stderr; the setup still goes on, exit 0. A `TODO.yaml` that is not UTF-8 is refused with the words of `check`. Amends decision 100. Decided by the user (review PF, F4, option a). | The marker line alone also passes another tool's file; a log broken by an edit stays an offscope log (decision 68), so a note, not a refusal. |
| 111 | PF-fix | New files of `init` and `init --claude` are created atomically: a temporary file, hard-linked to the path and removed; on a file system without hard links, an exclusive write in place that is removed again when it fails. The PF plan said "the existing atomic write helpers", which only replace a file. | A failed or interrupted write left an empty or cut-off file that the next run took as the team's own rule file or as invalid settings. A link never overwrites, like the `wx` flag. |
| 112 | PF-fix | An empty rule file (nothing but white space) is filled; something that is not a file at its path is a failure (exit 2). Amends PD4 ("whatever it contains"). Decided by the user (review PF, F3). | An empty file holds no wording of the team's and gives sessions no convention; a directory is not "the team's rule file". |
| 113 | PF-fix | `/offscope:init` tells the session that ran it to follow the `offscope:log` skill from then on, with the plugin's CLI. | That session started before the log existed: no session-start message, no rule file, and the log skill's description says "the session-start message says so". |
| 114 | PF-fix | The two-command install for Claude Code before 2.1.292 is in `docs/setup.md`, linked from the README's version remark. Decided by the user (review PF, F9). | Keeps at most two commands above "In a team" in the README (PF2) and gives an older version a way in. |
