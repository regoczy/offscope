# offscope

[![CI](https://github.com/regoczy/offscope/actions/workflows/ci.yml/badge.svg)](https://github.com/regoczy/offscope/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/offscope)](https://www.npmjs.com/package/offscope)
[![licence: MIT](https://img.shields.io/badge/licence-MIT-blue)](https://github.com/regoczy/offscope/blob/main/LICENSE)

**An out-of-scope findings log for AI coding sessions.**

While working on one task, a coding agent keeps noticing bugs and improvements that have nothing to
do with it, and they are either fixed on the spot, which bloats the change, or forgotten. offscope
gives them a home: a validated `TODO.yaml` at the repository root, a CLI that adds and resolves
entries so ids and dates are never made up, and a Claude Code plugin that teaches every session the
convention and checks the log after each edit. It works in any repository – Node, Java, Python or
no build at all – as long as Node 22 or later is on the machine.

## Quick start

```sh
npm install --save-dev offscope
npx offscope init                     # creates TODO.yaml

npx offscope add <<'EOF'              # one finding, as YAML on stdin; prints its id
title: Export button stays enabled while an export is running
type: bug
severity: medium
area: web
files: [src/app/export/export-button.component.ts]
finding: A second click starts a parallel export; the later one overwrites the download.
trigger: The next change to the export flow, or the first user report.
EOF

npx offscope list                     # the open work
npx offscope view                     # the HTML page in your browser (--no-open: only its path)
npx offscope resolve TODO-1           # in the change that fixes it: the entry is deleted
```

Windows PowerShell has no `<<'EOF'` here-document: write the entry to a file and pass that instead
(this also keeps non-ASCII text intact, which Windows PowerShell 5.1 pipes replace):

```powershell
npx offscope add --from entry.yaml    # entry.yaml holds the same YAML as above
```

`add` warns (`path-missing`) while a listed file does not exist – in a fresh project, the example
path does not. There is no "done" status: resolving an entry deletes it, and git history is the
record (`offscope history` reads it back once the log's changes are committed). Then [install the plugin](#claude-code-plugin), so that
sessions follow the convention by themselves.

## What it looks like

`offscope view` writes one self-contained page – no server, no network request – with search,
filters, the decisions not to fix something, and the entries resolved in git history:

![The HTML view: open work with filters, one entry expanded](https://raw.githubusercontent.com/regoczy/offscope/main/docs/images/view.png)

With the plugin enabled, Claude gets feedback without being asked. At session start:

```text
This repository logs out-of-scope findings with offscope. TODO.yaml: 4 open (1 blocked), 1 wontfix.
A bug or improvement outside your current task is not fixed on the spot and not dropped: log it with "offscope add" and tell the user. Fixing an entry means "offscope resolve <id>" in the same change.
The full convention: the offscope:log skill, or "offscope guide".
Run offscope as: node '/home/you/.claude/plugins/cache/offscope/offscope/0.1.1/dist/offscope.mjs' <command>
```

After editing a file that an open entry names:

```text
offscope: "src/auth/session.ts" is named by an open entry of TODO.yaml:
- TODO-3 (open): "Session refresh races with logout"
If your change fixes it, run "offscope resolve <id>" in the same change; "offscope render --format md --id <id>" shows an entry in full. If it is outside your task, leave it.
```

After a hand edit that breaks the log (shown to Claude as a blocking error):

```text
TODO.yaml:27: error TODO-2: status is "done", but there is no such status - a fixed entry is deleted, not marked. [entry-invalid-field]
  Run "offscope resolve TODO-2" in the change that fixes it (git history is the record).
TODO.yaml has 1 error after this edit. Fix it now; "offscope check" lists it again. Entries are added with "offscope add" and deleted with "offscope resolve", not by hand.
```

## Install and wire it up

offscope is one file with no runtime dependencies. Pick the wiring that matches the project; in
every case, `offscope check` is what keeps the log valid.

### An npm project

Install it and create the log as in the [quick start](#quick-start) (skip `init` if the log
exists), then add a script to `package.json`:

```sh
npm pkg set scripts.todo:check="offscope check"
npm run todo:check                    # TODO.yaml: ok - 0 open, 0 wontfix.
```

Run it wherever the project runs its other checks, and in CI (below).

### An Nx monorepo

Install it at the workspace root as above, and make the check a cached target of the root
`package.json`, with the log as its input (the `nx` property makes the root a project):

```json
{
  "scripts": {
    "todo-check": "offscope check"
  },
  "nx": {
    "targets": {
      "todo-check": {
        "cache": true,
        "inputs": ["{workspaceRoot}/TODO.yaml"]
      }
    }
  }
}
```

`nx run-many -t todo-check` (or `nx affected -t todo-check`) then replays the cached result while `TODO.yaml`
is unchanged. Two of its checks look further than the log – whether the listed paths still exist,
and the comparison with the committed version – so keep an uncached `offscope check --base …` in
CI.

### lint-staged

`offscope check` takes no file arguments, so give lint-staged a function, which runs the command
without appending the staged file names. The `.mjs` extension makes the file an ES module in any
project:

```js
// lint-staged.config.mjs
export default {
  'TODO.yaml': () => 'offscope check',
};
```

### A project without Node tooling

Only Node 22 or later is needed on the machine; nothing is added to the project. Run a pinned
version with `npx`, or install it once globally:

```sh
npx --yes offscope@0.1.1 check
npm install --global offscope        # then: offscope check
```

As a git pre-commit hook (`.git/hooks/pre-commit`, executable):

```sh
#!/bin/sh
git diff --cached --quiet -- TODO.yaml || npx --yes offscope@0.1.1 check
```

### CI

In CI, compare the log with the branch it will be merged into, so that a pull request cannot reuse
an id or lower `next_id`. That needs the full history (`fetch-depth: 0`). A GitHub Actions
workflow (`.github/workflows/todo.yml`; replace `main` if the default branch has another name):

```yaml
name: TODO.yaml
on:
  push:
    branches: [main]
  pull_request:
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npx --yes offscope@0.1.1 check --base origin/${{ github.base_ref || 'main' }}
```

In an npm project, install the dependencies first (`- run: npm ci`) and run the installed version:
`npx offscope check --base …`. A `--base` ref that does not resolve (a branch that was not fetched)
fails the check with exit code 2 instead of skipping it. While the log is not yet tracked by git –
the pull request that adds it – there is nothing to compare, and the comparison is skipped
(`check --json` says why).

### Editor support

`offscope init` writes a modeline as the first line of the log, so editors with the YAML language
server (VS Code's YAML extension, among others) validate and complete the file against the
[JSON Schema](https://raw.githubusercontent.com/regoczy/offscope/main/schema/offscope.v1.schema.json):

```yaml
# yaml-language-server: $schema=https://raw.githubusercontent.com/regoczy/offscope/main/schema/offscope.v1.schema.json
```

The schema covers the structure; `offscope check` remains the authority on every rule.

## Claude Code plugin

The npm package is also a Claude Code plugin. It brings:

- **the convention as a skill** – `/offscope:log`, which Claude loads when it notices something
  outside its task: when to log, what qualifies, how to fill each field, how to wrap up;
- **`/offscope:fix <id>`** – fix one entry: check that the finding still holds, plan, implement,
  verify, and resolve it in the same change;
- **hooks** – the session-start lines and the feedback shown [above](#what-it-looks-like). They
  stay silent in repositories without an offscope log.

Install it from the marketplace in this repository:

```text
/plugin marketplace add regoczy/offscope
/plugin install offscope@offscope
```

Or in one step (Claude Code 2.1.275 or later): `/plugin install offscope --marketplace regoczy/offscope`.
From a shell: `claude plugin marketplace add regoczy/offscope`, then
`claude plugin install offscope@offscope` (add `--scope project` to record it in the project's
`.claude/settings.json` for everyone working on it).

The plugin runs the CLI of its own package and needs `node` (22 or later) on the `PATH`; the
project itself needs no offscope dependency.

An installed plugin does not follow new releases by itself: Claude Code auto-updates only official
marketplaces unless you turn auto-update on for this one (`/plugin`, Marketplaces tab). Update it
with `claude plugin update offscope@offscope` (or Update now on the Installed tab of `/plugin`);
the new version loads after `/reload-plugins` or at the next start. When the project also depends
on offscope and the two versions differ, the session-start lines say so, since the project's
scripts and CI may then judge the log differently from the session.

Without the plugin – or for other coding agents – put a pointer into the agent instructions
(`CLAUDE.md`, `AGENTS.md`):

```markdown
Out-of-scope findings go into TODO.yaml with offscope; `npx offscope guide` prints the rules.
```

## Commands

| Command | Purpose |
|---|---|
| `offscope init [--claude]` | Create an empty `TODO.yaml` in the working directory; with `--claude`, also enable the plugin in `.claude/settings.json` and add the convention as `.claude/rules/offscope.md` (existing files keep their content). |
| `offscope check [--strict] [--base <ref>] [--no-git] [--json]` | Validate the log; with `--base`, also against the merge base with `<ref>`. |
| `offscope add [--from <file>]` | Add one entry from a YAML or JSON mapping on stdin (or a file); prints the id. |
| `offscope resolve <id>…` | Delete fixed entries and unblock the entries that waited on them. |
| `offscope list [filters] [--all] [--json]` | The open work; `--all` adds the `wontfix` decisions. |
| `offscope related [<path>…] [--diff[=<ref>]] [--staged] [--json]` | Entries whose files overlap the given or the changed paths. |
| `offscope render --format md\|html [-o <file>] [filters] [--all] [--[no-]history]` | The log as Markdown (for a pull request) or as the HTML page. |
| `offscope view [--no-open] [--no-history] [-o <file>]` | Write the HTML page to a private directory under the system's temp directory and open it. |
| `offscope history [<id>] [--json]` | Resolved entries, read from git history. |
| `offscope schema` | Print the JSON Schema of the format. |
| `offscope guide` | Print the logging convention, written for a coding agent. |
| `offscope hook` | Entry point of the plugin's hooks (reads the hook input on stdin). |

Filters: `--id`, `--status`, `--type`, `--severity`, `--area` (repeatable). Global options:
`--file <path>` (another log than the nearest `TODO.yaml`), `--help` (also per command),
`--version`. Exit codes: `0` success, `1` validation errors or a refused operation, `2` usage error
or a file that cannot be read or written.

## The format

```yaml
version: 1
next_id: 4
todos:
  - id: TODO-3
    title: Retry policy is duplicated in two HTTP clients
    type: improvement          # bug | improvement
    status: blocked            # open | blocked | wontfix – there is no "done"
    blocked_by:
      - TODO-1
    blocked_reason: Both clients are rewritten as part of the export fix.
    severity: low              # low | medium | high
    area: api
    files: []                  # root-relative paths; may be empty
    finding: The same back-off constants are defined in two places and already differ by one value.
    trigger: When either client is touched again.
    logged: 2026-12-09
```

`wontfix` records a decision – the finding was examined and is deliberately left as it is – and
only the user sets it. The [specification](https://github.com/regoczy/offscope/blob/main/docs/spec.md)
defines every field, every validation rule and diagnostic, and every command's output.

**Known limitation:** two branches that each add an entry take the same next id. After the merge
`offscope check` reports the duplicate id, and one of the two entries is renumbered by hand.

## How this was built

offscope was built in steps by Claude Code sessions, each starting fresh, from a
[master plan](https://github.com/regoczy/offscope/blob/main/docs/plans/2026-12-13-OFFSCOPE_MASTER_PLAN.md)
written with the author. Every step left a
[per-step plan](https://github.com/regoczy/offscope/tree/main/docs/plans) and a
[handoff note](https://github.com/regoczy/offscope/tree/main/docs/slices) for the next session,
and independent [review sessions](https://github.com/regoczy/offscope/tree/main/docs/reviews) tried
to break what had been built before a fix pass. The repository logs its own out-of-scope findings
in its [`TODO.yaml`](https://github.com/regoczy/offscope/blob/main/TODO.yaml).

## Development

Node 22 or later.

```sh
npm install
npm run gate   # typecheck, lint, format check, build, tests (with the package smoke tests), self-check
npm run todo:view   # open this repository's own TODO.yaml as an HTML page (after a build)
npm run todo:md     # print it as Markdown (after a build)
```

Releases: [CHANGELOG.md](https://github.com/regoczy/offscope/blob/main/CHANGELOG.md).

## Licence

[MIT](https://github.com/regoczy/offscope/blob/main/LICENSE)
