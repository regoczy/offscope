# offscope

**Out-of-scope findings log for AI coding sessions.**

While working on one task, a coding agent keeps noticing bugs and improvement opportunities that
have nothing to do with it. offscope gives those findings a home: a small, validated `TODO.yaml` at
the repository root, a CLI that keeps it consistent, and (planned) a Claude Code plugin that applies
the convention in every session.

> **Status: under development.** So far `offscope init`, `check`, `add`, `resolve`, `list`,
> `related`, `render --format md` and `schema` exist.
> The format and the command line may still change before 0.1.0. See [the specification](docs/spec.md) and
> [the plan](docs/plans/2026-12-13-OFFSCOPE_MASTER_PLAN.md).

## What `check` does

```text
$ offscope check
TODO.yaml:8: error TODO-12: blocked_by references TODO-9, which no longer exists - that blocker was resolved. [blocked-by-resolved]
  Remove the reference, and set TODO-12 back to "open" once no blockers remain.
TODO.yaml: 1 error.
```

It validates the format, ids and references, dates and paths, and compares the file with its last
committed version so that ids are never reused.

## Development

Node 22 or later.

```sh
npm install
npm run gate   # typecheck, lint, format check, build, tests, and check of this repo's own TODO.yaml
```

## Licence

[MIT](LICENSE)
