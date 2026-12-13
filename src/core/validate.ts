/**
 * Rules 1-8 of the spec's validation section and the missing-path warning. Pure: the file system
 * and the date are passed in.
 */
import { isCalendarDate } from './dates';
import { closest } from './text';
import { diagnostic, show, sortDiagnostics } from './diagnostics';
import type { Diagnostic, DiagnosticTarget } from './diagnostics';
import { MAX_ALIAS_COUNT, parseLog } from './document';
import type { ParsedLog, PathSegment, YamlFailure } from './document';
import {
  ANY_ID_PATTERN,
  COMMON_REQUIRED_FIELDS,
  DEFAULT_ID_PREFIX,
  FIELD_ORDER,
  FORMAT_VERSION,
  ID_PREFIX_PATTERN,
  OPTIONAL_FIELDS,
  ROOT_KEYS,
  STATUS_FIELDS,
  STATUSES,
  fieldSchemas,
  isFieldName,
  statusOfField,
} from './model';
import type { FieldName, Status } from './model';
import { pathSyntaxProblem, suggestPath } from './paths';

/** Why the log file's bytes could not be read as text (the adapter decodes them). */
export interface EncodingProblem {
  /** The file starts with a UTF-16 byte order mark. */
  utf16: boolean;
  /** 1-based line of the first byte sequence that is not UTF-8, when known. */
  line: number | null;
}

export interface ValidateInput {
  /** The log file's content; ignored when `encoding` is set. */
  text: string;
  /** Set when the file is not UTF-8: then this is the only diagnostic. */
  encoding?: EncodingProblem | null | undefined;
  /**
   * The latest calendar date anywhere at this moment, `YYYY-MM-DD` (see dates.latestDate): an
   * entry logged later than this is in the future in every time zone.
   */
  latestDate: string;
  /** Whether a root-relative path exists (exact case). */
  pathExists: (path: string) => boolean;
}

export interface EntryFact {
  index: number;
  /** The entry's id when it is well-formed and carries the file's prefix. */
  id: string | null;
  number: number | null;
  line: number | null;
}

/** What the baseline rules need to know about the current file. */
export interface LogFacts {
  idPrefix: string | null;
  nextId: number | null;
  nextIdLine: number | null;
  entries: EntryFact[];
}

export interface EntryCounts {
  total: number;
  open: number;
  blocked: number;
  wontfix: number;
}

export interface ValidateResult {
  /** The parsed document (aliases resolved); absent when the file is not UTF-8 or not YAML. */
  value?: unknown;
  diagnostics: Diagnostic[];
  /** Null when the file could not be read as a v1 log at all. */
  counts: EntryCounts | null;
  facts: LogFacts | null;
}

type Plain = Record<string, unknown>;

