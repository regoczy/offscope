import { describe, expect, it } from 'vitest';
import { checkLog } from '../../src/core/check';
import { parseLog } from '../../src/core/document';
import { LayoutError } from '../../src/write/layout';
import { addEntry } from '../../src/write/add';
import { resolveEntries } from '../../src/write/resolve';

const NEW_FIELDS = {
  title: 'New',
  type: 'bug',
  status: 'open',
  severity: 'low',
  area: 'web',
  files: [],
  finding: 'F.',
  trigger: 'T.',
};

const TODAY = '2026-12-13';

/** An open entry in block style; `extra` replaces its status line. */
const E = (id: string, status = '    status: open\n', pad = '  ') =>
  [
    `${pad}- id: ${id}`,
    `${pad}  title: Finding ${id}`,
    `${pad}  type: bug`,
    status.replace(/^ {4}/gm, `${pad}  `).replace(/\n$/, ''),
    `${pad}  severity: low`,
    `${pad}  area: web`,
    `${pad}  files: []`,
    `${pad}  finding: >-`,
    `${pad}    Something is off.`,
    `${pad}  trigger: When touched.`,
    `${pad}  logged: 2026-12-01`,
    '',
  ].join('\n');

const BLOCKED = (refs: string, reason = 'Waits.') =>
  `    status: blocked\n    blocked_by:\n${refs
    .split(',')
    .map((r) => `      - ${r}\n`)
    .join('')}    blocked_reason: ${reason}\n`;

const LOG = (body: string, nextId = 10) => `version: 1\nnext_id: ${nextId}\ntodos:\n${body}`;

const crlf = (text: string) => text.replace(/\n/g, '\r\n');

function run(text: string, ids: string[]) {
  const result = resolveEntries(text, ids);
  const parsed = parseLog(result.text);
  expect(parsed.ok && parsed.value).toEqual(result.expected);
  const check = checkLog({
    text: result.text,
    latestDate: TODAY,
    pathExists: () => true,
    base: { kind: 'skipped', ref: null, reason: 'test' },
  });
  expect(check.errors).toBe(0);
  return result;
}

