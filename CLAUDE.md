# offscope

A stack-agnostic tool for the out-of-scope findings log (`TODO.yaml`) that AI coding sessions keep
while working on something else: a format spec, a CLI (TypeScript, bundled into one zero-dependency
file) and a Claude Code plugin (the package root is the plugin root). Published as the npm package `offscope`.

## How this repository is built

It is built step by step from [the master plan](docs/plans/2026-12-13-OFFSCOPE_MASTER_PLAN.md).
"Implement S3" (or R1, R1-fix, …) means: follow the plan's "How to use this document" section for
exactly that step – read §1–§10, `docs/spec.md` and all handoff notes in `docs/slices/`, verify the
starting state, write the per-slice plan, implement, update the spec, write the handoff note, tick
the progress table, commit. Never implement more than the requested step, and nothing listed under
the step's "Not yet" or in the plan's §10.

Later changes have their own plan in `docs/plans/` (for example
[plugin-first onboarding](docs/plans/2026-12-14-plugin-first-onboarding.md), steps PF1, PF2);
"Implement PF1" follows that plan's "How to use this document" section the same way.

`docs/spec.md` is normative and says what was actually built; where it and the plan disagree, the
spec and the code win. Record every deviation from the plan in the spec's decisions table.

## Gate

`npm run gate` = typecheck + lint + format check + build + tests + `check --strict` on this repo's
own `TODO.yaml` with the fresh build. It must be green before a step starts and when it ends. CI
runs it on Windows and Linux.

## Non-negotiable rules

- **`src/core` is pure.** It takes strings and objects and returns results; the file system, git and
  the clock are passed in (adapters live in `src/io/`). Every rule is testable without the disk or
  the real date.
- **One implementation per rule.** The CLI, the hook and the renderers all go through the same core.
- **Git is invoked without a shell** (`execFile` with an argument array); entry text never reaches a
  command line.
- **Cross-platform.** Development happens on Windows (PowerShell and Git Bash); CI and consumers also
  run Linux. Paths, line endings and process spawning must work on both. Logs in Windows checkouts
  often have CRLF line endings; tests generate CRLF variants instead of storing them.
- **No stack traces.** Any input ends in a diagnostic or a one-line `offscope: …` message.
- **Zero runtime dependencies, no network access.** A new runtime dependency or any network request
  needs a line in the spec's decisions table first.
- **Verify library APIs against current documentation** (zod 4, `yaml` 2, Claude Code plugins, npm
  publishing) instead of relying on memory.

## Language and publicity

- Everything in the repository – code, identifiers, comments, docs, commit messages, CLI output – is
  in **English**, whatever language the session speaks with the user.
- **The repository is public.** Never commit content from other projects (their `TODO.yaml`
  entries, code, names of private projects), absolute local paths, secrets or personal data – in
  files or in commit messages. Fixtures and examples are synthetic.

## Out-of-scope findings

This repository uses its own tool. Findings outside the current step go into `TODO.yaml`, validated
with `node dist/offscope.mjs check` (and, from S2 on, added with `node dist/offscope.mjs add`). Do
not fix them drive-by; mention what you logged at the end of the step.

## Commits

Conventional Commits with the step id in the subject (`feat: S2 add and resolve`). Commit at the end
of a step. Never push, publish, or create a remote repository unless the user asks.
