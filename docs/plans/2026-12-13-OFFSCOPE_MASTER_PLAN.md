# offscope – Master Implementation Plan

- **Date:** 2026-12-13
- **Status:** Implementation in progress – see the [progress table](#progress-table).
- **What it is:** a stack-agnostic tool for the out-of-scope findings log (`TODO.yaml`) that AI coding
  sessions keep while working on something else: one format, one CLI, one Claude Code plugin.
- **Distribution:** a public npm package named `offscope`; source in a public GitHub repository.
- **Audience:** written for the author's own projects first. The repository is also a public
  reference of the author's work, so the README, the history and these documents are written with an
  outside reader in mind.

## How to use this document

Every step in [§11](#11-implementation-slices) runs in a **new, fresh Claude Code session**. A build
slice session (S1–S7) must:

1. Read §1–§10 of this document (shared context), then its own slice section.
2. Read `CLAUDE.md`, `docs/spec.md` (exists from S1 on) and **all** earlier handoff notes in
   `docs/slices/`, and skim `git log --oneline`. The plan says what was intended; the spec and the
   handoff notes say what was actually built. Where they disagree, the code, the spec and the notes
   win – do not "fix" earlier slices back to the plan without asking.
3. Verify the starting state: every step under "Depends on" is ticked in the progress table and
   `npm run gate` is green **before** changing anything. If not, stop and report.
4. Write a per-slice implementation plan to `docs/plans/YYYY-MM-DD-sN-<name>.md` before coding, then
   implement **only** that slice. If the slice text is ambiguous or conflicts with the code, ask the
   user instead of guessing about anything a consumer can observe (file format, CLI behaviour,
   output).
5. Finish with `npm run gate` green.
6. Update `docs/spec.md` for every behaviour the slice added or changed, and append deviations from
   this plan to the spec's decisions table (one line each, with the why).
7. Write `docs/slices/SN-handoff.md` (max ~60 lines; template in `docs/slices/README.md`).
8. Tick the step in the progress table, log out-of-scope findings in this repo's own `TODO.yaml`
   (the tool is developed with itself – see the §11 rules), and commit.

Review and fix-pass sessions follow [§11 "Review steps"](#review-steps); rollout sessions follow
[§11 "Rollout"](#rollout-a1a2).

Everything in the repository – code, identifiers, comments, docs, commit messages, CLI output – is
written in **English**, whatever language the session speaks with the user.

---

## 1. Background

During a Claude Code session the agent regularly notices bugs and improvement opportunities that have
nothing to do with its current task. The convention in the author's projects is: do not fix them
drive-by, do not drop them – log them in `TODO.yaml` at the repo root. A small validator keeps the
file consistent.

That convention exists as hand-made copies in several projects, and the copies have drifted. Two of
them are available as read-only references, as local checkouts next to this repository:

| Reference (read-only) | Validator + schema | Wiring | Convention text | Log |
|---|---|---|---|---|
| `../done-day` | `tools/validate-todo.mjs`, `tools/todo.schema.mjs` – regenerated from a prose description in `docs/skeleton-build-prompt.md` | Nx `tools:test` target, `npm run todo:check` | `CLAUDE.md`, 6 lines | 18 entries |
| `../app-skeleton` | `tools/…` – another copy, differs from done-day's | – | – | empty |

A more complete version of the validator existed elsewhere; the rules in §5 are the union of all
versions. The done-day copy lacks several of them: it fails on a fully cleared list, crashes with a
stack trace on invalid YAML, accepts misspelled field names, and misses the id-reuse and future-date
checks. Every new project started from the skeleton adds another copy.

**Goal:** one versioned implementation that any project can use regardless of its stack (Angular,
Spring Boot, a full-stack Nx monorepo), with the validation run automatically instead of by
instruction, and with views that make the log useful to humans as well.

**This repository is public.** Never commit content from other projects (their `TODO.yaml` entries,
their code, names of private projects), absolute local paths, secrets or personal data. Fixtures and
examples are synthetic.

## 2. Decisions

### Agreed with the user

| # | Topic | Decision |
|---|---|---|
| 1 | Name | **offscope**. No "AI"/"agent"/"claude" in the name; the description and keywords carry that ("out-of-scope findings log for AI coding sessions"). |
| 2 | Shape | Not an importable library. Three layers: a language-neutral **format spec**, a **CLI**, and a **Claude Code plugin**. |
| 3 | File and ids | The log stays `TODO.yaml` at the repo root and ids stay `TODO-N` (existing commits and plan docs reference them). The id prefix is configurable. |
| 4 | Writes | The tool writes, not the agent: `add` assigns the id and the date, `resolve` deletes an entry and unblocks what waited on it. The next id is a real field, not a comment parsed by regex. |
| 5 | Validation | Runs automatically from a Claude Code hook after the log is edited, instead of an instruction to "run the check after every edit". |
| 6 | Triggers | A `related` command matches entries' `files` against changed or given paths, so entries surface when their files are touched. |
| 7 | Schema changes | New required field `type: bug \| improvement`; `files` may be empty; `check` warns when a listed path no longer exists. |
| 8 | Evolution | The file carries a format version, so a future format change can ship with a migration; a JSON Schema is published for editor support. |
| 9 | Human views | A self-contained **HTML** view with search and filtering, generated on demand and never committed; **Markdown** as a secondary output on stdout. |
| 10 | Language | Everything in the repository is English. |
| 11 | Process | Slices, each implemented by a fresh session; code reviews at selected points (not after every slice, more than one in total). |
| 12 | Distribution | Public npm package `offscope`; public GitHub repository, which doubles as a reference of the author's work. |
| 13 | Rollout | The author's own repos only: done-day, then app-skeleton. |
| 14 | `wontfix` | Kept as a status, but it is a decision record, not a work item: set only by the user or as the documented outcome of a review, and shown apart from the open work. |
| 15 | Resolved entries | Deleted, not stored: git history is the record. A `history` command and a Resolved tab in the HTML page read it on demand. |

### Default decisions (not explicitly discussed – veto any of these before the affected slice starts)

| # | Topic | Default |
|---|---|---|
| D1 | Stack | TypeScript (strict), ESM, Node ≥ 22. The CLI is bundled into a single file with **zero runtime dependencies** (`yaml` and `zod` are bundled in). |
| D2 | Tooling | esbuild-based bundle, vitest, eslint + prettier (100 columns, single quotes), `node:util.parseArgs` for arguments – no CLI framework. |
| D3 | Interface | The CLI and its `--json` output are the contract. No programmatic JS API in v1. |
| D4 | `severity` | Kept unchanged (`low \| medium \| high`). |
| D5 | Stale paths | A missing path in `files` is a **warning**; `--strict` turns warnings into failures. |
| D6 | HTML location | `offscope view` writes into the OS temp directory, so the consumer repo needs no `.gitignore` entry. |
| D7 | No network | The tool never makes a network request: no telemetry, no update check, no remote assets in the HTML. |
| D8 | Convention text | The canonical rules live in the tool (`offscope guide`) and are the source of the plugin skill; a project's `CLAUDE.md` keeps only a short pointer. |
| D9 | Plugin delivery | The npm package is also the plugin: the package root is the plugin root, and the marketplace entry uses the npm source. No build artefact is committed. |
| D10 | Plugin and CLI | The plugin always runs the CLI shipped in its own package; CI uses the project's dependency. The format `version` guards against skew. |
| D11 | No legacy migrator | Only one pre-offscope log with entries remains (done-day; app-skeleton's is empty), so converting it is a manual step of the rollout, not a public feature. `migrate` is reserved for a future format version. |
| D12 | Licence | MIT. |
| D13 | Process documents | This plan, the per-slice plans, the handoff notes and the review documents stay in the public repository: they show how the tool was built. |
| D14 | Reviews | A review step is two sessions: one writes the findings document, a later one fixes. The user can veto findings in between. |

### Open points

| # | Question | Needed before |
|---|---|---|
| O1 | The GitHub repository: the user creates it and adds the remote. S7 needs the URL for the package metadata, the badges and the plugin marketplace entry. | S7 |

## 3. Terminology

| Term | Meaning |
|---|---|
| **log file** | The `TODO.yaml` an invocation works on. |
| **root** | The directory containing the log file. Paths in `files` are relative to it. |
| **entry** | One item of the `todos` list. |
| **v1** | The format defined in §4. |
| **consumer repo** | A project that uses offscope. |
| **gate** | `npm run gate` in this repository (§7). |

## 4. File format v1

§4–§6 are the starting contract. S1 turns them into `docs/spec.md`, which is normative from then on.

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
| `id` | yes | `<id_prefix>-N`, N ≥ 1 without leading zeros. Assigned by `add`, never reused. |
| `title` | yes | One line. |
| `type` | yes | `bug` – something behaves incorrectly today. `improvement` – it works as intended but should be better (missing capability, tech debt, cleanup, hardening). |
| `status` | yes | `open` \| `blocked` \| `wontfix`. There is no `done`. `wontfix` is a decision, not a work item (see Lifecycle). |
| `severity` | yes | `low` \| `medium` \| `high` – how much it matters if left as is. |
| `area` | yes | Short label: a project, module or feature name, or a cross-cutting label such as `tooling`. |
| `files` | yes | Root-relative paths (files or directories) involved in the finding. May be `[]` when no file is involved (for example a data issue). Forward slashes only; no absolute paths, no `..` segments, no globs. |
| `finding` | yes | What is true today and why it matters. |
| `trigger` | yes | The condition that makes this worth doing. On a `wontfix` entry: the condition that would reopen the question. |
| `notes` | no | Remediation direction or context for whoever picks it up. |
| `logged` | yes | `YYYY-MM-DD`, the local date the entry was added. Assigned by `add`. |
| `blocked_by` | only when `blocked` | Non-empty list of ids that must be resolved first. |
| `blocked_reason` | only when `blocked` | Why it cannot proceed until then. |
| `resolution` | only when `wontfix` | Why the finding is deliberately left as it is. |

Unknown entry fields are errors, and so is a status-dependent field on the wrong status. Field order
is not validated; `add` writes the order of the example above (the status-dependent fields directly
after `status`).

### Lifecycle

- Fixing an entry means deleting it with `offscope resolve <id>`, in the same change as the fix.
  The commit that fixes a finding is therefore the commit that removes its entry, and git history
  is the record of resolved entries (`offscope history` reads it).
- `blocked` → `open` happens when the last blocker is resolved (`resolve` does this automatically).
- `wontfix` records a decision: the finding was examined and is deliberately left as it is. A fixed
  finding cannot be found again, so its entry is deleted; a tolerated one can, so its entry stays –
  it keeps later sessions from logging or investigating the same thing again.
- Only the user, or the documented outcome of a review, makes an entry `wontfix`. An agent never
  sets it on its own judgement. When the entry's `trigger` comes true, it goes back to `open`.
- Text edits and status changes are made by hand; `check` validates the result.

## 5. Validation rules

`check` reports **errors** (exit code 1) and **warnings** (exit code 0 unless `--strict`). Every
diagnostic has a stable code, names the entry it concerns, and says what to do about it. The
standard to meet:

```
TODO-12: blocked_by references TODO-9, which no longer exists – that blocker was resolved.
         Remove the reference, and set TODO-12 back to "open" once no blockers remain.
TODO-7:  this id is below the committed next_id (20) but is not in the committed file –
         ids are never reused. Add the entry with "offscope add" to get a fresh id.
```

Errors:

1. The file is not valid YAML, or the root is not a mapping with exactly the keys of §4.
2. `version` is missing or not `1` (a higher number → "written by a newer offscope, upgrade the tool").
3. An entry violates the entry schema (§4), including unknown fields and misplaced status fields.
4. Duplicate id; an id with the wrong prefix.
5. `next_id` is not greater than the highest id in the file.
6. `blocked_by`: a self-reference; the same id listed twice; a reference to an id that was never
   issued (≥ `next_id`); a reference to an id that no longer exists; a reference to a `wontfix`
   entry (it will never resolve); a cycle.
7. `logged` is not a valid calendar date, or lies in the future (local date).
8. A `files` path violates the path syntax.
9. Git baseline (only when the log file is tracked; skipped silently when git or a readable v1 base
   version is unavailable; disabled with `--no-git`): `next_id` is lower than in the base version;
   an id that is absent from the base version but below the base version's `next_id` (a reused id).
   The base is `HEAD` unless `--base <ref>` is given (CI can pass the target branch).

Warnings:

1. A `files` path does not exist under the root.

## 6. CLI contract

Log file discovery: the nearest `TODO.yaml` walking up from the working directory, stopping at the
directory that contains `.git`; `--file <path>` overrides it. No log file → exit 2 with a hint to run
`offscope init` (the `hook` command stays silent instead).

| Command | Slice | Purpose |
|---|---|---|
| `init` | S1 | Create an empty v1 `TODO.yaml` in the working directory; refuse if one exists. |
| `check [--strict] [--base <ref>] [--no-git] [--json]` | S1 | Validate the log file (§5). |
| `add [--from <file>]` | S2 | Add one entry from a YAML/JSON mapping on stdin or in a file; print the assigned id. |
| `resolve <id>…` | S2 | Delete entries and unblock the entries that waited on them. |
| `list [filters] [--all] [--json]` | S3 | List entries – the open work by default, `--all` adds the `wontfix` decisions; filters: `--id`, `--status`, `--type`, `--severity`, `--area`. |
| `related [<path>…] [--diff [<ref>]] [--staged] [--json]` | S3 | Entries of every status whose `files` overlap the given or changed paths. |
| `schema` | S3 | Print the JSON Schema of v1. |
| `render --format md\|html [-o <file>] [filters] [--all] [--[no-]history]` | S3, S4, S5 | Render the log; Markdown goes to stdout by default. |
| `view [--no-open] [--no-history] [-o <file>]` | S4, S5 | Write the HTML view to the OS temp directory and open it in the browser. |
| `history [<id>] [--json]` | S5 | Resolved entries, read from git history: all of them, or one id in detail. |
| `guide` | S6 | Print the canonical logging convention. |
| `hook` | S6 | Claude Code hook entry point (reads the hook JSON on stdin). |

Global: `--file <path>`, `--help`, `--version`.

Exit codes: `0` success (warnings allowed) · `1` validation errors, or a refused operation ·
`2` usage error, unreadable file, internal error. Results go to stdout, diagnostics to stderr.

## 7. Architecture

```
src/core/       format model (zod), parsing, validation, diagnostics, path matching, history
src/write/      minimal-diff text edits, entry serialiser, lock, atomic replace
src/render/     view model, Markdown renderer, HTML renderer
src/view/       HTML template, CSS and browser-side code (inlined at build time)
src/commands/   one thin module per CLI command
src/cli.ts      argument parsing, dispatch, exit codes
test/           synthetic fixtures; helpers for temp directories, temp git repos, running the CLI
schema/         offscope.v1.schema.json – generated, committed, sync-tested (S3)
skills/ hooks/ .claude-plugin/   the Claude Code plugin – the package root is the plugin root (S6)
docs/           this plan, spec.md, plans/, slices/, reviews/
TODO.yaml       this repository's own log
```

The layout is guidance; a session may adjust it and records the change in its handoff note. Rules
that are not negotiable:

- **`src/core` is pure.** It takes strings and objects and returns results. The file system, git and
  the clock are passed in, so every rule is testable without touching the disk or the real date.
- **One implementation per rule.** The CLI, the hook and the renderers all go through the same core.
- **Git is invoked without a shell** (`execFile` with an argument array); entry text never reaches a
  command line.
- **Cross-platform.** Development happens on Windows (PowerShell and Git Bash); CI and consumers
  also run Linux. Paths, line endings and process spawning must work on both. Logs in Windows
  checkouts usually have CRLF line endings.
- **Verify library APIs against current documentation** (zod 4, `yaml` 2, Claude Code plugins, npm
  publishing) instead of relying on memory.

Gate: `npm run gate` = typecheck + lint + format check + tests + build + `check` on this repo's own
`TODO.yaml` using the fresh build. CI (GitHub Actions) runs the gate on Windows and Linux.

Tests: table-driven unit tests for the core (one fixture per rule: the valid case and each
violation), plus integration tests that run the built CLI against temp directories and temp git
repos. A fixed bug gets a regression test.

## 8. Human views

Both views render the same view model (the `--json` output of `list`), which adds two computed
fields per entry: the ids it blocks, and its missing paths.

Open work (`open`, `blocked`) and decisions (`wontfix`) are kept apart everywhere. Counts report
them separately ("15 open, 3 wontfix"). `list` and the Markdown output show the open work and end
with the number of decisions; `--all` adds the decisions as their own group. The HTML page contains
every entry and opens on the open work, with the decisions one filter away. `--json` always
contains every entry.

Resolved entries are not stored anywhere (§4). When asked, the tool derives them from the git
history of the log file: `history` on the command line, a Resolved tab in the HTML page, and the
Markdown output with `--history`.

**Markdown** (`render --format md`): deterministic output on stdout – a summary line with counts, a
table (id, type, severity, status, area, title), then one detail section per entry. For pasting into
a pull request or an issue. It is never written to a file unless `-o` is given.

**HTML** (`render --format html`, `view`): one self-contained file.

- Inline CSS and JS, data embedded as JSON, no external request of any kind, works from `file://`.
  A restrictive Content-Security-Policy meta tag backs this up.
- Entry text is untrusted (an agent may have written it after reading hostile content): it is
  inserted as text nodes only, and the embedded JSON cannot terminate its `<script>` element.
- Free-text search over id, title, finding, trigger, notes, area and files; filters for status,
  type, severity and area; sorting; live counts; filter state kept in the URL hash.
- Blocking shown in both directions with links; missing paths marked.
- A Resolved tab (S5): what was resolved, when, after how many days and by which commit, with the
  original text of the entry.
- A "copy prompt" button per entry that puts a ready-to-paste instruction for a Claude Code session
  on the clipboard (fix this entry, then `offscope resolve <id>`). It must work without the plugin.
- Light and dark theme following the system setting; usable by keyboard; readable on a narrow window.
- Read-only. Editing stays with the CLI and the agent; there is no server.

## 9. Claude Code plugin

Purpose: the convention reaches every session without a copied `CLAUDE.md` section, and validation
happens without being asked for.

Facts verified against the Claude Code documentation on 2026-12-13 (S6 re-verifies before relying
on them):

- A plugin is a directory with `.claude-plugin/plugin.json` (`name` required), `skills/<name>/SKILL.md`
  and `hooks/hooks.json`; skills are invoked as `/offscope:<skill>`.
- `${CLAUDE_PLUGIN_ROOT}` is substituted in hook commands and in skill bodies, but is not set in the
  environment of commands the Bash tool runs. `${CLAUDE_PLUGIN_DATA}` is a persistent data directory.
- The portable hook form on Windows is exec form: `"command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/…"]`.
- `PostToolUse` receives `session_id`, `cwd`, `tool_name`, `tool_input` (with `file_path` for Edit and
  Write) on stdin. Exit code 2 shows stderr to Claude. A hook adds non-blocking context with
  `{"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": "…"}}`.
- `SessionStart` stdout becomes context; its matcher values are `startup`, `resume`, `clear`,
  `compact`, `fork`.
- A matcher such as `Edit|Write` is a list of exact tool names. Whether `MultiEdit` exists as a tool
  name is not documented – check the current tool names.
- Marketplace manifest: `.claude-plugin/marketplace.json` (`name`, `owner.name`, `plugins[]` with
  `name` and `source`). Sources include a relative path, a git URL and an npm package. **No build
  step runs on install**, and install scripts of npm sources do not run.
- A plugin `bin/` directory is put on the Bash tool's PATH, but claude.ai and Cowork do not install
  plugins that have one – do not use it by default.
- Local testing: `claude --plugin-dir <dir>`.

Design:

- The package root is the plugin root (D9). Hooks and skills run the CLI at
  `${CLAUDE_PLUGIN_ROOT}/dist/offscope.mjs`; the published package contains it, so nothing built is
  committed. During development: `npm run build`, then `claude --plugin-dir .`.
- **Skills:** `log` (the convention – when and how to log a finding; model-invoked) and `fix` (take
  an entry id, plan and implement the fix, resolve the entry). The `log` skill body is generated
  from the `guide` text.
- **Hooks**, all through `offscope hook`:
  - `SessionStart`: when a log file is found, print at most five lines – that the repo logs
    out-of-scope findings with offscope, the open-entry count, and the exact command that runs the
    CLI. Otherwise print nothing.
  - `PostToolUse` on the log file: run `check`; on errors exit 2 with the diagnostics.
  - `PostToolUse` on any other file: if open entries reference it, tell Claude once per session and
    entry (ids and titles, and that fixing one means resolving it).
- Hooks must be fast, must stay silent in repos without a log file, and must never break a session:
  an internal failure exits 0.

## 10. Out of scope

Do not build these; several are reasonable follow-ups once the tool is in use.

A `migrate` command (arrives with a format v2; see D11) · a multi-repository dashboard in `view` ·
an allowed-values list for `area` · standalone binaries (Bun `--compile` or Node SEA – only when a
consumer cannot have Node) · a programmatic JS API · one file per entry, or a merge driver for
parallel branches · a triage command or skill · status timelines and charts in the history · writing back from the
HTML view or a local server · globs in `files` · integrations for other coding agents beyond
`offscope guide` · a commit-message trailer convention · registering the schema with SchemaStore.

Known limitation to document, not to solve: two parallel branches take the same next id. After the
merge `check` reports the duplicate, and one entry is renumbered by hand.

---

## 11. Implementation slices

### Progress table

| Step | Title | Kind | Depends on | Done |
|---|---|---|---|---|
| S1 | Scaffold, spec, `check`, `init`, CI | build | – | ☑ |
| S2 | Write path: `add`, `resolve` | build | S1 | ☑ |
| R1 | Review: data integrity (S1–S2) | review | S2 | ☑ |
| R1-fix | Fix pass for R1 | fix | R1 | ☑ |
| S3 | Read path: `list`, `related`, Markdown, JSON Schema | build | R1-fix | ☑ |
| S4 | HTML view | build | S3 | ☑ |
| S5 | History: `history` and the Resolved tab | build | S4 | ☑ |
| R2 | Review: read side, HTML and history (S3–S5) | review | S5 | ☑ |
| R2-fix | Fix pass for R2 | fix | R2 | ☑ |
| S6 | Claude Code plugin, `guide`, `hook` | build | R2-fix | ☑ |
| S7 | Packaging, documentation, release readiness | build | S6, O1 | ☑ |
| R3 | Review: plugin, packaging, whole project | review | S7 | ☑ |
| R3-fix | Fix pass for R3 | fix | R3 | ☑ |
| P | Publish 0.1.0 (user action) | release | R3-fix | ☑ |
| A1 | Adopt in done-day (pilot) | rollout | P | ☑ |
| A2 | Adopt in app-skeleton | rollout | A1, PF2 ([plugin-first onboarding](2026-12-14-plugin-first-onboarding.md)) | ☐ |

Why the reviews sit where they do: **R1** covers everything that validates or rewrites a user's log
file – the code where a bug loses data, and the format that is hardest to change later. **R2**
covers the read side, the HTML view and the history reader before the plugin starts depending on
the CLI's output.
**R3** covers the plugin (it runs automatically in every session, so its mistakes are the most
intrusive) and the package, and checks the whole project for consistency before anything is published.

Rules valid for **every** step:

- Leave the gate green and the progress table current.
- Implement nothing listed under "Not yet" or in §10, even when it looks convenient.
- No new runtime dependency, and no network access from the tool, without a line in the spec's
  decisions table.
- The repository is public (§1): nothing from other projects, no absolute local paths, no secrets,
  no personal data – in files or in commit messages.
- The tool is developed with itself. Out-of-scope findings go into this repo's `TODO.yaml`: validated
  with `check` from S1, added with `add` from S2 (`node dist/offscope.mjs …`).
- Commit at the end of the step (Conventional Commits, step id in the subject, e.g.
  `feat: S2 add and resolve`). Never push, publish, or create a remote repository unless the user asks.

### Review steps

A **review session** (R1, R2, R3):

1. Reads §1–§10, `docs/spec.md`, and the handoff notes and per-slice plans of the slices in scope.
2. Reviews the commit range of those slices against the spec, this plan and `CLAUDE.md`; runs the
   gate; and actively tries to break the tool with the adversarial inputs listed in its section.
   The `/code-review` skill can be a starting point; the findings document is the deliverable.
3. Writes `docs/reviews/YYYY-MM-DD-RN-<scope>.md`, addressed to a fresh session that will fix the
   findings: scope and commit range; what was and was not verified; findings most severe first, each
   with an id (F1…), severity, `file:line`, how it was established (reproduced / confirmed by reading
   / plausible) and a fix direction. Decisions of §2 are not findings.
4. Changes no code. Commits the document and ticks the step.

A **fix-pass session** (RN-fix) reads the review document, then for every finding either fixes it
with a regression test, or records in the document why it is not fixed (rejected with the reason, or
deferred with the id of the `TODO.yaml` entry). It finishes like a build slice: gate, handoff note
`docs/slices/RN-fix-handoff.md`, progress table, commit.

---

### S1 – Scaffold, spec, `check`, `init`, CI

- **Objective:** a buildable, tested package whose `check` supersedes the hand-copied validators.
- **Outcome:** `node dist/offscope.mjs init` creates a v1 log; `… check` validates it with actionable
  messages.
- **Scope:**
  - Package scaffold per D1–D2 and §7; scripts `build`, `test`, `lint`, `format`, `typecheck`, `gate`;
    `LICENSE` (D12); a short `README.md` (what it is, that it is under development); a GitHub Actions
    workflow that runs the gate on Windows and Linux.
  - `CLAUDE.md`: what the repo is; that it is built step by step from this plan ("implement S3"
    means following "How to use this document", never more than the requested step); the gate; the
    non-negotiable rules of §7; the English rule; the public-repository rule of §1.
  - `docs/spec.md`: §4–§6 as the normative specification, a diagnostics table (code, severity,
    message, remedy) and an empty decisions table. `docs/slices/README.md` and
    `docs/reviews/README.md` with the conventions of this plan.
  - Core: parsing, the v1 model, every rule of §5 including the git baseline and the missing-path
    warning, diagnostics with stable codes.
  - Commands `init` and `check` (with `--json`, `--strict`, `--base`, `--no-git`, `--file`).
  - This repo's own `TODO.yaml`, created with `init`.
- **Tests:** one fixture per rule of §5; CRLF and LF input (generate CRLF variants in the test
  rather than storing them, so git cannot convert them); empty and null `todos`; invalid YAML;
  unknown keys; baseline checks in temp git repos (no repo, untracked file, lowered `next_id`,
  reused id, unreadable base version, `--base`); log file discovery.
- **Acceptance:** gate green on Windows; no input produces a stack trace; every error message names
  the entry and the remedy.
- **Not yet:** any command that writes entries, JSON Schema, listing, rendering, plugin.

### S2 – Write path: `add`, `resolve`

- **Objective:** entries are created and removed by the tool, so ids, dates and unblocking can no
  longer be got wrong.
- **Outcome:** `add` prints the new id; `resolve TODO-7` removes the entry and reports what it unblocked.
- **Scope:**
  - `add`: reads one mapping (YAML or JSON) from stdin or `--from <file>`; rejects `id` and `logged`
    in the input; `status` defaults to `open`; assigns the id from `next_id` and the local date;
    appends the entry and increments `next_id`; prints only the id on stdout.
  - `resolve <id>…`: removes the entries; removes their ids from other entries' `blocked_by`; an
    entry left without blockers becomes `open` and loses `blocked_by` and `blocked_reason`; reports
    every change. An unknown id fails the whole call and writes nothing.
  - Writer: **minimal diff** – bytes outside the touched regions do not change (comments, scalar
    styles, wrapping, blank lines between entries); the file's line-ending style and final newline
    are preserved; a new entry follows the file's existing indentation and entry separation.
  - New entries are serialised in a fixed style: field order of §4; free-text fields as `>-` folded
    at 80 columns, or `|-` when the text contains line breaks; `files` as a block list or `[]`.
  - Safety: the result is validated in full before it replaces the file (temp file + rename);
    otherwise nothing is written. A cross-process lock kept outside the repository makes concurrent
    calls safe; a stale lock is taken over.
  - Both commands refuse a log that currently has errors.
- **Tests:** byte-level golden tests for both commands on LF and CRLF files, and on hand-styled files
  (`>` and `>-` scalars, entries with and without blank lines between them, comments between
  entries); first entry into an empty log; cascading unblock; failures leave the file untouched;
  N parallel `add` processes yield N entries with distinct consecutive ids.
- **Acceptance:** a log produced by `init` and `add` is unchanged by `prettier --check` with default
  options; the git diff of an `add` shows only the new entry and the `next_id` line.
- **Not yet:** editing existing fields through the CLI, reformatting existing entries.

### R1 – Review: data integrity (S1–S2)

Scope: everything that validates or rewrites a log file. Attack list: byte preservation and line
endings under every edit; atomicity when a write fails midway; concurrent writers; hostile YAML
(anchors and aliases, duplicate keys, tabs, flow-style entries, multiple documents, a non-mapping
root, comments in unusual places, very large files); id edge cases (leading zeros, numbers beyond
the safe integer range, other prefixes); dates around midnight and time zones; git edge cases (no
git, detached HEAD, log file in a subdirectory, paths with spaces or non-ASCII characters, shallow
clones); Windows path handling; whether the spec, the diagnostics table and the code agree; whether
the tests assert behaviour or just mirror the implementation.

### S3 – Read path: `list`, `related`, Markdown, JSON Schema

- **Objective:** the log can be queried, entries surface when their files are being worked on, and
  editors can validate the file while it is being typed.
- **Outcome:** `related --diff` names the open entries that touch the current change.
- **Scope:**
  - The view model of §8 and its JSON form, documented in the spec as a contract.
  - `list` with the filters of §6 and the open-work default of §8: a compact table for the
    terminal, `--json` for tools.
  - `related`: explicit paths, `--diff [<ref>]` (changes against the ref, default `HEAD`, including
    untracked files), `--staged`. An entry matches when one of its paths equals a queried path or
    one is a parent directory of the other. Paths are compared case-sensitively, as git does.
    Exit code 0 whether or not anything matches.
  - `add` prints a note on stderr when existing entries share a path with the new one, so duplicates
    are noticed. This includes `wontfix` entries: it is the point where a finding that was
    deliberately left alone is kept from being logged a second time.
  - `render --format md` as in §8, with the same filters.
  - JSON Schema generated from the zod model, committed as `schema/offscope.v1.schema.json`, kept in
    sync by a test; the `schema` command. The schema covers per-entry structure only – `check`
    remains the authority.
- **Tests:** filter combinations; path matching (file–file, directory–file, Windows-style input,
  paths outside the root); diff sources in temp git repos; Markdown golden files, including titles
  that contain Markdown and table syntax; schema sync; the schema accepts the valid fixtures and
  rejects the structural violations.
- **Acceptance:** `related` and `list --json` run in well under a second on a 500-entry log.
- **Not yet:** HTML, `history`, hooks, the schema's public URL (S7).

### S4 – HTML view

- **Objective:** a person can read, search and filter the log comfortably, and hand an entry to a session.
- **Outcome:** `offscope view` opens a searchable page in the browser.
- **Scope:** everything under "HTML" in §8 except the Resolved tab; `render --format html`; `view`
  writing to
  `<os temp>/offscope/` (D6), printing the path and opening the default browser without a shell
  where the platform allows it, with `--no-open` and `-o`.
- **Tests:** unit tests for the browser-side filtering, sorting and search logic (written as pure
  functions shared by the tests and the inlined script); rendering tests proving that hostile entry
  text (`</script>`, event-handler attributes, HTML entities, very long words, right-to-left text)
  ends up as inert text; a test that the output contains no external URL reference.
- **Acceptance:** verified in a real browser with a realistic 20-entry log and with an empty log, in
  light and dark theme, at desktop and narrow widths, by mouse and by keyboard; the copy button
  works from `file://`. The page is what an outside reader sees first in the README screenshot –
  it should look considered, not generated.
- **Constraints:** no framework, no build-time asset pipeline beyond inlining; D7.
- **Not yet:** the Resolved tab (S5); multiple repositories in one view; any write-back.

### S5 – History: `history` and the Resolved tab

- **Objective:** resolved entries stay findable without being stored: the tool reads them out of git
  history when asked.
- **Outcome:** `offscope history TODO-41` says what the entry was, when it was logged and which
  commit resolved it; the HTML page has a Resolved tab.
- **Scope:**
  - A history reader: walk the commits that touched the log file, oldest first; read the file as of
    each commit; derive for every id the commit that introduced it and the commit that removed it,
    and keep the entry's last content before removal.
  - Old versions are read leniently – only the `todos` list and whatever fields an entry has – so
    versions that predate offscope or would fail `check` still contribute. A version that cannot be
    parsed is skipped and counted in the output.
  - Defined and documented behaviour for: merge commits (a change is attributed once, to the commit
    that made it); an id that was removed and came back (a revert); a renamed or moved log file;
    a shallow clone (say that the history is incomplete); no git at all.
  - `history [<id>] [--json]`: without an id, the resolved entries, newest first – id, title,
    logged, resolved, days open, commit. With an id, the entry's last content and both commits; for
    an id that is still in the log, the current entry and the commit that logged it.
  - The view model gains an optional `resolved` list. `render --format html` and `view` include it
    when git history is available (`--no-history` skips it); Markdown includes it only with
    `--history`.
  - The Resolved tab of §8: search and the filters that apply, a summary line (number resolved,
    median days open), and per row the dates, the days open, the resolving commit (short hash and
    subject) and the original text on expand. Commit subjects are untrusted text, like entry text.
- **Tests:** temp git repos built by the test helpers – linear history; an add and a resolve in one
  commit; a merge from a branch that resolved an entry; a revert that brings an entry back; a
  renamed log file; versions in a pre-offscope shape (comment header, no `version`, no `type`); an
  unparseable version; a shallow clone. Rendering tests for hostile commit subjects.
- **Acceptance:** run read-only against `../done-day` (`--file`), `history` reports a resolving
  commit for the ids that repo removed over time, and three spot checks agree with `git log`; a
  history of 500 commits that touched the log is read in about two seconds.
- **Constraints:** nothing about resolved entries is written into the consumer repo (a cache in the
  OS temp directory is acceptable if the performance target needs it); git without a shell; no
  output of the done-day run is committed.
- **Not yet:** status timelines, charts, statistics beyond the summary line.

### R2 – Review: read side, HTML and history (S3–S5)

Scope: query semantics, both views and the history reader. Attack list: path normalisation and matching on Windows and
Linux; `--diff` against unusual refs and in a repo without commits; stability and completeness of the
JSON contract; whether the JSON Schema and `check` agree on every structural rule; Markdown injection
through titles; HTML injection through every text field and through the embedded JSON; any network
request or external reference in the generated page; browser-opening with unusual output paths;
accessibility (labels, focus order, contrast in both themes); behaviour with 0, 1 and 500 entries;
consistency of filters between `list`, `render` and the page; `history` on unusual repositories
(merges, reverts, rewritten history, a renamed log file, shallow clones, thousands of commits) and
with hostile commit subjects.

### S6 – Claude Code plugin, `guide`, `hook`

- **Objective:** a session in any consumer repo follows the convention and gets validation feedback
  without a copied `CLAUDE.md` section.
- **Outcome:** with the plugin enabled, editing `TODO.yaml` into an invalid state is reported back to
  Claude immediately, and touching a file with open entries surfaces them once.
- **Scope:**
  - First re-verify the facts of §9 against the current Claude Code documentation.
  - `guide`: the canonical convention text, written for an agent. It must cover:
    - When you notice a bug or an improvement that is outside the current task: do not fix it on the
      spot and do not drop it – log it, then tell the user what you logged.
    - What qualifies: something a reviewer would want fixed eventually. Not stylistic preferences,
      speculative refactors, or anything the linter or formatter owns.
    - Log it the moment it is spotted, in the same turn. Findings made while planning or exploring
      count as much as findings made while implementing; writing one into a plan or a note is not
      logging it.
    - Before adding, look for an existing entry that covers the finding (`list`, `related`) and
      refer to its id instead of duplicating it.
    - There is no "done": the change that fixes an entry also runs `resolve`.
    - `wontfix` is the user's decision. Never set it yourself: if you think a finding should be
      left alone, log it as `open` and say so in `notes`. A finding that already has a `wontfix`
      entry is not logged again; if that entry's `trigger` has come true, tell the user.
    - Wrap-up is a verification step, not the moment to start logging: state the ids logged during
      the task, or say explicitly that there were no out-of-scope findings.
    - How to fill each field well (§4), with one good example, and a command quick reference.
  - `hook` and the plugin files exactly as designed in §9, with the per-session notice state kept
    outside the consumer repo.
- **Tests:** hook behaviour driven by recorded hook-input JSON on stdin for each event and case
  (no log file, valid edit, invalid edit, related file, repeated related file, malformed input);
  a test that the `log` skill body matches the `guide` text.
- **Acceptance:** a manual run with `claude --plugin-dir .` in a scratch repo on Windows: session
  start context appears; an invalid hand edit is reported to Claude; a related-file notice appears
  once; a repo without a log file shows nothing. Hook round trip stays well under half a second.
- **Not yet:** the marketplace entry and package metadata (S7); a triage skill.

### S7 – Packaging, documentation, release readiness

- **Objective:** a stranger – or a fresh session in a consumer repo – can install and use the tool
  from the README alone, and the repository reads well to someone judging the author's work.
- **Depends on:** O1 (the GitHub remote exists; take the URL from `git remote get-url origin`).
- **Scope:**
  - `package.json` for release: `bin`, `files` allow-list (including the plugin directories and the
    schema), `engines`, `repository`, description and keywords per §2 #1, licence, version `0.1.0`.
  - `.claude-plugin/marketplace.json` with the npm source (D9), and the plugin install instructions.
  - The schema's stable public URL (served from the npm package or from the GitHub repository);
    `init` writes the `# yaml-language-server: $schema=…` modeline as the first line of a new log.
  - README: the problem in three sentences; a 30-second quick start; a screenshot of the HTML view
    and a short transcript of the hook feedback; install and wiring for an npm project, an Nx
    monorepo (cached target with `TODO.yaml` as an input), lint-staged, and a project without Node
    tooling; plugin install; command reference; the format, linking to the spec; the known
    limitation of §10; a short "how this was built" section pointing to this plan, the handoff
    notes and the reviews. CI and npm badges.
  - `CHANGELOG.md`.
  - A release workflow: a version tag runs the gate and publishes to npm with provenance. Verify the
    current npm documentation for trusted publishing first; the first publish (step P) is manual.
  - A smoke test that packs the package, installs the tarball into a temp project and runs
    `init`, `add`, `check` and `resolve` through the installed binary; and one that loads the packed
    package as a plugin directory.
- **Acceptance:** `npm publish --dry-run` lists only what is needed; the smoke tests pass; a session
  given only the README can wire the tool into a scratch project.
- **Constraints:** no new features. Do not publish.
- **Not yet:** standalone binaries.

### R3 – Review: plugin, packaging, whole project (S6–S7)

Scope: S6 and S7 in depth, then the project as a whole. Attack list: hooks on malformed or unexpected
input, with paths outside the repo, in a repo without a log, and under repeated rapid edits; hook
noise – anything that would make a user disable the plugin; the plugin on Windows under both shells;
package contents and install from the tarball; README instructions executed literally; agreement
between spec, `guide` text, skill bodies, README and actual behaviour; leftover dead code and
unused dependencies; public-readiness – anything in the files or the commit history that comes from
another project, a local path, a secret or personal data; whether the repository makes sense to a
reader who starts at the README and knows nothing else.

### P – Publish

The user's action: publishing uses the user's npm and GitHub credentials. A session may prepare the
commands; it runs them only at the user's explicit request.

- The npm name `offscope` was unclaimed on 2026-12-13 and is not reserved. To secure it earlier, the
  user may publish a `0.0.x` pre-release any time after S2.
- The GitHub repository can be created and pushed at any point – CI exists from S1. Everything
  committed before that becomes public with the first push.

### Rollout (A1–A2)

Each rollout step is a fresh session **in the consumer repo**, following that repo's own `CLAUDE.md`,
gate and commit conventions. Checklist:

1. Add `offscope` as a dev dependency and point `todo:check` at `offscope check`.
2. Convert the log by hand (D11): replace the leading comment block with the standard header that
   `offscope init` writes; add `version: 1` and `next_id: N`, taking N from the old
   `# Next unused id: TODO-N` line, and verify N before committing: it must be greater than every
   id `offscope history` lists (it reads the pre-offscope log leniently, decision 52) and every id
   in the file. Nothing else checks it – `check` skips the baseline when the version at `HEAD` is
   not a v1 log, and a too-low N becomes the baseline, after which `add` reuses an old id
   (TODO-18). Add a `type` to every entry by reading its finding. Change
   nothing else in the entries – the git diff must show only these lines. Move project-specific
   hints from the old header (for example which `area` labels the project uses) into `CLAUDE.md`.
   Run `offscope check` and fix what it reports, including stale paths.
3. Delete the local validator and schema files, and the `yaml` / `zod` dependencies if nothing else
   uses them. Update the wiring (Nx target, its inputs).
4. Replace the `TODO.yaml` section of `CLAUDE.md` with a short pointer (the repo uses offscope; the
   rules are in `offscope guide`; any project-specific wrap-up rule stays), mention the plugin, and
   update other docs that describe the old validator.
5. Run the repo's full gate; commit there.
6. Problems with offscope itself are not patched around locally: report them, so they are fixed in
   this repository.

Per repo:

- **A1 – done-day (pilot).** 18 entries to classify. Also rewrite the validator description in
  `docs/skeleton-build-prompt.md` to reference offscope – that prose description is where the
  weaker copy came from. `zod` stays (the contracts library uses it). Findings from the pilot are
  fixed in offscope before A2.
- **A2 – app-skeleton.** The template new projects start from: adopting here is what stops new
  copies. Its log is empty, so the conversion is the header only; update the skeleton's own docs so
  that a project created from it starts with offscope.
