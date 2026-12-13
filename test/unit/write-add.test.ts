import { describe, expect, it } from 'vitest';
import { checkLog } from '../../src/core/check';
import { parseLog } from '../../src/core/document';
import { emptyLog } from '../../src/core/template';
import { addEntry } from '../../src/write/add';
import { LayoutError } from '../../src/write/layout';

const TODAY = '2026-12-13';

const FIELDS = {
  title: 'Retry policy is duplicated',
  type: 'improvement',
  status: 'open',
  severity: 'low',
  area: 'api',
  files: ['src/a.ts'],
  finding: 'The same constants are defined twice.',
  trigger: 'When either client is touched.',
};

/** The serialised FIELDS entry, with its `-` at `dash` and nested lists indented or not. */
function newEntry(id: string, dash = 2, indentSeq = true): string {
  const pad = ' '.repeat(dash);
  return [
    `${pad}- id: ${id}`,
    `${pad}  title: Retry policy is duplicated`,
    `${pad}  type: improvement`,
    `${pad}  status: open`,
    `${pad}  severity: low`,
    `${pad}  area: api`,
    `${pad}  files:`,
    `${pad}  ${indentSeq ? '  ' : ''}- src/a.ts`,
    `${pad}  finding: >-`,
    `${pad}    The same constants are defined twice.`,
    `${pad}  trigger: >-`,
    `${pad}    When either client is touched.`,
    `${pad}  logged: ${TODAY}`,
    '',
  ].join('\n');
}

const OLD = (id: string, pad = '  ') =>
  [
    `${pad}- id: ${id}`,
    `${pad}  title: Old finding`,
    `${pad}  type: bug`,
    `${pad}  status: open`,
    `${pad}  severity: high`,
    `${pad}  area: web`,
    `${pad}  files: []`,
    `${pad}  finding: >`,
    `${pad}    Hand-written,`,
    `${pad}    folded by hand.`,
    `${pad}  trigger: Soon.`,
    `${pad}  logged: 2026-12-01`,
    '',
  ].join('\n');

const crlf = (text: string) => text.replace(/\n/g, '\r\n');

/** Runs addEntry and checks what the CLI checks before it writes: the value and the rules. */
function run(text: string, fields: Record<string, unknown> = FIELDS) {
  const result = addEntry(text, fields, TODAY);
  const parsed = parseLog(result.text);
  expect(parsed.ok && parsed.value).toEqual(result.expected);
  const check = checkLog({
    text: result.text,
    today: TODAY,
    pathExists: () => true,
    base: { kind: 'skipped', ref: null, reason: 'test' },
  });
  expect(check.diagnostics).toEqual([]);
  return result;
}

const GOLDEN: { name: string; before: string; after: string; id?: string }[] = [
  {
    name: 'first entry into the log init writes',
    before: emptyLog(),
    after: emptyLog()
      .replace('next_id: 1', 'next_id: 2')
      .replace('todos: []\n', `todos:\n${newEntry('TODO-1')}`),
  },
  {
    name: 'a bare "todos:"',
    before: 'version: 1\nnext_id: 1\ntodos:\n',
    after: `version: 1\nnext_id: 2\ntodos:\n${newEntry('TODO-1')}`,
  },
  {
    name: '"todos: ~" with a comment, keeping the comment',
    before: 'version: 1\nnext_id: 4\ntodos: ~ # all clear\n',
    after: `version: 1\nnext_id: 5\ntodos: # all clear\n${newEntry('TODO-4')}`,
    id: 'TODO-4',
  },
  {
    name: '"todos: []" followed by another key',
    before: 'version: 1\ntodos: [ ]\nnext_id: 1\n',
    after: `version: 1\ntodos:\n${newEntry('TODO-1')}next_id: 2\n`,
  },
  {
    name: 'entries without blank lines between them',
    before: `version: 1\nnext_id: 3\ntodos:\n${OLD('TODO-1')}${OLD('TODO-2')}`,
    after: `version: 1\nnext_id: 4\ntodos:\n${OLD('TODO-1')}${OLD('TODO-2')}${newEntry('TODO-3')}`,
    id: 'TODO-3',
  },
  {
    name: 'entries separated by a blank line',
    before: `version: 1\nnext_id: 3\ntodos:\n${OLD('TODO-1')}\n${OLD('TODO-2')}`,
    after: `version: 1\nnext_id: 4\ntodos:\n${OLD('TODO-1')}\n${OLD('TODO-2')}\n${newEntry('TODO-3')}`,
    id: 'TODO-3',
  },
  {
    name: 'a list that is not indented under its key',
    before: `version: 1\nnext_id: 2\ntodos:\n${OLD('TODO-1', '').replace('files: []', 'files:\n  - src/b.ts')}`,
    after: `version: 1\nnext_id: 3\ntodos:\n${OLD('TODO-1', '').replace('files: []', 'files:\n  - src/b.ts')}${newEntry('TODO-2', 0, false)}`,
    id: 'TODO-2',
  },
  {
    name: 'comments between entries and after the list',
    before: `# header\nversion: 1 # v\nnext_id: 3 # keep\ntodos:\n${OLD('TODO-1')}  # about the next one\n${OLD('TODO-2').replace('  logged', '    # inside\n    logged')}\n# end of file\n`,
    after: `# header\nversion: 1 # v\nnext_id: 4 # keep\ntodos:\n${OLD('TODO-1')}  # about the next one\n${OLD('TODO-2').replace('  logged', '    # inside\n    logged')}${newEntry('TODO-3')}\n# end of file\n`,
    id: 'TODO-3',
  },
  {
    name: 'a file without a final newline',
    before: `version: 1\nnext_id: 2\ntodos:\n${OLD('TODO-1')}`.slice(0, -1),
    after: `version: 1\nnext_id: 3\ntodos:\n${OLD('TODO-1')}${newEntry('TODO-2')}`.slice(0, -1),
    id: 'TODO-2',
  },
  {
    name: 'an empty log without a final newline',
    before: 'version: 1\nnext_id: 1\ntodos: []',
    after: `version: 1\nnext_id: 2\ntodos:\n${newEntry('TODO-1')}`.slice(0, -1),
  },
  {
    name: 'a byte order mark',
    before: '\uFEFFversion: 1\nnext_id: 1\ntodos: []\n',
    after: `\uFEFFversion: 1\nnext_id: 2\ntodos:\n${newEntry('TODO-1')}`,
  },
  {
    name: 'a custom id prefix',
    before: 'version: 1\nid_prefix: BUG\nnext_id: 7\ntodos: []\n',
    after: `version: 1\nid_prefix: BUG\nnext_id: 8\ntodos:\n${newEntry('BUG-7')}`,
    id: 'BUG-7',
  },
];

