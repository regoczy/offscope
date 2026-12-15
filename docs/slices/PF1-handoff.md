# PF1 – `init --claude`, `/offscope:init`, `/offscope:view`: handoff

- **Date:** 2026-12-15
- **Commit:** `feat: PF1 init --claude and plugin commands`
- **Per-step plan:** the PF1 section of
  [docs/plans/2026-12-14-plugin-first-onboarding.md](../plans/2026-12-14-plugin-first-onboarding.md),
  with its implementation notes

## What was built

- `offscope init --claude` (`src/commands/init.ts`): the log (kept when it is an offscope log),
  `.claude/settings.json` (plugin enabled, marketplace declared) and `.claude/rules/offscope.md`,
  each reported as it is handled; git notes for a subdirectory and for ignored files; the pull
  request paragraph when something changed. Plain `init` behaves as before.
- `src/core/claude.ts` (pure, no imports): names (`PLUGIN_ID`, `INSTALL_COMMAND`, the two paths),
  `RULE_SENTENCES` (now also the second line of the hook's session-start text), `ruleFileText()`,
  `pullRequestParagraph()`.
- `src/core/settings.ts` (pure): `mergeClaudeSettings(text | null)` – a span scanner over JSON
  that `JSON.parse` accepted, insertion as text, read-back comparison; `refused` with a reason.
- `src/io/git.ts` `workTreePlace()`: `rev-parse --show-prefix` and `check-ignore`.
- `skills/init/SKILL.md` (model-invoked, condition first), `skills/view/SKILL.md` (user only).
- `guide` quick reference, `init --help` and the README's command table mention `--claude`.

## Deviations from the plan

Spec decisions 96–106 (PD1–PD12 as built, PF0's result). Found on the way: one sentence per line
in the rule file (105); the `, ` separator of a one-member one-line object (102).

## Layout changes

None beyond the new modules above; `test/unit/settings.test.ts` is new.

## For the next steps

- **PF2:** `skills/init/SKILL.md` links `https://github.com/regoczy/offscope#ci`. When the CI
  section moves to `docs/setup.md`, update that link (a test checks the skill contains it –
  change both). The README's command table already has `init [--claude]`.
- PF2 bumps the version: the package now has 14 files (two new skills); the smoke test's
  `PACKAGE_FILES` and the spec's "Package and release" list name them.
- The spec quotes the rule file and the paragraph verbatim; `test/unit/spec-sync.test.ts` keeps
  them equal to `ruleFileText()` and `pullRequestParagraph()`. Change the code, then the spec.
- The rule must stay the session-start sentence: change `RULE_SENTENCES`, never one copy.
- Trials with a nested `claude`: unset the inherited `CLAUDE_CODE_*`/`CLAUDECODE` variables, and
  run in a **trusted** folder – an untrusted one loads no `CLAUDE.md` or rules at all, in print
  mode and in the VS Code extension. A nested repository inside this checkout is trusted (delete
  it before the gate: prettier would check it).
- `git check-ignore -z` is only valid with `--stdin`.

## Open questions and logged findings

- No open questions.
- Nothing logged: no out-of-scope finding came up.

## Verification

- Gate green on Windows (Node 26): 1,005 tests – the merge (no file, empty objects, keys present,
  `false` kept, wrong types, invalid JSON, CRLF, BOM, tabs, four spaces, one-line objects and
  arrays, strings with braces, a duplicate key refused; the rest byte-identical), the texts, the
  skills, and `init --claude` through the CLI (fresh, existing log, twice, foreign `TODO.yaml`,
  case variant, `--file`, refusal after the log, subdirectory and ignored files in temp git repos).
- By hand: the rule file in a plugin-less session (terminal: loaded and followed; VS Code
  extension, by the user: loaded); `claude -p --plugin-dir .` chose `/offscope:init` from "Set up
  offscope in this repository." and reported as the skill says.
- Not verified: Linux and macOS (the case-variant test takes the case-sensitive branch there);
  `/offscope:view` in a real session; the desktop app.
