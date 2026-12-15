# Other setups

The [README](https://github.com/regoczy/offscope#get-started-with-claude-code) sets offscope up for
Claude Code: install the plugin, run `/offscope:init`. This page covers everything else: the npm
package, monorepos, git hooks, CI, editors and other coding agents. offscope is one file with no
runtime dependencies, and only Node 22 or later is needed on the machine. Pick the wiring that
matches the project; in every case, `offscope check` is what keeps the log valid.

## Claude Code before 2.1.292

The README's one-step install needs Claude Code 2.1.292 or later. On an older version, add the
marketplace first, then install the plugin from it:

```sh
claude plugin marketplace add regoczy/offscope
claude plugin install offscope@offscope
```

## An npm project

Install it as a dev dependency and create the log (skip `init` if the log exists):

```sh
npm install --save-dev offscope
npx offscope init                     # creates TODO.yaml
```

For Claude Code, run `npx offscope init --claude` instead, also when the log exists: it keeps an
existing log and writes `.claude/settings.json` and `.claude/rules/offscope.md`, as the plugin's
`/offscope:init` does.
Then add a script to `package.json`:

```sh
npm pkg set scripts.todo:check="offscope check"
npm run todo:check                    # TODO.yaml: ok - 0 open, 0 wontfix.
```

Run it wherever the project runs its other checks, and in [CI](#ci).

When the project depends on offscope and the Claude Code plugin is installed too, the session runs
the plugin's CLI while the project's scripts and CI run the dependency. When the two versions
differ, the session-start lines say so, since they may then judge the log differently.

### Using the CLI by hand

Coding sessions run these commands themselves; run by hand, they look like this:

```sh
npx offscope add <<'EOF'              # one finding, as YAML on stdin; prints its id
title: Export button stays enabled while an export is running
type: bug
severity: medium
area: web
files: [src/app/export/export-button.component.ts]
finding: A second click starts a parallel export; the later one overwrites the download.
trigger: The next change to the export flow, or the first user report.
EOF

npx offscope list                     # the open work
npx offscope view                     # the HTML page in your browser (--no-open: only its path)
npx offscope resolve TODO-1           # in the change that fixes it: the entry is deleted
```

Windows PowerShell has no `<<'EOF'` here-document: write the entry to a file and pass that instead
(this also keeps non-ASCII text intact, which Windows PowerShell 5.1 pipes replace):

```powershell
npx offscope add --from entry.yaml    # entry.yaml holds the same YAML as above
```

`add` warns (`path-missing`) while a listed file does not exist – in a fresh project, the example
path does not. There is no "done" status: resolving an entry deletes it, and git history is the
record (`offscope history` reads it back once the log's changes are committed). All commands are
listed in the [README](https://github.com/regoczy/offscope#commands).

## An Nx monorepo

Install it at the workspace root as above, and make the check a cached target of the root
`package.json`, with the log as its input (the `nx` property makes the root a project):

```json
{
  "scripts": {
    "todo-check": "offscope check"
  },
  "nx": {
    "targets": {
      "todo-check": {
        "cache": true,
        "inputs": ["{workspaceRoot}/TODO.yaml"]
      }
    }
  }
}
```

`nx run-many -t todo-check` (or `nx affected -t todo-check`) then replays the cached result while
`TODO.yaml` is unchanged. Two of its checks look further than the log – whether the listed paths
still exist, and the comparison with the committed version – so keep an uncached
`offscope check --base …` in CI.

## lint-staged

`offscope check` takes no file arguments, so give lint-staged a function, which runs the command
without appending the staged file names. The `.mjs` extension makes the file an ES module in any
project:

```js
// lint-staged.config.mjs
export default {
  'TODO.yaml': () => 'offscope check',
};
```

## A project without Node tooling

Only Node 22 or later is needed on the machine; nothing is added to the project. Run a pinned
version with `npx`, or install it once globally:

```sh
npx --yes offscope@0.2.0 check
npm install --global offscope        # then: offscope check
```

### A git pre-commit hook

As a git pre-commit hook (`.git/hooks/pre-commit`, executable):

```sh
#!/bin/sh
git diff --cached --quiet -- TODO.yaml || npx --yes offscope@0.2.0 check
```

## CI

In CI, compare the log with the branch it will be merged into, so that a pull request cannot reuse
an id or lower `next_id`. That needs the full history (`fetch-depth: 0`). A GitHub Actions
workflow (`.github/workflows/todo.yml`; replace `main` if the default branch has another name):

```yaml
name: TODO.yaml
on:
  push:
    branches: [main]
  pull_request:
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npx --yes offscope@0.2.0 check --base origin/${{ github.base_ref || 'main' }}
```

In an npm project, install the dependencies first (`- run: npm ci`) and run the installed version:
`npx offscope check --base …`. A `--base` ref that does not resolve (a branch that was not fetched)
fails the check with exit code 2 instead of skipping it. While the log is not yet tracked by git –
the pull request that adds it – there is nothing to compare, and the comparison is skipped
(`check --json` says why).

## Editor support

`offscope init` writes a modeline as the first line of the log, so editors with the YAML language
server (VS Code's YAML extension, among others) validate and complete the file against the
[JSON Schema](https://raw.githubusercontent.com/regoczy/offscope/main/schema/offscope.v1.schema.json):

```yaml
# yaml-language-server: $schema=https://raw.githubusercontent.com/regoczy/offscope/main/schema/offscope.v1.schema.json
```

The schema covers the structure; `offscope check` remains the authority on every rule.

## Other coding agents

For agents other than Claude Code, put a pointer into their instructions (`AGENTS.md`, or the
file the agent reads):

```markdown
Out-of-scope findings go into TODO.yaml with offscope; `npx offscope guide` prints the rules.
```

Claude Code needs no such pointer: `init --claude` writes the convention to
`.claude/rules/offscope.md`, which Claude Code loads like `CLAUDE.md`, with or without the plugin.
