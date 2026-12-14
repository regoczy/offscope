# S7 – Packaging, documentation, release readiness: implementation plan

- **Date:** 2026-12-14
- **Slice:** S7 of the [master plan](2026-12-13-OFFSCOPE_MASTER_PLAN.md#s7--packaging-documentation-release-readiness)
- **Starting state:** S6 ticked; `npm run gate` green (907 tests, self-check ok). O1: no remote is
  configured yet; the user gave the URL `https://github.com/regoczy/offscope`.

## Facts verified (2026-12-14)

- **Claude Code marketplace** (code.claude.com plugins docs: create-marketplace,
  marketplace-reference, manifest-reference, loading, cli-reference): `marketplace.json` needs
  `name`, `owner` (object, `owner.name`), `plugins`; `description` is recommended (validate warns).
  An npm source is an object: `"source": {"source": "npm", "package": "offscope"}`; `version`
  (version, range or dist-tag) is optional, default `latest`. The package is fetched with npm,
  install scripts never run, dependencies are installed only from a shipped lockfile
  (`npm-shrinkwrap.json`) – offscope has none and needs none. The plugin version comes from
  `plugin.json` `version` first; with an npm source and no version it is `unknown`. Updates are
  detected when that string changes, so `plugin.json` carries the package version.
  `author` is an object. Install: `/plugin marketplace add regoczy/offscope`, then
  `/plugin install offscope@offscope`; shell: `claude plugin marketplace add …`,
  `claude plugin install offscope@offscope`. `claude plugin validate <dir>` checks a plugin and a
  marketplace directory (exit 0/1).
- **npm trusted publishing** (docs.npmjs.com/trusted-publishers, generating-provenance-statements):
  npm ≥ 11.5.1, Node ≥ 22.14, GitHub-hosted runner, `id-token: write`; provenance is automatic (no
  `--provenance`) for a public repository; `repository.url` must match the repository exactly
  (`git+https://github.com/regoczy/offscope.git`). The trusted publisher is configured in the
  package's settings on npmjs.com, so the package must exist: the first publish (step P) is manual.
  A new trusted-publisher configuration must publish within 2 days. Afterwards: "Require two-factor
  authentication and disallow tokens".
- **lint-staged:** a function value (`'TODO.yaml': () => 'offscope check'`) runs the command
  without file name arguments; local binaries are found without `npx`.
- **yaml-language-server:** `# yaml-language-server: $schema=<url-or-path>` at the top of the file;
  relative paths resolve from the YAML file.
- **npm README:** the npm docs do not say that relative links and images are rewritten to the
  repository → the README uses absolute GitHub URLs for everything outside itself.
- `actions/checkout@v7`, `actions/setup-node@v7` are current (CI already uses them).

## Decided with the user

- Repository URL `https://github.com/regoczy/offscope`, given before the remote exists.
- Schema URL: `https://raw.githubusercontent.com/regoczy/offscope/main/schema/offscope.v1.schema.json`
  – the modeline `init` writes and the schema's `$id`.
- TODO-1 (bundle size): not minified in S7; the entry stays open with a new trigger.

## Design

1. **`package.json`:** version `0.1.0`; `bin: {"offscope": "dist/offscope.mjs"}`; `files`:
   `dist/offscope.mjs`, `dist/THIRD-PARTY-NOTICES.txt`, `schema/`, `.claude-plugin/plugin.json`,
   `hooks/`, `skills/`, `CHANGELOG.md` (README, LICENSE and package.json come automatically);
   `repository` (object form), `homepage`, `bugs`, `author` (the name of `LICENSE`), keywords;
   `prepack: npm run build`. No `main`/`exports` (D3).
2. **Third-party notices:** `scripts/build.mjs` uses esbuild's metafile to find the bundled
   packages and writes `dist/THIRD-PARTY-NOTICES.txt` (name, version, licence text of each). zod
   and yaml require their notices in copies; the bundle had none.
3. **Plugin:** `plugin.json` gains `version` (= package version), `author`, `homepage`,
   `repository`. `.claude-plugin/marketplace.json`: marketplace `offscope`, owner, description, one
   plugin with the npm source (no version: `latest`). It is not in the npm package. Tests: shapes,
   version equal to `package.json`.
4. **Schema URL:** `SCHEMA_URL` in `src/core/schema.ts`; the schema gets `$id`; `init` writes
   `# yaml-language-server: $schema=<SCHEMA_URL>` as the first line of `LOG_HEADER`. This repo's
   `TODO.yaml` gets the line by hand. Regenerate `schema/offscope.v1.schema.json`.
5. **Release workflow** `.github/workflows/release.yml`: on tag `v*`; `id-token: write`; Node 24,
   `registry-url`, no package cache; npm upgraded to 11 (≥ 11.5.1); `npm ci`; the tag must equal
   `v<version>`; `npm run gate`; `npm publish`.
6. **Smoke tests** (`test/smoke/package.test.ts`, part of `npm test`): `npm pack --ignore-scripts`
   (dist is built by the global setup) → the file list equals the expected list exactly; install
   the tarball into a temp project with `npm install --offline` (no dependencies, so no network);
   run `init`, `add`, `check`, `resolve` through the installed `node_modules/.bin/offscope` (the
   `.cmd` shim on Windows); then treat the installed package directory as the plugin root: the
   manifest and hooks reference files that exist in it, and the hook commands from `hooks.json`
   (with `${CLAUDE_PLUGIN_ROOT}` substituted) give the session-start text and catch an invalid
   edit. npm is run through its own `npm-cli.js` (no shell).
7. **README** rewritten for a stranger: the problem, quick start, screenshot of the page
   (`docs/images/view.png`, synthetic log), hook transcript (real hook output), install and
   wiring (npm project, Nx cached target, lint-staged, no Node tooling, CI with `--base`),
   plugin install, command reference, format (link to the spec), known limitation, how it was
   built, badges. **CHANGELOG.md** for 0.1.0.
8. **Spec:** implemented list; `init` (modeline); JSON Schema (`$id`, URL); plugin (version,
   marketplace); a new "Package and release" section; decisions 77ff.

## Acceptance

- Gate green; `npm publish --dry-run` lists only the package files.
- `claude plugin validate .` passes on the repo (plugin + marketplace) and on the installed
  package; a `claude -p --plugin-dir <installed package>` run in a scratch repo shows the hooks.
- A fresh agent given only the README (the tarball standing in for the registry) wires the tool
  into a scratch npm project.

## Not in this slice

Publishing, pushing, creating the remote; minification (TODO-1); standalone binaries; any new
command or option.
