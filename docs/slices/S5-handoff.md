# S5 – History: `history` and the Resolved tab: handoff

- **Date:** 2026-12-14
- **Commit:** `feat: S5 history and the resolved tab`
- **Per-slice plan:** [docs/plans/2026-12-14-s5-history.md](../plans/2026-12-14-s5-history.md)

## What was built

- `offscope history [<id>] [--json]` (`src/commands/history.ts`, output in `src/render/history.ts`);
  `render --history | --no-history`, `view --no-history`; Markdown `## Resolved` section
  (`src/render/markdown.ts`); the Resolved tab of the page (`src/view/logic.ts`, `app.ts`, CSS).
- `src/io/history.ts` – `readGitHistory()`: `rev-parse` (work tree, shallow, prefix, cdup), per
  path segment `log --diff-filter=A` + `diff-tree -M` (renames), `log --topo-order -z`, and one
  `cat-file --batch` for every version. Git runs at the top of the work tree.
- `src/core/history.ts` (pure) – `readVersion()` (lenient, entry by entry with a `VersionCache`,
  falling back to `readWholeVersion()`), `buildHistory()` (events per commit, merge rule,
  stand-ins for unreadable versions, `lookup(id)` with states `resolved`/`in-log`/
  `uncommitted`/`unknown`).
- `src/core/resolved.ts` – the shared types (`CommitRef`, `LenientEntry`, `ResolvedEntry`,
  `HistoryInfo`) and `medianDaysOpen`, `describeResolved`, `historyNotes`. No runtime imports:
  the browser bundle uses it.
- `core/filter.ts` `selectResolved()`; view model keys `history` and `resolved`.

## Deviations from the plan

Spec decisions 48–58. Decided by the user: 48 (no git: exit 2 for `history`/`--history`,
best effort for the page), 49 (Markdown table only), 50 (author date), 51 (filters except
`--status` apply to resolved entries).

## Layout changes

`src/core/resolved.ts` (browser-safe shapes and summaries) next to `src/core/history.ts`;
`src/io/history.ts` beside `src/io/git.ts` (which is unchanged).

## For the next slices

- **R2:** the history reader is on its attack list. The merge rule ignores a parent without the
  file; a branch forked before a rename and merged after it is attributed to the merge (spec,
  "Renames"). `findRename` only looks at the newest creation of a path.
- The per-entry reader must give exactly what `readWholeVersion` gives; the layout table in
  `test/unit/history.test.ts` checks it (LF and CRLF). Add a row for any layout you doubt.
  Lines keep their line breaks (`split(/(?<=\n)/)`): a piece without its `\n` read `\r` and
  `|+` scalars differently.
- `render`/`view` call `historyModel()` in `commands/render.ts`; the page gets `history` +
  `resolved` unless `--no-history`. `htmlPage()` takes them as a fourth argument.
- In `app.ts`, `historyInfo` (not `history`, which shadows `window.history`).
- Page entries are `PageEntry = ViewEntry | ResolvedEntry`; `isResolved()` tells them apart.
  Resolved entries may lack any field but `id`; resolved entries keep their last `status`, so
  never use `status` to pick a tab – use `tabOf()`.
- `test/helpers/git.ts` `commitAll(dir, message, date?)` sets author and committer dates;
  `test/helpers/view.ts` has `resolvedEntry()` and `withHistory()`.
- Playwright's screenshots must go under `.playwright-mcp/` in the repo (its allowed root); move
  the folder out before the gate. Chromium caches the loopback page: add `?v=N` when reloading.
- `npx vitest run <file>` can fail with "reading 'config'" from this checkout; use
  `npm test -- <file>`.

## Open questions and logged findings

- No open questions.
- Logged: TODO-8 (the page header's file name overflows a narrow window – an S4 element).

## Verification

- Gate green on Windows (Node 26): 855 tests – core history on synthetic commit lists, reader
  equivalence (24 layouts × LF/CRLF), temp git repos (linear, add+resolve in one commit, merged
  branch, revert, rename into a subdirectory, pre-offscope version, unreadable version, shallow
  clone, unborn repo, no repo, non-ASCII directory, hostile subjects), render/view, page in jsdom.
- By hand, read-only: `history --file` in `../done-day` – 25 resolved from 50 commits; three spot
  checks (TODO-41, TODO-2, TODO-1) agree with the commits that added and removed the entry lines
  (`git log -S` also matches the old `# Next unused id` comment). Nothing was kept.
- 500 commits of a 170-entry log (`git fast-import`): `history` 0.65 s, `view` 0.6 s.
- Chromium over loopback HTTP: Resolved tab at 1280 px light and 390 px dark, hostile subject as
  text, arrow keys across three tabs, no console errors or CSP violations.
- Not verified: Linux and macOS (CI has never run, O1).
