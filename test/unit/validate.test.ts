import { describe, expect, it } from 'vitest';
import { validateLog } from '../../src/core/validate';
import type { Code } from '../../src/core/diagnostics';

const TODAY = '2026-12-13';

/** The example of the spec's "File format v1" section. */
const SPEC_EXAMPLE = `# Out-of-scope findings log, managed by offscope.
# Add: \`offscope add\` · Fixed: \`offscope resolve <id>\` · After hand edits: \`offscope check\`
# There is no "done" status: resolving an entry deletes it (git history is the record).
version: 1
next_id: 4
todos:
  - id: TODO-1
    title: Export button stays enabled while an export is running
    type: bug
    status: open
    severity: medium
    area: web
    files:
      - src/app/export/export-button.component.ts
    finding: >-
      A second click starts a parallel export; both finish and the later one overwrites the
      download.
    trigger: The next change to the export flow, or the first user report.
    notes: Disable the button while the request is pending.
    logged: 2026-12-01
  - id: TODO-3
    title: Retry policy is duplicated in two HTTP clients
    type: improvement
    status: blocked
    blocked_by:
      - TODO-1
    blocked_reason: Both clients are rewritten as part of the export fix.
    severity: low
    area: api
    files: []
    finding: The same back-off constants are defined in two places and already differ by one value.
    trigger: When either client is touched again.
    logged: 2026-12-09
`;

const EXISTING = new Set(['src/app/export/export-button.component.ts', 'src', 'src/app']);

type Fields = Record<string, string | undefined>;

const DEFAULTS: Fields = {
  title: 'A title',
  type: 'bug',
  status: 'open',
  severity: 'low',
  area: 'web',
  files: '[]',
  finding: 'What is true today.',
  trigger: 'When it matters.',
  logged: '2026-12-01',
};

/** One entry as YAML: defaults, overridden by `fields`; `undefined` removes a field. */
function entry(id: string | undefined, fields: Fields = {}): string {
  const all: Fields = { id, ...DEFAULTS, ...fields };
  const lines = Object.entries(all)
    .filter((pair): pair is [string, string] => pair[1] !== undefined)
    .map(([key, value]) => `${key}: ${value}`);
  return `  - ${lines.join('\n    ')}\n`;
}

function log(entries: string[], header = 'version: 1\nnext_id: 10\n'): string {
  return `${header}todos:\n${entries.join('')}`;
}

function run(text: string, pathExists = (p: string) => EXISTING.has(p)) {
  return validateLog({ text, latestDate: TODAY, pathExists });
}

/** [code, subject] pairs, in output order. */
function summary(text: string): [Code, string | null][] {
  return run(text).diagnostics.map((d) => [
    d.code,
    d.entry ?? (d.index === null ? null : `todos[${d.index}]`),
  ]);
}

interface Case {
  name: string;
  text: string;
  expected: [Code, string | null][];
}

const blocked = (refs: string, extra: Fields = {}): Fields => ({
  status: 'blocked',
  blocked_by: refs,
  blocked_reason: 'Waits.',
  ...extra,
});

