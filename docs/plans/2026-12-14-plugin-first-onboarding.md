# Plugin-first onboarding: plan

- **Date:** 2026-12-14
- **Status:** Not started – see the [progress table](#progress-table).
- **Resolves:** TODO-13, TODO-14.
- **Order:** after A1 (done-day pilot) and before A2 (app-skeleton) of the
  [master plan](2026-12-13-OFFSCOPE_MASTER_PLAN.md). A1 shows the tool in real use first; A2 is the
  template new projects start from, so it should start with the onboarding this plan builds.

## Why

A visitor who finds the repository reads the README and sees an `npm install`, an `init`, a
here-document, four more commands and a PowerShell variant before the plugin is even mentioned. The
conclusion is "this takes many steps", and they do not try it. Most of those commands are run by
Claude, not by the user, and the plugin already ships the CLI – but the README does not say so, and
starting in a new repository still needs `npx offscope init`: without a log the hooks stay silent,
so a session does not learn how to run the plugin's CLI.

Goal: **for a Claude Code user, installing the plugin and running one command in a session is the
whole setup** – also in a team, where the other developers are told what to install when they pull.

## How to use this document

This plan is to its steps (PF1, PF2) what the master plan is to S1–S7. A session that implements
one step follows the master plan's "How to use this document" with these differences:

1. Read this whole document, `CLAUDE.md`, `docs/spec.md` and all handoff notes in `docs/slices/`
   (the master plan's §1–§10 only where this plan points to them; its rules "valid for every step"
   in §11 apply as written).
2. Verify the starting state: the "Depends on" steps are ticked and `npm run gate` is green.
3. This document is detailed enough to be the per-step plan: instead of a separate file, append the
   step's implementation notes (order, deviations found on the way) to its section below.
4. Implement only that step; update `docs/spec.md` and its decisions table; write
   `docs/slices/PFN-handoff.md`; tick the step here; commit (`feat: PF1 …`).

## Decisions

### Agreed with the user

| # | Decision |
|---|---|
| 1 | The README leads with the Claude Code path: install the plugin, run one command. The npm package, CI, pre-commit hooks, Nx and other agents move to an "Other setups" part. |
| 2 | The plugin gets an `/offscope:init` command that sets up a repository with the plugin's own CLI – no npm install needed. |
| 3 | Team setup is part of it: the repository records that it uses the plugin, so a developer who pulls it is told what to install. |
| 4 | This is a separate plan, not an addition to the master plan. |

### Defaults (veto before PF1 starts)

| # | Topic | Default |
|---|---|---|
| PD1 | Hooks without a log | Stay silent, as in the spec. A plugin that speaks in every repository is worse than one setup command. |
| PD2 | CLI surface | `offscope init --claude`: creates the log when missing (an existing log is no longer an error with this option) and adds the missing Claude Code wiring (PD3, PD4). Plain `init` keeps its behaviour. Each file is reported as created, updated or already set up; exit 0 when everything ends up in place. The rules live in the CLI (one implementation per rule); the skill only runs it. |
| PD3 | `.claude/settings.json` | Next to the log. Adds `"enabledPlugins": {"offscope@offscope": true}` and, if the PF1 experiment shows it helps, the `extraKnownMarketplaces` entry for `regoczy/offscope`. Other keys, their order and the file's line endings are kept. A file that is not valid JSON, or whose keys have the wrong type, is not touched: a one-line `offscope: …` message, exit 1. This is the first file offscope writes besides the log – recorded in the spec's decisions table. |
| PD4 | `CLAUDE.md` | Next to the log; created when missing. Appends a short "Out-of-scope findings" section unless one that mentions offscope exists: the repository logs findings with offscope; with the plugin the convention loads by itself; without it, `npx offscope guide` prints the rules, and the user should be asked to install the plugin (the two `claude plugin` commands, `--scope project`). Line endings follow the file. |
| PD5 | `/offscope:init` skill | Model-invoked, with a narrow description ("only when the user asks to set up offscope in this repository"), so "set up offscope here" works too. Runs `node "${CLAUDE_PLUGIN_ROOT}/dist/offscope.mjs" init --claude`, reports the result, suggests committing the changed files and points to the README's CI snippet. |
| PD6 | `/offscope:view` skill | User-invoked only (`disable-model-invocation: true`): runs `view`, so a user reads the log without knowing the CLI path. No `/offscope:list` – asking Claude "what is open?" does that. |
| PD7 | Release | PF2 prepares 0.2.0 (CHANGELOG, versions). Publishing stays a user action (PF-P). |

## Facts to verify (PF1 step 1)

The Claude Code documentation was read on 2026-12-14
(<https://code.claude.com/docs/en/plugins/install.md>, `…/plugins/loading.md`):

- `claude plugin install <plugin>@<marketplace> --scope project` writes the `enabledPlugins` entry
  to `.claude/settings.json`. That turns the plugin on for collaborators but does not download it:
  each one runs the install command once; until then Claude Code reports that the plugin "isn't
  installed here". Plugins declared by a project load only after the folder trust check.
- The marketplace added with `claude plugin marketplace add` goes to the user's settings, not the
  project's. Whether an `extraKnownMarketplaces` entry in `.claude/settings.json` makes Claude Code
  offer the marketplace and the install to a collaborator – and in which clients (terminal, VS Code
  extension) – is not clearly documented.
- A collaborator opts out with `"offscope@offscope": false` in `.claude/settings.local.json`.

Verify these against the then-current documentation, then **try it with the user** on a scratch
repository and two checkouts (or two user profiles): what a second developer sees after a pull,
with and without `extraKnownMarketplaces`, in the terminal and in the VS Code extension. PD3 and the
README promise only what this showed; the result goes into the spec.

## Steps

### Progress table

| Step | Title | Kind | Depends on | Done |
|---|---|---|---|---|
| PF1 | `init --claude`, `/offscope:init`, `/offscope:view` | build | A1 | ☐ |
| PF2 | README and docs: plugin first, team setup, 0.2.0 | build | PF1 | ☐ |
| PF-P | Publish 0.2.0 (user action) | release | PF2 | ☐ |

### PF1 – `init --claude` and the plugin commands

1. Verify the facts above and run the experiment with the user. Settle PD3's
   `extraKnownMarketplaces` part.
2. **Core** (`src/core/`, pure): merge the wiring into a settings document given as text – parse,
   check the types of `enabledPlugins` and `extraKnownMarketplaces`, add what is missing, serialize
   keeping the order and the indentation found (two spaces for a new file) and the line endings;
   report "unchanged" when nothing is missing. The `CLAUDE.md` section: detect an existing one,
   append with the file's line endings, separated by one blank line. The section text lives in one
   place and is tested.
3. **Command** (`src/commands/init.ts`): `--claude` as described in PD2; writes go through the
   existing atomic write helpers; the log is created first, and a failure later leaves the earlier
   files done and says which ones. `--help`, the README's command table and `guide`'s quick
   reference mention the option.
4. **Skills:** `skills/init/SKILL.md` (PD5) and `skills/view/SKILL.md` (PD6). Not generated from the
   guide; a test checks that each runs the plugin's CLI path and that `init`'s description starts
   with its condition.
5. **Tests:** core merge cases (no file, empty object, keys present, `false` set by the user – kept,
   wrong types, invalid JSON, CRLF, a BOM, tab indentation); `CLAUDE.md` cases (missing, present
   with and without a section, CRLF, no trailing newline); CLI tests of `init --claude` on a fresh
   directory, on an existing log, and run twice (the second run changes nothing).
6. Spec: `init`, the plugin section (two new skills), the decisions table (PD1–PD6 as built, the
   experiment's result). Handoff note, tick, commit `feat: PF1 init --claude and plugin commands`.

**Not yet:** README restructuring, CHANGELOG, version bump (PF2). Anything for agents other than
Claude Code (master plan §10). Changing the hooks.

### PF2 – README and docs

1. Restructure `README.md`:
   - One paragraph on what it does, and the screenshot.
   - **Get started (Claude Code):** `claude plugin marketplace add regoczy/offscope`,
     `claude plugin install offscope@offscope --scope project`, then `/offscope:init` in a session.
     Shell commands first – they work in the terminal and in the VS Code extension, where `/plugin`
     is not available (TODO-13); the `/plugin` forms as the alternative for the terminal. One
     sentence on what happens from then on, and `/offscope:view` to read the log.
   - **In a team:** commit the files `init` changed; what a developer sees after pulling (as the
     experiment showed); opting out; the CI check protects the log whoever edits it.
   - **What it looks like:** as today.
   - **Other setups:** the npm package (dev dependency, `todo:check` script), Nx, a project without
     Node tooling, the pre-commit hook, CI, other agents (`CLAUDE.md`/`AGENTS.md` pointer).
   - Commands, the format, the rest: as today.
2. CHANGELOG 0.2.0; `package.json` and `plugin.json` versions (the release scripts and their tests
   say how); the pinned `offscope@0.1.1` examples in the README.
3. Resolve TODO-13 and TODO-14 in the same commit. Fold in any A1 finding about installation or the
   first steps; other A1 findings keep their own entries.
4. Read the README top to bottom as a first-time visitor would, on GitHub's rendering and on npm's.
5. Spec (plugin install text), handoff note, tick, commit `docs: PF2 plugin-first README`.

**Not yet:** publishing (PF-P).

### PF-P – Publish 0.2.0

The user runs the release workflow, as for 0.1.1. Afterwards: install the plugin from the
marketplace in a scratch repository and run `/offscope:init` once, with the user.
