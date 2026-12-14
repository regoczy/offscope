# R3 – Review: plugin, packaging, whole project (S6–S7)

- **Date:** 2026-12-14
- **Step:** R3 of the [master plan](../plans/2026-12-13-OFFSCOPE_MASTER_PLAN.md#r3--review-plugin-packaging-whole-project-s6s7)
- **Addressed to:** the fresh session that runs R3-fix. The user may veto findings before that by
  editing this document.
- **Result:** 14 findings – 1 medium, 13 low. The hook held under every malformed and unexpected
  input tried: it never printed a stack trace, never exited with anything but 0 or the deliberate 2,
  and stayed silent in repositories without a log. The package installs from the tarball and the
  README's instructions work as written in a POSIX shell. The medium finding is not about code: it
  is what becomes public with the first push. Three findings are existing `TODO.yaml` entries that
  the user wants closed in R3-fix (TODO-4, TODO-10, TODO-11); TODO-1 was measured and TODO-9's
  trigger was checked (F5, F12).

## How to use this document (R3-fix)

1. Read the "Review steps" section of the master plan and `docs/reviews/README.md`, then this file.
2. For every finding: fix it with a regression test, or record under its **Fix pass** line why it
   is not fixed – *rejected* (with the reason) or *deferred* (with the id of the `TODO.yaml` entry).
3. **F1 is addressed to the user**, who has answered it (see its "User's decision"); do not rewrite
   documents or history on your own judgement. F3, F5 and F7 touch a recorded decision or something
   a consumer can observe: each names the options – ask the user before implementing.
4. Four findings are entries of this repository's `TODO.yaml`, and the user asked for the first
   three to be closed by this fix pass: F9 is TODO-4, F6 is TODO-10, F10 is TODO-11, F5 is TODO-1.
   Fixing one means `node dist/offscope.mjs resolve <id>` in the same change. F12 changes the text
   of TODO-9 by hand (a text edit is allowed; run `check` afterwards).
5. Every behaviour change needs its line in `docs/spec.md`.

Suggested order: F1 (the user's answer), then the hook findings F2, F3, F4, F7 and F8 together
(`src/commands/hook.ts`, `src/core/hook.ts`), F5, F6, then the documentation and test findings.

## Scope

- Slices S6 and S7 in depth: commits `eb6bb51` (S6) and `c9b341a` (S7), plus `8200c3f`
  (`feat: add plugin icon`, a commit outside the step sequence that resolved TODO-12). Reviewed at
  `8200c3f`.
- The plugin (`.claude-plugin/`, `hooks/`, `skills/`), `src/commands/hook.ts`, `src/commands/guide.ts`,
  `src/core/hook.ts`, `src/core/guide.ts`, `src/core/plugin.ts`, the parts of `src/commands/paths.ts`,
  `src/io/discover.ts` and `src/io/userdir.ts` the hook uses, `src/cli.ts`, `src/bin.ts`,
  `package.json`, `scripts/build.mjs`, both workflows, `test/smoke/`, `README.md`, `CHANGELOG.md`.
- Then the project as a whole: agreement between the spec, the guide, the skills, the README and
  the behaviour; dead code and dependencies; public-readiness of the files and of the commit
  history (all 14 commits).
- Reviewed against `docs/spec.md`, the master plan (§1–§10, S6, S7, R3), the handoff notes, the
  per-slice plans and `CLAUDE.md`.

## Verification

All experiments ran on Windows 11 with Node 26.15, git and Claude Code 2.1.316, against
`dist/offscope.mjs` built from `8200c3f`, in temporary directories outside the repository, with
the hook's notice records redirected to a scratch temp directory.

**Verified**

- The gate: green (913 tests, self-check ok).
- The files of the scope were read in full; the hook and smoke tests were read for what they
  assert.
- **Hook, malformed input:** empty stdin, text that is not JSON, an array, `null`, UTF-16, a byte
  order mark, bytes that are not UTF-8, a relative, missing, numeric or non-directory `cwd`, no
  event, another event, `file_path` as a number, empty, with a NUL character, a directory, the
  root, 10,000 characters long; the tools `Bash` and `MultiEdit`; a `session_id` that is an object
  or `../../../evil`; a `__proto__` key; extra command-line arguments. All exit 0; none writes
  outside the record directory.
- **Hook, paths:** forward slashes, a lower-case drive letter, the whole path in upper case, a
  relative path, `..` segments, a `\\?\` prefix, a UNC path to a server that does not exist (exit
  0 after 2.8 s – the time Windows takes to give up), another drive, a file outside the repository,
  a file that does not exist yet, a `cwd` on another drive than the file, a nested repository
  without a log, and a file reached through a directory junction (silent: discovery is lexical, as
  for the CLI). A Git Bash spelling (`/c/…`) is silent; Claude Code documents that it sends
  Windows paths with backslashes.
- **Hook, in a repository without a log:** silent for both events.
- **Hook, repeated rapid edits:** twelve hooks of one session started at once for the same file
  produced one notice and no leftover temporary file; a second edit, another file under an entry
  already named, `resume`, `compact` and `clear` behave as the spec says.
- **Hook, the edited log:** a valid edit, `status: done`, the `Write` tool, a relative path, CRLF,
  a byte order mark, a YAML syntax error, a newer `version`, a lowered `next_id` (baseline), a
  warning only, a nested log, a foreign `TODO.yaml`, 20,000 levels of nesting, 300 errors at once
  (F4), another letter case of the file name (F2), both marker keys removed (F3).
- **Hook noise:** hostile entry text (`</system>`, an ANSI escape, a bidi override, 300 characters)
  reaches Claude escaped and shortened. Wontfix entries, a log with errors and unrelated files are
  silent.
- **Hook speed** (median of 15 runs, Node start-up of 40 ms included): no log 104 ms, session start
  113 ms, related file 113 ms, unrelated file 98 ms, an edited log 289 ms. With a 500-entry log:
  217 ms, 220 ms and 456 ms.
- **Both shells on Windows:** the session-start command form `node '<path>' <command>` runs in
  Windows PowerShell 5.1 and in Git Bash; the hooks themselves use no shell.
- **Claude Code facts**, against the documentation on 2026-12-14: the exec form with `args` and the
  substitution of `${CLAUDE_PLUGIN_ROOT}` in them; `timeout` in seconds; exit 2 of `PostToolUse`
  shows stderr to Claude; `additionalContext` as the way to add context, capped at 10,000
  characters (no cap is documented for stderr); `SessionStart` stdout as context and its sources
  `startup`, `resume`, `clear`, `compact`, `fork`; `tool_input.file_path` always absolute;
  `${CLAUDE_PLUGIN_ROOT}` and `$ARGUMENTS` substituted in plugin skill bodies and the variable not
  set for the Bash tool; the npm marketplace source, its commands, and the one-step in-session
  install from 2.1.275; the manifest fields; version taken from `plugin.json` first. `claude plugin
  validate .` passes with one warning (the root `CLAUDE.md`, which the package does not contain).
- **Package:** `npm pack --dry-run` lists the 12 files of the spec (280 kB packed, 1.32 MB
  unpacked). The tarball was installed offline into a scratch npm project.
- **README executed literally** in that project, Git Bash: the quick start (`init`, `add` with the
  heredoc, `list`, `view --no-open`, `resolve`), `npm pkg set` and `npm run todo:check`, the
  pre-commit hook (passes a valid log, stops a commit of a broken one), the lint-staged
  configuration (loaded as a module), `check --base` with a ref that was not fetched (exit 2, as
  the README says). In Windows PowerShell 5.1: `npm pkg set` as written, and the quick start (F11).
- **CLI robustness, whole project:** 18 unusual invocations (a directory as `--file`, `--from .`,
  `-o NUL`, `-o .`, a missing option value, `help`, an empty `--base`, an id beyond 2^53, 20,000
  levels of nesting in a log and in an `add` input). No stack trace, no internal error.
- **Dead code and dependencies:** every dev dependency is imported or run by a script; exports of
  `src/` were listed against their uses (F13).
- **Public-readiness:** every tracked file and every added line of all 14 commits searched for
  absolute local paths, user directories, e-mail addresses, secrets and tokens: none in the content.
  Both PNG files hold only image data (no metadata chunks). The lock file names the public npm
  registry only. See F1 for what the search did find.
- **Release workflow**, by reading and against the npm documentation: `actions/checkout@v7` and
  `actions/setup-node@v7` exist; `package-manager-cache` is an input of setup-node; trusted
  publishing needs npm 11.5.1, Node 22.14 and `id-token: write`, and adds provenance by itself.
- **TODO-1** was measured (F5); **TODO-9**'s trigger was traced (F12).

**Not verified**

- Linux and macOS: nothing ran there. CI has never run (the repository is not pushed).
- Node 22 and 24: the bundle ran on Node 26 only (see F8).
- An interactive Claude Code session, and the PowerShell tool as the session's shell: S6 and S7
  ran print mode under Git Bash; this review drove the hook directly and ran no session.
- The marketplace install from GitHub, the schema URL, the README images and badges, the release
  workflow: all need the push or the published package.
- The README's Nx section (no Nx workspace) and `npx --yes offscope@0.1.0` (needs the registry).
- Whether Claude Code changes the letter case of `tool_input.file_path` (F2), and whether
  `session_id` inside a subagent is the parent's (F7): the documentation does not say.
- How the `paths` field of a skill behaves in practice (F6): only its documentation was read.

## Findings

| Id | Severity | Summary |
|---|---|---|
| F1 | medium | The first push publishes the names and internals of two other projects, and the author's e-mail address |
| F2 | low | An edit of the log is not checked when the tool names the file in another letter case |
| F3 | low | An edit that empties the log, or removes both marker keys, is not reported |
| F4 | low | The report of an edited log has no upper bound: 300 errors put 69,000 characters into the session |
| F5 | low | Half of the bundle is zod's unused locale data; one import line removes it (TODO-1, measured) |
| F6 | low | The log skill is listed in every session, also without a log (TODO-10) |
| F7 | low | A notice given to a subagent counts as given to the session |
| F8 | low | With an old Node on the `PATH`, every hook run fails visibly |
| F9 | low | The R1 property test and a failed-replace CLI test are not part of the suite (TODO-4) |
| F10 | low | The internal-error message names no place to report to (TODO-11) |
| F11 | low | The README's quick start does not run in PowerShell |
| F12 | low | TODO-9's trigger names the hook, which cannot reach the bug |
| F13 | low | Dead code, stale comments and small disagreements between the documents |
| F14 | low | Nothing stops 0.1.0 from shipping a changelog that says "unreleased" |

"Established" is one of: **reproduced** (the behaviour was observed), **confirmed by reading**,
**plausible** (derived, not observed).

---

### F1 – The first push publishes the names and internals of two other projects, and the author's e-mail address

- **Severity:** medium
- **Where:** `docs/plans/2026-12-13-OFFSCOPE_MASTER_PLAN.md:55-59`, `:89`, `:107`, `:429-430`,
  `:615-620`, `:742-748`; `docs/plans/2026-12-14-s5-history.md:123`; `docs/slices/S5-handoff.md:68`;
  the author field of all 14 commits
- **Established:** confirmed by reading
- **Addressed to:** the user

`CLAUDE.md` and plan §1 forbid committing "names of private projects" and personal data. The
search for absolute paths, secrets and foreign content found nothing, but two things remain that
only the user can judge:

1. The master plan names the two reference projects and describes their insides: their tool file
   names, an Nx target and a script name, a document name, that one log has 18 entries and what
   its validator fails to check. The S5 plan and handoff add that its history has 25 resolved
   entries in 50 commits. Rule 13 of the plan's own §2 calls them "the author's own repos"; whether
   they are public is not recorded anywhere.
2. Every commit carries the author's personal e-mail address. It is not in any file, but it is in
   the history and becomes public with the push.

Both are irreversible once pushed. This is a decision, not a defect of the code.

**Fix direction:** ask the user, before the push (step P):

- Projects: (a) they are public or may be named – record that in the spec's decisions table and
  change nothing; (b) replace the names and the internal details in the three documents with
  neutral wording ("the pilot project", "the project template"). With (b) the names stay in the
  history unless the history is rewritten – the user decides whether that matters.
- E-mail: (a) accepted as it is; (b) rewrite the author of the 14 commits to a GitHub no-reply
  address before the first push (only the user runs that).

**User's decision (2026-12-14):** option (a) for both. The two projects are the author's own and
may be named; they may become public on GitHub themselves. The e-mail address is already public
on the author's GitHub profile. Nothing is rewritten – neither the documents nor the history.
R3-fix records this as one line in the spec's decisions table (the rule of `CLAUDE.md` and plan §1
about names of private projects does not cover these two) and changes nothing else for F1.

**Fix pass:** Recorded as decision 85 in the spec, as the user decided; nothing else changed.

### F2 – An edit of the log is not checked when the tool names the file in another letter case

- **Severity:** low
- **Where:** `src/commands/hook.ts:113`
- **Established:** reproduced (at the hook; whether Claude Code passes such a path is not documented)

The hook decides that the edited file is the log by `basename(path) === 'TODO.yaml'`. On a
case-insensitive file system (Windows, macOS) the same file can be named `todo.yaml`. Such an edit
falls through to the "other file" branch, finds the log next to itself, matches no entry and ends
silently: the broken log is not reported.

```
tool_input.file_path = <repo>\todo.yaml, the log now has status: done   →  exit 0, no output
tool_input.file_path = <repo>\TODO.yaml, same content                   →  exit 2, the diagnostic
```

**Fix direction:** when the base name equals `TODO.yaml` ignoring case, compare with the spelling
the directory listing gives (`directoryNames`, `caseVariant` in `src/io/discover.ts`): if the
entry on disk is exactly `TODO.yaml`, treat the edit as an edit of the log. A file that really is
named `todo.yaml` stays silent, as discovery defines. Test with a generated case variant of the
path on Windows; skip where the file system is case-sensitive.

**Fix pass:** Fixed. `editedLogPath` (`src/commands/hook.ts`) treats another spelling as the log when the directory lists exactly `TODO.yaml` and not the given name; a file really named `todo.yaml` stays silent. Tests: `test/integration/hook.test.ts` (case variant, skipped on a case-sensitive file system; real `todo.yaml`).

### F3 – An edit that empties the log, or removes both marker keys, is not reported

- **Severity:** low
- **Where:** `src/core/hook.ts:52-54` (`looksLikeOffscopeLog`), `src/commands/hook.ts:67-71`
- **Established:** reproduced
- **Touches:** decision 68 (decided by the user)

A `TODO.yaml` counts as an offscope log when it has a top-level `version:` or `next_id:` line.
The spec gives the reason for a text check: "so that a log broken by an edit still counts". It
does not hold for the most destructive edits: a `Write` that truncates the file, replaces it with
a list in an older shape, or drops both lines leaves no marker, and the hook stays silent – while a
single wrong status is reported at once.

```
version: 1 and next_id: 5 removed by the edit   →  exit 0, no output
only version: 1 removed                         →  exit 2, version-missing
```

**Fix direction:** options for the user – (a) when the edited file has no marker, look at the
version at `HEAD` (`readBaseVersion` is called for the check anyway): if that one is an offscope
log, check the edit as usual. A foreign `TODO.yaml` stays silent, which is what decision 68
protects. Cost: one git call for edits of a foreign `TODO.yaml`. (b) Accept and say so in the
spec's `hook` section.

**Fix pass:** Fixed with option (a), the user's choice: without a marker, the version at `HEAD` decides (the baseline read is reused for the check). Decision 86. Tests: both keys removed, the log emptied, a foreign file whose `HEAD` version is unmarked too.

### F4 – The report of an edited log has no upper bound: 300 errors put 69,000 characters into the session

- **Severity:** low
- **Where:** `src/commands/hook.ts:172-178`; `src/core/hook.ts:100-113` (`relatedNotice`)
- **Established:** reproduced

After an edit that breaks the log, the hook prints every error diagnostic on stderr, which Claude
Code hands to Claude. A log of 300 entries with one error each produced 602 lines, 69,152
characters, from a single edit. Claude Code documents a cap of 10,000 characters for
`additionalContext` and plain stdout, none for stderr. The realistic case is the rollout: adding
`version: 1` to a log from before offscope makes every entry fail at once (`type` is missing).

The related-file notice has no bound either (20,614 characters when one path is named by 500
entries); there Claude Code's cap applies, which replaces the text with a file path and a preview.

**Fix direction:** print the first diagnostics up to a fixed number (about 20) and end with
`… and 280 more; "offscope check" lists them all.`; keep the summary line. Bound the notice the
same way (the first entries, then a count) so that it stays under 10,000 characters. Spec: the
`hook` section.

**Fix pass:** Fixed. At most 20 error diagnostics, then `... and N more; "offscope check" lists them all.`, then the summary; the notice names at most 20 entries, then a count. 300 errors now give 2,609 characters (was 69,152). Decision 87; tests in `hook.test.ts`.

### F5 – Half of the bundle is zod's unused locale data; one import line removes it (TODO-1, measured)

- **Severity:** low
- **Where:** `src/core/model.ts:9`, `src/core/schema.ts:7`; `scripts/build.mjs`
- **Established:** reproduced (measured; the variants were built into a scratch directory)
- **Touches:** decision 84 (no minification, decided by the user) – this is not minification

The measurement TODO-1 asks for:

| | Size | zod | `--version` |
|---|---|---|---|
| `node -e 0` (Node start-up alone) | – | – | 38–40 ms |
| The bundle as built | 1,242 kB (gzip 232 kB) | 734 kB (61%) | 91 ms |
| Minified (`minify: true`) | 720 kB (gzip 180 kB) | 443 kB | 91 ms |
| `import * as z from 'zod'` instead of `import { z } from 'zod'` | 683 kB | 191 kB | 91 ms |
| `zod/mini` (not a drop-in: the CLI crashes) | 572 kB | 84 kB | 74 ms |

- Composition as built: zod 734 kB – of it `zod/v4/locales` 358 kB, `v4/core` 291 kB, `v4/classic`
  86 kB – yaml 253 kB, offscope's own code 167 kB, the view assets 48 kB.
- Start-up: loading the bundle costs about 50 ms over Node itself (compiling it about 18 ms). Size
  hardly moves it: neither minifying nor halving the bundle changed the 91 ms. Node's compile cache
  (`NODE_COMPILE_CACHE`) brought it to 77 ms. A hook run is 0.1 s, far inside the "well under half
  a second" of S6. **There is no measured need on the time side.**
- Size: `import { z }` pulls in the namespace object that re-exports every locale, so esbuild
  cannot drop them. With `import * as z` the same code tree-shakes: the bundle shrinks by 45%
  without minification, start-up and the self-check unchanged. The schema generation was not
  compared byte for byte – the sync test will.
- One external fact: Anthropic's plugin directory holds a plugin for review when a non-image file
  exceeds 256 KiB, and also when code is minified. That applies to a directory submission only, not
  to the marketplace install the README describes; no variant gets below 256 KiB.

**Fix direction:** change the two import lines, run the gate (the schema sync test and the 913
tests decide whether the output is the same), update the size figures in the spec and the README
if they name any. Then either resolve TODO-1, or – if the user wants `zod/mini` or the directory
limit pursued – rewrite its finding and trigger with the numbers above (its trigger "or R3" has
come true and must not stay). Minification stays out (decision 84).

**Fix pass:** Fixed: `import * as z from 'zod'` in both files; the bundle is 684 kB (gzip 155 kB, was 1,243 kB); the schema is unchanged (sync test) and all tests pass. TODO-1 resolved (the user's choice). Decision 89; spec "Package and release".

### F6 – The log skill is listed in every session, also without a log (TODO-10)

- **Severity:** low
- **Where:** `src/core/plugin.ts:12-18` (the frontmatter of `skills/log/SKILL.md`)
- **Established:** confirmed by reading; seen in the S6 acceptance run

With the plugin enabled for a user, the description of `offscope:log` is in the skill listing of
every session, also in repositories without a `TODO.yaml`. It costs context there and invites the
model to load a skill that does not apply. The hooks are silent in such a repository; the skill is
the only part of the plugin that is not.

What the documentation offers (2026-12-14):

- `paths` – "Glob patterns for the files that activate this skill … relative to your primary
  working directory". Its troubleshooting section speaks of "the files Claude reads, edits, or
  writes". It does not say whether such a skill is absent from the listing until then, and nothing
  ties it to a file merely existing. With `paths: TODO.yaml` the skill would at best activate once
  the session touches the log – too late for its main purpose, noticing a finding while working on
  something else. Not a fit.
- `description` and `when_to_use` are the listing text, cut at 1,536 characters together; "put
  the key use case first".

**Fix direction:** sharpen the description so that its first words carry the condition, for
example: "Only for repositories that have an offscope TODO.yaml (the session-start message says
so). The out-of-scope findings convention: use it when …". The session-start lines already tell
the model when the convention applies. Regenerate the skill (`OFFSCOPE_UPDATE_GOLDEN=1 npm test`),
adjust the test that pins the frontmatter, resolve TODO-10. If the R3-fix session can show in a
real session that `paths` removes the skill from the listing and still lets the model load it when
a finding comes up, that is the better fix – verify before relying on it.

**Fix pass:** Fixed by the description: it starts with "Only for a repository with an offscope TODO.yaml (the session-start message says so); not otherwise." `paths` was not used: the documentation does not say it hides a skill from the listing (decision 91). Skill regenerated; `plugin.test.ts` pins the opening. TODO-10 resolved.

### F7 – A notice given to a subagent counts as given to the session

- **Severity:** low
- **Where:** `src/commands/hook.ts:133-157`; `src/core/hook.ts:22-45` (`parseHookInput`)
- **Established:** plausible (derived from the documentation; no session was run)

Claude Code fires `PostToolUse` hooks for tool calls of subagents too, and marks them with the
common input fields `agent_id` and `agent_type`. The hook ignores both and keys its record by
`session_id` alone. If a subagent edits a file that an open entry names, the notice goes into the
subagent's context and the entry is recorded as told; when the main conversation edits the same
file later, it hears nothing. The "once per session and entry" of the spec then means "never" for
the conversation the user reads. The reverse – the main conversation was told, a later subagent is
not – loses less. Whether `session_id` inside a subagent is the parent's is not documented; if it
is not, the record already separates them and this finding is void.

**Fix direction:** read `agent_id` in `parseHookInput` and make it part of the record key
(`<log>:<id>` per agent, the main conversation being the empty agent), so that each context is
told once. Test with two hook inputs of one session, with and without `agent_id`. Spec: the
notice record.

**Fix pass:** Fixed with the user's choice: `parseHookInput` reads `agent_id`; the record key is `<log>:<id>` for the main conversation and `<log>:<id>@<agent>` for a subagent. Decision 88. Tests: unit (parsing) and `hook.test.ts` (main, agent a, agent b each told once).

### F8 – With an old Node on the `PATH`, every hook run fails visibly

- **Severity:** low
- **Where:** `hooks/hooks.json`; `scripts/build.mjs:21` (`target: 'node22'`); `src/bin.ts`
- **Established:** plausible (no older Node was available)

The hooks run whatever `node` the `PATH` of Claude Code offers. `engines` is not consulted for a
plugin, and the bundle is built for Node 22. With Node 18 or 20, the bundle is likely to fail while
loading – a syntax or import error with a stack trace and exit 1 – on every session start and
after every edit, in every repository, with or without a log. Claude Code reports a failing hook
each time; this is the kind of noise that makes a user disable the plugin, and it contradicts
"an internal failure exits 0", which the code can only keep once it runs. The README states the
requirement ("needs `node` (22 or later) on the `PATH`"), which is all that covers it today.

**Fix direction:** first establish what happens (run the bundle under Node 20 in CI or by hand).
If it fails to load: a guard that an old Node can still parse – for example a few lines at the top
of the bundle's banner that compare `process.versions.node` and, below 22, exit 0 for `hook` and
print one line `offscope: needs Node 22 or later (this is …)` with exit 2 otherwise – works only if
the rest of the file still parses there; if it does not, a small separate entry file that checks
the version and then imports the bundle does. Weigh that against its cost; documenting the limit
in the spec's `hook` section is an acceptable outcome.

**Fix pass:** Documented, not guarded. Established first: Node 20.12 loads the bundle and runs `--version`, `check`, `list` and both hook events correctly, so the predicted failure does not occur there; a guard inside the bundle cannot help a Node that fails to load it, and a separate entry file would change the plugin's paths. Spec `hook` ("Node") and decision 90. No regression test (no old Node in CI).

### F9 – The R1 property test and a failed-replace CLI test are not part of the suite (TODO-4)

- **Severity:** low
- **Where:** `test/unit/write-add.test.ts`, `test/unit/write-resolve.test.ts`,
  `test/integration/` (no test of a failed replace); `src/io/files.ts:108-160`
- **Established:** confirmed by reading (no randomised test and no failed-replace test exists)

TODO-4, open since R1 and passed over by R2 as outside its scope: the R1 review checked the writer
with a randomised property test (random layouts, resolve then add, byte-level invariants) that was
not kept, and no CLI test covers a replace that fails (exit 2, log unchanged, no temporary file
left). Its trigger names R2, which is past. Before a first release is the right time: the writer is
the code where a regression loses a user's data.

**Fix direction:** as the entry's notes say – port the property test with a fixed seed (a small
deterministic generator in the test, no new dependency): random logs in the layouts the writer
supports (LF and CRLF, with and without blank lines and comments between entries, `>-` and plain
scalars), a random sequence of `resolve` and `add`, and after each step the invariants – the
result parses to the intended value, and every byte outside the touched entries is unchanged. For
the failed replace: on Windows hold the log open without write sharing, on Linux make the
directory read-only (skip as root); assert exit 2, an unchanged log and no `.tmp` file. Then
`resolve TODO-4`.

**Fix pass:** Fixed. `test/unit/write-property.test.ts`: 40 fixed seeds, a mulberry32 generator, random logs (LF/CRLF, dash at column 0 or 2, nested lists indented or not, blank and comment lines between entries, plain and `>-` scalars, open/blocked/wontfix), 8 random `resolve`/`add` steps; after each: parses to `expected`, no `check` errors, header unchanged except `next_id`, every untouched entry byte-identical. `test/integration/replace-failure.test.ts`: `add` and `resolve` with a read-only log (Windows) or directory (POSIX, skipped as root) – exit 2, log unchanged, no temporary file. TODO-4 resolved.

### F10 – The internal-error message names no place to report to (TODO-11)

- **Severity:** low
- **Where:** `src/cli.ts:435-437`
- **Established:** confirmed by reading

An unexpected failure prints `offscope: internal error: <message>` and "This is a bug in offscope;
please report it with the command that caused it." The package has an issue tracker since S7
(`package.json` `bugs.url`), but the message does not name it. No input tried in this review
reached the message, so it was read, not observed.

**Fix direction:** name `https://github.com/regoczy/offscope/issues` in the second line; keep it
one line plus the hint. A unit test that calls `main` with a context whose `out` throws (or
another injected failure) and asserts both lines and exit 2. Then `resolve TODO-11`.

**Fix pass:** Fixed: the second line now ends "… with the command that caused it at https://github.com/regoczy/offscope/issues" (`ISSUES_URL` in `src/version.ts`). `test/unit/cli.test.ts`: `main` with a throwing `out` gives both lines and exit 2; the URL equals `bugs.url`. TODO-11 resolved.

### F11 – The README's quick start does not run in PowerShell

- **Severity:** low
- **Where:** `README.md:18-35`
- **Established:** reproduced

The quick start adds its first entry with a here-document (`npx offscope add <<'EOF'`). Windows
PowerShell does not parse it ("Missing file specification after redirection operator"), and the
README says nowhere what to do instead – although the tool is developed on Windows and the guide
(`offscope guide`) does carry the answer for agents. Every other README command tried in
PowerShell works as written.

**Fix direction:** one sentence and a snippet after the quick start: in PowerShell, write the
entry to a file and run `npx offscope add --from entry.yaml` (which also avoids the non-ASCII
problem of Windows PowerShell 5.1 pipes that the guide describes).

**Fix pass:** Fixed: a PowerShell snippet after the quick start (`npx offscope add --from entry.yaml`). Run in Windows PowerShell 5.1 against the bundle: the entry was added.

### F12 – TODO-9's trigger names the hook, which cannot reach the bug

- **Severity:** low
- **Where:** `TODO.yaml` (TODO-9, `trigger`); `src/commands/hook.ts:118-124`,
  `src/commands/paths.ts:41-51`
- **Established:** confirmed by reading, and traced with `path.posix`

TODO-9: on macOS, `related` treats an absolute path whose directories above the root are spelled
in another case as outside the root. Its trigger reads "The S6 hook passes absolute paths from the
session, or a report from a macOS user."

The first half has come true literally – the hook does get absolute paths – but the hook cannot
hit the bug: it finds the log by walking up from the edited file's own directory, so the root is a
prefix of the very string it then compares (`queryPath(root, root, path, …)`). Whatever case the
session used above the root, both sides share it; below the root R2-fix respells the path. Traced
with POSIX path rules: the hook's flow yields `src/a.ts` for `/Users/me/Proj/src/a.ts`; the CLI
with the log found from `/Users/me/proj` and that path as an argument yields "outside". The S6
handoff note says the same. The bug stays reachable only through the CLI, with an absolute
argument (or `--file`) spelled differently above the root than the working directory. Nothing ran
on macOS.

**Fix direction:** no code change. Edit the entry's trigger by hand to what still holds – "A report
from a macOS user, or the first CI run on macOS" – and add to its notes that the hook is not
affected and why; run `check`. The entry stays open.

**Fix pass:** Fixed as directed: TODO-9's trigger is now "A report from a macOS user, or the first CI run on macOS."; its notes say why the hook is not affected. `check` passes; the entry stays open.

### F13 – Dead code, stale comments and small disagreements between the documents

- **Severity:** low
- **Where:** listed per item
- **Established:** confirmed by reading

1. `src/core/model.ts:157` – `REQUIRED_ROOT_KEYS` is exported and used nowhere.
2. `src/core/guide.ts:3` – the comment says the skill is "generated by `npm run skills`"; there is
   no such script (it is `OFFSCOPE_UPDATE_GOLDEN=1 npm test`).
3. `docs/spec.md` ("Claude Code plugin") calls `.claude-plugin/icon.png` "the icon a plugin
   directory shows". The documentation describes an `icon` field of `plugin.json` (a path inside
   the plugin) that Anthropic's directory reads and Claude Code ignores; the manifest has no such
   field. `claude plugin validate` stopped warning once the file existed, so the location seems to
   be recognised. Check the manifest reference and either add the field or say in the spec what
   the file is for.
4. `docs/spec.md` ("Package and release") says the trusted publisher "is configured on npmjs.com
   after the first publish". The npm documentation lets it be configured before (it then must
   publish within 2 days), and a configuration created now allows only `npm stage publish` unless
   direct publishing is switched on – the S7 handoff note has the second point, the spec and the
   comment in `release.yml` do not.
