# S7 – Packaging, documentation, release readiness: handoff

- **Date:** 2026-12-14
- **Commit:** `feat: S7 packaging, documentation and release readiness`
- **Per-slice plan:** [docs/plans/2026-12-14-s7-packaging.md](../plans/2026-12-14-s7-packaging.md)

## What was built

- `package.json` 0.1.0: `bin`, `files` allow-list, `repository`/`homepage`/`bugs`, author,
  keywords, `prepack: npm run build`. The package has 11 files, 242 kB packed.
- `scripts/build.mjs` writes `dist/THIRD-PARTY-NOTICES.txt` (yaml, zod) from esbuild's metafile.
- `.claude-plugin/plugin.json` gains `version` (= package), author, homepage, repository;
  `.claude-plugin/marketplace.json` (marketplace `offscope`, npm source, no version).
- `SCHEMA_URL` (`src/core/schema.ts`) – the schema's `$id`; `init` writes it as the modeline,
  the first line of `LOG_HEADER`. This repo's `TODO.yaml` has it too.
- `.github/workflows/release.yml` – tag `v*` → tag/version check, gate, `npm publish` (trusted
  publishing, provenance).
- `test/smoke/package.test.ts` (part of `npm test`): pack → exact file list; offline install
  into a temp project; `init`/`add`/`check`/`resolve` through the installed bin; the installed
  package as plugin root (manifest, skill paths, hooks run from `hooks.json`).
- README rewritten; `CHANGELOG.md`; `docs/images/view.png` (synthetic demo log).

## Deviations from the plan

Spec decisions 77–84. Decided by the user: 77 (URL given before the remote existed), 78 (schema
URL on raw GitHub main), 84 (no minification, TODO-1 stays open).

## Layout changes

`test/smoke/`; `docs/images/`; `.claude-plugin/marketplace.json`; `.github/workflows/release.yml`.

## For the next steps

- **R3:** the README's instructions are on the attack list – they were executed once by a fresh
  agent (see Verification); the Nx and "no Node tooling" sections were not executed (no Nx
  workspace; `npx --yes offscope@0.1.0` needs the registry).
- **P (the user):** create the GitHub repository and push (the schema URL and the README images
  resolve only then); `npm publish` by hand for 0.1.0 (or `npm publish --provenance` from CI with
  a token); then configure the trusted publisher on npmjs.com (repository `regoczy/offscope`,
  workflow `release.yml`, allow `npm publish`) within 2 days of creating it, and set "disallow
  tokens". Later releases: bump `package.json` **and** `plugin.json` (a test enforces equality),
  update `CHANGELOG.md` ("unreleased" → date), tag `v<version>`, push the tag.
- The smoke tests run npm through its `npm-cli.js` with this Node (no shell) and strip `npm_*`
  variables; on Windows the installed `.cmd` shim runs through `cmd.exe` with fixed words.
  They need no network (`--offline`; the package has no dependencies).
- `claude plugin validate .` passes with two warnings: the root `CLAUDE.md` (not in the package)
  and no icon (TODO-12).
- The README links everything outside itself with absolute GitHub URLs: the npm docs do not say
  that relative links are rewritten.

## Open questions and logged findings

- No open questions.
- Logged: TODO-11 (internal-error message names no issue tracker), TODO-12 (plugin icon).
  TODO-1 stays open with a new trigger.

## Verification

- Gate green on Windows (Node 26): 913 tests.
- `npm publish --dry-run`: the 11 files of the spec's "Package and release" list, nothing else.
- `claude plugin validate .` (plugin + marketplace) and on the installed package: passed.
- `claude -p --plugin-dir <installed package>` (Claude Code 2.1.316) in a scratch repo: the
  session-start lines and the related-file notice reached Claude (~11 s for the whole run).
- A fresh agent given only the README wired the tarball into a scratch npm project (quick
  start, script, lint-staged file, CI file, add/list/resolve/history): every command worked. Fixed
  in the README from its report: the lint-staged config is `.mjs` (an `export default` in a `.js`
  file fails in a CommonJS project), a full CI workflow with `npm ci`, the `path-missing` warning of
  the example, `--no-open`, the `--base` failure and skip cases, `npm pkg set` for the script.
- Not verified: Linux and macOS (CI has never run, O1); the release workflow (needs the remote and
  npm); the marketplace install from GitHub (needs the push and the published package).
