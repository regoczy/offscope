# PF review – Plugin-first onboarding (PF1–PF2)

- **Date:** 2026-12-15
- **Plan:** [plugin-first onboarding](../plans/2026-12-14-plugin-first-onboarding.md), steps PF1 and PF2
- **Addressed to:** the fresh session that fixes these findings. The user may veto findings before
  that by editing this document.
- **Result:** 9 findings – 2 medium, 7 low. The implementation follows the plan; no defect was found
  in the normal path (a fresh repository, an existing log, a second run). The two medium findings
  are gaps a first-time user can hit: the session that runs `/offscope:init` does not start logging
  (F1), and a second log is created below an existing one (F2).

## How to use this document

1. Read `CLAUDE.md`, `docs/reviews/README.md`, the plan above (its decisions PD1–PD12 and the PF1
   and PF2 sections), the `init --claude` section of `docs/spec.md`, then this file.
2. For every finding: fix it with a regression test, or record under its **Fix pass** line why it
   is not fixed – _rejected_ (with the reason) or _deferred_ (with the id of the `TODO.yaml` entry).
3. F2, F4 and F9 touch a decision the user made (spec decisions 101, 100 and 108). Each names the
   options: ask the user before implementing. F3 has one point that touches PD4; it says which.
4. Every behaviour change needs its line in `docs/spec.md`; a deviation from the plan goes into the
   spec's decisions table. The spec quotes the rule file and the pull request paragraph verbatim,
   and `test/unit/spec-sync.test.ts` keeps them equal to the code: change the code, then the spec.
5. `skills/log/SKILL.md` is generated from the guide (`OFFSCOPE_UPDATE_GOLDEN=1 npm test`);
   `skills/init/SKILL.md` is written by hand and pinned by a test.