describe('addEntry', () => {
  for (const variant of ['LF', 'CRLF'] as const) {
    const convert = variant === 'LF' ? (t: string) => t : crlf;
    it.each(GOLDEN)(`$name (${variant})`, ({ before, after, id }) => {
      const result = run(convert(before));
      expect(result.text).toBe(convert(after));
      expect(result.id).toBe(id ?? 'TODO-1');
    });
  }

  it('writes the fields in the order of the format, status-dependent ones after status', () => {
    const before = `version: 1\nnext_id: 2\ntodos:\n${OLD('TODO-1')}`;
    const result = run(before, {
      notes: 'Later.',
      trigger: 'When touched.',
      finding: 'Two.',
      files: [],
      area: 'api',
      severity: 'low',
      blocked_reason: 'Waits.',
      status: 'blocked',
      blocked_by: ['TODO-1'],
      type: 'bug',
      title: 'Ordered',
    });
    const keys = result.text
      .slice(before.length)
      .split('\n')
      .map((l) => /^ {2}(?:- | {2})([a-z_]+):/.exec(l)?.[1])
      .filter(Boolean);
    expect(keys).toEqual([
      'id',
      'title',
      'type',
      'status',
      'blocked_by',
      'blocked_reason',
      'severity',
      'area',
      'files',
      'finding',
      'trigger',
      'notes',
      'logged',
    ]);
  });

  it.each([
    ['a colon and quotes', 'Fix "x": then y'],
    ['a number', '123'],
    ['a boolean word', 'true'],
    ['a leading dash', '- not a list'],
    ['a hash', 'C# and #tags'],
    ['a leading quote', "'quoted' start"],
    ['non-ASCII', 'Árvíztűrő tükörfúrógép \u202e'],
    ['a very long title', 'word '.repeat(40).trim()],
  ])('round-trips a title with %s', (_name, title) => {
    const result = run(emptyLog(), { ...FIELDS, title });
    expect(result.text).not.toMatch(/title: .*\n {6}\S/); // never folded over lines
  });

  it.each([
    ['plain text', 'It is off.'],
    ['a colon, a hash and quotes', 'Key: "value" # not a comment'],
    ['a leading dash', '- starts like a list'],
    ['line breaks', 'Line one\nLine two'],
    ['a blank line and indentation', 'Para one\n\n  indented code\nback'],
    ['a long unbreakable word', `See https://example.com/${'x'.repeat(100)} for details.`],
    ['double spaces', 'Two  spaces  between words that could be folded at the end of a line'],
  ])('round-trips a free-text field with %s', (_name, finding) => {
    const result = run(emptyLog(), { ...FIELDS, finding });
    expect(result.text).toMatch(/finding: [>|]-?/);
  });

  it('folds free text at 80 columns', () => {
    const finding = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
    const result = run(emptyLog(), { ...FIELDS, finding });
    const lines = result.text.slice(emptyLog().indexOf('todos')).split('\n');
    expect(lines).toContain('    finding: >-');
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(80);
    expect(lines.filter((l) => l.startsWith('      word')).length).toBeGreaterThan(3);
  });

  it('refuses a non-empty flow list and a flow-style file', () => {
    expect(() =>
      addEntry('version: 1\nnext_id: 2\ntodos: [{id: TODO-1}]\n', FIELDS, TODAY),
    ).toThrow(LayoutError);
    expect(() => addEntry('{version: 1, next_id: 1, todos: []}\n', FIELDS, TODAY)).toThrow(
      LayoutError,
    );
  });

  it('keeps unknown input fields, so that check reports them', () => {
    const result = addEntry(emptyLog(), { ...FIELDS, priority: 'high' }, TODAY);
    expect(result.text).toMatch(/ {4}logged: 2026-12-13\n {4}priority: high\n$/);
  });
});
