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

const common = {
  id: fieldSchemas.id,
  title: fieldSchemas.title,
  type: fieldSchemas.type,
  severity: fieldSchemas.severity,
  area: fieldSchemas.area,
  files: fieldSchemas.files,
  finding: fieldSchemas.finding,
  trigger: fieldSchemas.trigger,
  notes: fieldSchemas.notes.optional(),
  logged: fieldSchemas.logged,
};

export const entrySchema = z.discriminatedUnion('status', [
  z.strictObject({ ...common, status: z.literal('open') }),
  z.strictObject({
    ...common,
    status: z.literal('blocked'),
    blocked_by: fieldSchemas.blocked_by,
    blocked_reason: fieldSchemas.blocked_reason,
  }),
  z.strictObject({
    ...common,
    status: z.literal('wontfix'),
    resolution: fieldSchemas.resolution,
  }),
]);

export type Entry = z.infer<typeof entrySchema>;

export const ROOT_KEYS = ['version', 'id_prefix', 'next_id', 'todos'] as const;
export const REQUIRED_ROOT_KEYS = ['version', 'next_id', 'todos'] as const;

export const logFileSchema = z.strictObject({
  version: z.literal(FORMAT_VERSION),
  id_prefix: z.string().regex(ID_PREFIX_PATTERN).optional(),
  next_id: z.int().min(1),
  todos: z.array(entrySchema).nullable(),
});

export type LogFile = z.infer<typeof logFileSchema>;
