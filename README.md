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
no build at all.

![The HTML view of the log: open work with filters, one entry expanded](https://raw.githubusercontent.com/regoczy/offscope/main/docs/images/view.png)

## Get started with Claude Code

You need Node 22 or later on the `PATH`. Install the plugin from a shell (Claude Code 2.1.292 or
later; [older versions](https://github.com/regoczy/offscope/blob/main/docs/setup.md#claude-code-before-21292)):

```sh
claude plugin install offscope --marketplace regoczy/offscope
```

The plugin is then available in the terminal and in the VS Code extension. The extension has no
`/plugin` command, so install from a shell there; in the terminal,
`/plugin install offscope --marketplace regoczy/offscope` in a session does the same.

Then start a Claude Code session at the top of the repository and type:

```text
/offscope:init
```

(or ask it to "set up offscope here"). It creates `TODO.yaml`, enables the plugin in
`.claude/settings.json` and adds the convention as `.claude/rules/offscope.md`; existing files keep
their content. It ends with a paragraph for the commit that adds them. That is the whole setup:
the session that ran it follows the convention from then on, and so does every later session.

## What happens then

Sessions follow the convention by themselves. When Claude notices something outside its task, it
logs it instead of fixing it on the spot or forgetting it, and tells you:

```text
> Rename getUser to loadUser in the auth module.

  Renamed it in src/auth/user.ts and its four callers; the tests pass.

  Logged TODO-3: "Session refresh races with logout" - a refresh that finishes after logout
  stores the old token again (src/auth/session.ts). It is outside this task, so I left it.
```

- **`/offscope:view`** opens the log in your browser as the page above: one self-contained file –
  no server, no network request – with search, filters, the decisions not to fix something, and
  the entries resolved in git history. To see what is open, you can also just ask.
- **`/offscope:fix TODO-3`** fixes one entry: Claude checks that the finding still holds, plans,
  implements and verifies the fix, and deletes the entry in the same change. There is no "done"
  status – git history is the record.
- The plugin checks `TODO.yaml` after every edit and names the open entries of a file when Claude
  touches it ([what that looks like](https://github.com/regoczy/offscope#what-it-looks-like)).

## Updating

A new version does not arrive by itself (Claude Code auto-updates only official marketplaces):
`claude plugin update offscope@offscope` – the plugin `offscope` from the marketplace `offscope` –
then start a new session.

## In a team

Commit the three files `/offscope:init` created, with the paragraph it printed as the commit
message or the pull request description. Then:

- **Nothing has to be installed by the others** besides Node 22 or later. Their Claude Code
  sessions load `.claude/rules/offscope.md` like `CLAUDE.md` and run the CLI with
  `npx --yes offscope`. Add the
  [CI check](https://github.com/regoczy/offscope/blob/main/docs/setup.md#ci) so that the log stays
  valid whoever edits it.
- **The plugin is optional for them,** one command: `claude plugin install offscope@offscope` (the
  marketplace is declared in `.claude/settings.json`, so it need not be added first). Claude Code
  does not prompt them: after a pull it adds the marketplace by itself, but installs nothing and
  says nothing. The pull request and the rule file mention the plugin.
- **Declining the plugin** – for someone who has it installed, which turns it on in every
  repository of theirs: set `"offscope@offscope"` to `false` under `enabledPlugins` in
  `.claude/settings.local.json`. Do not uninstall it at project scope: that edits the committed
  `.claude/settings.json` for everyone.

Claude Code reads the project's settings and rule files only in a folder the developer has trusted,
and only in the directory a session starts in. The team behaviour was tried on Windows with Claude
Code 2.1.347.

## What it looks like

With the plugin enabled, Claude gets feedback without being asked. At session start:

```text
This repository logs out-of-scope findings with offscope. TODO.yaml: 4 open (1 blocked), 1 wontfix.
A bug or improvement outside your current task is not fixed on the spot and not dropped: log it with "offscope add" and tell the user. Fixing an entry means "offscope resolve <id>" in the same change.
The full convention: the offscope:log skill, or "offscope guide".
Run offscope as: node '/home/you/.claude/plugins/cache/offscope/offscope/0.2.0/dist/offscope.mjs' <command>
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

## Other setups

offscope is also an npm package – one file, no runtime dependencies – and the plugin is not
required. [docs/setup.md](https://github.com/regoczy/offscope/blob/main/docs/setup.md) covers:

- [An npm project](https://github.com/regoczy/offscope/blob/main/docs/setup.md#an-npm-project) – a
  dev dependency, a `todo:check` script, and the CLI by hand
- [An Nx monorepo](https://github.com/regoczy/offscope/blob/main/docs/setup.md#an-nx-monorepo)
- [lint-staged](https://github.com/regoczy/offscope/blob/main/docs/setup.md#lint-staged)
- [A project without Node tooling](https://github.com/regoczy/offscope/blob/main/docs/setup.md#a-project-without-node-tooling),
  and a git pre-commit hook
- [CI](https://github.com/regoczy/offscope/blob/main/docs/setup.md#ci)
- [Editor support](https://github.com/regoczy/offscope/blob/main/docs/setup.md#editor-support)
- [Other coding agents](https://github.com/regoczy/offscope/blob/main/docs/setup.md#other-coding-agents)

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
