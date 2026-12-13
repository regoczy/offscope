import { describe, expect, it } from 'vitest';
import { readBase } from '../../src/core/baseline';
import { checkLog } from '../../src/core/check';
import type { BaseInput } from '../../src/core/check';

const entry = (id: string) => `  - id: ${id}
    title: T
    type: bug
    status: open
    severity: low
    area: a
    files: []
    finding: F.
    trigger: T.
    logged: 2026-12-01
`;

const log = (nextId: number, ids: string[], prefix = '') =>
  `version: 1\n${prefix}next_id: ${nextId}\ntodos:${ids.length ? `\n${ids.map(entry).join('')}` : ' []\n'}`;

function check(text: string, base: BaseInput) {
  return checkLog({ text, latestDate: '2026-12-13', pathExists: () => true, base });
}

const at = (text: string): BaseInput => ({
  kind: 'text',
  ref: 'HEAD',
  commit: 'c0ffee',
  mergeBase: false,
  text,
});

describe('readBase', () => {
  it('reads a v1 log', () => {
    expect(readBase(log(5, ['TODO-1', 'TODO-4']))).toEqual({
      idPrefix: 'TODO',
      nextId: 5,
      ids: new Set(['TODO-1', 'TODO-4']),
    });
  });

  it('reads an invalid but structurally readable log leniently', () => {
    expect(readBase('version: 1\nnext_id: 3\ntodos:\n  - id: TODO-1\n  - nonsense\n')?.ids).toEqual(
      new Set(['TODO-1']),
    );
  });

  it.each([
    ['invalid YAML', 'todos: [\n'],
    ['no version (a pre-offscope log)', '# Next unused id: TODO-3\ntodos: []\n'],
    ['another version', 'version: 2\nnext_id: 1\ntodos: []\n'],
    ['no next_id', 'version: 1\ntodos: []\n'],
    ['a bad prefix', 'version: 1\nid_prefix: x\nnext_id: 1\ntodos: []\n'],
    ['todos not a list', 'version: 1\nnext_id: 1\ntodos: 3\n'],
    ['an empty file', ''],
  ])('rejects %s', (_, text) => {
    expect(readBase(text)).toBeNull();
  });
});

describe('baseline rules', () => {
  it('passes when entries were added and resolved normally', () => {
    const result = check(log(6, ['TODO-2', 'TODO-5']), at(log(5, ['TODO-1', 'TODO-2'])));
    expect(result.diagnostics).toEqual([]);
    expect(result.baseline).toEqual({ ref: 'HEAD', commit: 'c0ffee', checked: true, reason: null });
  });

  it('reports a lowered next_id', () => {
    const result = check(log(3, ['TODO-1']), at(log(5, ['TODO-1'])));
    expect(result.diagnostics.map((d) => [d.code, d.line])).toEqual([
      ['baseline-next-id-lowered', 2],
    ]);
  });

  it('reports a reused id: below the base next_id but not in the base', () => {
    const result = check(log(8, ['TODO-2', 'TODO-7']), at(log(8, ['TODO-7'])));
    expect(result.diagnostics.map((d) => [d.code, d.entry])).toEqual([
      ['baseline-id-reused', 'TODO-2'],
    ]);
    expect(result.diagnostics[0]?.message).toBe(
      'this id is below next_id (8) at HEAD but is not in the file at HEAD - ids are never reused.',
    );
  });

  it('reports a reused id once even when it is also duplicated', () => {
    const result = check(log(8, ['TODO-2', 'TODO-2']), at(log(8, [])));
    expect(result.diagnostics.map((d) => d.code).sort()).toEqual([
      'baseline-id-reused',
      'id-duplicate',
    ]);
  });

  it('skips the id rule when the prefix changed', () => {
    const result = check(log(8, ['BUG-2'], 'id_prefix: BUG\n'), at(log(8, [])));
    expect(result.diagnostics).toEqual([]);
  });

  it('skips silently when the base is not a readable v1 log', () => {
    const result = check(log(1, []), at('# Next unused id: TODO-9\ntodos: []\n'));
    expect(result.diagnostics).toEqual([]);
    expect(result.baseline).toEqual({
      ref: 'HEAD',
      commit: null,
      checked: false,
      reason: 'the version at HEAD is not a readable v1 log',
    });
  });

  it('skips when the current file is unreadable', () => {
    const result = check('todos: [\n', at(log(5, [])));
    expect(result.diagnostics.map((d) => d.code)).toEqual(['yaml-invalid']);
    expect(result.baseline.checked).toBe(false);
  });

  it('passes a skip reason through', () => {
    const result = check(log(1, []), {
      kind: 'skipped',
      ref: null,
      reason: 'disabled with --no-git',
    });
    expect(result.baseline).toEqual({
      ref: null,
      commit: null,
      checked: false,
      reason: 'disabled with --no-git',
    });
  });
});
