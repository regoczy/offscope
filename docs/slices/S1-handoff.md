# S1 – Scaffold, spec, `check`, `init`, CI: handoff

- **Date:** 2026-12-13
- **Commit:** `feat: S1 scaffold, spec, check and init`
- **Per-slice plan:** [docs/plans/2026-12-13-s1-scaffold-check.md](../plans/2026-12-13-s1-scaffold-check.md)

## What was built

- Package scaffold: TypeScript 6.0 strict, ESM; esbuild bundles `src/bin.ts` into
  `dist/offscope.mjs` (`scripts/build.mjs`, version injected as `OFFSCOPE_VERSION`); eslint
  (strict + stylistic type-checked), prettier, vitest; `npm run gate`; CI on Ubuntu and Windows,
  Node 22 and 24 (`.github/workflows/ci.yml`).
- `docs/spec.md` (normative), `CLAUDE.md`, `README.md`, `LICENSE`, `docs/slices/README.md`,
  `docs/reviews/README.md`, and this repo's `TODO.yaml` (created with `init`).
- Core (`src/core`, pure): `model.ts` (zod schemas per field and per status variant; field order
  for S2), `document.ts` (YAML 1.2 parse, `lineOf(path)`), `validate.ts` (rules 1–8 + W1),
  `baseline.ts` (rule 9), `check.ts` (`checkLog`: everything together), `diagnostics.ts` (code
  catalogue, `show()` for quoting untrusted values), `paths.ts`, `dates.ts`, `text.ts`
  ("did you mean"), `template.ts` (the `init` content and header lines).
- I/O (`src/io`): log-file discovery and exact-case existence (`discover.ts`), git (`git.ts`),
  file reading and error messages (`files.ts`), `UsageError`/`FileError` (exit 2).
- Commands `init` and `check`; `src/cli.ts` dispatches with `node:util.parseArgs` (options may
  precede the command) and turns every failure into a one-line message.

## Deviations from the plan

Spec decisions 1–11. The consumer-visible ones: an unresolvable explicit `--base` is exit 2 (#1);
path syntax details (#2); exact-case existence (#3); ASCII-only output (#5).

## Layout changes

`src/io/` for the impure adapters; `src/bin.ts` is the executable entry (`src/cli.ts` exports
`main(args, ctx)` and has no side effects); `scripts/` holds the build.

## For the next slices

- Commands receive a `CommandContext` (`cwd`, `now`, `out`, `err`) – never use `process` directly.
- S2's writer must re-run `checkLog` on the result before replacing the file; `FIELD_ORDER` in
  `model.ts` is the serialisation order, `LOG_HEADER`/`emptyLog()` the header.
- Messages are subject-less (the output prefixes the id); start them lowercase, end remedies with
  a period, and pass any value from the file through `show()`. A test checks ASCII and
  punctuation. A new code needs a row in the spec's diagnostics table (a test enforces it).
- `validateLog` returns `facts` (ids, numbers, `next_id` line) for rules that need them.
- yaml ships CommonJS for Node; the bundle banner defines `require` via `createRequire`. Keep it.
- `npm install` on npm 11 warns that esbuild's install script is not in `allowScripts`; the binary
  comes from `@esbuild/<platform>` and works without it.
- Tests: `test/helpers/` has `tempDir`, `writeFiles`, `runCli` (built CLI), and git helpers that
  isolate the user's git config (`gitEnv`). The vitest global setup builds `dist/` first.

## Open questions and logged findings

- No open questions.
- Logged: TODO-1 (bundle size, ~1 MB of mostly zod – for S7/S6), TODO-2 (recursive cycle
  detection on extreme chains – for R1).

## Verification

- Gate green on Windows (Node 26 locally): 334 tests – one table row per rule, each also with CRLF.
- By hand: `check` on a 500-entry log takes ~0.3 s including start-up. Run read-only against a
  pre-offscope log (18 entries): only `version-missing`, `root-missing-key` (`next_id`) and 18 ×
  `entry-missing-field` (`type`) – exactly what the A1 conversion adds. No output was kept.
- Not verified: CI itself (no remote yet; O1).
