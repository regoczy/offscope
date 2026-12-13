/**
 * The v1 format model (docs/spec.md, "File format v1").
 *
 * The zod schemas are the single description of the format's structure: `check` applies them
 * field by field (see validate.ts) and the JSON Schema is derived from them. Rules that relate
 * several values (references, ids against next_id, git history) live in validate.ts and
 * baseline.ts.
 */
import { z } from 'zod';

export const FORMAT_VERSION = 1;
export const DEFAULT_ID_PREFIX = 'TODO';
export const LOG_FILE_NAME = 'TODO.yaml';

export const ID_PREFIX_PATTERN = /^[A-Z][A-Z0-9]*$/;
/** Any well-formed id, whatever its prefix. The number has no leading zeros. */
export const ANY_ID_PATTERN = /^([A-Z][A-Z0-9]*)-([1-9][0-9]*)$/;

export const STATUSES = ['open', 'blocked', 'wontfix'] as const;
export const TYPES = ['bug', 'improvement'] as const;
export const SEVERITIES = ['low', 'medium', 'high'] as const;

export type Status = (typeof STATUSES)[number];
export type EntryType = (typeof TYPES)[number];
export type Severity = (typeof SEVERITIES)[number];

const singleLine = z.string().regex(/^[^\r\n]*\S[^\r\n]*$/);
const text = z.string().regex(/\S/);
const id = z.string().regex(ANY_ID_PATTERN);

/** One schema per entry field. */
export const fieldSchemas = {
  id,
  title: singleLine,
  type: z.enum(TYPES),
  status: z.enum(STATUSES),
  severity: z.enum(SEVERITIES),
  area: singleLine,
  files: z.array(z.string()),
  finding: text,
  trigger: text,
  notes: text,
  logged: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  blocked_by: z.array(id).min(1),
  blocked_reason: text,
  resolution: text,
} as const;

export type FieldName = keyof typeof fieldSchemas;

/** Field order of an entry as `add` writes it: status-dependent fields directly after `status`. */
export const FIELD_ORDER: readonly FieldName[] = [
  'id',
  'title',
  'type',
  'status',
  'blocked_by',
  'blocked_reason',
  'resolution',
  'severity',
  'area',
  'files',
  'finding',
  'trigger',
  'notes',
  'logged',
];

export const COMMON_REQUIRED_FIELDS: readonly FieldName[] = [
  'id',
  'title',
  'type',
  'status',
  'severity',
  'area',
  'files',
  'finding',
  'trigger',
  'logged',
];
export const OPTIONAL_FIELDS: readonly FieldName[] = ['notes'];

/** Fields that are required on one status and forbidden on every other. */
export const STATUS_FIELDS: Readonly<Record<Status, readonly FieldName[]>> = {
  open: [],
  blocked: ['blocked_by', 'blocked_reason'],
  wontfix: ['resolution'],
};

/** The status a status-dependent field belongs to. */
export function statusOfField(field: FieldName): Status | undefined {
  return STATUSES.find((status) => STATUS_FIELDS[status].includes(field));
}

export function isFieldName(key: string): key is FieldName {
  return Object.hasOwn(fieldSchemas, key);
}

/**
 * What each field means, as the JSON Schema shows it in an editor (ASCII, one sentence or two).
 */
export const FIELD_DESCRIPTIONS: Readonly<Record<FieldName, string>> = {
  id: 'Assigned by offscope add: <id_prefix>-N. Never reused.',
  title: 'One line that names the finding.',
  type: 'bug: something behaves incorrectly today. improvement: it works as intended but should be better.',
  status:
    'open, blocked or wontfix. There is no done: a fixed entry is deleted with offscope resolve.',
  severity: 'How much it matters if left as is.',
  area: 'A short label: a project, module or feature name, or a cross-cutting label such as tooling.',
  files:
    'Paths relative to the directory of the log file, with forward slashes; [] when no file is involved.',
  finding: 'What is true today and why it matters.',
  trigger:
    'The condition that makes this worth doing; on a wontfix entry, the condition that would reopen the question.',
  notes: 'Remediation direction or context for whoever picks it up.',
  logged: 'The date the entry was added, YYYY-MM-DD. Assigned by offscope add.',
  blocked_by: 'The ids of the entries that must be resolved first (blocked entries only).',
  blocked_reason: 'Why the entry cannot proceed until then (blocked entries only).',
  resolution:
    'Why the finding is deliberately left as it is (wontfix entries only; the decision of the user).',
};

const described = <K extends FieldName>(field: K) =>
  fieldSchemas[field].describe(FIELD_DESCRIPTIONS[field]) as (typeof fieldSchemas)[K];

const common = {
  id: described('id'),
  title: described('title'),
  type: described('type'),
  severity: described('severity'),
  area: described('area'),
  files: described('files'),
  finding: described('finding'),
  trigger: described('trigger'),
  notes: described('notes').optional(),
  logged: described('logged'),
};

export const entrySchema = z.discriminatedUnion('status', [
  z.strictObject({ ...common, status: z.literal('open').describe(FIELD_DESCRIPTIONS.status) }),
  z.strictObject({
    ...common,
    status: z.literal('blocked').describe(FIELD_DESCRIPTIONS.status),
    blocked_by: described('blocked_by'),
    blocked_reason: described('blocked_reason'),
  }),
  z.strictObject({
    ...common,
    status: z.literal('wontfix').describe(FIELD_DESCRIPTIONS.status),
    resolution: described('resolution'),
  }),
]);

export type Entry = z.infer<typeof entrySchema>;

export const ROOT_KEYS = ['version', 'id_prefix', 'next_id', 'todos'] as const;
export const REQUIRED_ROOT_KEYS = ['version', 'next_id', 'todos'] as const;

export const logFileSchema = z.strictObject({
  version: z.literal(FORMAT_VERSION).describe('The format version of the file: 1.'),
  id_prefix: z
    .string()
    .regex(ID_PREFIX_PATTERN)
    .optional()
    .describe('The prefix of the ids; TODO when absent.'),
  next_id: z
    .int()
    .min(1)
    .describe('The number the next new entry gets. Only ever increases; ids are never reused.'),
  todos: z.array(entrySchema).nullable().describe('The entries. An empty log is todos: [].'),
});

export type LogFile = z.infer<typeof logFileSchema>;