5. `README.md:231` – the command table gives `render` without `--all`; the CLI's usage line and
   the spec have it.
6. `offscope hook --help` lists `--file` among the global options; `hook` ignores it.
7. `docs/slices/S7-handoff.md` says the package has 11 files and 242 kB; since the icon commit it
   has 12 files and 280 kB. The note is a record of its day – leave it, but the icon commit has no
   note of its own; one line in the R3-fix handoff covers it.
8. A YAML document nested 20,000 levels deep is reported as "the file is not valid YAML: Maximum
   call stack size exceeded" – a graceful diagnostic, with wording that describes the tool rather
   than the file. Cosmetic.

**Fix direction:** fix 1, 2, 5; decide 3 and 4 against the current documentation and correct the
spec; 6 and 8 may be rejected as cosmetic; 7 as described.

**Fix pass:** 1, 2, 5 fixed (`REQUIRED_ROOT_KEYS` removed; the comment names `OFFSCOPE_UPDATE_GOLDEN=1 npm test`; `render … [--all]` in the README). 3: the manifest reference documents `icon` (a path inside the plugin, read by Anthropic's directory, ignored by Claude Code); `plugin.json` now has `"icon": "./.claude-plugin/icon.png"`, the spec says so, a test pins it. 4: the npm documentation says the package must exist before a trusted publisher can be configured (so "after the first publish" stands) and that a new configuration allows only `npm stage publish` until direct publishing is allowed; the spec and the comment in `release.yml` now say so. 6 and 8 rejected as cosmetic. 7: noted in the R3-fix handoff.

### F14 – Nothing stops 0.1.0 from shipping a changelog that says "unreleased"

- **Severity:** low
- **Where:** `CHANGELOG.md:8`; `.github/workflows/release.yml`; `package.json` (`scripts`)
- **Established:** confirmed by reading

`CHANGELOG.md` is part of the package and heads its only section `## 0.1.0 – unreleased`. The S7
handoff note tells whoever releases to replace the word with the date, but the first publish is
manual and nothing checks it; the release workflow compares the tag with the version and nothing
else. A forgotten edit ships in the tarball and stays on the npm page of that version for good.

**Fix direction:** a `prepublishOnly` script (it runs for the manual publish and in the workflow)
that fails when the changelog has no section for the package version or that section's heading
says "unreleased"; one unit test for the check's logic. Do not set the date in R3-fix – the
release does.

**Fix pass:** Fixed: `prepublishOnly` runs `scripts/check-changelog.mjs`, which refuses a missing section for the version or one that says "unreleased" (it fails today, as it should until the release sets the date). `test/unit/changelog.test.ts`. Decision 92.

## Notes for step P

Not findings; collected here because this review verified them against the current documentation:

- A new npm trusted publisher allows only `npm stage publish` by default: switch on direct
  publishing, or the workflow's `npm publish` is refused. The workflow file name and
  `repository.url` must match exactly (`release.yml`, `regoczy/offscope`).
- The schema URL, the README image and the badges resolve only after the push to `main`.
- F1 is answered: nothing needs to change before the push.
