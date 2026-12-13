/** `offscope add`: append one entry, read as a YAML or JSON mapping (docs/spec.md, "add"). */
import { resolve } from 'node:path';
import { show } from '../core/diagnostics';
import type { Diagnostic } from '../core/diagnostics';
import { parseLog } from '../core/document';
import { RefusedError, UsageError } from '../io/errors';
import { decodeUtf8, readInputFile } from '../io/files';
import { matchFiles } from '../core/match';
import type { Entry } from '../core/model';
import { addEntry } from '../write/add';
import { TEXT_FIELDS } from '../write/serialize';
import { formatDiagnostic, plural } from './check';
import type { CommandContext, CommandOptions } from './context';
import { displayPath } from './paths';
import { editLog } from './write';

export interface AddOptions extends CommandOptions {
  from?: string | undefined;
}

const ASSIGNED = ['id', 'logged'];
const TRIMMED = ['title', 'area', ...TEXT_FIELDS];

/** The entry's fields from the input text: one mapping, normalised. */
export function readFields(input: string, source: string): Record<string, unknown> {
  if (input.trim() === '') {
    throw new UsageError(
      `${source} is empty; add expects one entry as a YAML or JSON mapping. Run "offscope add --help".`,
    );
  }
  const parsed = parseLog(input);
  if (!parsed.ok) {
    const at = parsed.line === null ? '' : ` (line ${parsed.line})`;
    throw new RefusedError(`${source} is not valid YAML or JSON${at}: ${parsed.message}`);
  }
  const value = parsed.value;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new RefusedError(
      `${source} is ${show(value)}; add expects one entry as a mapping of fields (title, type, ...).`,
    );
  }
  const fields = { ...(value as Record<string, unknown>) };
  const assigned = ASSIGNED.filter((key) => Object.hasOwn(fields, key));
  if (assigned.length > 0) {
    throw new RefusedError(
      `${source} sets ${assigned.map((k) => `"${k}"`).join(' and ')}; add assigns the id and the date itself. Remove ${assigned.length > 1 ? 'them' : 'it'}.`,
    );
  }
  // Only an absent status defaults; a status present without a value is reported like any field.
  if (!Object.hasOwn(fields, 'status')) fields.status = 'open';
  for (const key of TRIMMED) {
    const v = fields[key];
    if (typeof v === 'string') fields[key] = v.replace(/\r\n?/g, '\n').trim();
  }
  return fields;
}

async function readInput(ctx: CommandContext, from: string | undefined) {
  let bytes: Uint8Array | null;
  let source = 'stdin';
  if (from !== undefined) {
    const path = resolve(ctx.cwd, from);
    source = displayPath(ctx.cwd, path);
    bytes = readInputFile(path, source);
  } else {
    bytes = await ctx.readStdin();
  }
  if (bytes === null) {
    throw new UsageError(
      'add reads the entry from standard input or from --from <file>; nothing was piped in. Run "offscope add --help".',
    );
  }
  const decoded = decodeUtf8(bytes);
  if (decoded.encoding) {
    const at = decoded.encoding.line === null ? '' : ` (line ${decoded.encoding.line})`;
    throw new RefusedError(
      `${source} is not valid UTF-8${at}; write the entry as UTF-8 text. Nothing was added.`,
    );
  }
  return { text: decoded.text, source };
}

export async function add(ctx: CommandContext, options: AddOptions): Promise<number> {
  const input = await readInput(ctx, options.from);
  const fields = readFields(input.text, input.source);
  const warnings: string[] = [];

  const added = await editLog(
    ctx,
    options.file,
    'added',
    ({ text, today }) => addEntry(text, fields, today),
    (planned, result, { shown }) => {
      // Diagnostics of the new entry concern the input: no line, no subject (it has no id yet).
      const asInput = (d: Diagnostic) =>
        formatDiagnostic(input.source, { ...d, line: null }, false);
      const own = result.diagnostics.filter((d) => d.index === planned.index);
      const problems = own.filter((d) => d.severity === 'error');
      if (problems.length > 0) {
        for (const d of problems) ctx.err(asInput(d));
        throw new RefusedError(
          `the entry was not added (${plural(problems.length, 'error')}); ${shown} is unchanged.`,
        );
      }
      const others = result.diagnostics.filter((d) => d.index !== planned.index);
      if (others.some((d) => d.severity === 'error')) {
        for (const d of others) ctx.err(formatDiagnostic(shown, d));
        throw new RefusedError(`the entry was not added: it would make ${shown} invalid.`);
      }
      warnings.push(...own.map(asInput));
    },
  );

  for (const warning of warnings) ctx.err(warning);
  const note = sharedPathNote(added.id, added.index, added.expected);
  if (note) ctx.err(note);
  ctx.out(`${added.id}\n`);
  return 0;
}

/**
 * Existing entries of any status that share a path with the new one, so that a duplicate is
 * noticed – above all one of a wontfix decision, which records that the finding is left alone on
 * purpose. Empty when there are none.
 */
export function sharedPathNote(id: string, index: number, log: Record<string, unknown>): string {
  const todos = (log.todos ?? []) as Entry[];
  const files = todos[index]?.files ?? [];
  const sharing = todos.flatMap((entry, i) => {
    const shared = i === index ? [] : matchFiles(entry.files, files);
    return shared.length > 0 ? [{ entry, shared }] : [];
  });
  if (sharing.length === 0) return '';
  const count = sharing.length === 1 ? 'an existing entry' : `${sharing.length} existing entries`;
  const lines = sharing.map(({ entry, shared }) => {
    const decision =
      entry.status === 'wontfix'
        ? ' - a wontfix decision: this finding is deliberately left as it is.'
        : '';
    const paths = shared.map((p) => show(p, 200)).join(', ');
    return `  ${entry.id} (${entry.status}) ${show(entry.title)}: ${paths}${decision}\n`;
  });
  return [
    `Note: ${id} shares paths with ${count}. If it records the same finding, run "offscope resolve ${id}" and keep the older entry.\n`,
    ...lines,
  ].join('');
}
