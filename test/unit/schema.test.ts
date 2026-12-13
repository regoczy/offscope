// The committed JSON Schema must be what the model generates, accept valid logs, reject structural
// violations – and agree with `check` on them.
import { readFileSync } from 'node:fs';
import Ajv from 'ajv';
import { describe, expect, it } from 'vitest';
import { parseLog } from '../../src/core/document';
import { logJsonSchema } from '../../src/core/schema';
import { validateLog } from '../../src/core/validate';
import { asciiJson } from '../../src/render/text';

const committed = readFileSync(
  new URL('../../schema/offscope.v1.schema.json', import.meta.url),
  'utf8',
);

const validate = new Ajv({ strict: true, allErrors: true }).compile(logJsonSchema());

function value(yaml: string): unknown {
  const parsed = parseLog(yaml);
  if (!parsed.ok) throw new Error(`fixture is not YAML: ${parsed.message}`);
  return parsed.value;
}

const checkErrors = (yaml: string) =>
  validateLog({ text: yaml, latestDate: '2026-12-31', pathExists: () => true }).diagnostics.filter(
    (d) => d.severity === 'error',
  );

const ENTRY = `  - id: TODO-1
    title: A title
    type: bug
    status: open
    severity: low
    area: web
    files: []
    finding: What is true today.
    trigger: When it matters.
    logged: 2026-12-01
`;

const log = (entries = ENTRY, header = 'version: 1\nnext_id: 5\n') => `${header}todos:\n${entries}`;
const withEntry = (replace: [string, string][]) =>
  log(replace.reduce((text, [from, to]) => text.replace(from, to), ENTRY));

describe('schema/offscope.v1.schema.json', () => {
  it('is what the model generates (run "npm run build && npm run schema" after a model change)', () => {
    expect(committed).toBe(asciiJson(logJsonSchema()));
  });

  it('is draft-07 and describes every field', () => {
    interface Node {
      $schema?: string;
      description?: string;
      properties?: Record<string, Node>;
      anyOf?: Node[];
      oneOf?: Node[];
      items?: Node;
    }
    const schema = JSON.parse(committed) as Node;
    expect(schema.$schema).toBe('http://json-schema.org/draft-07/schema#');
    const undescribed = (properties: Record<string, Node> = {}) =>
      Object.entries(properties)
        .filter(([, node]) => !node.description)
        .map(([name]) => name);
    expect(undescribed(schema.properties)).toEqual([]);
    const variants = schema.properties?.todos?.anyOf?.[0]?.items?.oneOf ?? [];
    expect(variants).toHaveLength(3);
    for (const variant of variants) expect(undescribed(variant.properties)).toEqual([]);
  });
});

describe('the JSON Schema', () => {
  it.each([
    ['an empty log', 'version: 1\nnext_id: 1\ntodos: []\n'],
    ['a null todos list', 'version: 1\nnext_id: 1\ntodos:\n'],
    ['an open entry', log()],
    [
      'an entry with notes and files',
      withEntry([['files: []', 'files: [src/a.ts]\n    notes: N.']]),
    ],
    [
      'a blocked entry',
      log(
        `${ENTRY}${ENTRY.replace('TODO-1', 'TODO-2').replace('status: open', 'status: blocked\n    blocked_by: [TODO-1]\n    blocked_reason: Waits.')}`,
      ),
    ],
    [
      'a wontfix entry',
      withEntry([['status: open', 'status: wontfix\n    resolution: Tolerated.']]),
    ],
    [
      'an id prefix',
      log(ENTRY.replace('TODO-1', 'BUG-1'), 'version: 1\nid_prefix: BUG\nnext_id: 5\n'),
    ],
  ])('accepts %s', (_name, yaml) => {
    expect(checkErrors(yaml)).toEqual([]);
    expect(validate(value(yaml)), JSON.stringify(validate.errors)).toBe(true);
  });

  it.each([
    ['an unknown top-level key', log(ENTRY, 'version: 1\nnext_id: 5\nnextid: 5\n')],
    ['a missing next_id', log(ENTRY, 'version: 1\n')],
    ['a missing version', log(ENTRY, 'next_id: 5\n')],
    ['version 2', log(ENTRY, 'version: 2\nnext_id: 5\n')],
    ['a quoted version', log(ENTRY, 'version: "1"\nnext_id: 5\n')],
    ['next_id 0', log(ENTRY, 'version: 1\nnext_id: 0\n')],
    ['a fractional next_id', log(ENTRY, 'version: 1\nnext_id: 1.5\n')],
    ['an invalid id_prefix', log(ENTRY, 'version: 1\nid_prefix: todo\nnext_id: 5\n')],
    ['todos as a mapping', 'version: 1\nnext_id: 1\ntodos: {}\n'],
    ['an entry that is text', log('  - just text\n')],
    ['an unknown field', withEntry([['area: web', 'area: web\n    severty: low']])],
    ['a missing field', withEntry([['    type: bug\n', '']])],
    ['an invalid type', withEntry([['type: bug', 'type: feature']])],
    ['the status done', withEntry([['status: open', 'status: done']])],
    ['an invalid severity', withEntry([['severity: low', 'severity: urgent']])],
    ['a malformed id', withEntry([['id: TODO-1', 'id: TODO-01']])],
    ['a title on two lines', withEntry([['title: A title', 'title: "A\\ntitle"']])],
    ['a blank finding', withEntry([['finding: What is true today.', 'finding: " "']])],
    ['an empty notes field', withEntry([['files: []', 'files: []\n    notes:']])],
    ['files as text', withEntry([['files: []', 'files: src/a.ts']])],
    ['a path that is not text', withEntry([['files: []', 'files: [1]']])],
    ['a malformed date', withEntry([['logged: 2026-12-01', 'logged: 1.12.2026']])],
    [
      'blocked without blocked_by',
      withEntry([['status: open', 'status: blocked\n    blocked_reason: W.']]),
    ],
    [
      'an empty blocked_by',
      withEntry([['status: open', 'status: blocked\n    blocked_by: []\n    blocked_reason: W.']]),
    ],
    [
      'resolution on an open entry',
      withEntry([['status: open', 'status: open\n    resolution: R.']]),
    ],
    ['wontfix without resolution', withEntry([['status: open', 'status: wontfix']])],
  ])('rejects %s, as check does', (_name, yaml) => {
    expect(checkErrors(yaml).length).toBeGreaterThan(0);
    expect(validate(value(yaml))).toBe(false);
  });

  it.each([
    [
      'a blocker that was resolved',
      withEntry([
        ['status: open', 'status: blocked\n    blocked_by: [TODO-3]\n    blocked_reason: W.'],
      ]),
    ],
    ['next_id not above the highest id', log(ENTRY, 'version: 1\nnext_id: 1\n')],
    ['an impossible date', withEntry([['logged: 2026-12-01', 'logged: 2026-02-30']])],
    ['a path with a backslash', withEntry([['files: []', 'files: ["src\\\\a.ts"]']])],
  ])('leaves %s to check', (_name, yaml) => {
    expect(checkErrors(yaml).length).toBeGreaterThan(0);
    expect(validate(value(yaml))).toBe(true);
  });
});
