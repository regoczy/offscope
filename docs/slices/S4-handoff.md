# S4 – HTML view: handoff

- **Date:** 2026-12-14
- **Commit:** `feat: S4 html view`
- **Per-slice plan:** [docs/plans/2026-12-14-s4-html-view.md](../plans/2026-12-14-s4-html-view.md)

## What was built

- `render --format html [-o <file>] [filters]` and `view [--no-open] [-o <file>]`
  (`src/commands/render.ts`, `src/commands/view.ts`).
- `src/render/html.ts` – `renderHtml()`: the page shell, embedded JSON (`embeddedJson`), the CSP
  with sha256 hashes of the inlined script and style. Pure.
- `src/view/` (new): `logic.ts` (pure page logic: hash state, search, tabs, facets via
  `core/filter` `selectEntries`, sorting, `revealEntry`, `promptFor`), `app.ts` (the DOM script),
  `style.css`, `assets.d.ts` (declares the virtual module).
- `scripts/view-assets.mjs`: bundles `src/view/app.ts` (IIFE, ASCII) and reads the CSS; serves both
  as the virtual module `offscope:view-assets` to esbuild (`scripts/build.mjs`) and to vitest
  (`vitest.config.ts`). It fails the build if the script exceeds 80 KB (zod leaked in) or contains
  `</script`, `<script` or `<!--`.
- `src/io/userdir.ts` (moved out of `lock.ts`): `userDirectory()`, `preparePrivateDirectory()`,
  `fileKey()`; `src/io/open.ts`: `launcherFor()`, `openInBrowser()` (no shell, `file:` URL).

## Deviations from the plan

Spec decisions 40–47. Decided by the user: 40 (html filters; decisions always in), 41 (tabs), 42
(copy prompt on open work only), 43 (per-user view directory).

## Layout changes

`src/view/` as §7 planned; `src/io/userdir.ts`, `src/io/open.ts`; `scripts/view-assets.mjs` (+
`.d.mts`). jsdom 31 is a new dev dependency (page tests only); it needs Node ≥ 22.22.2 / 24.15.

## For the next slices

- **S5 (Resolved tab):** add the tab to `Tab`/`TABS` in `logic.ts` and to `TAB_LABELS` in
  `app.ts`; `PageData` gains the resolved list. The hash parser ignores unknown tabs today, so
  `tab=resolved` must be added to it. Commit subjects are untrusted: same text-node rule.
- **Browser code imports only types from modules that load zod** (`core/model`). `core/filter`
  and `render/text` are safe. The 80 KB check catches a mistake.
- In `app.ts` entry elements are built once and reused (open state survives filtering); bodies are
  built on first open. `update()` re-renders tabs, chips (focus restored by `data-key`) and list.
- The hash is written with `history.replaceState`; when that throws (jsdom, some `file:` pages)
  `location.replace('#…')` is used and the resulting `hashchange` is ignored (`written`).
- Page tests run the real script in jsdom (`test/unit/html.test.ts`, `load()` with an optional fake
  clipboard); `test/helpers/view.ts` builds view models. `TMPDIR`/`TEMP`/`TMP` redirect `view`'s
  directory in integration tests.
- Playwright (MCP) and Claude in Chrome both refuse `file:` URLs; for browser checks serve the
  page from a loopback HTTP server in the scratchpad. Their output folder `.playwright-mcp/` lands
  in the repo root – move it out before the gate (prettier checks it).

## Open questions and logged findings

- No open questions.
- Logged: TODO-7 (the copy prompt's CLI wording should follow S6's guide).

## Verification

- Gate green on Windows (Node 26): 770 tests – logic (hash, search, facets, sorts, prompt), page in
  jsdom (CSP hashes, embedded JSON, no external reference, hostile text incl. `</script>`,
  handlers, entities, a 5000-character word, RTL and bidi controls; tabs, chips, hash restore,
  links, keyboard, copy and its fallback, empty states), launcher, CLI integration.
- By hand in Chromium (Playwright, over loopback HTTP): a 20-entry synthetic log and an empty log,
  light and dark, 1280 px and 390 px (no horizontal overflow), mouse and keyboard (`/`, Tab, Space
  on chips, links), the copy button (Clipboard API), a hostile log (no console errors, no CSP
  violation, one request: the page). `view` on Windows started `explorer.exe` (exit 0).
- 500 entries: `view` 0.22 s, page 211 KB.
- Not verified by me: the copy button on a real `file://` page (no automation tool opens `file:`)
  – see the session's closing note; Linux and macOS launchers (CI has never run, O1).