const GOLDEN: { name: string; ids: string[]; before: string; after: string }[] = [
  {
    name: 'the middle entry, no blank lines',
    ids: ['TODO-2'],
    before: LOG(E('TODO-1') + E('TODO-2') + E('TODO-3')),
    after: LOG(E('TODO-1') + E('TODO-3')),
  },
  {
    name: 'the middle entry between blank lines',
    ids: ['TODO-2'],
    before: LOG(`${E('TODO-1')}\n${E('TODO-2')}\n${E('TODO-3')}`),
    after: LOG(`${E('TODO-1')}\n${E('TODO-3')}`),
  },
  {
    name: 'the first entry between blank lines',
    ids: ['TODO-1'],
    before: LOG(`${E('TODO-1')}\n${E('TODO-2')}\n${E('TODO-3')}`),
    after: LOG(`${E('TODO-2')}\n${E('TODO-3')}`),
  },
  {
    name: 'the last entry between blank lines',
    ids: ['TODO-3'],
    before: LOG(`${E('TODO-1')}\n${E('TODO-2')}\n${E('TODO-3')}`),
    after: LOG(`${E('TODO-1')}\n${E('TODO-2')}`),
  },
  {
    name: 'two adjacent entries',
    ids: ['TODO-3', 'TODO-2'],
    before: LOG(`${E('TODO-1')}\n${E('TODO-2')}\n${E('TODO-3')}\n${E('TODO-4')}`),
    after: LOG(`${E('TODO-1')}\n${E('TODO-4')}`),
  },
  {
    name: 'every entry',
    ids: ['TODO-1', 'TODO-2'],
    before: LOG(`${E('TODO-1')}\n${E('TODO-2')}`),
    after: LOG('').replace('todos:\n', 'todos: []\n'),
  },
  {
    name: 'every entry, keeping a comment on the todos line',
    ids: ['TODO-1'],
    before: LOG(E('TODO-1')).replace('todos:', 'todos: # findings'),
    after: 'version: 1\nnext_id: 10\ntodos: [] # findings\n',
  },
  {
    name: 'an entry with comments inside, keeping the comments around it',
    ids: ['TODO-2'],
    before: LOG(
      `${E('TODO-1')}\n  # about TODO-2\n${E('TODO-2').replace('    logged', '    # inside\n    logged')}    # trailing, inside\n\n${E('TODO-3')}\n# end\n`,
    ),
    after: LOG(`${E('TODO-1')}\n  # about TODO-2\n\n${E('TODO-3')}\n# end\n`),
  },
  {
    name: 'the last entry of a file without a final newline',
    ids: ['TODO-2'],
    before: LOG(E('TODO-1') + E('TODO-2')).slice(0, -1),
    after: LOG(E('TODO-1')).slice(0, -1),
  },
  {
    name: 'a hand-styled entry with ">" scalars and flow mappings',
    ids: ['TODO-1'],
    before: LOG(
      `  - {id: TODO-1, title: Flow, type: bug, status: open, severity: low, area: x, files: [], finding: F, trigger: T, logged: 2026-12-01}\n${E('TODO-2').replace('>-', '>')}`,
    ),
    after: LOG(E('TODO-2').replace('>-', '>')),
  },
  {
    name: 'an entry of a list that is not indented under its key',
    ids: ['TODO-1'],
    before: LOG(E('TODO-1', undefined, '') + E('TODO-2', undefined, '')),
    after: LOG(E('TODO-2', undefined, '')),
  },
  {
    name: 'a blocker: the entry becomes open and loses blocked_by and blocked_reason',
    ids: ['TODO-1'],
    before: LOG(E('TODO-1') + E('TODO-2', BLOCKED('TODO-1'))),
    after: LOG(E('TODO-2')),
  },
  {
    name: 'one of two blockers, in a block list',
    ids: ['TODO-1'],
    before: LOG(E('TODO-1') + E('TODO-3') + E('TODO-2', BLOCKED('TODO-1,TODO-3'))),
    after: LOG(E('TODO-3') + E('TODO-2', BLOCKED('TODO-3'))),
  },
  {
    name: 'one of two blockers, in a flow list',
    ids: ['TODO-3'],
    before: LOG(
      E('TODO-1') +
        E('TODO-3') +
        E(
          'TODO-2',
          '    status: blocked\n    blocked_by: [ TODO-1 ,TODO-3 ] # both\n    blocked_reason: Waits.\n',
        ),
    ),
    after: LOG(
      E('TODO-1') +
        E(
          'TODO-2',
          '    status: blocked\n    blocked_by: [TODO-1] # both\n    blocked_reason: Waits.\n',
        ),
    ),
  },
  {
    name: 'both blockers at once, and every entry that waited on them (cascade)',
    ids: ['TODO-1', 'TODO-3'],
    before: LOG(
      E('TODO-1') +
        E('TODO-3') +
        E('TODO-2', BLOCKED('TODO-1,TODO-3', '>-\n      Folded\n      reason.')) +
        E(
          'TODO-4',
          '    status: blocked\n    blocked_by: [TODO-3]\n    blocked_reason: |\n      Literal.\n',
        ) +
        E('TODO-5', BLOCKED('TODO-4')),
    ),
    after: LOG(E('TODO-2') + E('TODO-4') + E('TODO-5', BLOCKED('TODO-4'))),
  },
  {
    name: 'a quoted status and a non-indented blocked_by list',
    ids: ['TODO-1'],
    before: LOG(
      E('TODO-1') +
        E(
          'TODO-2',
          '    status: "blocked"\n    blocked_by:\n    - TODO-1\n    blocked_reason: W.\n',
        ),
    ),
    after: LOG(E('TODO-2')),
  },
  // R1 F2 and F15: what follows the last entry stays after the list.
  {
    name: 'the last entry, followed by a comment at the column of its "-"',
    ids: ['TODO-2'],
    before: LOG(`${E('TODO-1')}${E('TODO-2')}  # more to come\n`),
    after: LOG(`${E('TODO-1')}  # more to come\n`),
  },
  {
    name: 'the last entry before a document end marker',
    ids: ['TODO-2'],
    before: LOG(`${E('TODO-1')}${E('TODO-2')}...\n`),
    after: LOG(`${E('TODO-1')}...\n`),
  },
  // R1 F16: blank lines when a kept comment sits between deleted entries.
  {
    name: 'three entries, a comment between the first two (one blank line between entries)',
    ids: ['TODO-1', 'TODO-2', 'TODO-3'],
    before: LOG(`${E('TODO-1')}\n# about TODO-2\n${E('TODO-2')}\n${E('TODO-3')}\n${E('TODO-4')}`),
    after: LOG(`# about TODO-2\n\n${E('TODO-4')}`),
  },
  {
    name: 'three entries, a comment between the first two (two blank lines between entries)',
    ids: ['TODO-1', 'TODO-2', 'TODO-3'],
    before: LOG(
      `${E('TODO-1')}\n\n# about TODO-2\n${E('TODO-2')}\n\n${E('TODO-3')}\n\n${E('TODO-4')}`,
    ),
    after: LOG(`# about TODO-2\n\n\n${E('TODO-4')}`),
  },
  {
    name: 'every entry of a file without a final newline, a comment between them',
    ids: ['TODO-1', 'TODO-2'],
    before: LOG(`${E('TODO-1')}\n# about TODO-2\n${E('TODO-2')}`).slice(0, -1),
    after: 'version: 1\nnext_id: 10\ntodos: []\n# about TODO-2',
  },
  {
    name: 'a wontfix entry',
    ids: ['TODO-1'],
    before: LOG(E('TODO-1', '    status: wontfix\n    resolution: Tolerated.\n') + E('TODO-2')),
    after: LOG(E('TODO-2')),
  },
];

