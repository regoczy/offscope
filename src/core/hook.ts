/**
 * The pure part of `offscope hook`: reading the hook input Claude Code sends on stdin, and the
 * texts the hook gives back. The command in src/commands/hook.ts does the I/O.
 */
import { show } from './diagnostics';

/** The editing tools whose `PostToolUse` the plugin hooks (hooks/hooks.json uses the same list). */
export const EDIT_TOOLS = ['Edit', 'Write', 'NotebookEdit'] as const;

export type HookInput =
  | { event: 'SessionStart'; sessionId: string | null; cwd: string; source: string | null }
  | {
      event: 'PostToolUse';
      sessionId: string | null;
      /** The subagent that made the edit; null for the main conversation. */
      agentId: string | null;
      cwd: string;
      tool: string;
      path: string;
    };

/** At most this many error diagnostics, and entries of a notice, are given to a session. */
export const HOOK_LIST_LIMIT = 20;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v !== '';

/**
 * The hook input, or null when it is not something the hook acts on: not a JSON object, another
 * event, another tool, a missing `cwd` or file path. Unknown fields are ignored.
 */
export function parseHookInput(text: string): HookInput | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(value) || !nonEmpty(value.cwd)) return null;
  const sessionId = nonEmpty(value.session_id) ? value.session_id : null;
  if (value.hook_event_name === 'SessionStart') {
    const source = nonEmpty(value.source) ? value.source : null;
    return { event: 'SessionStart', sessionId, cwd: value.cwd, source };
  }
  if (value.hook_event_name === 'PostToolUse') {
    const tool = value.tool_name;
    if (typeof tool !== 'string' || !(EDIT_TOOLS as readonly string[]).includes(tool)) return null;
    const input = value.tool_input;
    if (!isObject(input)) return null;
    const path = tool === 'NotebookEdit' ? input.notebook_path : input.file_path;
    if (!nonEmpty(path)) return null;
    const agentId = nonEmpty(value.agent_id) ? value.agent_id : null;
    return { event: 'PostToolUse', sessionId, agentId, cwd: value.cwd, tool, path };
  }
  return null;
}

/**
 * Whether a `TODO.yaml` is an offscope log for the hooks: it has a top-level `version` or
 * `next_id` key. Another tool's file, or a log from before offscope, leaves the hooks silent. A
 * text check, so that a log broken by an edit still counts.
 */
export function looksLikeOffscopeLog(text: string): boolean {
  return /^(?:version|next_id)[ \t]*:/m.test(text);
}

/**
 * The command line that runs the CLI at `script`, for a session's Bash or PowerShell tool:
 * `node '<path>'` with forward slashes (both shells take them, also on Windows). Single quotes are
 * literal in both shells; a path that contains one is double-quoted instead.
 */
export function cliCommand(script: string): string {
  const path = script.replace(/\\/g, '/');
  return path.includes("'") ? `node "${path}"` : `node '${path}'`;
}

export interface SessionStartFacts {
  /** The log file as the session's working directory names it. */
  file: string;
  /** The command that runs the CLI. */
  command: string;
  /** Errors of `check` (without the git baseline). */
  errors: number;
  /** "4 open (1 blocked), 2 wontfix", or null when the counts are unknown. */
  counts: string | null;
}

/** The SessionStart context: at most four lines. */
export function sessionStartText(facts: SessionStartFacts): string {
  const { file, command, errors, counts } = facts;
  const state =
    errors > 0
      ? `${file} has ${errors === 1 ? '1 error' : `${errors} errors`} now; run "offscope check" and fix them before adding entries.`
      : `${file}: ${counts ?? 'no entries'}.`;
  return [
    `This repository logs out-of-scope findings with offscope. ${state}`,
    'A bug or improvement outside your current task is not fixed on the spot and not dropped: log it with "offscope add" and tell the user. Fixing an entry means "offscope resolve <id>" in the same change.',
    'The full convention: the offscope:log skill, or "offscope guide".',
    `Run offscope as: ${command} <command>`,
  ].join('\n');
}

export interface NoticeEntry {
  id: string;
  title: string;
  status: string;
  blocked_by?: readonly string[] | undefined;
}

/**
 * The key of an entry in a session's notice record: the log file's key and the entry's id, and
 * for a subagent its id, so that the main conversation and each subagent are told once each.
 */
export function noticeKey(logKey: string, id: string, agentId: string | null): string {
  return agentId === null ? `${logKey}:${id}` : `${logKey}:${id}@${agentId}`;
}

/**
 * The PostToolUse notice for entries whose files overlap an edited file. It names at most
 * {@link HOOK_LIST_LIMIT} entries, then how many more there are.
 */
export function relatedNotice(path: string, file: string, entries: readonly NoticeEntry[]): string {
  const lines = entries.slice(0, HOOK_LIST_LIMIT).map((e) => {
    const status =
      e.status === 'blocked' && e.blocked_by ? `blocked by ${e.blocked_by.join(', ')}` : e.status;
    return `- ${e.id} (${status}): ${show(e.title, 120)}`;
  });
  const more = entries.length - HOOK_LIST_LIMIT;
  if (more > 0) lines.push(`- ... and ${more} more; "offscope related <path>" lists them all.`);
  const one = entries.length === 1;
  const which = one ? 'an open entry' : `${entries.length} open entries`;
  return [
    `offscope: ${show(path, 200)} is named by ${which} of ${file}:`,
    ...lines,
    `If your change fixes ${one ? 'it' : 'one of them'}, run "offscope resolve <id>" in the same change; "offscope render --format md --id <id>" shows an entry in full. If ${one ? 'it is' : 'they are'} outside your task, leave ${one ? 'it' : 'them'}.`,
  ].join('\n');
}
