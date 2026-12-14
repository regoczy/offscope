/**
 * `render --format md` (docs/spec.md, "Markdown"): deterministic Markdown for a pull request or an
 * issue. Entry text is untrusted: it is escaped so that it renders as the text it is, never as
 * markup – no links, images, HTML, tables or headings can come from an entry.
 */
import { describeResolved, historyNotes } from '../core/resolved';
import type { HistoryInfo, ResolvedEntry } from '../core/resolved';
import type { ViewEntry } from './model';
import { countStatuses, describeCounts, plural, terminalText } from './text';

export interface MarkdownInput {
  entries: readonly ViewEntry[];
  /** Decisions left out by the open-work default; the summary says so. */
  hiddenDecisions: number;
  /** The command that includes them: `offscope render --format md --all`. */
  showAllHint: string;
  /** The sentence used when there are no entries, such as `No open entries.` */
  empty: string;
  /** With `--history`: the resolved entries, as a section of their own. */
  history?: { file: string; info: HistoryInfo; resolved: readonly ResolvedEntry[] } | undefined;
}

/** Characters with inline meaning in CommonMark or GitHub Flavored Markdown. */
const INLINE = /[\\`*_[\]<>|~&#$]/g;

/** One line of untrusted text as inline Markdown that renders literally. */
export function markdownInline(text: string): string {
  return terminalText(text)
    .replace(INLINE, (c) => `\\${c}`)
    .replace(/^([-+=])/, '\\$1')
    .replace(/^(\d+)([.)])/, '$1\\$2');
}

/**
 * Untrusted free text as Markdown paragraphs: blank lines separate paragraphs, other line breaks
 * become hard breaks, and leading whitespace is dropped (it would start a code block).
 */
export function markdownText(text: string): string {
  return text
    .split(/\n[ \t]*(?:\n[ \t]*)+/)
    .filter((paragraph) => paragraph.trim() !== '')
    .map((paragraph) =>
      paragraph
        .split('\n')
        .map((line) => markdownInline(line.trim()))
        .join('\\\n'),
    )
    .join('\n\n');
}

/** A code span that holds `text` exactly, whatever backticks it contains. */
export function codeSpan(text: string): string {
  const safe = terminalText(text);
  const longest = Math.max(0, ...(safe.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad =
    safe.startsWith('`') || safe.endsWith('`') || (safe.startsWith(' ') && safe.endsWith(' '))
      ? ' '
      : '';
  return `${fence}${pad}${safe}${pad}${fence}`;
}

function table(entries: readonly ViewEntry[]): string {
  const rows = entries.map(
    (e) =>
      `| ${[e.id, e.type, e.severity, e.status, e.area, e.title].map(markdownInline).join(' | ')} |`,
  );
  return [
    '| ID | Type | Severity | Status | Area | Title |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

function details(e: ViewEntry): string {
  const status =
    e.status === 'blocked' && e.blocked_by ? `blocked by ${e.blocked_by.join(', ')}` : e.status;
  const files =
    e.files.length === 0
      ? 'none'
      : e.files
          .map((f) => `${codeSpan(f)}${e.missing_files.includes(f) ? ' (missing)' : ''}`)
          .join(', ');
  const facts = [
    `- Type: ${e.type}`,
    `- Severity: ${e.severity}`,
    `- Status: ${status}`,
    ...(e.blocks.length > 0 ? [`- Blocks: ${e.blocks.join(', ')}`] : []),
    `- Area: ${markdownInline(e.area)}`,
    `- Files: ${files}`,
    `- Logged: ${e.logged}`,
  ];
  const texts: [string, string | undefined][] = [
    ['Blocked because', e.blocked_reason],
    ['Resolution', e.resolution],
    ['Finding', e.finding],
    ['Trigger', e.trigger],
    ['Notes', e.notes],
  ];
  const paragraphs = texts
    .filter((pair): pair is [string, string] => pair[1] !== undefined)
    .map(([label, text]) => `**${label}:** ${markdownText(text)}`);
  return [`### ${e.id}: ${markdownInline(e.title)}`, facts.join('\n'), ...paragraphs].join('\n\n');
}

/** The Resolved section: a summary and a table, no detail sections. */
function resolvedSection(history: NonNullable<MarkdownInput['history']>): string {
  const { file, info, resolved } = history;
  const notes = historyNotes(info, file).map(markdownInline);
  const summary =
    resolved.length === 0
      ? 'No resolved entries in the git history.'
      : `${describeResolved(resolved)}.`;
  const parts = ['## Resolved', [summary, ...notes].join(' ')];
  if (resolved.length > 0) {
    const rows = resolved.map((e) => {
      const commit = `${codeSpan(e.resolved_by.short)} ${markdownInline(e.resolved_by.subject)}`;
      const days = e.days_open === null ? '-' : String(e.days_open);
      const cells = [e.id, e.resolved, days].map(markdownInline);
      return `| ${[...cells, commit, markdownInline(e.title ?? '(no title)')].join(' | ')} |`;
    });
    parts.push(
      [
        '| ID | Resolved | Days open | Commit | Title |',
        '| --- | --- | --- | --- | --- |',
        ...rows,
      ].join('\n'),
    );
  }
  return parts.join('\n\n');
}

function section(heading: string, entries: readonly ViewEntry[]): string {
  return [`## ${heading}`, table(entries), ...entries.map(details)].join('\n\n');
}

export function renderMarkdown(input: MarkdownInput): string {
  const hidden =
    input.hiddenDecisions > 0
      ? ` ${plural(input.hiddenDecisions, 'wontfix decision')} not shown; ${codeSpan(input.showAllHint)} includes ${input.hiddenDecisions === 1 ? 'it' : 'them'}.`
      : '';
  const work = input.entries.filter((e) => e.status !== 'wontfix');
  const decisions = input.entries.filter((e) => e.status === 'wontfix');
  const counts = countStatuses(input.entries);
  const summary =
    input.entries.length === 0
      ? `${input.empty}${hidden}`
      : `${describeCounts(counts, counts.wontfix > 0)}.${hidden}`;

  const parts = ['# Out-of-scope findings', summary];
  if (work.length > 0) parts.push(section('Open work', work));
  if (decisions.length > 0) parts.push(section('Decisions (wontfix)', decisions));
  if (input.history) parts.push(resolvedSection(input.history));
  return `${parts.join('\n\n')}\n`;
}
