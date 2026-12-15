/**
 * The canonical logging convention (`offscope guide`), written for a coding agent. It is also the
 * body of the plugin's `log` skill (skills/log/SKILL.md, rewritten by
 * `OFFSCOPE_UPDATE_GOLDEN=1 npm test`) and the source of the command wording in the HTML page's
 * copy prompt. No runtime imports: the browser bundle uses it. ASCII only, like all CLI output.
 */

/** How a session runs offscope, said once for every text that names a command. */
export const RUN_OFFSCOPE =
  'the command that the offscope plugin names at session start, `npx offscope` when offscope is a dev dependency of the project, plain `offscope` when it is installed globally, or `npx --yes offscope` otherwise';

export const GUIDE_TEXT = `# Out-of-scope findings: the offscope convention

This repository keeps a log of out-of-scope findings in \`TODO.yaml\`, managed with offscope. The
rules below apply to every coding session in it.

## The rule

When you notice a bug or an improvement that is outside your current task, do not fix it on the
spot and do not drop it: log it with \`offscope add\`, then tell the user what you logged.

- **What qualifies:** something a reviewer would want fixed eventually - a defect, a missing check,
  a risky shortcut, debt that will cost something later. Not stylistic preferences, speculative
  refactors, or anything the linter or the formatter owns.
- **When:** the moment you spot it, in the same turn. Findings made while planning or exploring
  count as much as findings made while implementing. Writing a finding into a plan, a note or your
  reply is not logging it.
- **No duplicates:** before adding, look for an entry that already covers the finding -
  \`offscope related <path>...\` for the files involved, \`offscope list --all\` for the rest. If
  one exists, refer to its id instead of adding another.
- **There is no "done":** an entry is fixed by deleting it with \`offscope resolve <id>\`, in the
  same change as the fix. Git history is the record (\`offscope history\`). Never mark an entry as
  fixed in its text.
- **\`wontfix\` is the user's decision.** Never set it yourself. If you think a finding should be
  left alone, log it as \`open\` and say so in \`notes\`. A finding that already has a \`wontfix\`
  entry is not logged again; if that entry's \`trigger\` has come true, tell the user.
- **Wrap-up is a verification step,** not the moment to start logging: at the end of the task,
  state the ids you logged during it, or say explicitly that there were no out-of-scope findings.

## Fields

\`offscope add\` assigns \`id\` and \`logged\`; you write the rest.

- \`title\` - one line that names the problem, not the fix.
- \`type\` - \`bug\`: something behaves incorrectly today. \`improvement\`: it works as intended
  but should be better (missing capability, tech debt, cleanup, hardening).
- \`severity\` - \`low\`, \`medium\` or \`high\`: how much it matters if left as is, not how hard
  it is to fix.
- \`area\` - a short label: a module, a feature, or a cross-cutting label such as \`tooling\`.
  Reuse the labels the existing entries use.
- \`files\` - the paths a fix would touch, relative to the directory of \`TODO.yaml\`, with
  forward slashes and no globs; a directory without a trailing slash; \`[]\` when no file is
  involved. These paths are how the entry surfaces again when someone works on them.
- \`finding\` - what is true today and why it matters, concrete enough that someone who has not
  seen this session can verify it.
- \`trigger\` - the condition that makes the fix worth doing: "the next change to the export
  flow", "before the first release". Not "soon".
- \`notes\` - optional: the direction of a fix, or context for whoever picks it up.
- \`status\` - leave it out to get \`open\`. \`blocked\` needs \`blocked_by\` (the ids it waits
  for) and \`blocked_reason\`.

Example input for \`offscope add\`:

\`\`\`yaml
title: Export button stays enabled while an export is running
type: bug
severity: medium
area: web
files:
  - src/app/export/export-button.component.ts
finding: >-
  A second click starts a parallel export; both finish, and the later one overwrites the
  download.
trigger: The next change to the export flow, or the first user report.
notes: Disable the button while the request is pending.
\`\`\`

## Commands

\`offscope\` below stands for the way this project runs it: ${RUN_OFFSCOPE}.

- \`offscope add\` - add one entry, read as YAML or JSON from standard input (or
  \`--from <file>\`); prints the new id. From a POSIX shell: \`offscope add <<'EOF'\` ... \`EOF\`.
  In Windows PowerShell 5.1 a pipe replaces non-ASCII characters with "?": write the entry to a
  file and use \`offscope add --from <file>\`.
- \`offscope resolve <id>...\` - delete fixed entries and unblock the entries that waited on them.
- \`offscope related <path>...\` - the entries whose files overlap these paths; \`--diff\` uses
  the changed files.
- \`offscope list\` - the open work; \`--all\` adds the \`wontfix\` decisions; filters such as
  \`--area <area>\`.
- \`offscope check\` - validate the log; run it after editing \`TODO.yaml\` by hand.
- \`offscope history [<id>]\` - resolved entries, read from git history.
- \`offscope guide\` - this text.
- \`offscope init --claude\` - set a repository up: \`TODO.yaml\`, the offscope plugin in
  \`.claude/settings.json\` and this convention in \`.claude/rules/offscope.md\`.

Text and status changes are made by hand in \`TODO.yaml\`; never change \`id\`, \`logged\` or
\`next_id\` by hand, and never add or delete entries by hand.
`;
