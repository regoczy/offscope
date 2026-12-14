// The history reader (src/core/history.ts) on synthetic commit lists, without git.
import { describe, expect, it } from 'vitest';
import { selectResolved } from '../../src/core/filter';
import {
  buildHistory,
  daysBetween,
  newVersionCache,
  readVersion,
  readWholeVersion,
} from '../../src/core/history';
import type { HistoryCommit, HistoryInput, LenientVersion } from '../../src/core/history';
import { describeResolved, historyNotes, medianDaysOpen } from '../../src/core/resolved';

/** A log version with entries given as `TODO-1` or `TODO-1:title`. */
function log(...ids: string[]): string {
  const entries = ids.map((spec) => {
    const [id = '', title = `Title of ${id}`] = spec.split(':');
    return `  - id: ${id}\n    title: ${title}\n    logged: 2026-12-01\n`;
  });
  return `version: 1\nnext_id: 99\ntodos:${entries.length === 0 ? ' []' : ''}\n${entries.join('')}`;
}

interface Step {
  hash: string;
  parents?: string[];
  /** The text of the log in this commit; null when the file is absent. */
  text: string | null;
  date?: string;
}

/**
 * History input from commits given oldest first. Each version key is the commit's hash; a parent
 * that is not among the steps lacks the file.
 */
function input(steps: Step[], current: string | null = null, complete = true): HistoryInput {
  const versions = new Map<string, LenientVersion | null>();
  const known = new Map<string, Step>();
  const cache = newVersionCache();
  for (const step of steps) {
    known.set(step.hash, step);
    if (step.text !== null) versions.set(step.hash, readVersion(step.text, cache));
  }
  const keyOf = (hash: string) => {
    const step = known.get(hash);
    return step && step.text !== null ? hash : null;
  };
  const commits: HistoryCommit[] = steps.map((step, i) => ({
    hash: step.hash,
    short: step.hash.slice(0, 7),
    date: step.date ?? `2026-12-${String(i + 1).padStart(2, '0')}`,
    subject: `commit ${step.hash}`,
    version: step.text === null ? null : step.hash,
    parents: (step.parents ?? (i === 0 ? [] : [steps[i - 1]?.hash ?? ''])).map(keyOf),
  }));
  const last = steps.at(-1);
  const head = last ? keyOf(last.hash) : null;
  const currentText = current ?? last?.text ?? null;
  return {
    commits,
    versions,
    head,
    current: currentText === null ? null : readVersion(currentText),
    complete,
  };
}

const resolvedIds = (i: HistoryInput) => buildHistory(i).resolved.map((e) => e.id);

describe('readVersion', () => {
  it('reads a v1 log and keeps the known fields of each entry', () => {
    const version = readVersion(log('TODO-1', 'TODO-2'));
    expect([...(version?.entries.keys() ?? [])]).toEqual(['TODO-1', 'TODO-2']);
    expect(version?.entries.get('TODO-1')).toEqual({
      id: 'TODO-1',
      title: 'Title of TODO-1',
      logged: '2026-12-01',
    });
  });

  it('reads a version that predates offscope or would fail check', () => {
    const old = `# Next unused id: TODO-3
todos:
  - id: TODO-1
    title: Old entry
    severity: urgent
    files: [a.ts, 7, b.ts]
    finding: 12
    extra: kept out
  - id: TODO-1
    title: A duplicate (the first counts)
  - id: not an id
  - just text
`;
    const version = readVersion(old);
    expect([...(version?.entries.values() ?? [])]).toEqual([
      { id: 'TODO-1', title: 'Old entry', severity: 'urgent', files: ['a.ts', 'b.ts'] },
    ]);
  });

  it('reads duplicate keys, a byte order mark and a null list', () => {
    expect(readVersion(`${String.fromCodePoint(0xfeff)}todos:\n`)?.entries.size).toBe(0);
    expect(readVersion('todos: []\ntodos: []\n')?.entries.size).toBe(0);
  });

  it('is null for what is not a log', () => {
    for (const text of [
      '',
      'todos: [',
      '- a\n- b\n',
      'version: 1\n',
      'todos: {}\n',
      'todos: 3\n',
    ]) {
      expect(readVersion(text)).toBeNull();
    }
    const bomb = `a: &a [x, x, x, x, x, x, x, x, x, x]
b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]
c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]
todos: [*c, *c, *c, *c, *c, *c, *c, *c, *c, *c]
`;
    expect(readVersion(bomb)).toBeNull();
  });
});

