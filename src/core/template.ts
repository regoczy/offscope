/** The content `init` writes: the schema modeline, the standard header and an empty v1 log. */
import { FORMAT_VERSION } from './model';
import { SCHEMA_URL } from './schema';

export const LOG_HEADER = [
  `# yaml-language-server: $schema=${SCHEMA_URL}`,
  '# Out-of-scope findings log, managed by offscope.',
  '# Add: `offscope add` · Fixed: `offscope resolve <id>` · After hand edits: `offscope check`',
  '# There is no "done" status: resolving an entry deletes it (git history is the record).',
];

export function emptyLog(): string {
  return [...LOG_HEADER, `version: ${FORMAT_VERSION}`, 'next_id: 1', 'todos: []', ''].join('\n');
}
