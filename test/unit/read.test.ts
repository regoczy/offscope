import { describe, expect, it } from 'vitest';
import { selectEntries } from '../../src/core/filter';
import type { EntryFilter } from '../../src/core/filter';
import { matchFiles, pathsOverlap } from '../../src/core/match';
import type { LogFile } from '../../src/core/model';
import { buildViewModel } from '../../src/render/model';
import { asciiJson, terminalText } from '../../src/render/text';

const cp = (...codes: number[]) => String.fromCodePoint(...codes);

describe('pathsOverlap', () => {
  it.each([
    ['src/a.ts', 'src/a.ts', true, 'the same file'],
    ['src', 'src/a.ts', true, 'a directory and a file in it'],
    ['src/a.ts', 'src', true, 'a file and its directory'],
    ['src', 'src/app/deep/x.ts', true, 'a deeply nested file'],
    ['src/a', 'src/ab', false, 'a prefix that is not a parent'],
    ['src/ab', 'src/a', false, 'a prefix that is not a parent, reversed'],
    ['src/a.ts', 'src/b.ts', false, 'siblings'],
    ['Src/a.ts', 'src/a.ts', false, 'another case (git compares case-sensitively)'],
    ['.', 'src/a.ts', true, 'the root contains everything'],
    ['src/a.ts', '.', true, 'the root contains everything, reversed'],
  ])('%s and %s: %s (%s)', (a, b, expected) => {
    expect(pathsOverlap(a, b)).toBe(expected);
  });

  it('matchFiles keeps the order of the entry paths', () => {
    expect(matchFiles(['web/x', 'src/b.ts', 'src/a.ts'], ['src'])).toEqual([
      'src/b.ts',
      'src/a.ts',
    ]);
    expect(matchFiles(['src/a.ts'], [])).toEqual([]);
  });
});

const entry = (
  id: string,
  status: 'open' | 'blocked' | 'wontfix',
  more: Partial<{
    type: 'bug' | 'improvement';
    severity: 'low' | 'medium' | 'high';
    area: string;
  }> = {},
) => ({ id, status, type: 'bug' as const, severity: 'low' as const, area: 'web', ...more });

const ENTRIES = [
  entry('TODO-1', 'open', { severity: 'high' }),
  entry('TODO-2', 'blocked', { type: 'improvement', area: 'api' }),
  entry('TODO-3', 'wontfix', { severity: 'high' }),
  entry('TODO-4', 'open', { area: 'api' }),
  entry('TODO-5', 'wontfix', { area: 'api', type: 'improvement' }),
];

describe('selectEntries', () => {
  const ids = (filter: EntryFilter) => {
    const result = selectEntries(ENTRIES, filter);
    return { ids: result.entries.map((e) => e.id), hidden: result.hiddenDecisions };
  };

  it.each<[string, EntryFilter, string[], number]>([
    ['the open work by default', {}, ['TODO-1', 'TODO-2', 'TODO-4'], 2],
    ['everything with all', { all: true }, ['TODO-1', 'TODO-2', 'TODO-3', 'TODO-4', 'TODO-5'], 0],
    ['one status', { statuses: ['blocked'] }, ['TODO-2'], 0],
    ['wontfix asked for by status', { statuses: ['wontfix'] }, ['TODO-3', 'TODO-5'], 0],
    [
      'several statuses',
      { statuses: ['open', 'wontfix'] },
      ['TODO-1', 'TODO-3', 'TODO-4', 'TODO-5'],
      0,
    ],
    ['a type', { types: ['improvement'] }, ['TODO-2'], 1],
    ['a severity', { severities: ['high'] }, ['TODO-1'], 1],
    ['a severity with all', { severities: ['high'], all: true }, ['TODO-1', 'TODO-3'], 0],
    ['an area', { areas: ['api'] }, ['TODO-2', 'TODO-4'], 1],
    ['an area is matched exactly', { areas: ['ap'] }, [], 0],
    ['filters combine', { areas: ['api'], types: ['bug'] }, ['TODO-4'], 0],
    [
      'values of one filter are alternatives',
      { ids: ['TODO-1', 'TODO-4'] },
      ['TODO-1', 'TODO-4'],
      0,
    ],
    ['a wontfix entry asked for by id', { ids: ['TODO-3'] }, ['TODO-3'], 0],
    ['an id with other filters that exclude it', { ids: ['TODO-3'], areas: ['api'] }, [], 0],
    ['an unknown id', { ids: ['TODO-99'] }, [], 0],
    [
      'empty filter lists mean no filter',
      { statuses: [], areas: [] },
      ['TODO-1', 'TODO-2', 'TODO-4'],
      2,
    ],
  ])('%s', (_name, filter, expected, hidden) => {
    expect(ids(filter)).toEqual({ ids: expected, hidden });
  });
});