describe('buildHistory', () => {
  it('derives logged and resolved commits on a linear history', () => {
    const history = buildHistory(
      input([
        { hash: 'a1', text: log('TODO-1', 'TODO-2') },
        { hash: 'b2', text: log('TODO-1', 'TODO-2', 'TODO-3') },
        { hash: 'c3', text: log('TODO-2', 'TODO-3') },
        { hash: 'd4', text: log('TODO-3') },
      ]),
    );
    expect(history.commits).toBe(4);
    expect(history.skipped).toBe(0);
    expect(history.resolved.map((e) => [e.id, e.resolved_by.hash, e.logged_by?.hash])).toEqual([
      ['TODO-2', 'd4', 'a1'],
      ['TODO-1', 'c3', 'a1'],
    ]);
    expect(history.resolved[0]).toMatchObject({
      title: 'Title of TODO-2',
      resolved: '2026-12-04',
      days_open: 3,
    });
    expect(history.lookup('TODO-3')).toMatchObject({
      state: 'in-log',
      entry: { id: 'TODO-3', logged_by: { hash: 'b2' } },
    });
    expect(history.lookup('TODO-9')).toEqual({ id: 'TODO-9', state: 'unknown', entry: null });
  });

  it('attributes an add and a resolve in one commit to that commit', () => {
    const history = buildHistory(
      input([
        { hash: 'a1', text: log('TODO-1') },
        { hash: 'b2', text: log('TODO-2') },
      ]),
    );
    expect(history.resolved.map((e) => [e.id, e.resolved_by.hash])).toEqual([['TODO-1', 'b2']]);
    expect(history.lookup('TODO-2').entry?.logged_by?.hash).toBe('b2');
  });

  it('keeps the last content before the removal', () => {
    const history = buildHistory(
      input([
        { hash: 'a1', text: log('TODO-1:First title') },
        { hash: 'b2', text: log('TODO-1:Second title') },
        { hash: 'c3', text: log() },
      ]),
    );
    expect(history.resolved[0]?.title).toBe('Second title');
  });

  it('attributes a resolve on a branch to the branch commit, not the merge', () => {
    // a1 -> m2 (adds TODO-3) -------- m4 (merge)
    //    \-> b3 (resolves TODO-1) --/
    const history = buildHistory(
      input([
        { hash: 'a1', text: log('TODO-1', 'TODO-2') },
        { hash: 'm2', parents: ['a1'], text: log('TODO-1', 'TODO-2', 'TODO-3') },
        { hash: 'b3', parents: ['a1'], text: log('TODO-2') },
        { hash: 'm4', parents: ['m2', 'b3'], text: log('TODO-2', 'TODO-3') },
      ]),
    );
    expect(history.resolved.map((e) => [e.id, e.resolved_by.hash])).toEqual([['TODO-1', 'b3']]);
    expect(history.lookup('TODO-3').entry?.logged_by?.hash).toBe('m2');
  });

  it('attributes a change made in the merge itself to the merge', () => {
    const history = buildHistory(
      input([
        { hash: 'a1', text: log('TODO-1', 'TODO-2') },
        { hash: 'm2', parents: ['a1'], text: log('TODO-1', 'TODO-2', 'TODO-3') },
        { hash: 'b3', parents: ['a1'], text: log('TODO-1', 'TODO-2', 'TODO-4') },
        { hash: 'm4', parents: ['m2', 'b3'], text: log('TODO-1', 'TODO-3', 'TODO-4', 'TODO-5') },
      ]),
    );
    expect(history.resolved.map((e) => [e.id, e.resolved_by.hash])).toEqual([['TODO-2', 'm4']]);
    expect(history.lookup('TODO-4').entry?.logged_by?.hash).toBe('b3');
    expect(history.lookup('TODO-5').entry?.logged_by?.hash).toBe('m4');
  });

  it('ignores a merge parent that lacks the file', () => {
    const history = buildHistory(
      input([
        { hash: 'a1', text: log('TODO-1', 'TODO-2') },
        { hash: 'm2', parents: ['a1', 'unrelated'], text: log('TODO-2') },
      ]),
    );
    expect(history.resolved.map((e) => [e.id, e.resolved_by.hash])).toEqual([['TODO-1', 'm2']]);
  });

  it('does not list an id that came back; resolved again, it has the last removal', () => {
    const steps: Step[] = [
      { hash: 'a1', text: log('TODO-1', 'TODO-2') },
      { hash: 'b2', text: log('TODO-2') },
      { hash: 'c3', text: log('TODO-1', 'TODO-2') },
    ];
    expect(resolvedIds(input(steps))).toEqual([]);
    const again = buildHistory(input([...steps, { hash: 'd4', text: log('TODO-2') }]));
    expect(again.resolved.map((e) => [e.id, e.resolved_by.hash, e.logged_by?.hash])).toEqual([
      ['TODO-1', 'd4', 'a1'],
    ]);
  });

  it('skips and counts an unreadable version; later commits compare with the one before', () => {
    const history = buildHistory(
      input([
        { hash: 'a1', text: log('TODO-1', 'TODO-2') },
        { hash: 'b2', text: 'todos: [' },
        { hash: 'c3', text: log('TODO-2') },
      ]),
    );
    expect(history.skipped).toBe(1);
    expect(history.resolved.map((e) => [e.id, e.resolved_by.hash])).toEqual([['TODO-1', 'c3']]);
    expect(history.lookup('TODO-2').entry?.logged_by?.hash).toBe('a1');
  });

  it('counts a version that could not be read (not UTF-8) as skipped', () => {
    const steps = input([
      { hash: 'a1', text: log('TODO-1') },
      { hash: 'b2', text: log() },
    ]);
    const versions = new Map(steps.versions);
    versions.set('b2', null);
    const history = buildHistory({ ...steps, versions, current: readVersion(log()) });
    expect(history.skipped).toBe(1);
    expect(history.resolved).toEqual([]);
  });

  it('counts deleting the file as removing its entries', () => {
    const history = buildHistory(
      input(
        [
          { hash: 'a1', text: log('TODO-1') },
          { hash: 'b2', text: null },
        ],
        log(),
      ),
    );
    expect(history.resolved.map((e) => [e.id, e.resolved_by.hash])).toEqual([['TODO-1', 'b2']]);
  });

  it('separates entries removed only in the working tree (uncommitted)', () => {
    const history = buildHistory(
      input(
        [
          { hash: 'a1', text: log('TODO-1', 'TODO-2') },
          { hash: 'b2', text: log('TODO-1') },
        ],
        log(),
      ),
    );
    expect(history.resolved.map((e) => e.id)).toEqual(['TODO-2']);
    expect(history.lookup('TODO-1')).toMatchObject({
      state: 'uncommitted',
      entry: { id: 'TODO-1', logged_by: { hash: 'a1' } },
    });
  });

  it('treats an entry added only in the working tree as in the log, not committed', () => {
    const history = buildHistory(
      input([{ hash: 'a1', text: log('TODO-1') }], log('TODO-1', 'TODO-2')),
    );
    expect(history.lookup('TODO-2')).toMatchObject({ state: 'in-log', entry: { logged_by: null } });
  });

  it('sorts newest resolved first: date, then commit order, then position in the log', () => {
    const history = buildHistory(
      input([
        { hash: 'a1', text: log('TODO-1', 'TODO-2', 'TODO-3', 'TODO-4'), date: '2026-12-01' },
        { hash: 'b2', text: log('TODO-1', 'TODO-4'), date: '2026-12-09' },
        // Committed later, but authored earlier (a rebase, or a branch merged later).
        { hash: 'c3', text: log('TODO-4'), date: '2026-12-05' },
        { hash: 'd4', text: log(), date: '2026-12-09' },
      ]),
    );
    expect(history.resolved.map((e) => e.id)).toEqual(['TODO-4', 'TODO-2', 'TODO-3', 'TODO-1']);
  });

  it('counts days open from logged, else from the logging commit', () => {
    const noDate = `todos:\n  - id: TODO-1\n  - id: TODO-2\n    logged: 2026-02-30\n`;
    const history = buildHistory(
      input([
        { hash: 'a1', text: noDate, date: '2026-11-28' },
        { hash: 'b2', text: log(), date: '2026-12-03' },
      ]),
    );
    expect(history.resolved.map((e) => [e.id, e.days_open])).toEqual([
      ['TODO-1', 5],
      ['TODO-2', 5],
    ]);
  });

  it('counts versions missing from a partial clone apart from unreadable ones', () => {
    const steps = input([
      { hash: 'a1', text: log('TODO-1', 'TODO-2') },
      { hash: 'b2', text: log('TODO-2') },
      { hash: 'c3', text: 'todos: [' },
      { hash: 'd4', text: log() },
    ]);
    const versions = new Map(steps.versions);
    versions.delete('a1');
    versions.delete('b2');
    const history = buildHistory({ ...steps, versions, missing: new Set(['a1', 'b2']) });
    expect(history.missing).toBe(2);
    expect(history.skipped).toBe(1);
    expect(history.complete).toBe(false);
    // Nothing is known before d4: no entry can be attributed to a commit whose version is missing.
    expect(history.resolved).toEqual([]);
  });

  it('counts the entries of the first commit of a shallow clone as logged there', () => {
    const steps = input(
      [
        { hash: 'a1', text: log('TODO-1') },
        { hash: 'b2', text: log() },
      ],
      null,
      false,
    );
    const history = buildHistory(steps);
    expect(history.complete).toBe(false);
    expect(history.resolved[0]?.logged_by?.hash).toBe('a1');
  });

  it('is empty without commits', () => {
    const history = buildHistory({
      commits: [],
      versions: new Map(),
      head: null,
      current: readVersion(log('TODO-1')),
      complete: true,
    });
    expect(history.resolved).toEqual([]);
    expect(history.lookup('TODO-1')).toMatchObject({ state: 'in-log', entry: { logged_by: null } });
  });
});