const CASES: Case[] = [
  // Valid files
  { name: 'the spec example', text: SPEC_EXAMPLE, expected: [] },
  { name: 'an empty log', text: 'version: 1\nnext_id: 1\ntodos: []\n', expected: [] },
  { name: 'a null todos list', text: 'version: 1\nnext_id: 1\ntodos:\n', expected: [] },
  {
    name: 'a custom id prefix',
    text: log([entry('BUG-1')], 'version: 1\nid_prefix: BUG\nnext_id: 2\n'),
    expected: [],
  },
  {
    name: 'a wontfix entry',
    text: log([entry('TODO-1', { status: 'wontfix', resolution: 'Accepted.' })]),
    expected: [],
  },
  {
    name: 'an existing directory and file in files',
    text: log([entry('TODO-1', { files: '[src, src/app]' })]),
    expected: [],
  },
  {
    name: 'a blocker that is blocked itself',
    text: log([
      entry('TODO-1', blocked('[TODO-2]')),
      entry('TODO-2', blocked('[TODO-3]')),
      entry('TODO-3'),
    ]),
    expected: [],
  },

  // Rule 1: YAML and the root
  { name: 'invalid YAML', text: 'version: 1\ntodos: [\n', expected: [['yaml-invalid', null]] },
  {
    name: 'a duplicate key',
    text: 'version: 1\nversion: 1\nnext_id: 1\ntodos: []\n',
    expected: [['yaml-invalid', null]],
  },
  {
    name: 'a duplicate key inside an entry',
    text: log([entry('TODO-1', { area: 'web\n    area: api' })]),
    expected: [['yaml-invalid', null]],
  },
  {
    name: 'multiple documents',
    text: 'version: 1\nnext_id: 1\ntodos: []\n---\nversion: 1\n',
    expected: [['yaml-invalid', null]],
  },
  {
    name: 'tab indentation',
    text: 'version: 1\nnext_id: 1\ntodos:\n\t- id: TODO-1\n',
    expected: [['yaml-invalid', null]],
  },
  {
    name: 'an alias explosion',
    text: `a: &a [x, x, x, x, x, x, x, x, x, x]\nb: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]\nc: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]\nd: [*c, *c, *c, *c, *c, *c, *c, *c, *c, *c]\n`,
    expected: [['yaml-invalid', null]],
  },
  { name: 'an empty file', text: '', expected: [['root-not-mapping', null]] },
  { name: 'a comment-only file', text: '# nothing\n', expected: [['root-not-mapping', null]] },
  { name: 'a list root', text: '- a\n- b\n', expected: [['root-not-mapping', null]] },
  { name: 'a scalar root', text: 'hello\n', expected: [['root-not-mapping', null]] },
  {
    name: 'an unknown top-level key',
    text: 'version: 1\nnext_id: 1\ntodos: []\nextra: 1\n',
    expected: [['root-unknown-key', null]],
  },
  {
    name: 'a missing next_id',
    text: 'version: 1\ntodos: []\n',
    expected: [['root-missing-key', null]],
  },
  {
    name: 'a missing todos',
    text: 'version: 1\nnext_id: 1\n',
    expected: [['root-missing-key', null]],
  },
  {
    name: 'an invalid id_prefix',
    text: 'version: 1\nid_prefix: todo\nnext_id: 1\ntodos: []\n',
    expected: [['id-prefix-invalid', null]],
  },
  ...['0', '"3"', '1.5', '-1', '99999999999999999999', ''].map((value) => ({
    name: `next_id ${value || 'empty'}`,
    text: `version: 1\nnext_id: ${value}\ntodos: []\n`,
    expected: [['next-id-invalid', null]] as [Code, null][],
  })),
  // R1 F17: one canonical spelling for the numbers the writer edits as text.
  ...['0x10', '1e1', '016', '+5', '10.0'].map((value) => ({
    name: `next_id spelled ${value}`,
    text: `version: 1\nnext_id: ${value}\ntodos: []\n`,
    expected: [['next-id-invalid', null]] as [Code, null][],
  })),
  ...['1.0', '0x1', '+1', '01'].map((value) => ({
    name: `version spelled ${value}`,
    text: `version: ${value}\nnext_id: 1\ntodos: []\n`,
    expected: [['version-invalid', null]] as [Code, null][],
  })),
  ...['{}', '3', 'text'].map((value) => ({
    name: `todos ${value}`,
    text: `version: 1\nnext_id: 1\ntodos: ${value}\n`,
    expected: [['todos-invalid', null]] as [Code, null][],
  })),

  // Rule 2: version
  {
    name: 'a missing version',
    text: 'next_id: 1\ntodos: []\n',
    expected: [['version-missing', null]],
  },
  ...['"1"', '0', '1.5', 'one', ''].map((value) => ({
    name: `version ${value || 'empty'}`,
    text: `version: ${value}\nnext_id: 1\ntodos: []\n`,
    expected: [['version-invalid', null]] as [Code, null][],
  })),
  {
    name: 'a newer version (nothing else is checked)',
    text: 'version: 2\nnext_id: x\nnew_key: 1\ntodos: 3\n',
    expected: [['version-newer', null]],
  },

  // Rule 3: entry schema
  {
    name: 'an entry that is a string',
    text: log(['  - just text\n']),
    expected: [['entry-not-mapping', 'todos[0]']],
  },
  {
    name: 'an entry that is a list',
    text: log(['  - [1, 2]\n']),
    expected: [['entry-not-mapping', 'todos[0]']],
  },
  {
    name: 'an unknown field',
    text: log([entry('TODO-1', { severty: 'low' })]),
    expected: [['entry-unknown-field', 'TODO-1']],
  },
  {
    name: 'a missing field',
    text: log([entry('TODO-1', { type: undefined })]),
    expected: [['entry-missing-field', 'TODO-1']],
  },
  {
    name: 'a missing field on an entry without an id',
    text: log([entry(undefined)]),
    expected: [['entry-missing-field', 'todos[0]']],
  },
  {
    name: 'missing status-dependent fields',
    text: log([entry('TODO-1', { status: 'blocked' })]),
    expected: [
      ['entry-missing-field', 'TODO-1'],
      ['entry-missing-field', 'TODO-1'],
    ],
  },
  {
    name: 'a missing resolution on wontfix',
    text: log([entry('TODO-1', { status: 'wontfix' })]),
    expected: [['entry-missing-field', 'TODO-1']],
  },
  {
    name: 'resolution on an open entry',
    text: log([entry('TODO-1', { resolution: 'No.' })]),
    expected: [['entry-misplaced-field', 'TODO-1']],
  },
  {
    name: 'blocked_by on a wontfix entry',
    text: log([entry('TODO-1', { status: 'wontfix', resolution: 'No.', blocked_by: '[TODO-2]' })]),
    expected: [['entry-misplaced-field', 'TODO-1']],
  },
  ...(
    [
      ['type', 'feature'],
      ['status', 'done'],
      ['status', 'Open'],
      ['severity', 'critical'],
      ['title', '"two\\nlines"'],
      ['title', '""'],
      ['area', '" "'],
      ['finding', '""'],
      ['trigger', ''],
      ['notes', ''],
      ['files', 'src'],
      ['files', '[1]'],
      ['blocked_reason', '""'],
    ] as const
  ).map(([field, value]) => ({
    name: `${field}: ${value || 'empty'}`,
    text: log([
      entry(
        'TODO-1',
        field === 'blocked_reason' ? blocked('[TODO-2]', { [field]: value }) : { [field]: value },
      ),
      entry('TODO-2'),
    ]),
    expected: [['entry-invalid-field', 'TODO-1']] as [Code, string][],
  })),
  {
    name: 'an empty blocked_by',
    text: log([entry('TODO-1', blocked('[]'))]),
    expected: [['entry-invalid-field', 'TODO-1']],
  },
  {
    name: 'status-dependent fields are not checked when the status is invalid',
    text: log([entry('TODO-1', { status: 'later', resolution: 'x' })]),
    expected: [['entry-invalid-field', 'TODO-1']],
  },

  // Rule 4: ids
  ...['TODO-0', 'TODO-01', 'todo-1', 'TODO1', '5', 'TODO-99999999999999999999', '""'].map((id) => ({
    name: `id ${id}`,
    text: log([entry(id)]),
    expected: [['id-invalid', 'todos[0]']] as [Code, string][],
  })),
  {
    name: 'an id with another prefix',
    text: log([entry('BUG-1')]),
    expected: [['id-prefix-mismatch', 'BUG-1']],
  },
  {
    name: 'a duplicate id',
    text: log([entry('TODO-1'), entry('TODO-2'), entry('TODO-1')]),
    expected: [['id-duplicate', 'TODO-1']],
  },

  // Rule 5: next_id
  {
    name: 'next_id equal to the highest id',
    text: log([entry('TODO-1'), entry('TODO-4')], 'version: 1\nnext_id: 4\n'),
    expected: [['next-id-too-low', null]],
  },

  // Rule 6: blocked_by
  {
    name: 'a blocked_by item that is not an id',
    text: log([entry('TODO-1', blocked('[soon]'))]),
    expected: [['blocked-by-invalid', 'TODO-1']],
  },
  {
    name: 'a blocked_by item with another prefix',
    text: log([entry('TODO-1', blocked('[BUG-2]'))]),
    expected: [['blocked-by-invalid', 'TODO-1']],
  },
  {
    name: 'a self-reference',
    text: log([entry('TODO-1', blocked('[TODO-1]'))]),
    expected: [['blocked-by-self', 'TODO-1']],
  },
  {
    name: 'a reference listed twice',
    text: log([entry('TODO-1', blocked('[TODO-2, TODO-2]')), entry('TODO-2')]),
    expected: [['blocked-by-duplicate', 'TODO-1']],
  },
  {
    name: 'a reference to an id never issued',
    text: log([entry('TODO-1', blocked('[TODO-10]'))]),
    expected: [['blocked-by-unissued', 'TODO-1']],
  },
  {
    name: 'a reference to a resolved entry',
    text: log([entry('TODO-1', blocked('[TODO-9]'))]),
    expected: [['blocked-by-resolved', 'TODO-1']],
  },
  {
    name: 'a reference to an entry that exists but has errors is not "resolved"',
    text: log([entry('TODO-1', blocked('[TODO-2]')), entry('TODO-2', { type: 'x' })]),
    expected: [['entry-invalid-field', 'TODO-2']],
  },
  {
    name: 'a reference to a wontfix entry',
    text: log([
      entry('TODO-1', blocked('[TODO-2]')),
      entry('TODO-2', { status: 'wontfix', resolution: 'Accepted.' }),
    ]),
    expected: [['blocked-by-wontfix', 'TODO-1']],
  },
  {
    name: 'a two-entry cycle',
    text: log([entry('TODO-1', blocked('[TODO-2]')), entry('TODO-2', blocked('[TODO-1]'))]),
    expected: [['blocked-by-cycle', 'TODO-1']],
  },
  {
    name: 'a three-entry cycle, reported once',
    text: log([
      entry('TODO-3', blocked('[TODO-1]')),
      entry('TODO-1', blocked('[TODO-2]')),
      entry('TODO-2', blocked('[TODO-3]')),
      entry('TODO-4', blocked('[TODO-3]')),
    ]),
    expected: [['blocked-by-cycle', 'TODO-1']],
  },
  {
    name: 'blocked_by on an open entry is only reported as misplaced',
    text: log([entry('TODO-1', { blocked_by: '[TODO-9]' })]),
    expected: [['entry-misplaced-field', 'TODO-1']],
  },

  // Rule 7: logged
  ...['2026-02-30', '2026-13-01', '2026-1-5', 'yesterday', '20261201', '""'].map((value) => ({
    name: `logged ${value}`,
    text: log([entry('TODO-1', { logged: value })]),
    expected: [['logged-invalid', 'TODO-1']] as [Code, string][],
  })),
  {
    name: 'logged in the future',
    text: log([entry('TODO-1', { logged: '2026-12-14' })]),
    expected: [['logged-future', 'TODO-1']],
  },
  {
    name: 'logged today',
    text: log([entry('TODO-1', { logged: TODAY })]),
    expected: [],
  },
  {
    name: 'a leap day',
    text: log([entry('TODO-1', { logged: '2024-02-29' })]),
    expected: [],
  },

  // Rule 8 and W1: paths
  ...[
    'src\\app',
    '/etc/passwd',
    'C:/x',
    'c:x',
    '../outside',
    'src/../x',
    './src',
    'src/./app',
    'src//app',
    'src/',
    'src/*.ts',
    'src/a?.ts',
    '""',
  ].map((path) => ({
    name: `path ${path}`,
    text: log([entry('TODO-1', { files: `['${path === '""' ? '' : path}']` })]),
    expected: [['path-invalid', 'TODO-1']] as [Code, string][],
  })),
  {
    name: 'a path with brackets is valid syntax',
    text: log([entry('TODO-1', { files: '["src/[id].ts"]' })]),
    expected: [['path-missing', 'TODO-1']],
  },
  {
    name: 'a missing path',
    text: log([entry('TODO-1', { files: '[src/gone.ts]' })]),
    expected: [['path-missing', 'TODO-1']],
  },
];

