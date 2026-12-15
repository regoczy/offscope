import * as prettier from 'prettier';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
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
    latestDate: TODAY,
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
  // R1 F2: a comment after the last entry at the column of the "-" stays after the list.
  {
    name: 'a comment after the last entry at the column of its "-"',
    before: `version: 1\nnext_id: 2\ntodos:\n${OLD('TODO-1')}  # more to come\n`,
    after: `version: 1\nnext_id: 3\ntodos:\n${OLD('TODO-1')}${newEntry('TODO-2')}  # more to come\n`,
    id: 'TODO-2',
  },
  {
    name: 'a blank line and a comment at the column of the "-" after the last entry',
    before: `version: 1\nnext_id: 2\ntodos:\n${OLD('TODO-1')}\n  # more to come\n`,
    after: `version: 1\nnext_id: 3\ntodos:\n${OLD('TODO-1')}${newEntry('TODO-2')}\n  # more to come\n`,
    id: 'TODO-2',
  },
  {
    name: 'a comment at the end of a files list',
    before: `version: 1\nnext_id: 2\ntodos:\n${OLD('TODO-1').replace('files: []', 'files:\n      - src/b.ts\n      # more to come')}`,
    after: `version: 1\nnext_id: 3\ntodos:\n${OLD('TODO-1').replace('files: []', 'files:\n      - src/b.ts\n      # more to come')}${newEntry('TODO-2')}`,
    id: 'TODO-2',
  },
  {
    name: 'a comment at the end of a block blocked_by list',
    before: `version: 1\nnext_id: 3\ntodos:\n${OLD('TODO-1')}${OLD('TODO-2').replace('status: open', 'status: blocked\n    blocked_by:\n      - TODO-1\n      # and maybe more\n    blocked_reason: Waits.')}`,
    after: `version: 1\nnext_id: 4\ntodos:\n${OLD('TODO-1')}${OLD('TODO-2').replace('status: open', 'status: blocked\n    blocked_by:\n      - TODO-1\n      # and maybe more\n    blocked_reason: Waits.')}${newEntry('TODO-3')}`,
    id: 'TODO-3',
  },
  // R1 F7: an empty todos value that is not on the key's line.
  {
    name: '"[]" on the line below "todos:"',
    before: 'version: 1\nnext_id: 1\ntodos:\n  []\n',
    after: `version: 1\nnext_id: 2\ntodos:\n${newEntry('TODO-1')}`,
  },
  {
    name: '"null" on the line below "todos:", with a comment on the key line',
    before: 'version: 1\nnext_id: 1\ntodos: # none yet\n  null\n',
    after: `version: 1\nnext_id: 2\ntodos: # none yet\n${newEntry('TODO-1')}`,
  },
  {
    name: '"[" on the key line and "]" on the next',
    before: 'version: 1\nnext_id: 1\ntodos: [\n]\n',
    after: `version: 1\nnext_id: 2\ntodos:\n${newEntry('TODO-1')}`,
  },
  {
    name: '"[]" below "todos:" without a final newline',
    before: 'version: 1\nnext_id: 1\ntodos:\n  []',
    after: `version: 1\nnext_id: 2\ntodos:\n${newEntry('TODO-1')}`.slice(0, -1),
  },
  // R1 F15: a document end marker is not part of the last entry.
  {
    name: 'a document end marker after the list',
    before: `version: 1\nnext_id: 2\ntodos:\n${OLD('TODO-1')}...\n# after the document\n`,
    after: `version: 1\nnext_id: 3\ntodos:\n${OLD('TODO-1')}${newEntry('TODO-2')}...\n# after the document\n`,
    id: 'TODO-2',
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

  it('refuses an empty todos value that shares its line with other text', () => {
    expect(() => addEntry('version: 1\nnext_id: 1\ntodos:\n  [] # odd\n', FIELDS, TODAY)).toThrow(
      LayoutError,
    );
  });

  it.each([
    ['yes', '"yes"'],
    ['On', '"On"'],
    ['12:30', '"12:30"'],
    ['1_000', '"1_000"'],
    ['2026-12-13', '"2026-12-13"'],
    ['plain words', 'plain words'],
  ])('quotes %j where a YAML 1.1 reader would not read text (R1 F20)', (title, written) => {
    const result = run(emptyLog(), { ...FIELDS, title, area: title });
    expect(result.text).toContain(`    title: ${written}\n`);
    expect(result.text).toContain(`    area: ${written}\n`);
    const asYaml11 = parse(result.text, { version: '1.1' }) as { todos: Record<string, unknown>[] };
    expect(asYaml11.todos[0]?.title).toBe(title);
    expect(result.text).toContain(`    logged: ${TODAY}\n`);
  });

  it.each(["it's 'a' \"x\": y", 'say "hi": now', "a: it's", '"quoted" start', "'single' start"])(
    'quotes %j as prettier does (R1 F19)',
    async (title) => {
      const result = run(emptyLog(), { ...FIELDS, title, files: [title.replace(/[:'" ]/g, '_')] });
      expect(await prettier.format(result.text, { parser: 'yaml' })).toBe(result.text);
    },
  );

  it('writes free text with a control character double-quoted, so that it reads back (R1 F19)', () => {
    const finding = 'Output was \u001b[31mred\u001b[0m.';
    const result = run(emptyLog(), { ...FIELDS, finding });
    expect(result.text).toContain('    finding: "Output was \\e[31mred\\e[0m."\n');
  });

  it('keeps unknown input fields, so that check reports them', () => {
    const result = addEntry(emptyLog(), { ...FIELDS, priority: 'high' }, TODAY);
    expect(result.text).toMatch(/ {4}logged: 2026-12-13\n {4}priority: high\n$/);
  });
});

describe('emptyLog', () => {
  it('is ASCII only, so that a new log survives any console encoding (TODO-17)', () => {
    expect(emptyLog()).toMatch(/^[\x20-\x7e\n]*$/);
  });
});
