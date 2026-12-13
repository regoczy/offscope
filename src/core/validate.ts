/**
 * Rules 1-8 of the spec's validation section and the missing-path warning. Pure: the file system
 * and the date are passed in.
 */
import { isCalendarDate } from './dates';
import { closest } from './text';
import { diagnostic, show, sortDiagnostics } from './diagnostics';
import type { Diagnostic, DiagnosticTarget } from './diagnostics';
import { parseLog } from './document';
import type { ParsedLog, PathSegment } from './document';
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

export interface ValidateInput {
  /** The log file's content. */
  text: string;
  /** Today's local date, `YYYY-MM-DD`. */
  today: string;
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
      nextId = root.next_id;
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
    } else if (value > this.input.today) {
      this.report(
        'logged-future',
        at,
        `"logged" is ${value}, which is after today (${this.input.today}, local date).`,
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
        `blocked_by forms a cycle: ${path.join(' -> ')}. None of these entries can ever be unblocked.`,
        'Remove one of the references in the cycle, and set that entry back to "open" if it has no blockers left.',
      );
    }
  }
}

function compareIds(a: string, b: string): number {
  return (parseId(a)?.number ?? 0) - (parseId(b)?.number ?? 0) || a.localeCompare(b);
}

/** Tarjan's algorithm; returns the components with more than one member (self-loops are reported separately). */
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

  const visit = (v: string) => {
    index.set(v, counter);
    low.set(v, counter);
    counter += 1;
    stack.push(v);
    onStack.add(v);
    for (const w of successors(v)) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v) ?? 0, low.get(w) ?? 0));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v) ?? 0, index.get(w) ?? 0));
      }
    }
    if (low.get(v) === index.get(v)) {
      const component = new Set<string>();
      let w: string | undefined;
      do {
        w = stack.pop();
        if (w === undefined) break;
        onStack.delete(w);
        component.add(w);
      } while (w !== v);
      if (component.size > 1) result.push(component);
    }
  };

  for (const v of [...edges.keys()].sort(compareIds)) if (!index.has(v)) visit(v);
  return result.sort((a, b) =>
    compareIds([...a].sort(compareIds)[0] ?? '', [...b].sort(compareIds)[0] ?? ''),
  );
}

/** A concrete cycle through `start` inside its component, e.g. [A, B, C, A]. */
function cyclePath(
  start: string,
  component: Set<string>,
  edges: Map<string, { refs: string[] }>,
): string[] {
  const search = (node: string, path: string[], visited: Set<string>): string[] | null => {
    const next = (edges.get(node)?.refs ?? [])
      .filter((w) => component.has(w) && w !== node)
      .sort(compareIds);
    for (const w of next) {
      if (w === start) return [...path, start];
      if (visited.has(w)) continue;
      visited.add(w);
      const found = search(w, [...path, w], visited);
      if (found) return found;
    }
    return null;
  };
  return search(start, [start], new Set([start])) ?? [start];
}

export function validateLog(input: ValidateInput): ValidateResult {
  const doc = parseLog(input.text);
  if (!doc.ok) {
    return {
      diagnostics: [
        diagnostic(
          'yaml-invalid',
          { line: doc.line },
          `the file is not valid YAML: ${doc.message.replace(/([^.])$/, '$1.')}`,
          'Fix the YAML syntax at that line (indent with spaces, not tabs; keep one document per file; no duplicate keys).',
        ),
      ],
      counts: null,
      facts: null,
    };
  }
  const result = new Validator(doc, input).run();
  return { ...result, diagnostics: sortDiagnostics(result.diagnostics) };
}
