# S1 – Scaffold, spec, `check`, `init`, CI: implementation plan

- **Date:** 2026-12-13
- **Slice:** S1 of the [master plan](2026-12-13-OFFSCOPE_MASTER_PLAN.md#s1--scaffold-spec-check-init-ci)
- **Starting state:** only the master plan is committed; no gate exists yet, so there is nothing to
  verify beyond "S1 depends on nothing".

## Toolchain (versions checked against the npm registry on 2026-12-13)

| Package | Version | Note |
|---|---|---|
| typescript | 6.0.x | 7.0 is out, but typescript-eslint 8.75 supports `<6.1` only. |
| typescript-eslint, eslint, @eslint/js | 8.75 / 10 / 10 | Flat config, type-checked rules, `eslint-config-prettier`. |
| prettier | 3.x | 100 columns, single quotes. Markdown is excluded (see below). |
| vitest | 5.x | Unit and integration tests; a global setup builds `dist/` first. |
| esbuild | 0.28 | Bundles `src/cli.ts` into `dist/offscope.mjs`. |
| zod, yaml | 4.x, 2.x | Bundled, so the package has zero runtime dependencies. |
| @types/node | 22.x | Matches the minimum supported Node version. |

Prettier does not format Markdown: it pads every table cell to the column width, which would turn
each edit of the plan's wide tables into a whole-table diff. `.gitattributes` forces LF in the
working tree so that `prettier --check` passes on Windows checkouts with `core.autocrlf=true`.

## Layout

```
src/core/model.ts        constants and zod schemas of v1 (per field, per status variant, file)
src/core/diagnostics.ts  Diagnostic type, codes catalogue (severity, remedy), sorting
src/core/document.ts     YAML parsing, line lookup for a path in the document
src/core/paths.ts        `files` path syntax
src/core/dates.ts        calendar-date checks, local date formatting
src/core/validate.ts     rules 1–8 and the missing-path warning
src/core/baseline.ts     rule 9 on (current file, base text)
src/io/discover.ts       log-file discovery, exact-case path existence
src/io/git.ts            git via execFile: tracked?, base text
src/commands/init.ts, check.ts
src/cli.ts               parseArgs, dispatch, exit codes, help
scripts/build.mjs        esbuild bundle (used by `npm run build` and the test global setup)
test/unit/…, test/integration/…, test/helpers/…
```

`src/io/` is an addition to §7: it holds the impure adapters (file system, git, clock) that the
commands pass into the pure core.

## Design choices for S1

- **Validation strategy.** The zod schemas are the model (S3 derives the JSON Schema from them).
  Diagnostics are produced field by field – each field's schema is applied separately – so a
  diagnostic names one field, says what was expected and how to fix it, and one bad field does not
  hide the others. Unknown and misplaced fields are found by comparing the keys with the allowed
  keys of the entry's status.
- **Codes** are kebab-case names (`blocked-by-resolved`), grouped by the §5 rule they implement.
  The table lives in `docs/spec.md` and in `src/core/diagnostics.ts`; a test keeps them in sync.
- **Subject.** A diagnostic names an entry by its id; an entry without a usable id is named
  `todos[i]` (0-based, as in YAML paths). File-level diagnostics name the file. Every diagnostic
  that maps to a node carries its 1-based line.
- **Human output** (stderr):
  `TODO.yaml:14: error TODO-12: <message> [code]` followed by the remedy indented by two spaces;
  then a summary line. ASCII only, so that legacy Windows consoles do not garble it.
- **JSON output** (`--json`, stdout only): `{ file, ok, errors, warnings, entries, baseline,
  diagnostics[] }`; documented in the spec.
- **Cascades.** Reference checks use the set of every id string present in the file, so an entry
  with an unrelated error does not make references to it look resolved. Content rules are skipped
  when the format version is newer than 1.
- **Paths.** Rejected: empty, backslashes, absolute (`/x`, `C:/x`, `C:x`), `.` / `..` / empty
  segments (so no leading `./` and no trailing `/`), and the glob characters `*` and `?`. `[ ]` are
  allowed because they occur in real file names (route segments such as `[id].ts`). Existence is
  checked with exact case on every platform, so Windows and Linux agree.
- **Git baseline.** `git ls-files --error-unmatch` decides "tracked"; `git show <ref>:./TODO.yaml`
  (run in the root) reads the base. Any failure to get a readable v1 base skips the check silently,
  except an explicit `--base <ref>` that does not resolve to a commit: that is a usage error
  (exit 2), because silently skipping would hide a misconfigured CI job. Recorded as a deviation.
  The id-reuse check is skipped when the base used a different `id_prefix`.
- **Discovery** stops at the first directory that contains a `.git` entry (directory or file, so
  worktrees and submodules count). The file name match is exact-case.
- **`init`** writes the header of §4 and `version: 1`, `next_id: 1`, `todos: []` with LF endings,
  using an exclusive create so it can never overwrite; `--file` chooses another path. An existing
  file → exit 1.
- **Errors without stack traces:** the CLI catches everything; an unexpected failure prints one
  line and exits 2.

## Tests

- Unit (core): one table row per diagnostic code with a minimal violating document, plus the valid
  example of §4; each row also runs with CRLF line endings and must give identical results;
  empty / null `todos`; invalid YAML (syntax, duplicate keys, multiple documents, tabs); unknown
  keys; path syntax table; date table; baseline rules on text pairs.
- Integration (built CLI): `init` (create, refuse, `--file`); `check` exit codes, `--json`,
  `--strict`, `--file`, discovery (subdirectory, stop at `.git`, not found → 2); baseline in temp
  git repos (no repo, untracked, lowered `next_id`, reused id, unreadable base, `--base`, unknown
  `--base`); no stack trace on any bad input; `--version`, `--help`, unknown command/option.

## Out of this slice

Everything under S1 "Not yet": `add`, `resolve`, JSON Schema, `list`, rendering, plugin. The
package's `bin`/`files`/release metadata belong to S7.