describe('validateLog', () => {
  it.each(CASES)('$name', ({ text, expected }) => {
    expect(summary(text)).toEqual(expected);
  });

  it.each(CASES)('$name, with CRLF line endings', ({ text }) => {
    const lf = run(text);
    const crlf = run(text.replace(/\n/g, '\r\n'));
    expect(crlf).toEqual(lf);
  });

  it('accepts a byte order mark', () => {
    expect(summary(`\uFEFF${SPEC_EXAMPLE}`)).toEqual([]);
  });

  it('counts entries by status', () => {
    expect(run(SPEC_EXAMPLE).counts).toEqual({ total: 2, open: 1, blocked: 1, wontfix: 0 });
  });

  it('reports lines', () => {
    const text = log([entry('TODO-1'), entry('TODO-2', { severty: 'low', files: '[a, b/]' })]);
    const lines = run(text).diagnostics.map((d) => [d.code, d.line]);
    expect(lines).toEqual([
      ['path-missing', 20],
      ['path-invalid', 20],
      ['entry-unknown-field', 24],
    ]);
  });

  it('names the line of each list item on block lists', () => {
    const text = log([entry('TODO-1', { files: '\n      - src\n      - gone.ts' })]);
    expect(run(text).diagnostics.map((d) => [d.code, d.line])).toEqual([['path-missing', 12]]);
  });

  it('suggests the closest field name and a canonical path', () => {
    const text = log([entry('TODO-1', { titel: 'x', title: undefined, files: '["src\\\\app"]' })]);
    const messages = run(text).diagnostics.map((d) => `${d.message} | ${d.remedy}`);
    expect(messages.join('\n')).toContain('did you mean "title"?');
    expect(messages.join('\n')).toContain('Write it as "src/app".');
  });

  it('explains that there is no done status', () => {
    const [d] = run(log([entry('TODO-1', { status: 'done' })])).diagnostics;
    expect(d?.remedy).toContain('offscope resolve TODO-1');
  });

  it('describes a cycle as a path', () => {
    const text = log([entry('TODO-2', blocked('[TODO-3]')), entry('TODO-3', blocked('[TODO-2]'))]);
    expect(run(text).diagnostics[0]?.message).toContain('TODO-2 -> TODO-3 -> TODO-2');
  });

  it('keeps messages and remedies on one ASCII line, also for hostile values', () => {
    const text = log([
      entry('TODO-1', { type: '"bug\\n\\u001b[31mred\\u00e9"', files: '["a\\tb", "\\u202e"]' }),
    ]);
    // R1 F5: a document that does not parse, whose parser message quotes the hostile line.
    const unparsable = 'version: 1\nx: >\u001b[2J\u001b[31mPWN \u00e9\nnext_id: 1\ntodos: []\n';
    const diagnostics = [...run(text).diagnostics, ...run(unparsable).diagnostics];
    expect(run(unparsable).diagnostics.map((d) => d.code)).toEqual(['yaml-invalid']);
    for (const d of diagnostics) {
      expect(d.message).toMatch(/^[\x20-\x7e]+$/);
      expect(d.remedy).toMatch(/^[\x20-\x7e]+$/);
    }
  });

  it('names an alias explosion as such, without pointing at a line', () => {
    const bomb = CASES.find((c) => c.name === 'an alias explosion')?.text ?? '';
    const [d] = run(bomb).diagnostics;
    expect(d?.message).toBe(
      'the file is not valid YAML: its aliases expand to too many nodes (at most 100 alias expansions).',
    );
    expect(d?.line).toBeNull();
    expect(d?.remedy).not.toContain('at that line');
  });

  it('reports a file that is not UTF-8 and nothing else', () => {
    const result = validateLog({
      text: '',
      encoding: { utf16: false, line: 3 },
      latestDate: TODAY,
      pathExists: () => true,
    });
    expect(result.diagnostics.map((d) => [d.code, d.line])).toEqual([['encoding-invalid', 3]]);
    expect(result.counts).toBeNull();
    const utf16 = validateLog({
      text: '',
      encoding: { utf16: true, line: null },
      latestDate: TODAY,
      pathExists: () => true,
    });
    expect(utf16.diagnostics[0]?.message).toContain('UTF-16');
  });

  it('accepts a date after the local date as long as it is not after the latest date anywhere', () => {
    // R1 F3: TODAY is the latest date anywhere here; an entry logged on it passes even where the
    // local date is still the day before, and one day later fails.
    expect(summary(log([entry('TODO-1', { logged: TODAY })]))).toEqual([]);
    const [d] = run(log([entry('TODO-1', { logged: '2026-12-14' })])).diagnostics;
    expect(d?.message).toBe(
      '"logged" is 2026-12-14, which is after today\'s date anywhere (2026-12-13).',
    );
  });

  it('handles a blocked_by chain and a cycle of 20 000 entries without overflowing the stack', () => {
    const count = 20_000;
    const big = (cyclic: boolean) =>
      log(
        Array.from({ length: count }, (_, i) => {
          const next = i + 2 <= count ? i + 2 : cyclic ? 1 : null;
          return entry(`TODO-${i + 1}`, next === null ? {} : blocked(`[TODO-${next}]`));
        }),
        `version: 1\nnext_id: ${count + 1}\n`,
      );
    expect(summary(big(false))).toEqual([]);
    const cycle = run(big(true)).diagnostics;
    expect(cycle.map((d) => [d.code, d.entry])).toEqual([['blocked-by-cycle', 'TODO-1']]);
    expect(cycle[0]?.message).toContain('TODO-10 -> ... (20000 entries in all) -> TODO-1.');
  }, 60_000);

  it('gives every diagnostic a message and a remedy that end with punctuation', () => {
    const all = CASES.flatMap(({ text }) => run(text).diagnostics);
    for (const d of all) {
      expect(d.message).toMatch(/[.?]$/);
      expect(d.remedy).toMatch(/[.?]$/);
    }
  });

  it('covers every rule-3-and-later code at least once', () => {
    const seen = new Set(CASES.flatMap(({ expected }) => expected.map(([code]) => code)));
    const missing = [
      'entry-not-mapping',
      'entry-unknown-field',
      'entry-missing-field',
      'entry-misplaced-field',
      'entry-invalid-field',
      'id-invalid',
      'id-prefix-mismatch',
      'id-duplicate',
      'next-id-too-low',
      'blocked-by-invalid',
      'blocked-by-self',
      'blocked-by-duplicate',
      'blocked-by-unissued',
      'blocked-by-resolved',
      'blocked-by-wontfix',
      'blocked-by-cycle',
      'logged-invalid',
      'logged-future',
      'path-invalid',
      'path-missing',
    ].filter((code) => !seen.has(code as Code));
    expect(missing).toEqual([]);
  });
});