describe('resolveEntries', () => {
  for (const variant of ['LF', 'CRLF'] as const) {
    const convert = variant === 'LF' ? (t: string) => t : crlf;
    it.each(GOLDEN)(`$name (${variant})`, ({ before, after, ids }) => {
      expect(run(convert(before), ids).text).toBe(convert(after));
    });
  }

  it('reports what changed', () => {
    const result = run(
      LOG(
        E('TODO-1') +
          E('TODO-3') +
          E('TODO-2', BLOCKED('TODO-1')) +
          E('TODO-4', BLOCKED('TODO-1,TODO-3')),
      ),
      ['TODO-1'],
    );
    expect(result.changes).toEqual([
      { kind: 'resolved', id: 'TODO-1', title: 'Finding TODO-1', status: 'open' },
      { kind: 'unblocked', id: 'TODO-2', removed: ['TODO-1'] },
      { kind: 'still-blocked', id: 'TODO-4', removed: ['TODO-1'], remaining: ['TODO-3'] },
    ]);
  });

  it('leaves a log that add can extend after the last entry was resolved (R1 F2)', () => {
    for (const comment of ['  # about TODO-2\n', '\n  # about TODO-2\n']) {
      const before = LOG(`${E('TODO-1')}${comment}${E('TODO-2')}`);
      const resolved = run(before, ['TODO-2']).text;
      const added = addEntry(resolved, NEW_FIELDS, TODAY);
      expect(added.text.indexOf('id: TODO-10')).toBeLessThan(added.text.indexOf('# about TODO-2'));
      expect(parseLog(added.text).ok).toBe(true);
    }
  });

  it('refuses edits that cannot be made line by line', () => {
    const onDashLine = LOG(
      E('TODO-1') +
        '  - blocked_by: [TODO-1]\n    id: TODO-2\n    title: T\n    type: bug\n    status: blocked\n    blocked_reason: W.\n    severity: low\n    area: x\n    files: []\n    finding: F\n    trigger: T\n    logged: 2026-12-01\n',
    );
    expect(() => resolveEntries(onDashLine, ['TODO-1'])).toThrow(LayoutError);
    const flowEntry = LOG(
      E('TODO-1') +
        '  - {id: TODO-2, title: T, type: bug, status: blocked, blocked_by: [TODO-1], blocked_reason: W, severity: low, area: x, files: [], finding: F, trigger: T, logged: 2026-12-01}\n',
    );
    expect(() => resolveEntries(flowEntry, ['TODO-1'])).toThrow(LayoutError);
    const flowList = 'version: 1\nnext_id: 3\ntodos: [{id: TODO-1}, {id: TODO-2}]\n';
    expect(() => resolveEntries(flowList, ['TODO-1'])).toThrow(LayoutError);
  });
});