describe('buildViewModel', () => {
  const log = {
    version: 1,
    next_id: 9,
    todos: [
      {
        logged: '2026-12-01',
        trigger: 'T.',
        finding: 'F.',
        files: ['src/a.ts', 'src/gone.ts'],
        area: 'web',
        severity: 'low',
        status: 'open',
        type: 'bug',
        title: 'One',
        id: 'TODO-1',
        notes: 'N.',
      },
      {
        id: 'TODO-2',
        title: 'Two',
        type: 'bug',
        status: 'blocked',
        blocked_by: ['TODO-1', 'TODO-3'],
        blocked_reason: 'R.',
        severity: 'low',
        area: 'web',
        files: [],
        finding: 'F.',
        trigger: 'T.',
        logged: '2026-12-01',
      },
      {
        id: 'TODO-3',
        title: 'Three',
        type: 'bug',
        status: 'blocked',
        blocked_by: ['TODO-1'],
        blocked_reason: 'R.',
        severity: 'low',
        area: 'web',
        files: [],
        finding: 'F.',
        trigger: 'T.',
        logged: '2026-12-01',
      },
    ],
  } as LogFile;
  const model = buildViewModel({
    file: 'TODO.yaml',
    log,
    idPrefix: 'TODO',
    pathExists: (p) => p === 'src/a.ts',
  });

  it('adds the blocked ids and the missing paths to each entry', () => {
    expect(model.entries.map((e) => [e.id, e.blocks, e.missing_files])).toEqual([
      ['TODO-1', ['TODO-2', 'TODO-3'], ['src/gone.ts']],
      ['TODO-2', [], []],
      ['TODO-3', ['TODO-2'], []],
    ]);
  });

  it('writes the fields in the order of the format, then the computed ones', () => {
    expect(Object.keys(model.entries[0] ?? {})).toEqual([
      'id',
      'title',
      'type',
      'status',
      'severity',
      'area',
      'files',
      'finding',
      'trigger',
      'notes',
      'logged',
      'blocks',
      'missing_files',
    ]);
    expect(Object.keys(model.entries[1] ?? {}).slice(0, 6)).toEqual([
      'id',
      'title',
      'type',
      'status',
      'blocked_by',
      'blocked_reason',
    ]);
  });

  it('counts the whole log and names the effective prefix', () => {
    expect(model).toMatchObject({
      file: 'TODO.yaml',
      version: 1,
      id_prefix: 'TODO',
      next_id: 9,
      counts: { total: 3, open: 1, blocked: 2, wontfix: 0 },
    });
  });

  it('accepts a null todos list', () => {
    const empty = buildViewModel({
      file: 'TODO.yaml',
      log: { version: 1, next_id: 1, todos: null },
      idPrefix: 'TODO',
      pathExists: () => true,
    });
    expect(empty.entries).toEqual([]);
    expect(empty.counts).toEqual({ total: 0, open: 0, blocked: 0, wontfix: 0 });
  });
});

describe('terminalText', () => {
  it('keeps printable Unicode as it is', () => {
    const text = `Caf${cp(0xe9)} ${cp(0x2013)} ${cp(0x65e5)}${cp(0x672c)} ${cp(0x1f600)}`;
    expect(terminalText(text)).toBe(text);
  });

  it.each([
    ['an escape sequence', `a${cp(0x1b)}[31mb`, 'a\\u001b[31mb'],
    ['a tab and a line break', `a${cp(9)}b${cp(10)}c`, 'a\\u0009b\\u000ac'],
    ['DEL and a C1 control', `a${cp(0x7f)}b${cp(0x9b)}c`, 'a\\u007fb\\u009bc'],
    ['a right-to-left override', `a${cp(0x202e)}b`, 'a\\u202eb'],
    ['a bidi isolate', `a${cp(0x2067)}b`, 'a\\u2067b'],
    ['a line separator', `a${cp(0x2028)}b`, 'a\\u2028b'],
    ['a lone surrogate', `a${String.fromCharCode(0xd800)}b`, 'a\\ud800b'],
  ])('escapes %s', (_name, input, expected) => {
    expect(terminalText(input)).toBe(expected);
  });
});

describe('asciiJson', () => {
  it('writes non-ASCII as escapes that read back exactly', () => {
    const value = { title: `Caf${cp(0xe9)} ${cp(0x1f600)} ${cp(0x7f)}`, n: 1 };
    const json = asciiJson(value);
    expect(json).toMatch(/^[\x20-\x7e\n]*$/);
    expect(json.endsWith('}\n')).toBe(true);
    expect(JSON.parse(json)).toEqual(value);
    expect(json).toContain('Caf\\u00e9 \\ud83d\\ude00 \\u007f');
  });
});