function isPlainObject(value: unknown): value is Plain {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parses an id; `prefix` null accepts any prefix. */
export function parseId(value: unknown): { prefix: string; number: number } | null {
  if (typeof value !== 'string') return null;
  const match = ANY_ID_PATTERN.exec(value);
  if (!match?.[1] || !match[2]) return null;
  const number = Number(match[2]);
  return Number.isSafeInteger(number) ? { prefix: match[1], number } : null;
}

const EXPECTED: Record<FieldName, string> = {
  id: 'an id such as TODO-7',
  title: 'a single line of text',
  type: 'bug or improvement',
  status: 'open, blocked or wontfix',
  severity: 'low, medium or high',
  area: 'a short single-line label',
  files: 'a list of root-relative paths ([] when no file is involved)',
  finding: 'text that says what is true today and why it matters',
  trigger: 'text that says when this becomes worth doing',
  notes: 'text',
  logged: 'the date the entry was added, YYYY-MM-DD',
  blocked_by: 'a non-empty list of the ids this entry waits for',
  blocked_reason: 'text that says why the entry cannot proceed yet',
  resolution: 'text that says why the finding is deliberately left as it is',
};

const DONE_LIKE = new Set(['done', 'resolved', 'fixed', 'closed', 'complete', 'completed']);

class Validator {
  readonly diagnostics: Diagnostic[] = [];

  constructor(
    private readonly doc: ParsedLog,
    private readonly input: ValidateInput,
  ) {}

  private report(
    code: Diagnostic['code'],
    target: DiagnosticTarget,
    message: string,
    remedy: string,
  ) {
    this.diagnostics.push(diagnostic(code, target, message, remedy));
  }

  private line(path: readonly PathSegment[], key = false): number | null {
    return this.doc.lineOf(path, { key });
  }

  /** Whether a number is spelled in plain decimal (`16`, not `0x10`, `1e1`, `1.0` or `016`). */
  private plainNumber(path: readonly PathSegment[]): boolean {
    return /^[1-9][0-9]*$/.test(this.doc.sourceOf(path) ?? '');
  }

  private spelling(path: readonly PathSegment[]): string {
    const source = this.doc.sourceOf(path);
    return source === null ? 'an alias or a tagged value' : show(source);
  }

  run(): ValidateResult {
    const root = this.doc.value;
    if (!isPlainObject(root)) {
      const what =
        root === null || root === undefined ? 'the file is empty' : `the root is ${show(root)}`;
      this.report(
        'root-not-mapping',
        { line: root === null || root === undefined ? null : 1 },
        `this is not an offscope log: ${what}, but it must be a mapping with version, next_id and todos.`,
        'Run "offscope init" in an empty directory and compare, or restore the file from git.',
      );
      return { diagnostics: this.diagnostics, counts: null, facts: null };
    }

    // Rule 2 first: a newer format may have other keys, so nothing else is checked then.
    const version = root.version;
    if (typeof version === 'number' && Number.isSafeInteger(version) && version > FORMAT_VERSION) {
      this.report(
        'version-newer',
        { line: this.line(['version']) },
        `the file has format version ${version}; this offscope reads version ${FORMAT_VERSION} only - it was written by a newer offscope.`,
        'Upgrade offscope to the version the project uses.',
      );
      return { diagnostics: this.diagnostics, counts: null, facts: null };
    }

    for (const key of Object.keys(root)) {
      if ((ROOT_KEYS as readonly string[]).includes(key)) continue;
      const guess = closest(key, ROOT_KEYS);
      this.report(
        'root-unknown-key',
        { line: this.line([key], true) },
        `unknown top-level key ${show(key)}${guess ? ` - did you mean "${guess}"?` : '.'}`,
        `Remove it. The top-level keys are ${ROOT_KEYS.join(', ')}; anything else belongs in an entry or in the leading comment.`,
      );
    }

    if (!('version' in root)) {
      this.report(
        'version-missing',
        { line: 1 },
        'the file has no "version" key.',
        `Add "version: ${FORMAT_VERSION}" as the first key after the leading comment.`,
      );
    } else if (version !== FORMAT_VERSION) {
      this.report(
        'version-invalid',
        { line: this.line(['version']) },
        `"version" is ${show(version)}; expected the number ${FORMAT_VERSION}.`,
        `Set it to ${FORMAT_VERSION} (a plain number, not quoted).`,
      );
    } else if (!this.plainNumber(['version'])) {
      this.report(
        'version-invalid',
        { line: this.line(['version']) },
        `"version" is written as ${this.spelling(['version'])}; expected the plain number ${FORMAT_VERSION}.`,
        `Write it as ${FORMAT_VERSION}.`,
      );
    }

    let idPrefix: string | null = DEFAULT_ID_PREFIX;
    if ('id_prefix' in root) {
      const value = root.id_prefix;
      if (typeof value === 'string' && ID_PREFIX_PATTERN.test(value)) {
        idPrefix = value;
      } else {
        idPrefix = null;
        this.report(
          'id-prefix-invalid',
          { line: this.line(['id_prefix']) },
          `"id_prefix" is ${show(value)}; expected capital letters and digits starting with a letter, such as TODO.`,
          `Fix the value, or remove the key to use the default prefix ${DEFAULT_ID_PREFIX}.`,
        );
      }
    }

    let nextId: number | null = null;
    const nextIdLine = this.line(['next_id']);
    if (!('next_id' in root)) {
      this.report(
        'root-missing-key',
        { line: 1 },
        'the file has no "next_id" key.',
        'Add "next_id: N", where N is one more than the highest id ever issued in this log (check git history: ids are never reused).',
      );
    } else if (
      typeof root.next_id === 'number' &&
      Number.isSafeInteger(root.next_id) &&
      root.next_id >= 1
    ) {
      if (this.plainNumber(['next_id'])) {
        nextId = root.next_id;
      } else {
        this.report(
          'next-id-invalid',
          { line: nextIdLine },
          `"next_id" is written as ${this.spelling(['next_id'])}; expected a plain whole number such as ${root.next_id}.`,
          `Write it as ${root.next_id}.`,
        );
      }
    } else {
      this.report(
        'next-id-invalid',
        { line: nextIdLine },
        `"next_id" is ${show(root.next_id)}; expected a whole number of at least 1.`,
        'Set it to one more than the highest id ever issued in this log (check git history: ids are never reused).',
      );
    }

    let todos: unknown[] = [];
    if (!('todos' in root)) {
      this.report(
        'root-missing-key',
        { line: 1 },
        'the file has no "todos" key.',
        'Add "todos: []" (an empty list) or restore the entries from git.',
      );
    } else if (Array.isArray(root.todos)) {
      todos = root.todos;
    } else if (root.todos !== null) {
      this.report(
        'todos-invalid',
        { line: this.line(['todos']) },
        `"todos" is ${show(root.todos)}; expected a list of entries.`,
        'Make it a YAML list ("- id: ..." items), or "todos: []" when the log is empty.',
      );
    }

    return this.entries(todos, idPrefix, nextId, nextIdLine);
  }

  private entries(
    todos: unknown[],
    idPrefix: string | null,
    nextId: number | null,
    nextIdLine: number | null,
  ): ValidateResult {
    const counts: EntryCounts = { total: todos.length, open: 0, blocked: 0, wontfix: 0 };
    const facts: EntryFact[] = [];
    /** Every id string present in the file, valid or not, so references to it are not "resolved". */
    const present = new Set<string>();
    for (const entry of todos) {
      if (isPlainObject(entry) && typeof entry.id === 'string') present.add(entry.id);
    }
    const statusById = new Map<string, Status | null>();
    const blockedEdges = new Map<string, { index: number; refs: string[] }>();

    for (const [index, entry] of todos.entries()) {
      const base = ['todos', index] as const;
      if (!isPlainObject(entry)) {
        this.report(
          'entry-not-mapping',
          { index, line: this.line(base) },
          `the entry is ${show(entry)}, not a mapping of fields.`,
          'Write the entry as "- id: ..." followed by its fields, indented under it.',
        );
        facts.push({ index, id: null, number: null, line: this.line(base) });
        continue;
      }

      const parsedId = parseId(entry.id);
      const id = parsedId ? (entry.id as string) : null;
      const target: DiagnosticTarget = { entry: id, index };
      const status = STATUSES.find((s) => s === entry.status) ?? null;
      if (status) counts[status] += 1;

      this.fields(entry, base, target, status, idPrefix, nextId);

      const usableId = parsedId && (idPrefix === null || parsedId.prefix === idPrefix) ? id : null;
      facts.push({
        index,
        id: usableId,
        number: usableId ? (parsedId?.number ?? null) : null,
        line: this.line([...base, 'id']),
      });
      if (id !== null && !statusById.has(id)) {
        statusById.set(id, status);
        if (status === 'blocked' && Array.isArray(entry.blocked_by)) {
          blockedEdges.set(id, {
            index,
            refs: entry.blocked_by.filter((r): r is string => typeof r === 'string'),
          });
        }
      }
    }

    this.duplicates(facts, todos);
    this.nextIdTooLow(facts, nextId, nextIdLine);
    this.references(todos, present, statusById, idPrefix, nextId);
    this.cycles(blockedEdges, present);

    return {
      diagnostics: this.diagnostics,
      counts,
      facts: { idPrefix, nextId, nextIdLine, entries: facts },
    };
  }

  private fields(
    entry: Plain,
    base: readonly PathSegment[],
    target: DiagnosticTarget,
    status: Status | null,
    idPrefix: string | null,
    nextId: number | null,
  ) {
    const name = target.entry ?? `todos[${String(target.index)}]`;
    const entryLine = this.line(base);
    const keyLine = (key: string) => this.line([...base, key], true);
    const valueLine = (key: string) => this.line([...base, key]);

    const checked: FieldName[] = [];
    for (const key of Object.keys(entry)) {
      if (!isFieldName(key)) {
        const guess = closest(key, FIELD_ORDER);
        this.report(
          'entry-unknown-field',
          { ...target, line: keyLine(key) },
          `unknown field ${show(key)}${guess ? ` - did you mean "${guess}"?` : '.'}`,
          guess
            ? `Rename it to "${guess}", or remove it.`
            : `Remove it, or move its content into "notes". The fields are: ${FIELD_ORDER.join(', ')}.`,
        );
        continue;
      }
      const owner = statusOfField(key);
      if (owner && status && owner !== status) {
        this.report(
          'entry-misplaced-field',
          { ...target, line: keyLine(key) },
          `"${key}" belongs to ${owner} entries, but the status is "${status}".`,
          owner === 'blocked'
            ? `Remove "${key}", or set status to "blocked" with both blocked_by and blocked_reason.`
            : `Remove "${key}". Setting status to "wontfix" is the user's decision, never an agent's.`,
        );
        continue;
      }
      checked.push(key);
    }

    const required = [...COMMON_REQUIRED_FIELDS, ...(status ? STATUS_FIELDS[status] : [])];
    for (const field of required) {
      if (field in entry) continue;
      const remedy =
        field === 'id' || field === 'logged'
          ? `Add "${field}". New entries get their id and date from "offscope add".`
          : field === 'blocked_by' || field === 'blocked_reason'
            ? 'Add blocked_by (the ids this waits for) and blocked_reason, or set status to "open".'
            : `Add "${field}": ${EXPECTED[field]}.`;
      this.report(
        'entry-missing-field',
        { ...target, line: entryLine },
        `required field "${field}" is missing.`,
        remedy,
      );
    }

    for (const field of checked) {
      const value = entry[field];
      const at = { ...target, line: valueLine(field) };
      switch (field) {
        case 'id':
          this.id(value, at, idPrefix, nextId);
          break;
        case 'logged':
          this.logged(value, at);
          break;
        case 'files':
          this.files(value, at, name, [...base, 'files']);
          break;
        case 'blocked_by':
          this.blockedByShape(value, at, name, [...base, 'blocked_by'], idPrefix);
          break;
        default:
          if (!fieldSchemas[field].safeParse(value).success) this.invalid(field, value, at, name);
      }
    }
  }

  private invalid(field: FieldName, value: unknown, at: DiagnosticTarget, name: string) {
    const empty =
      value === null || value === undefined || (typeof value === 'string' && !/\S/.test(value));
    let message = empty
      ? `"${field}" is empty; expected ${EXPECTED[field]}.`
      : `"${field}" is ${show(value)}; expected ${EXPECTED[field]}.`;
    let remedy = OPTIONAL_FIELDS.includes(field)
      ? `Give "${field}" a value, or remove it.`
      : `Set "${field}" to ${EXPECTED[field]}.`;
    if (field === 'status' && typeof value === 'string' && DONE_LIKE.has(value.toLowerCase())) {
      message = `status is ${show(value)}, but there is no such status - a fixed entry is deleted, not marked.`;
      remedy = `Run "offscope resolve ${name}" in the change that fixes it (git history is the record).`;
    } else if (field === 'type') {
      remedy =
        'Set type to "bug" (it behaves incorrectly today) or "improvement" (it works as intended but should be better).';
    } else if ((field === 'title' || field === 'area') && typeof value === 'string' && !empty) {
      message = `"${field}" spans several lines; expected ${EXPECTED[field]}.`;
      remedy = `Shorten "${field}" to one line; details belong in "finding" or "notes".`;
    }
    this.report('entry-invalid-field', at, message, remedy);
  }

  private id(value: unknown, at: DiagnosticTarget, idPrefix: string | null, nextId: number | null) {
    const parsed = parseId(value);
    if (!parsed) {
      const hint = typeof value === 'string' && /-0\d/.test(value) ? ' (no leading zeros)' : '';
      this.report(
        'id-invalid',
        at,
        `the id ${show(value)} is not valid; expected ${idPrefix ?? DEFAULT_ID_PREFIX}-N with N a whole number from 1${hint}.`,
        nextId !== null
          ? `Use the next free id, ${idPrefix ?? DEFAULT_ID_PREFIX}-${nextId}, and increase next_id by one - or let "offscope add" assign it.`
          : 'Fix the id; new entries get theirs from "offscope add".',
      );
      return;
    }
    if (idPrefix !== null && parsed.prefix !== idPrefix) {
      this.report(
        'id-prefix-mismatch',
        at,
        `the id uses the prefix ${parsed.prefix}, but this log's ids start with ${idPrefix}.`,
        `Renumber it as ${idPrefix}-N with the next free number from next_id, and update references to it.`,
      );
    }
  }

  private logged(value: unknown, at: DiagnosticTarget) {
    if (typeof value !== 'string' || !isCalendarDate(value)) {
      this.report(
        'logged-invalid',
        at,
        `"logged" is ${show(value)}; expected an existing calendar date, YYYY-MM-DD.`,
        'Set it to the date the entry was added; git log shows it if unsure.',
      );
    } else if (value > this.input.latestDate) {
      this.report(
        'logged-future',
        at,
        `"logged" is ${value}, which is after today's date anywhere (${this.input.latestDate}).`,
        'Set it to the date the entry was added; "offscope add" uses the local date.',
      );
    }
  }

  private files(value: unknown, at: DiagnosticTarget, name: string, path: PathSegment[]) {
    if (!Array.isArray(value)) {
      this.invalid('files', value, at, name);
      return;
    }
    for (const [i, item] of value.entries()) {
      const itemAt = { ...at, line: this.line([...path, i]) };
      if (typeof item !== 'string') {
        this.report(
          'entry-invalid-field',
          itemAt,
          `files[${i}] is ${show(item)}; expected a path.`,
          'Write each path as plain text, relative to the directory of the log file.',
        );
        continue;
      }
      const problem = pathSyntaxProblem(item);
      if (problem) {
        const suggestion = suggestPath(item);
        this.report(
          'path-invalid',
          itemAt,
          `the path ${show(item, 200)} is not valid: ${problem}.`,
          suggestion
            ? `Write it as ${show(suggestion, 200)}.`
            : 'Use a path relative to the directory of the log file, with forward slashes.',
        );
      } else if (!this.input.pathExists(item)) {
        this.report(
          'path-missing',
          itemAt,
          `the path ${show(item, 200)} does not exist (paths are matched with exact case).`,
          'Update the path if the file moved; if the finding went away with the file, resolve the entry.',
        );
      }
    }
  }

  private blockedByShape(
    value: unknown,
    at: DiagnosticTarget,
    name: string,
    path: PathSegment[],
    idPrefix: string | null,
  ) {
    if (!Array.isArray(value) || value.length === 0) {
      this.invalid('blocked_by', value, at, name);
      return;
    }
    for (const [i, ref] of value.entries()) {
      const parsed = parseId(ref);
      if (parsed && (idPrefix === null || parsed.prefix === idPrefix)) continue;
      this.report(
        'blocked-by-invalid',
        { ...at, line: this.line([...path, i]) },
        parsed
          ? `blocked_by[${i}] is ${show(ref)}, which uses another prefix than this log's ${String(idPrefix)}.`
          : `blocked_by[${i}] is ${show(ref)}, which is not an id.`,
        'List the ids of entries in this log that must be resolved first.',
      );
    }
  }

  private duplicates(facts: EntryFact[], todos: unknown[]) {
    const first = new Map<string, EntryFact>();
    for (const [i, fact] of facts.entries()) {
      const raw = todos[i];
      const id = isPlainObject(raw) && typeof raw.id === 'string' ? raw.id : null;
      if (id === null || !parseId(id)) continue;
      const earlier = first.get(id);
      if (!earlier) {
        first.set(id, fact);
        continue;
      }
      this.report(
        'id-duplicate',
        { entry: id, index: fact.index, line: fact.line },
        `the id is used twice: by todos[${earlier.index}]${earlier.line ? ` (line ${earlier.line})` : ''} and by todos[${fact.index}].`,
        'Give one of them a fresh id from next_id and increase next_id by one. If two branches added entries in parallel, renumber the one that was merged second.',
      );
    }
  }

  private nextIdTooLow(facts: EntryFact[], nextId: number | null, line: number | null) {
    if (nextId === null) return;
    let highest: EntryFact | null = null;
    for (const fact of facts) {
      if (fact.number !== null && (highest?.number ?? 0) < fact.number) highest = fact;
    }
    if (highest?.number == null || highest.number < nextId) return;
    this.report(
      'next-id-too-low',
      { line },
      `next_id is ${nextId}, but ${String(highest.id)} is already in the file; next_id must be greater than every id.`,
      `Set next_id to ${highest.number + 1}. Never lower it: ids are never reused.`,
    );
  }

  private references(
    todos: unknown[],
    present: Set<string>,
    statusById: Map<string, Status | null>,
    idPrefix: string | null,
    nextId: number | null,
  ) {
    for (const [index, entry] of todos.entries()) {
      if (!isPlainObject(entry) || entry.status !== 'blocked') continue;
      const refs = entry.blocked_by;
      if (!Array.isArray(refs)) continue;
      const own = typeof entry.id === 'string' ? entry.id : null;
      const name = own && parseId(own) ? own : `todos[${index}]`;
      const target = { entry: own && parseId(own) ? own : null, index };
      const seen = new Set<string>();
      for (const [i, ref] of refs.entries()) {
        const parsed = parseId(ref);
        if (!parsed || (idPrefix !== null && parsed.prefix !== idPrefix)) continue;
        const refId = ref as string;
        const at = { ...target, line: this.line(['todos', index, 'blocked_by', i]) };
        if (refId === own) {
          this.report(
            'blocked-by-self',
            at,
            `blocked_by lists the entry itself.`,
            'Remove the reference; an entry cannot wait for itself.',
          );
        } else if (seen.has(refId)) {
          this.report(
            'blocked-by-duplicate',
            at,
            `blocked_by lists ${refId} twice.`,
            'Remove the second reference.',
          );
        } else if (present.has(refId)) {
          if (statusById.get(refId) === 'wontfix') {
            this.report(
              'blocked-by-wontfix',
              at,
              `blocked_by references ${refId}, which is wontfix and will never be resolved.`,
              `Remove the reference, and set ${name} back to "open" once no blockers remain - or ask the user whether ${name} is wontfix as well.`,
            );
          }
        } else if (nextId !== null && parsed.number >= nextId) {
          this.report(
            'blocked-by-unissued',
            at,
            `blocked_by references ${refId}, an id that was never issued (next_id is ${nextId}).`,
            'Reference an existing entry; log the blocker first with "offscope add" to get its id.',
          );
        } else {
          this.report(
            'blocked-by-resolved',
            at,
            `blocked_by references ${refId}, which no longer exists - that blocker was resolved.`,
            `Remove the reference, and set ${name} back to "open" once no blockers remain.`,
          );
        }
        seen.add(refId);
      }
    }
  }

  private cycles(edges: Map<string, { index: number; refs: string[] }>, present: Set<string>) {
    for (const component of stronglyConnected(edges, present)) {
      const start = [...component].sort(compareIds)[0];
      if (start === undefined) continue;
      const path = cyclePath(start, component, edges);
      const node = edges.get(start);
      this.report(
        'blocked-by-cycle',
        {
          entry: start,
          index: node?.index ?? null,
          line: node ? this.line(['todos', node.index, 'blocked_by']) : null,
        },
        `blocked_by forms a cycle: ${describeCycle(path)}. None of these entries can ever be unblocked.`,
        'Remove one of the references in the cycle, and set that entry back to "open" if it has no blockers left.',
      );
    }
  }
}

function compareIds(a: string, b: string): number {
  return (parseId(a)?.number ?? 0) - (parseId(b)?.number ?? 0) || a.localeCompare(b);
}

/**
 * Tarjan's algorithm, with an explicit stack so that a chain of any length cannot overflow the call
 * stack. Returns the components with more than one member (self-loops are reported separately).
 */
function stronglyConnected(
  edges: Map<string, { refs: string[] }>,
  present: Set<string>,
): Set<string>[] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const result: Set<string>[] = [];
  let counter = 0;

  const successors = (v: string) =>
    (edges.get(v)?.refs ?? []).filter((w) => w !== v && present.has(w) && edges.has(w));

  const enter = (v: string) => {
    index.set(v, counter);
    low.set(v, counter);
    counter += 1;
    stack.push(v);
    onStack.add(v);
    return { v, next: successors(v), at: 0 };
  };

  for (const root of [...edges.keys()].sort(compareIds)) {
    if (index.has(root)) continue;
    const frames = [enter(root)];
    while (frames.length > 0) {
      const frame = frames.at(-1);
      if (!frame) break;
      const w = frame.next[frame.at];
      if (w !== undefined) {
        frame.at += 1;
        if (!index.has(w)) frames.push(enter(w));
        else if (onStack.has(w)) {
          low.set(frame.v, Math.min(low.get(frame.v) ?? 0, index.get(w) ?? 0));
        }
        continue;
      }
      // All successors of v are done.
      frames.pop();
      const { v } = frame;
      const parent = frames.at(-1);
      if (parent) low.set(parent.v, Math.min(low.get(parent.v) ?? 0, low.get(v) ?? 0));
      if (low.get(v) !== index.get(v)) continue;
      const component = new Set<string>();
      let member: string | undefined;
      do {
        member = stack.pop();
        if (member === undefined) break;
        onStack.delete(member);
        component.add(member);
      } while (member !== v);
      if (component.size > 1) result.push(component);
    }
  }
  return result.sort((a, b) =>
    compareIds([...a].sort(compareIds)[0] ?? '', [...b].sort(compareIds)[0] ?? ''),
  );
}