6. Finish as a fix pass does: `npm run gate` green, a handoff note in `docs/slices/`, commit. Do not
   publish; 0.2.0 is still unreleased (PF-P is the user's step).

Suggested order: F1 (skill and README text), then the `init --claude` findings F2, F3, F4 and F5
together (`src/commands/init.ts`), F8 (`src/core/settings.ts`), then the documentation findings F6,
F7 and F9.

## Scope

- Commits `a470bfb` (`feat: PF1 init --claude and plugin commands`) and `cc584c5`
  (`docs: PF2 plugin-first README`), reviewed at `cc584c5`.
- `src/commands/init.ts`, `src/core/claude.ts`, `src/core/settings.ts`, `src/io/git.ts`
  (`workTreePlace`), `skills/init/SKILL.md`, `skills/view/SKILL.md`, the changed parts of
  `src/cli.ts` and `src/core/guide.ts`, `README.md`, `docs/setup.md`, `docs/spec.md`, the tests of
  the two commits.
- Reviewed against the plan, `docs/spec.md` and `CLAUDE.md`.

## Verification

**Verified**

- The gate at `cc584c5`: green (1,005 tests, self-check ok), on Windows.
- The diff of both commits was reviewed with the `/code-review` skill; each finding was then checked
  against the code.
- Reproduced with `dist/offscope.mjs` built from `cc584c5`, in temporary directories outside the
  repository: F2, F3 (an empty rule file, a directory at its path, an empty `settings.json`), F4,
  F5, F7 and F8. The outputs are quoted in the findings.

**Not verified**

- Linux and macOS: nothing ran there.
- A real Claude Code session: F1 is derived from the code and the documents, not observed.
- A write that fails half-way (F3): only its leftovers were simulated.
- The rendering of the README on github.com and npmjs.com.

## Findings

| Id  | Severity | Summary                                                                                     |
| --- | -------- | ------------------------------------------------------------------------------------------- |
| F1  | medium   | The session that runs `/offscope:init` does not start logging findings                      |
| F2  | medium   | `init --claude` in a subdirectory creates a second, empty log below an existing one         |
| F3  | low      | New files are not written atomically; a leftover rule file is accepted as the team's own    |
| F4  | low      | An existing `TODO.yaml` that is not a usable log is wired and reported as a success         |
| F5  | low      | Two refusal messages of `init --claude` name the wrong cause                                |
| F6  | low      | The guide and `guide --help` do not cover `npx --yes offscope`, which the rule file names   |
| F7  | low      | The spec's exit-code table says "Nothing is changed" for a refusal that leaves a new log    |
| F8  | low      | An empty one-line `enabledPlugins` object is filled with separators the file does not use   |
| F9  | low      | No install path is given for Claude Code older than 2.1.292                                 |

"Established" is one of: **reproduced** (the behaviour was observed), **confirmed by reading**,
**plausible** (derived, not observed).

---

### F1 – The session that runs `/offscope:init` does not start logging findings

- **Severity:** medium
- **Where:** `skills/init/SKILL.md:11-24`; `README.md:37-39`
- **Established:** plausible (each part confirmed by reading; no session was run)

The README says of `/offscope:init`: "That is the whole setup." For the session that ran it,
nothing has changed:

- the session-start hook ran before `TODO.yaml` existed and stayed silent (PD1), so the session has
  no message that names the rule and the CLI path;
- `.claude/rules/offscope.md` is loaded at launch only;
- the description of the `offscope:log` skill limits it to a repository where "the session-start
  message says so".

The four steps of the init skill mention none of this. A user who installs the plugin, types
`/offscope:init` and keeps working in the same session gets no logging: a finding outside the task
is fixed on the spot or dropped, and nothing says that a new session is needed.

**Fix direction:** a step in `skills/init/SKILL.md` for a successful run. Either tell the user that
the convention applies to sessions started from now on, or – better, since `${CLAUDE_PLUGIN_ROOT}`
is substituted in skill content – tell this session that the repository has a log now, that the
`offscope:log` skill applies from here on, and that it runs offscope as
`node "${CLAUDE_PLUGIN_ROOT}/dist/offscope.mjs" <command>`. Adjust the test that pins the skill, the
README sentence if its promise changes, and the plugin section of the spec.

**Fix pass:** fixed. Step 5 of `skills/init/SKILL.md`: after exit 0 the session that ran it follows the `offscope:log` skill from then on and runs offscope as `node "${CLAUDE_PLUGIN_ROOT}/dist/offscope.mjs" <command>`. README: "the session that ran it follows the convention from then on, and so does every later session". Test: `test/unit/plugin.test.ts`. Spec: plugin section, decision 113.

### F2 – `init --claude` in a subdirectory creates a second, empty log below an existing one

- **Severity:** medium
- **Where:** `src/commands/init.ts:63-77`
- **Established:** reproduced
- **Touches:** decision 101 (PD9, decided by the user)

`initClaude` looks for the log only in the working directory. When a directory above already has
one, it creates a second:

```
<root>/TODO.yaml exists; in <root>/pkg:  offscope init --claude
  →  Created TODO.yaml.   (and pkg/.claude/settings.json, pkg/.claude/rules/offscope.md), exit 0
```

Inside a git work tree the only hint is the general note "this directory is not the top of its git
work tree", which does not mention the other log; without git there is no hint. From then on the
CLI and the hooks use the empty log for everything under `pkg/`: the root log's entries for those
files no longer surface, and new findings are split over two logs. The likely trigger is a session
whose shell is in a subdirectory after an earlier `cd` when `/offscope:init` runs.

Writing below the top of a work tree is deliberate (PD9: a package of a monorepo, where sessions
start). The finding is that a log above is not noticed.

**Fix direction:** when the working directory has no `TODO.yaml`, look upwards before creating one
(`findLogFile` in `src/io/discover.ts`, started from the parent directory, and only when the
working directory itself has no `.git`: the search stops at the top of the repository). Options
for the user:

- (a) refuse (exit 1, nothing written) and name the log found; a nested log that is wanted is
  created with plain `offscope init` first, after which `init --claude` keeps it;
- (b) write as today and add a note that names the log above and says that this directory now has
  its own.

Test in a temporary directory with and without git. Spec: the `init --claude` section and
decision 101.

**Fix pass:** fixed, option (a), decided by the user. With no `TODO.yaml` (in any case) and no `.git` in the working directory, `init --claude` looks upwards with `findLogFile` from the parent; an offscope log found there is refused (exit 1, nothing written), naming it and plain `init` for a wanted nested log. Another tool's `TODO.yaml` above does not block. Tests with and without git, and a nested repository, in `test/integration/init.test.ts`. Spec: `init --claude` step 1, the exit-code table, decision 109.

### F3 – New files are not written atomically; a leftover rule file is accepted as the team's own

- **Severity:** low
- **Where:** `src/commands/init.ts:95`, `:110-117`, `:148-162` (`createExclusive`), `:183-190`
  (`exists`)
- **Established:** reproduced for the leftovers (an empty rule file, a directory at its path, an
  empty `settings.json`); the failing write itself is plausible

PF1 step 3 of the plan says "writes go through the existing atomic write helpers". That holds for
an existing `settings.json` (`replaceFile`). A new `settings.json` and the rule file are written by
`createExclusive`: `writeFileSync` with the flag `wx`, which creates the file and then writes into
it. If the write fails or the process is stopped in between, an empty or cut-off file stays, and
the next run reads it as follows:

```
.claude/rules/offscope.md is empty (or is a directory)
  →  .claude/rules/offscope.md: exists, left as it is.   exit 0, and the paragraph says that
     sessions follow the convention from that file
.claude/settings.json is empty
  →  offscope: .claude/settings.json was not changed: it is not valid JSON. …   exit 1
```

The first case is the harmful one: the base level of the team setup is missing and the output says
it is there. `exists()` is a bare `lstat`, so anything at the path counts. The deviation from the
plan is not in the spec's decisions table.

**Fix direction:**

1. Make the create leave nothing behind when it fails: write to a temporary file in the same
   directory and move it into place without overwriting, or at least remove the new file when the
   write fails. The file must still never overwrite an existing one. Record what was built in the
   decisions table.
2. A path that is not a regular file is not "the team's rule file": report it as a failure
   (exit 2) instead of "exists".
3. An empty rule file: PD4 says an existing file is left "whatever it contains". Ask the user
   whether an empty file is filled, named in a note, or left as today.

Plain `init` creates the log with the same function; that predates PF1 and is outside this review,
but a shared fix covers it.

**Fix pass:** fixed. 1 – new files of `init` and `init --claude` go through `createFile` (`src/io/files.ts`): a temporary file, hard-linked to the path (never overwrites) and removed; without hard links, an exclusive write in place that is removed when it fails (decision 111). 2 – something that is not a file at the rule file's path is a failure, exit 2. 3 – the user chose to fill an empty (white-space-only) rule file ("Filled …, which was empty"), decision 112. Tests: an empty rule file, a directory at its path, no temporary files left behind. A failing write itself was not simulated.

### F4 – An existing `TODO.yaml` that is not a usable log is wired and reported as a success

- **Severity:** low
- **Where:** `src/commands/init.ts:71-76`
- **Established:** reproduced
- **Touches:** decision 100 (PD8, decided by the user)

An existing `TODO.yaml` is kept when it has a top-level `version:` or `next_id:` line; it is not
validated (decision 100). A file of another tool that happens to have a `version:` key passes:

```
TODO.yaml:  version: "3" / services: …
  offscope init --claude  →  TODO.yaml: already an offscope log.  (both .claude files created), exit 0
  offscope add            →  error: "version" is "3"; expected the number 1. [version-invalid] …, exit 1
```

The paragraph then tells the team that the repository logs findings in `TODO.yaml`, while every
`add` is refused. The reason given for decision 100 is that the setup "must not wire up another
tool's file"; the marker alone does not ensure that.

**Fix direction:** options for the user –

- (a) run the core check on the existing log and, when it has errors, add a note on stderr
  (`TODO.yaml has N errors; run "offscope check"`), still exit 0: a log broken by an edit stays an
  offscope log, as decision 68 intends;
- (b) refuse (exit 1, nothing written) when the root of the document is unusable (`version` is not
  1, `next_id` or `todos` missing);
- (c) leave it as decided.

**Fix pass:** fixed, option (a), decided by the user. An existing offscope log is validated (no baseline); with errors, stderr gets `Note: TODO.yaml has N errors; run "offscope check".` and the setup goes on, exit 0. Test with `version: "3"`. Spec: `init --claude` step 1, decision 110.

### F5 – Two refusal messages of `init --claude` name the wrong cause

- **Severity:** low
- **Where:** `src/commands/init.ts:71-75`; `:175-181` (`makeParent`)
- **Established:** reproduced

1. A `TODO.yaml` that is not UTF-8 – for example UTF-16, which a Windows PowerShell 5.1 redirect
   writes – and does contain `version: 1`:

   ```
   offscope init --claude  →  offscope: TODO.yaml exists but is not an offscope log (it has no
                              top-level "version:" or "next_id:" line); nothing was changed.
   offscope check          →  error: the file is UTF-16 …; offscope reads UTF-8 only. [encoding-invalid]
   ```

   `readLogFile(…).text` is tested and `.encoding` is ignored.

2. A file named `.claude` in the working directory:

   ```
   offscope init --claude  →  Created TODO.yaml.
                              offscope: cannot create .claude/settings.json: it already exists
   ```

   `.claude/settings.json` does not exist; the file `.claude` is in the way.

**Fix direction:** 1 – when the content has an encoding problem, refuse with that reason, in the
words `check` uses. 2 – in `makeParent`, name the directory that could not be created, not the file
that was to go into it. On Linux the error codes differ (`EEXIST` for `.claude`, `ENOTDIR` for
`.claude/rules`): test both paths.

**Fix pass:** fixed. 1 – a `TODO.yaml` that is not UTF-8 is refused with the message and remedy of `check`'s `encoding-invalid`. 2 – `makeParent` names the directory, and the file in its way when there is one (`cannot create the directory .claude: .claude is a file; …`). Tests for UTF-16, a file `.claude` and a file `.claude/rules` (Windows; Linux runs the same test in CI).

### F6 – The guide and `guide --help` do not cover `npx --yes offscope`, which the rule file names

- **Severity:** low
- **Where:** `src/core/guide.ts:9-10` (`RUN_OFFSCOPE`, also used by `src/view/logic.ts:364`);
  `src/cli.ts:267-269`
- **Established:** confirmed by reading (and in the output of `offscope guide` and
  `offscope guide --help`)

The rule file tells a session without the plugin: "run it as `npx --yes offscope <command>`;
`npx --yes offscope guide` prints the full convention." The guide it then reads says that
`offscope` stands for "`npx offscope` when offscope is a dev dependency of the project, plain
`offscope` when it is installed globally, or the command that the offscope plugin names at session
start". None of the three applies to that session – the case the rule file was written for.

`offscope guide --help` still says: "without the plugin, point the agent instructions of a project
(CLAUDE.md, AGENTS.md) at `offscope guide`". For Claude Code, plan decision 8 and `docs/setup.md`
replaced that with the rule file.

**Fix direction:** name the `npx --yes offscope` case in `RUN_OFFSCOPE` (it also reaches the HTML
view's copy prompt and, through the guide, the generated `skills/log/SKILL.md` – regenerate it);
reword the help text of `guide` so that the `CLAUDE.md` pointer is for agents other than Claude
Code. Update the spec where it quotes either text.

**Fix pass:** fixed. `RUN_OFFSCOPE` names the plugin's command first and `npx --yes offscope` otherwise (it reaches the guide, `skills/log/SKILL.md` – regenerated – and the HTML copy prompt); `guide --help` points Claude Code at `init --claude` and other agents at `offscope guide`. Tests in `test/unit/plugin.test.ts`, `test/unit/cli.test.ts`, `test/unit/view-logic.test.ts`. Spec: `guide`, the copy prompt.

### F7 – The spec's exit-code table says "Nothing is changed" for a refusal that leaves a new log

- **Severity:** low
- **Where:** `docs/spec.md:303`
- **Established:** reproduced

The row for exit 1 lists "`init --claude` … on a `.claude/settings.json` it cannot change" among
the refused operations and ends with "Nothing is changed." PD11 (decision 103) and the code handle
the log first:

```
.claude/settings.json is not valid JSON; no TODO.yaml yet
  offscope init --claude  →  Created TODO.yaml.
                             offscope: .claude/settings.json was not changed: it is not valid JSON …   exit 1
```

`test/integration/init.test.ts:184-194` asserts exactly this. The spec is normative, and a script
that reads exit 1 as "nothing changed" is wrong here.

**Fix direction:** correct the row: with `init --claude`, files handled before the refusal stay,
and the output lists them (point to the `init --claude` section). No code change.

**Fix pass:** fixed. The exit-1 row now says that with `init --claude` the files handled before the refusal stay and are listed. No code change.

### F8 – An empty one-line `enabledPlugins` object is filled with separators the file does not use

- **Severity:** low
- **Where:** `src/core/settings.ts:250`
- **Established:** reproduced

The spec says that a member added on the same line is written "with the object's own separators".
When the object is empty and its parent is on one line, `addMember` uses `': '` and `', '` whatever
the file uses:

```
{"enabledPlugins":{}}
  →  {"enabledPlugins":{"offscope@offscope": true},"extraKnownMarketplaces":{"offscope":{…}}}
```

The result is valid JSON and reads back as intended; only the spaced colon stands out in a compact
file. With a member already in the object the separators are copied correctly.

**Fix direction:** an empty object has no separators of its own: take them from the parent object
(the text between this member's key and its value, and the gap between the parent's members), with
the rule of decision 102 when the parent has one member. One more case in
`test/unit/settings.test.ts`. May be rejected as cosmetic.

**Fix pass:** fixed. An empty one-line object takes the colon and the member gap of its parent (`oneLineSeparators`, with the one-member rule of decision 102). Test in `test/unit/settings.test.ts`. Spec: `init --claude` step 2.

### F9 – No install path is given for Claude Code older than 2.1.292

- **Severity:** low
- **Where:** `README.md:20-29`; the plugin section of `docs/spec.md`; `docs/setup.md`
- **Established:** confirmed by reading
- **Touches:** decision 108

The README gives the one-step install (`claude plugin install offscope --marketplace
regoczy/offscope`) and names the version it needs. The two-command form that works on older
versions (`claude plugin marketplace add regoczy/offscope`, then
`claude plugin install offscope@offscope`) was removed from the README and from the spec and is in
no other document. This is not a deviation: the plan kept the two commands only as the fallback if
the trial of the one-step form failed, it passed, and decision 108 records that. What remains is
that a user on an older version is told the requirement and no alternative.

**Fix direction:** one sentence with the two-command form. PF2's criterion asks for at most two
commands above "In a team" in the README, so the sentence belongs in `docs/setup.md`, linked from
the version remark – or the user rejects the finding: updating Claude Code is the other answer.

**Fix pass:** fixed, decided by the user. `docs/setup.md` has "Claude Code before 2.1.292" with the two commands, linked from the README's version remark. Spec: plugin section, decision 114.
