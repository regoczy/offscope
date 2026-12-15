# PF2 – README and docs: plugin first, team setup, 0.2.0: handoff

- **Date:** 2026-12-15
- **Commit:** `docs: PF2 plugin-first README`
- **Per-step plan:** the PF2 section of
  [docs/plans/2026-12-14-plugin-first-onboarding.md](../plans/2026-12-14-plugin-first-onboarding.md),
  with its implementation notes

## What was built

- `README.md` restructured: what it does and the screenshot; "Get started with Claude Code" (Node
  22, `claude plugin install offscope --marketplace regoczy/offscope`, `/offscope:init`); "What
  happens then" (an exchange, `/offscope:view`, `/offscope:fix`); "Updating"; "In a team"; "What
  it looks like"; "Other setups" (links only); commands, format and the rest as before.
- `docs/setup.md` (new, not in the package): the npm project with the old quick start, Nx,
  lint-staged, no Node tooling and the pre-commit hook, CI, editor support, other agents. Pinned
  examples are `offscope@0.2.0`.
- Version 0.2.0 in `package.json`, `package-lock.json` and `.claude-plugin/plugin.json`;
  `CHANGELOG.md` section `0.2.0 – unreleased`.
- `skills/init/SKILL.md` links `docs/setup.md#ci` (and its test).
- Spec: the plugin section's install, update and README/setup text; decisions 107–108.
- TODO-13 and TODO-14 resolved.

## Deviations from the plan

Spec decisions 107–108. The plan's two-command fallback was not needed (the one-step form worked).

## Layout changes

`docs/setup.md`.

## For the next steps

- **PF-P (the user):** set the date in `CHANGELOG.md` ("0.2.0 – unreleased" → the release date;
  `prepublishOnly` refuses it until then), commit, tag `v0.2.0`, push the tag. Then, as the plan
  says: install from the marketplace in a scratch repository and run `/offscope:init`; update an
  installation of 0.1.1 with `claude plugin update offscope@offscope`.
- The README and `docs/setup.md` link each other with absolute GitHub URLs; anchors in them
  (`#ci`, `#get-started-with-claude-code`, `#commands`, …) are GitHub's heading slugs. Renaming a
  heading breaks a link from the other file or from the init skill (only the skill's is tested).
- The pinned `offscope@0.2.0` in `docs/setup.md` (three places) moves with every release.
- The README's session-start example shows the plugin cache path with `0.2.0`.
- Trying a plugin install without touching the real configuration: a fresh `CLAUDE_CONFIG_DIR`
  in a scratch directory, with `CLAUDECODE` unset; delete it afterwards.

## Open questions and logged findings

- No open questions.
- Resolved: TODO-13, TODO-14. Nothing new logged.

## Verification

- Gate green on Windows (Node 26): 1,005 tests.
- By hand: the one-step install and the update line with a fresh configuration (Claude Code
  2.1.347); the README read top to bottom, by this session and by a fresh agent given only the
  README and `docs/setup.md`. Above "In a team" the reader is asked to type the install line and
  `/offscope:init`; no command a session runs appears there.
- Not verified: the rendering on github.com and npmjs.com (nothing is pushed or published); the
  install of 0.2.0 itself (PF-P); macOS and Linux.
