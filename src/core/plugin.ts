/**
 * The plugin's `log` skill (skills/log/SKILL.md): the guide text with a preamble that names the
 * plugin's own CLI. The committed file is kept equal to `logSkill()` by a test;
 * `OFFSCOPE_UPDATE_GOLDEN=1 npm test` rewrites it.
 */
import { GUIDE_TEXT } from './guide';

/** The CLI inside the plugin; Claude Code substitutes the variable in plugin skill bodies. */
export const PLUGIN_CLI = 'node "${CLAUDE_PLUGIN_ROOT}/dist/offscope.mjs"';

export function logSkill(): string {
  return `---
name: log
description: >-
  Only for a repository with an offscope TODO.yaml (the session-start message says so); not
  otherwise. Its out-of-scope findings convention: use it when you notice a bug or an improvement
  outside the current task, before adding, resolving or editing an entry of TODO.yaml, and at the
  wrap-up of a task.
---

<!-- Generated from "offscope guide" (src/core/guide.ts); do not edit by hand. -->

With the offscope plugin, run offscope as
\`${PLUGIN_CLI}\`
wherever the text below says \`offscope\`.

${GUIDE_TEXT}`;
}
