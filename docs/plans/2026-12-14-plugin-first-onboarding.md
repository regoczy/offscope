# Plugin-first onboarding: plan

- **Date:** 2026-12-14
- **Status:** In progress (PF0, PF1 and PF2 done) – see the [progress table](#progress-table).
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
whole setup.** In a team, one developer does that and commits the result; from then on

- **nothing has to be installed by the others:** their Claude Code sessions log findings too,
  because the convention arrives with the repository (a rule file of offscope's own, which Claude
  Code loads) and the CLI runs through `npx`;
- **the plugin is optional for them:** it adds the hooks and the slash commands, and installing it
  is one command, which the rule file, the pull request and the README name.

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

PF0 is an experiment, not a build step: it changes no code and needs no handoff note. Its result is
written into this document (its section, the facts and PD3), it is ticked, and committed as
`docs: PF0 …`.

## Decisions

### Agreed with the user

| # | Decision |
|---|---|
| 1 | The README leads with the Claude Code path: install the plugin, run one command. The npm package, CI, pre-commit hooks, Nx and other agents move to an "Other setups" part. |
| 2 | The plugin gets an `/offscope:init` command that sets up a repository with the plugin's own CLI – no npm install needed. |
| 3 | Team setup is part of it, on two levels (revised in the review of 2026-12-15). **Base, nothing to install:** a committed rule file makes every developer's Claude Code sessions log findings, with the CLI run through `npx`; the CI check protects the log. **Optional:** the plugin, for the hooks and the slash commands; the repository records that it uses it. |
| 4 | This is a separate plan, not an addition to the master plan. |
| 5 | The simple version (decided 2026-12-15, replacing a note printed by `add` under five conditions with two marker files – too much machinery for one sentence): no code tells a developer about the plugin. The rule file carries one standing line that the plugin is optional and how to install it; the pull request paragraph (decision 6) and the README say the same. |
| 8 | offscope does not edit the project's `CLAUDE.md`: that file is the team's own. The convention goes into a file of offscope's own, `.claude/rules/offscope.md` (PD4). Decided 2026-12-15. |
| 6 | `init --claude` prints a paragraph for the commit or pull request that introduces offscope to the team; that change is the first thing the other developers see (PD5). |
| 7 | Whether Claude Code itself offers or downloads the plugin for a collaborator (`extraKnownMarketplaces`) is settled by an experiment before PF1 (PF0). Settled on 2026-12-15: Claude Code adds the marketplace by itself but neither installs the plugin nor says anything, so the entry is written: it makes the install one command. |

### Defaults (veto before PF1 starts)

| # | Topic | Default |
|---|---|---|
| PD1 | Hooks without a log | Stay silent, as in the spec. A plugin that speaks in every repository is worse than one setup command. |
| PD2 | CLI surface | `offscope init --claude`: creates the log when missing (an existing log is no longer an error with this option) and adds the missing Claude Code wiring (PD3, PD4). Plain `init` keeps its behaviour. Each file is reported as created, updated or already set up; exit 0 when everything ends up in place. The rules live in the CLI (one implementation per rule); the skill only runs it. |
| PD3 | `.claude/settings.json` | Next to the log. Adds `"enabledPlugins": {"offscope@offscope": true}` and the `extraKnownMarketplaces` entry for `regoczy/offscope` (`{"offscope": {"source": {"source": "github", "repo": "regoczy/offscope"}}}`): PF0 showed that it makes the marketplace known to a collaborator, so that installing is one command. Other keys, their order and the file's line endings are kept. A file that is not valid JSON, or whose keys have the wrong type, is not touched: a one-line `offscope: …` message, exit 1. This is the first file offscope writes besides the log – recorded in the spec's decisions table. |
| PD4 | The rule file | `.claude/rules/offscope.md` next to the log, with the text [below](#the-rule-file). Claude Code loads every Markdown file under `.claude/rules/` that has no `paths` frontmatter at session start, like `CLAUDE.md` (see the facts). Created when missing; an existing file is left as it is, whatever it contains – the team may have edited it. `CLAUDE.md` is never read or written (decision 8). The file is the base level of decision 3 and must work alone: the rule itself (the sentence of the session-start message, from one source), how to run the CLI without the plugin, and the standing line about the plugin (decision 5). LF line endings. Deleting the file switches the base level off; nothing detects that (a `check` warning was offered and declined by the user). |
| PD5 | `/offscope:init` skill | Model-invoked, with a narrow description ("only when the user asks to set up offscope in this repository"), so "set up offscope here" works too. Runs `node "${CLAUDE_PLUGIN_ROOT}/dist/offscope.mjs" init --claude`, reports the result, suggests committing the changed files and points to the README's CI snippet. When `init --claude` created or changed a file, its output ends with [a paragraph for the commit or pull request](#the-paragraph-for-the-pull-request) (decision 6); the skill hands it to the user and uses it when asked to commit or to open the pull request. The text comes from the CLI, not from the skill. |
| PD6 | `/offscope:view` skill | User-invoked only (`disable-model-invocation: true`): runs `view`, so a user reads the log without knowing the CLI path. No `/offscope:list` – asking Claude "what is open?" does that. |
| PD7 | Release | PF2 prepares 0.2.0 (CHANGELOG, versions). Publishing stays a user action (PF-P). |
| PD8 | `init --claude`: an existing file that is not a log | "An existing log" in PD2 means an offscope log as the hooks recognise one (spec decision 68: a top-level `version:` or `next_id:` line). Any other existing `TODO.yaml` – another tool's file, a log from before offscope – and a file whose name differs only in case are refused as plain `init` refuses them: exit 1, nothing written, no wiring. Accepted by the user on 2026-12-15, like PD9–PD12. |
| PD9 | `init --claude`: where it runs | Claude Code reads `.claude/settings.json` only from the directory a session starts in. `--claude` and `--file` exclude each other (usage error), so the wiring is always next to a `TODO.yaml` in the working directory. When the working directory is inside a git work tree and is not its root, the files are written and a note on stderr says that sessions must start in this directory for the wiring to apply. |
| PD10 | `init --claude`: how `settings.json` is changed | By inserting text, not by re-serialising the document: the rest of the file stays byte for byte as it was (one-line arrays, indentation, key order, line endings, a BOM). The result is parsed and compared with the intended value before the file is replaced, and a layout the insertion cannot handle safely is refused with a one-line message, exit 1 – the principle of spec decision 15. This replaces "serialize keeping the order and the indentation found" in PF1 step 2. |
| PD11 | `init --claude`: partial failure | Files are handled in the order log, settings, rule file. A refusal (PD8, PD10, invalid JSON) is exit 1 and a failed write is exit 2, as elsewhere; in both cases the output lists what was already created or changed before the message. Running the command again completes the rest. |
| PD12 | `init --claude`: ignored wiring | When the working directory is inside a git work tree and git reports `.claude/settings.json` or the rule file as ignored, the files are still written and a note on stderr says that they will not reach the other developers. Without git: no check, no note. |

### The rule file

Draft of `.claude/rules/offscope.md`; PF1 may adjust the wording, not what it covers. The second
sentence is the rule as the session-start message states it.

```markdown
# Out-of-scope findings

This repository logs out-of-scope findings in `TODO.yaml` with
[offscope](https://github.com/regoczy/offscope). A bug or improvement outside your current task is
not fixed on the spot and not dropped: log it with `offscope add` and tell the user. Fixing an entry
means `offscope resolve <id>` in the same change.

If the session started with a message from offscope, run the CLI as that message says. Without one,
run it as `npx --yes offscope <command>`; `npx --yes offscope guide` prints the full convention.

The offscope plugin for Claude Code is optional: it checks `TODO.yaml` after every edit and names
the open entries of a file when it is touched. Install: `claude plugin install offscope@offscope`.
Not wanted: set `"offscope@offscope"` to `false` under `enabledPlugins` in
`.claude/settings.local.json` (do not uninstall it: that edits the settings everyone shares).
```

The last paragraph is information for whoever reads the file or asks a session about the plugin; it
does not tell sessions to recommend it. The install line is as PF0 found it: no `--scope` (the
user's own settings, every repository of theirs, the project's files untouched), and no marketplace
step – the project's `extraKnownMarketplaces` entry adds the marketplace at the first session.

### The paragraph for the pull request

Draft, printed by `init --claude` after the list of files when it created or changed one:

```text
For the commit or pull request that adds this:
  This repository now logs out-of-scope findings in TODO.yaml with offscope (https://github.com/regoczy/offscope). Claude Code sessions follow the convention from .claude/rules/offscope.md; nothing has to be installed. Optional: the offscope plugin checks the log after every edit and names the open entries of a touched file. After opening the repository in Claude Code once: claude plugin install offscope@offscope
```

## Facts

The Claude Code documentation was read on 2026-12-14 and again for the review on 2026-12-15
(<https://code.claude.com/docs/en/>: `plugins/install.md`, `plugins/loading.md`,
`plugins/troubleshooting.md`, `settings.md`, `hooks.md`, `skills.md`, `env-vars.md`). PF1 verifies
what it relies on once more.

- `claude plugin install <plugin>@<marketplace> --scope project` writes the `enabledPlugins` entry
  to `.claude/settings.json`. That turns the plugin on for collaborators but does not download it:
  each one runs the install command once. Until then they get **no prompt**: the only sign is a
  line ("is on in project settings but isn't installed here") in the Errors tab of `/plugin`.
- `claude plugin install <plugin> --marketplace <owner>/<repo>` adds the marketplace and installs in
  one step (Claude Code 2.1.292 or later). The marketplace goes to the user's settings, also with
  `--scope project`.
- `extraKnownMarketplaces` in `.claude/settings.json` applies once a collaborator trusts the
  folder: Claude Code then clones the marketplace in the background. What happens to the plugin is
  **contradictory in the documentation**: `loading.md` says in one section that Claude Code then
  "downloads enabled plugins that aren't cached yet", and in another that a plugin with an external
  source (offscope's is npm) is fetched only when the user's settings, an untracked
  `.claude/settings.local.json`, `--settings` or managed settings enable it – project settings are
  not in that list. No install prompt is documented. PF0 settled it: the second reading is what
  happens.
- A collaborator opts out with `"offscope@offscope": false` in `.claude/settings.local.json`.
- Claude Code reads `.claude/settings.json` from the session's primary working directory only, not
  from parent directories.
- A plugin has no way to run something at install time or to speak in a session where it is enabled
  but not installed.
- Rule files (`memory.md`): "Rules without `paths` frontmatter are loaded at launch with the same
  priority as `.claude/CLAUDE.md`"; every `.md` file under `.claude/rules/` is found, recursively.
  No approval step is documented for a rule file inside the project. Not documented: whether
  `.claude/rules/` of a parent directory is loaded (so it belongs where sessions start, like the
  settings), a minimum version, and whether the VS Code extension and the desktop app load rules as
  the terminal does – PF1 tries the terminal and the VS Code extension before it relies on PD4.
- Hooks in a committed `.claude/settings.json` run for every collaborator without an install, in
  exec form too (`command` and `args`), with `$CLAUDE_PROJECT_DIR`. When a plugin and the settings
  define the same hook, both run. Considered in the review as a third level (hooks without the
  plugin) and not planned: see "Not yet" of PF1.

## Steps

### Progress table

| Step | Title | Kind | Depends on | Done |
|---|---|---|---|---|
| PF0 | Experiment: what a collaborator gets from the project's settings | experiment | – | ☑ |
| PF1 | `init --claude`, `/offscope:init`, `/offscope:view` | build | A1, PF0 | ☑ |
| PF2 | README and docs: plugin first, team setup, 0.2.0 | build | PF1 | ☑ |
| PF-fix | Fix pass for the [PF review](../reviews/2026-12-15-PF-review-plugin-first-onboarding.md) | fix | PF2 | ☑ |
| PF-P | Publish 0.2.0 (user action) | release | PF2 | ☐ |
| PF-A | First real use of the new onboarding in a further project | rollout | PF-P | ☐ |

### PF0 – What a collaborator gets from the project's settings

With the user, on the published 0.1.1 (no new code is needed). A scratch repository with a log, and
a second developer simulated by a fresh `CLAUDE_CONFIG_DIR` (its own login, settings and plugins;
whether the folder trust decision moves with it is not documented – check it first, and use a
second OS user if it does not). The VS Code extension takes the variable from its
`claudeCode.environmentVariables` setting.

For each of the two settings files – `enabledPlugins` alone, and `enabledPlugins` with
`extraKnownMarketplaces` – and in the terminal and in the VS Code extension, record what the second
developer sees and has after trusting the folder:

1. Is anything shown (a prompt, a message, an entry in `/plugin`)?
2. Is the marketplace known afterwards (`claude plugin marketplace list`)?
3. Is the plugin downloaded and do its hooks run (the session-start message), with no further step?
4. If not: what is the shortest step that makes it run (`claude plugin install offscope@offscope`
   without adding the marketplace first? a click in `/plugin`?).
5. After `"offscope@offscope": false` in `.claude/settings.local.json`: is it off, and silent?

Outcome, written here and into PD3: whether `init --claude` writes `extraKnownMarketplaces`; the
install line of the rule file and of the pull request paragraph; what the README's "In a team"
part may promise.

#### Result (2026-12-15, with the user)

Windows 11, Claude Code 2.1.347 (it updated itself from 2.1.316 during the experiment), the
published plugin 0.1.1, four scratch repositories with a log. The second developer was a fresh
`CLAUDE_CONFIG_DIR`: a new user in every respect that matters here – no login, no plugins, only the
built-in marketplaces, and its own folder trust decisions (`.claude.json` lives in the directory).

| | `enabledPlugins` alone | with `extraKnownMarketplaces` |
|---|---|---|
| Shown at session start (terminal) | nothing | nothing |
| Marketplace known afterwards | no | **yes** – cloned at the first session start, no question asked |
| Plugin downloaded, hooks running | no | no, also not at a second start |
| `/plugin` (terminal) | Installed and Errors do not mention it | Installed: "Needs attention … couldn't load"; Errors: `Plugin "offscope" is on in project settings but isn't installed here`, with the command `claude plugin install offscope@offscope --scope project` |
| VS Code extension, `/plugins` | not run | no notice; the plugin is listed as available with an Install button; the marketplace is known |
| `claude plugin install offscope@offscope` | fails: `Plugin "offscope" not found in marketplace "offscope"` | **works**, without adding the marketplace |

Further findings:

- **Nothing notifies the second developer.** With the marketplace declared, the missing plugin is
  visible only to someone who opens `/plugin`; `extraKnownMarketplaces` shortens the install to one
  command. (A note printed by `add` was planned as the notification and dropped: decision 5.)
- **"Enter to resolve" in the Errors tab offers to uninstall**, not to install.
- **Uninstalling at project scope edits the committed file:**
  `claude plugin uninstall offscope@offscope --scope project` rewrote `.claude/settings.json` to
  `"enabledPlugins": {}` – committed, that turns the plugin off for everyone. The way to decline is
  `"offscope@offscope": false` in `.claude/settings.local.json`: the plugin is then listed as
  disabled, its skills are gone, and no error is shown.
- **Install scope:** `--scope project` (what Claude Code suggests) records the install for that one
  clone and leaves the project's files unchanged; without `--scope` the entry goes to the user's
  own settings and the plugin is enabled in their other repositories too. The second is what the
  rule file and the README recommend.
- **A developer who already has the plugin** (user scope) and opens a repository that enables it
  needs nothing: Claude Code records a project-scope install for that folder by itself.
- Before the folder is trusted, `extraKnownMarketplaces` has no effect: the install command fails
  as in the first column.
- After a successful install the next session has the plugin (its skills are offered, no errors).
- `claude plugin list` never mentions a plugin that the project enables and the user lacks.
- Not explained: in one terminal run the folder trust question did not appear at the first start
  (the folder was recorded as trusted) and appeared at the second.
- Not covered: macOS and Linux, the desktop app, `claude -p`. In the VS Code extension a
  workspace-level `claudeCode.environmentVariables` did not apply the variable; a separate VS Code
  instance started with the variable in its environment did.

Decided from this: `init --claude` writes `extraKnownMarketplaces` (PD3); the install line is
`claude plugin install offscope@offscope`; the README's "In a team" part says that nothing needs
installing, that the plugin is one command for whoever wants it, and that declining is done in
`.claude/settings.local.json`, not by uninstalling.

### PF1 – `init --claude` and the plugin commands

1. Verify the facts above that the step relies on; PD3 is as PF0 settled it. With the user, try
   that a session without the plugin follows a `.claude/rules/offscope.md` – in the terminal and in
   the VS Code extension. If it does not load there, stop and ask: the fallback is that
   `/offscope:init` shows the text and asks before adding it to `CLAUDE.md`.
2. **Core** (`src/core/`, pure): merge the wiring into a settings document given as text – parse,
   check the types of `enabledPlugins` and `extraKnownMarketplaces`, insert what is missing as text
   (PD10; a new file is written with two spaces and LF), verify the result by parsing it, and
   report "unchanged" when nothing is missing. The rule file's text and the pull request paragraph
   live in one place and are tested (the rule sentence equals the session-start one).
3. **Command** (`src/commands/init.ts`): `--claude` as described in PD2 and PD8–PD12; writes go
   through the existing atomic write helpers; the log is created first, and a failure later leaves
   the earlier files done and says which ones; git is asked without a shell (PD9, PD12); the pull request paragraph ends the output when a file was
   created or changed (PD5). `--help`, the README's command table and `guide`'s quick reference
   mention the option.
4. **Skills:** `skills/init/SKILL.md` (PD5) and `skills/view/SKILL.md` (PD6). Not generated from the
   guide; a test checks that each runs the plugin's CLI path and that `init`'s description starts
   with its condition.
5. **Tests:** core merge cases (no file, empty object, keys present, `false` set by the user – kept,
   wrong types, invalid JSON, CRLF, a BOM, tab indentation, one-line arrays and objects – the rest
   of the file byte-identical in every case; a layout that is refused); the rule file (missing – created;
   present with other content – untouched; `CLAUDE.md` present – untouched); CLI tests of
   `init --claude` on a fresh directory, on an existing log, and run twice (the second run changes
   nothing and prints no paragraph); on a `TODO.yaml` that is not an offscope log and on a case
   variant (PD8); with `--file` and in a subdirectory of a work tree (PD9); a refusal after the log
   was created (PD11); a `.claude/` that git ignores (PD12).
6. Spec: `init`, the plugin section (two new skills), the decisions table (PD1–PD12 as built, PF0's
   result). Handoff note, tick, commit `feat: PF1 init --claude and plugin commands`.

**Not yet:** README restructuring, CHANGELOG, version bump (PF2). Anything for agents other than
Claude Code (master plan §10). Changing what the hooks say. Hooks written into the project's
`.claude/settings.json` so that they run without the plugin: the CLI would have to be reachable on
every developer's machine (a dev dependency, a committed bundle, or `npx` on every edit), and a
developer who also has the plugin would get every message twice. A note from `add` that tells a
developer without the plugin about it, and a `check` warning for a missing rule file (both
considered on 2026-12-15 and dropped).

#### Implementation notes (2026-12-15)

Order: step 1 (facts, then the rule-file trial with the user), the texts and the settings merge in
the core, the git question, the command, the skills, the tests, the spec.

- **Facts, re-read 2026-12-15** (`memory.md`, `settings.md`, `skills.md`, `plugins-reference.md`):
  as listed above. Rules without `paths` load at launch "with the same priority as
  `.claude/CLAUDE.md`"; `.claude/settings.json` is read from the session's primary working
  directory; `${CLAUDE_PLUGIN_ROOT}` is substituted in skill content; `disable-model-invocation`
  keeps a skill from being loaded by Claude.
- **Rule-file trial** (Claude Code 2.1.347, Windows; the plugin switched off with `false` in
  `.claude/settings.local.json`, as a developer who declines it would):
  - In an **untrusted** folder no project instruction file is loaded at all – neither the rule
    file nor a `CLAUDE.md` – in print mode and in the VS Code extension alike. The first VS Code
    attempt failed this way; it says nothing about rules.
  - In a **trusted** folder the rule file is loaded like `CLAUDE.md`: in print mode (terminal) and
    in the VS Code extension (tried by the user: both files listed). A print-mode session asked
    only to add a JSDoc comment logged the `parseInt` bug next to it with `offscope add` (`npx`)
    and told the user, from the rule file alone. PD4 stands; the `CLAUDE.md` fallback is not
    needed.
  - A `claude` started from inside a Claude Code session inherits `CLAUDE_CODE_*` variables; the
    trials ran with them unset. Trust is per folder and is inherited by subfolders, so the trials
    ran in a nested repository inside this (trusted) checkout and were deleted afterwards.
- **Deviations** (spec decisions 96–106 record PD1–PD12 as built): the rule file writes one
  sentence per line instead of the draft's wrapping, so that its rule can be compared with the
  session-start text (decision 105); in a one-line object with one member the separator `, ` is
  inferred from the spacing of its brace or colon (decision 102).
- `git check-ignore -z` needs `--stdin`; the command passes the two fixed paths as arguments and
  reads plain lines.
- By hand: `claude -p "Set up offscope in this repository." --plugin-dir .` in a fresh nested
  repository chose `/offscope:init`, ran `init --claude`, listed the three files, gave the
  paragraph and the CI pointer, and did not commit.

### PF2 – README and docs

1. Restructure `README.md`:
   - One paragraph on what it does, and the screenshot.
   - **Get started (Claude Code):** the prerequisite in one line (Node 22 or later on the `PATH`),
     one shell command – `claude plugin install offscope --marketplace regoczy/offscope` (Claude
     Code 2.1.292 or later; no `--scope`, so it serves every repository of the user, as PF0 found;
     PF2 tries this form once before the README relies on it, and falls back to the two commands
     `marketplace add` and `install offscope@offscope` if it fails) – then `/offscope:init` in a
     session. The shell command works in the terminal and in the VS Code extension, where `/plugin`
     is not available (TODO-13); the `/plugin` form is the alternative for the terminal.
   - **What happens then,** shown as what the user sees, not as commands: a short exchange in which
     a session reports a finding it logged ("Logged TODO-3: …"), and `/offscope:view` to read the
     log.
   - **Updating:** one line – a new version does not arrive by itself (0.1.0 stayed installed after
     0.1.1 was published): `claude plugin update offscope@offscope`.
   - **In a team:** commit the files `init` changed, with the paragraph it printed. The two levels
     of decision 3: nothing to install for the others – their sessions log findings from
     `.claude/rules/offscope.md`, and the CI check protects the log whoever edits it; the plugin is
     optional, one command: `claude plugin install offscope@offscope`. Nothing announces it to them
     – the pull request and the rule file say so. The team behaviour was tried on Windows only.
     What Claude Code itself does after a pull, as PF0 showed: it adds the marketplace and
     installs nothing. Declining: `false` in `.claude/settings.local.json` – not uninstalling, which
     edits the committed settings for everyone.
   - **What it looks like:** as today.
   - **Other setups:** a list of links only. The content – the npm package (dev dependency,
     `todo:check` script), Nx, lint-staged, a project without Node tooling, the pre-commit hook, CI,
     editor support, other agents (`CLAUDE.md`/`AGENTS.md` pointer) – moves unchanged to
     `docs/setup.md`, linked with absolute URLs so that the npm page works too.
   - Commands, the format, the rest: as today.
2. CHANGELOG 0.2.0; `package.json` and `plugin.json` versions (the release scripts and their tests
   say how); the pinned `offscope@0.1.1` examples in the README.
3. Resolve TODO-13 and TODO-14 in the same commit. Fold in any A1 finding about installation or the
   first steps; other A1 findings keep their own entries.
4. Read the README top to bottom as a first-time visitor would, on GitHub's rendering and on npm's.
   Criterion: above the "In a team" part the reader is asked to type at most two commands (the
   install and `/offscope:init`), and no command that a session runs appears there.
5. Spec (plugin install text), handoff note, tick, commit `docs: PF2 plugin-first README`.

**Not yet:** publishing (PF-P).

#### Implementation notes (2026-12-15)

Order: the install line tried, `docs/setup.md`, the README, versions and CHANGELOG, the spec, the
reading.

- **Install line, tried** with a fresh `CLAUDE_CONFIG_DIR` (Claude Code 2.1.347, Windows):
  `claude plugin install offscope --marketplace regoczy/offscope` cloned the marketplace, declared
  it in the user's settings and installed the published 0.1.1 at user scope, exit 0;
  `claude plugin update offscope@offscope` answered "already at the latest version". No fallback
  needed (spec decision 108). The documentation (`discover-plugins`, read 2026-12-15) gives 2.1.292
  for the shell form and 2.1.275 for the `/plugin` form; the README had 2.1.275 for the latter.
- **`docs/setup.md`** holds the old README sections unchanged except: the quick start's commands
  became "An npm project" and "Using the CLI by hand"; `init --claude` is named for an npm project
  with Claude Code; the version-mismatch sentence of the plugin section moved to the npm project;
  the pointer for other agents no longer covers Claude Code without the plugin (the rule file does).
- The `/offscope:init` skill's CI link and its test now point to `docs/setup.md#ci`.
- CHANGELOG: `0.2.0 – unreleased` – the release sets the date (`prepublishOnly` refuses it until
  then). `package-lock.json` follows `package.json` (`npm version --no-git-tag-version`).
- A1 left no open finding about installation (TODO-16 is about `add`).
- The reading (step 4) was done by hand and by a fresh agent given only the two pages.

### PF-P – Publish 0.2.0

The user runs the release workflow, as for 0.1.1. Afterwards, with the user: install the plugin
from the marketplace in a scratch repository and run `/offscope:init` once; and update an
installation of 0.1.1 to 0.2.0 with the README's update line.

### PF-A – First real use in a further project

A fresh session in a project of the user's that does not use offscope yet, following that
project's own rules, with the published 0.2.0: install the plugin with the README's line, run
`/offscope:init`, commit what it created with the paragraph it printed, and work in the project as
usual. This is the onboarding's first use outside this repository; it comes before A2 or with it,
as the user decides.

1. Follow the README only – anything that had to be looked up elsewhere is a finding.
2. Check that a session logs a finding by itself, with the plugin and, in a second clone or with a
   second developer, without it (the rule file alone).
3. Problems with offscope are not patched around locally: report them, so that they are fixed in
   this repository (as in the master plan's rollout).
