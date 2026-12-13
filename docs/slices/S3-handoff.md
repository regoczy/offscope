# S3 – Read path: `list`, `related`, Markdown, JSON Schema: handoff

- **Date:** 2026-12-14
- **Commit:** `feat: S3 list, related, markdown and json schema`
- **Per-slice plan:** [docs/plans/2026-12-14-s3-read-path.md](../plans/2026-12-14-s3-read-path.md)

## What was built

- `list [filters] [--all] [--json]`, `related [<path>…] [--diff[=<ref>]] [--staged] [--json]`,
  `render --format md [-o <file>] [filters] [--all]`, `schema` (`src/commands/*.ts`).
- `src/commands/read.ts` – `loadLog()`: locate, read, `checkLog` without baseline, refuse on
  errors, build the view model. Every read command goes through it.
- `src/core/match.ts` (the one overlap rule, also used by `add`), `src/core/filter.ts`
  (`selectEntries`: filters + open-work default), `src/core/schema.ts` (`z.toJSONSchema`, draft-07).
- `src/render/` (new, pure): `model.ts` (view model = `list --json` contract), `table.ts`
  (terminal table), `markdown.ts`, `text.ts` (`asciiJson`, `terminalText`, `describeCounts`,
  `plural` – moved here from `commands/check.ts`, which re-exports it).
- `src/io/git.ts` `changedPaths()`; `src/io/files.ts` `writeOutputFile()` (refuses the log itself).
- `add` prints a note on stderr naming existing entries that share a path (`sharedPathNote`).
- `schema/offscope.v1.schema.json` (generated; `npm run build && npm run schema`); field
  descriptions live in `FIELD_DESCRIPTIONS` in `src/core/model.ts`.
- `checkLog`/`validateLog` now also return the parsed `value` (saves a second parse).

## Deviations from the plan

Spec decisions 30–39. Decided by the user: 30 (read commands refuse a log with errors), 31
(tables keep printable Unicode, JSON is ASCII), 32 (`--diff=<ref>` with an equals sign).

## Layout changes

`src/render/` holds the view model and renderers as planned; `src/commands/filters.ts` turns
options into an `EntryFilter`. `test/golden/` holds Markdown goldens
(`OFFSCOPE_UPDATE_GOLDEN=1 npm test` rewrites them – review the diff).

## For the next slices

- S4: render HTML from `buildViewModel()` + `selectEntries()` – the filter semantics (open-work
  default, `--id`/`--status wontfix` exception) are in `core/filter.ts`; reuse, do not re-derive.
  `render --format html` currently is a usage error in `commands/render.ts`.
- `cli.ts` supports options with an optional value (`optionalValues`: bare `--diff` becomes
  `--diff=HEAD` before `parseArgs`) and short value options (`-o`) when finding the command name.
- Filter options use `parseArgs` `multiple: true`; `Values` in `cli.ts` is now `OptionValues`.
- `terminalText` for any untrusted text in a table; `show()` stays the rule for messages.
- The Write tool turned `\u` escapes in sources into literal characters again (in a regex). Tests
  build special characters with `String.fromCodePoint`; check new files with
  `LC_ALL=C.UTF-8 grep -nP "[^\x00-\x7F]"`.
- ajv 8 is a new dev dependency (schema tests only).

## Open questions and logged findings

- No open questions.
- Logged: TODO-6 (`check --json` is not ASCII-escaped like the S3 JSON outputs – for R2).

## Verification

- Gate green on Windows (Node 26): 701 tests. Goldens for Markdown (open and `--all`, also from
  a CRLF log) with hostile titles; `related` against temp git repos (modified, deleted, staged,
  untracked, non-ASCII names, unborn repo, log in a subdirectory, bad refs); schema sync, ajv
  accepts valid and rejects 26 structural violations on which `check` agrees.
- By hand, 500-entry log: `list --json` ~0.31 s, `related <path>` ~0.33 s, `related --diff` ~0.5 s
  (Node start-up alone ~0.15 s).
- Not verified: Linux (CI has never run, O1); the schema in a real editor.