describe('helpers', () => {
  it('counts days between calendar dates', () => {
    expect(daysBetween('2026-12-01', '2026-12-01')).toBe(0);
    expect(daysBetween('2026-02-27', '2026-03-01')).toBe(2);
    expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1);
    expect(daysBetween('2026-12-02', '2026-12-01')).toBe(-1);
  });

  it('takes the median of the known days open', () => {
    const of = (...days: (number | null)[]) => days.map((d) => ({ days_open: d }));
    expect(medianDaysOpen(of())).toBeNull();
    expect(medianDaysOpen(of(null))).toBeNull();
    expect(medianDaysOpen(of(9, 1, null, 4))).toBe(4);
    expect(medianDaysOpen(of(1, 2, 3, 10))).toBe(2.5);
    expect(describeResolved(of(9, 1, 4))).toBe('3 resolved, median 4 days open');
    expect(describeResolved(of(1))).toBe('1 resolved, median 1 day open');
    expect(describeResolved(of(null))).toBe('1 resolved');
  });

  it('notes a shallow clone, missing and skipped versions', () => {
    const info = {
      available: true,
      reason: null,
      commits: 3,
      skipped: 0,
      missing: 0,
      shallow: false,
      complete: true,
    };
    expect(historyNotes(info, 'TODO.yaml')).toEqual([]);
    expect(
      historyNotes({ ...info, shallow: true, complete: false, skipped: 2 }, 'TODO.yaml'),
    ).toEqual([
      'This is a shallow clone: entries resolved before its oldest commit are missing, and entries of that commit count as logged there.',
      '2 versions of TODO.yaml could not be read as a log and were skipped.',
    ]);
    expect(historyNotes({ ...info, missing: 1, complete: false }, 'TODO.yaml')).toEqual([
      '1 version of TODO.yaml is not in this partial clone and was not read (offscope does not fetch): entries resolved there are missing.',
    ]);
  });

  it('filters resolved entries by id, type, severity and area, but not by status', () => {
    const entries = [
      { id: 'TODO-1', type: 'bug', severity: 'high', area: 'web', status: 'open' },
      { id: 'TODO-2', type: 'improvement', severity: 'low', area: 'api', status: 'wontfix' },
      { id: 'TODO-3' },
    ];
    const ids = (filter: Parameters<typeof selectResolved>[1]) =>
      selectResolved(entries, filter).map((e) => e.id);
    expect(ids({})).toEqual(['TODO-1', 'TODO-2', 'TODO-3']);
    expect(ids({ statuses: ['wontfix'] })).toEqual(['TODO-1', 'TODO-2', 'TODO-3']);
    expect(ids({ types: ['bug'] })).toEqual(['TODO-1']);
    expect(ids({ severities: ['low', 'high'], areas: ['api'] })).toEqual(['TODO-2']);
    expect(ids({ ids: ['TODO-3'] })).toEqual(['TODO-3']);
  });
});

