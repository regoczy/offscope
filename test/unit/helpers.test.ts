import { describe, expect, it } from 'vitest';
import { isCalendarDate, latestDate, localDate } from '../../src/core/dates';
import { sanitize, show } from '../../src/core/diagnostics';
import { pathSyntaxProblem, suggestPath } from '../../src/core/paths';
import { closest, errorCount } from '../../src/core/text';

describe('pathSyntaxProblem', () => {
  it.each(['a', 'src/app/x.ts', 'src/[id].ts', '.github/workflows', 'a b/c d.txt', 'ü/ö.ts'])(
    'accepts %s',
    (path) => {
      expect(pathSyntaxProblem(path)).toBeNull();
    },
  );

  it.each([
    ['', 'empty'],
    ['a\\b', 'backslash'],
    ['/a', 'absolute'],
    ['C:/a', 'absolute'],
    ['C:a', 'absolute'],
    ['a/../b', '".."'],
    ['..', '".."'],
    ['./a', '"."'],
    ['.', '"."'],
    ['a//b', 'empty segment'],
    ['a/', 'trailing slash'],
    ['a/*', 'glob'],
    ['a?', 'glob'],
    ['a\nb', 'line break'],
  ])('rejects %j (%s)', (path, reason) => {
    expect(pathSyntaxProblem(path)).toContain(reason);
  });

  it('suggests a canonical spelling only when one is safe to derive', () => {
    expect(suggestPath('src\\app\\x.ts')).toBe('src/app/x.ts');
    expect(suggestPath('./src/')).toBe('src');
    expect(suggestPath('/etc/passwd')).toBeNull();
    expect(suggestPath('C:\\x')).toBeNull();
    expect(suggestPath('../x')).toBeNull();
    expect(suggestPath('a/*')).toBeNull();
  });
});

describe('dates', () => {
  it.each(['2026-12-13', '2024-02-29', '2000-02-29', '0050-01-01'])('accepts %s', (date) => {
    expect(isCalendarDate(date)).toBe(true);
  });

  it.each(['2026-02-29', '1900-02-29', '2026-00-10', '2026-04-31', '2026-1-1', ' 2026-01-01'])(
    'rejects %j',
    (date) => {
      expect(isCalendarDate(date)).toBe(false);
    },
  );

  it('formats the local date, not the UTC date', () => {
    // 23:30 local time on the last day of a year is still that day locally.
    expect(localDate(new Date(2026, 11, 31, 23, 30))).toBe('2026-12-31');
    expect(localDate(new Date(2027, 0, 1, 0, 5))).toBe('2027-01-01');
  });

  it('gives the latest date anywhere: the UTC date 14 hours later', () => {
    expect(latestDate(new Date('2026-12-13T09:59:59Z'))).toBe('2026-12-13');
    expect(latestDate(new Date('2026-12-13T10:00:00Z'))).toBe('2026-12-14');
    expect(latestDate(new Date('2026-12-31T23:00:00Z'))).toBe('2027-01-01');
  });
});

describe('closest', () => {
  const fields = ['title', 'severity', 'notes', 'id', 'type'];
  it.each([
    ['severty', 'severity'],
    ['titel', 'title'],
    ['note', 'notes'],
    ['Title', 'title'],
  ])('%s -> %s', (word, expected) => {
    expect(closest(word, fields)).toBe(expected);
  });

  it.each(['x', 'ab', 'priority', 'tags'])('has no suggestion for %s', (word) => {
    expect(closest(word, fields)).toBeNull();
  });
});

describe('errorCount', () => {
  it('agrees the pronoun with the count', () => {
    expect(errorCount(1)).toEqual({ errors: '1 error', them: 'it' });
    expect(errorCount(2)).toEqual({ errors: '2 errors', them: 'them' });
  });
});

describe('show', () => {
  it('quotes strings and names other values', () => {
    expect(show('a')).toBe('"a"');
    expect(show(3)).toBe('3');
    expect(show(null)).toBe('empty');
    expect(show([1])).toBe('a list');
    expect(show({})).toBe('a mapping');
  });

  it('keeps the result on one ASCII line', () => {
    expect(show('a\nb\u00e9\u202e')).toBe('"a\\nb\\u00e9\\u202e"');
  });

  it('shortens long values', () => {
    expect(show('x'.repeat(100))).toHaveLength(60);
    expect(show('x'.repeat(100), 200)).toHaveLength(102);
  });

  it('escapes quotes and backslashes, so that the end of the value is unambiguous (R1 F14)', () => {
    expect(show('Fix "x" and a\\nb')).toBe('"Fix \\"x\\" and a\\\\nb"');
  });

  it('shortens on whole characters and keeps the closing quote', () => {
    const value = `${'x'.repeat(50)}\u00e9\u00e9\u{1f600}`;
    const shown = show(value);
    expect(shown.length).toBeLessThanOrEqual(60);
    expect(shown).toMatch(/^"x+(\\u00e9)*\.\.\."$/);
    const emoji = show(`${'x'.repeat(45)}\u{1f600}${'y'.repeat(20)}`);
    expect(emoji).not.toMatch(/\\ud83d(?!\\ude00)/);
    expect(emoji.endsWith('..."')).toBe(true);
  });
});

describe('sanitize', () => {
  it('escapes control and non-ASCII characters, keeps quotes and shortens', () => {
    expect(sanitize('a "b" \u001b[2J\u00e9\n')).toBe('a "b" \\u001b[2J\\u00e9\\n');
    expect(sanitize('x'.repeat(300))).toHaveLength(200);
  });
});
