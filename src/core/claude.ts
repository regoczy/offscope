/**
 * What `offscope init --claude` writes for Claude Code besides the log: the names of the plugin
 * and its marketplace, the rule file (`.claude/rules/offscope.md`) and the paragraph for the
 * commit or pull request. The rule sentence is shared with the session-start text of the hook.
 * No runtime imports; ASCII only, like all CLI output.
 */

/** The plugin as `enabledPlugins` names it: `<plugin>@<marketplace>`. */
export const PLUGIN_ID = 'offscope@offscope';

/** The marketplace name, as `extraKnownMarketplaces` keys it. */
export const MARKETPLACE_NAME = 'offscope';

/** Where the marketplace lives: this repository on GitHub. */
export const MARKETPLACE_REPO = 'regoczy/offscope';

export const REPOSITORY_URL = `https://github.com/${MARKETPLACE_REPO}`;

/** The project files `init --claude` writes, relative to the directory of the log. */
export const CLAUDE_SETTINGS_FILE = '.claude/settings.json';
export const RULE_FILE = '.claude/rules/offscope.md';

/** The command that installs the plugin for one developer (their own settings, every repository). */
export const INSTALL_COMMAND = `claude plugin install ${PLUGIN_ID}`;

/**
 * The rule in two sentences, with the commands in double quotes as the session-start text of the
 * hook prints it; {@link ruleFileText} turns the quotes into code spans.
 */
export const RULE_SENTENCES =
  'A bug or improvement outside your current task is not fixed on the spot and not dropped: log it with "offscope add" and tell the user. Fixing an entry means "offscope resolve <id>" in the same change.';

/** The rule with Markdown code spans instead of double quotes, one sentence per line. */
export function ruleMarkdown(): string {
  return RULE_SENTENCES.replace(/"(offscope [^"]+)"/g, '`$1`').replace(/\. (?=\S)/g, '.\n');
}

/**
 * `.claude/rules/offscope.md`: Claude Code loads it at session start like CLAUDE.md, so every
 * session in the repository follows the convention, with or without the plugin. One sentence per
 * line (Markdown joins them into paragraphs); LF line endings.
 */
export function ruleFileText(): string {
  return `# Out-of-scope findings

This repository logs out-of-scope findings in \`TODO.yaml\` with [offscope](${REPOSITORY_URL}).
${ruleMarkdown()}

If the session started with a message from offscope, run the CLI as that message says.
Without one, run it as \`npx --yes offscope <command>\`; \`npx --yes offscope guide\` prints the full convention.

The offscope plugin for Claude Code is optional: it checks \`TODO.yaml\` after every edit and names the open entries of a file when it is touched.
Install: \`${INSTALL_COMMAND}\`.
Not wanted: set \`"${PLUGIN_ID}"\` to \`false\` under \`enabledPlugins\` in \`.claude/settings.local.json\` (do not uninstall it: that edits the settings everyone shares).
`;
}

/**
 * The paragraph `init --claude` prints after its list of files when it created or changed one:
 * the change that introduces offscope is the first thing the other developers see.
 */
export function pullRequestParagraph(): string {
  return [
    'For the commit or pull request that adds this:',
    `  This repository now logs out-of-scope findings in TODO.yaml with offscope (${REPOSITORY_URL}). Claude Code sessions follow the convention from ${RULE_FILE}; nothing has to be installed. Optional: the offscope plugin checks the log after every edit and names the open entries of a touched file. After opening the repository in Claude Code once: ${INSTALL_COMMAND}`,
  ].join('\n');
}