describe('reading entry by entry', () => {
  const E1 = '  - id: TODO-1\n    title: One\n    files:\n      - a.ts\n';
  const E2 = '  - id: TODO-2\n    title: Two\n';
  const LAYOUTS: [string, string][] = [
    ['the plain layout', `version: 1\nnext_id: 3\ntodos:\n${E1}${E2}`],
    [
      'blank lines and comments between entries',
      `todos:\n\n${E1}\n  # about two\n# at column 0\n${E2}\n`,
    ],
    [
      'entries at column 0, lists not indented',
      'todos:\n- id: TODO-1\n  files:\n  - a.ts\n- id: TODO-2\n',
    ],
    ['keys after the list', `todos:\n${E1}${E2}version: 1\nnext_id: 3\n`],
    ['a comment on the todos line', `todos: # the entries\n${E1}`],
    [
      'block scalars, kept trailing lines',
      `todos:\n  - id: TODO-1\n    notes: |+\n      line\n\n\n${E2}`,
    ],
    [
      'a block scalar before keys after the list',
      'todos:\n  - id: TODO-1\n    notes: |+\n      x\n\nnext_id: 3\n',
    ],
    ['a flow entry', 'todos:\n  - {id: TODO-1, title: One}\n  - id: TODO-2\n'],
    ['a multi-line flow list', 'todos:\n  - id: TODO-1\n    files: [a.ts,\n      b.ts]\n'],
    [
      'an alias across entries',
      'todos:\n  - id: TODO-1\n    files: &f [a.ts]\n  - id: TODO-2\n    files: *f\n',
    ],
    ['an anchor in the header', 'x: &t T\ntodos:\n  - id: TODO-1\n    title: *t\n'],
    ['a second todos key after the list', `todos:\n${E1}todos: []\n`],
    ['a second todos key before the list', `todos: [{id: TODO-9}]\ntodos:\n${E1}`],
    ['a second empty todos key after the list', `todos:\n${E1}todos:\n`],
    ['a second, quoted todos key after the list', `todos:\n${E1}"todos": # none\n`],
    ['two empty todos keys around the list', `todos:\n${E1}${E2}todos: ~\n`],
    ['a flow todos list', 'todos: [{id: TODO-1}]\n'],
    ['an empty todos', 'todos:\nversion: 1\n'],
    ['a document end marker', `todos:\n${E1}...\n`],
    ['a second document', `todos:\n${E1}---\ntodos: []\n`],
    ['a tab-indented line', 'todos:\n\t- id: TODO-1\n'],
    ['a less indented stray line', `todos:\n${E1} oops: 1\n`],
    ['an invalid entry', 'todos:\n  - id: TODO-1\n    title: [unclosed\n'],
    ['a mapping item that is not an entry', 'todos:\n  - just text\n  - id: TODO-2\n'],
    ['a non-mapping root', '- todos:\n'],
    ['no final line break', 'todos:\n  - id: TODO-1\n    notes: |+\n      x'],
    ['nothing', ''],
  ];

  it.each(LAYOUTS)('gives the result of the whole document: %s', (_name, text) => {
    for (const variant of [text, text.replace(/\n/g, '\r\n')]) {
      const whole = readWholeVersion(variant);
      expect(readVersion(variant)).toEqual(whole);
      // Read a second time with a cache that has seen the entries already.
      const cache = newVersionCache();
      readVersion(variant, cache);
      expect(readVersion(variant, cache)).toEqual(whole);
    }
  });

  it('parses each distinct entry once across versions', () => {
    const cache = newVersionCache();
    readVersion(`version: 1\nnext_id: 3\ntodos:\n${E1}${E2}`, cache);
    readVersion(`version: 1\nnext_id: 4\ntodos:\n${E2}  - id: TODO-3\n`, cache);
    expect(cache.items.size).toBe(3);
    expect(cache.skeletons.size).toBe(2);
  });
});

describe('days open', () => {
  it('is never negative: a resolution dated before the logged date counts as 0', () => {
    const history = buildHistory(
      input([
        { hash: 'a1', text: log('TODO-1'), date: '2026-11-20' },
        { hash: 'b2', text: log(), date: '2026-11-30' },
      ]),
    );
    expect(history.resolved[0]?.days_open).toBe(0);
  });
});