/**
 * A shortest cycle through `start` inside its component, e.g. [A, B, C, A]: a breadth-first search
 * that visits lower ids first, so the result is deterministic.
 */
function cyclePath(
  start: string,
  component: Set<string>,
  edges: Map<string, { refs: string[] }>,
): string[] {
  const parent = new Map<string, string>();
  const queue = [start];
  // An array iterator also visits the items pushed during the loop: this is the queue.
  for (const node of queue) {
    const next = (edges.get(node)?.refs ?? [])
      .filter((w) => component.has(w) && w !== node)
      .sort(compareIds);
    for (const w of next) {
      if (w === start) {
        const back: string[] = [];
        for (let at: string | undefined = node; at !== undefined; at = parent.get(at))
          back.push(at);
        return [...back.reverse(), start];
      }
      if (parent.has(w)) continue;
      parent.set(w, node);
      queue.push(w);
    }
  }
  return [start];
}

/** A cycle for a message: long ones are shortened in the middle. */
function describeCycle(path: readonly string[]): string {
  if (path.length <= 12) return path.join(' -> ');
  const entries = path.length - 1;
  return `${path.slice(0, 10).join(' -> ')} -> ... (${entries} entries in all) -> ${path.at(-1) ?? ''}`;
}

function encodingDiagnostic(problem: EncodingProblem): Diagnostic {
  return problem.utf16
    ? diagnostic(
        'encoding-invalid',
        { line: null },
        'the file is UTF-16 (it starts with a UTF-16 byte order mark); offscope reads UTF-8 only.',
        'Save the file as UTF-8, changing nothing else.',
      )
    : diagnostic(
        'encoding-invalid',
        { line: problem.line },
        'the file is not valid UTF-8; a program probably saved it in another encoding (such as Windows-1252).',
        'Save the file as UTF-8 and check the characters on that line, or restore it from git.',
      );
}

function yamlDiagnostic(failure: YamlFailure): Diagnostic {
  if (failure.kind === 'aliases') {
    return diagnostic(
      'yaml-invalid',
      { line: null },
      `the file is not valid YAML: its aliases expand to too many nodes (at most ${MAX_ALIAS_COUNT} alias expansions).`,
      'Write the values out instead of referring to them with aliases (*name).',
    );
  }
  return diagnostic(
    'yaml-invalid',
    { line: failure.line },
    `the file is not valid YAML: ${failure.message.replace(/([^.])$/, '$1.')}`,
    `Fix the YAML syntax${failure.line === null ? '' : ' at that line'} (indent with spaces, not tabs; keep one document per file; no duplicate keys).`,
  );
}

export function validateLog(input: ValidateInput): ValidateResult {
  if (input.encoding) {
    return { diagnostics: [encodingDiagnostic(input.encoding)], counts: null, facts: null };
  }
  const doc = parseLog(input.text);
  if (!doc.ok) return { diagnostics: [yamlDiagnostic(doc)], counts: null, facts: null };
  const result = new Validator(doc, input).run();
  return { ...result, value: doc.value, diagnostics: sortDiagnostics(result.diagnostics) };
}
