import { describe, expect, it } from 'vitest';
import { codeSpan, markdownInline, markdownText, renderMarkdown } from '../../src/render/markdown';
import type { ViewEntry } from '../../src/render/model';
import { resolvedEntry } from '../helpers/view';

const cp = (...codes: number[]) => String.fromCodePoint(...codes);

describe('markdownInline', () => {
  it.each([
    ['plain text', 'Export button stays enabled', 'Export button stays enabled'],
    ['emphasis', '*bold* and _it_', '\\*bold\\* and \\_it\\_'],
    ['a link', '[x](http://example.com)', '\\[x\\](http://example.com)'],
    ['an image', '![x](http://example.com/p.png)', '!\\[x\\](http://example.com/p.png)'],
    ['HTML and an autolink', '<img src=x> <http://x>', '\\<img src=x\\> \\<http://x\\>'],
    ['a table cell separator', 'a | b', 'a \\| b'],
    ['a code span', 'use `rm -rf`', 'use \\`rm -rf\\`'],
    ['an entity', '&lt; &amp;', '\\&lt; \\&amp;'],
    ['a heading marker', '# not a heading #', '\\# not a heading \\#'],
    ['strikethrough and math', '~~x~~ $x$', '\\~\\~x\\~\\~ \\$x\\$'],
    ['a backslash', 'C:\\temp', 'C:\\\\temp'],
    ['a list marker at the start', '- item', '\\- item'],
    ['a plus at the start', '+ item', '\\+ item'],
    ['a setext underline', '===', '\\==='],
    ['an ordered list marker', '1. first', '1\\. first'],
    ['an ordered list marker with a parenthesis', '12) twelfth', '12\\) twelfth'],
    ['a dash inside the text', 'a - b', 'a - b'],
    ['a control character', `a${cp(0x1b)}[31m`, 'a\\\\u001b\\[31m'],
  ])('escapes %s', (_name, input, expected) => {
    expect(markdownInline(input)).toBe(expected);
  });

  it('keeps printable Unicode', () => {
    const text = `Caf${cp(0xe9)} ${cp(0x2013)} ok`;
    expect(markdownInline(text)).toBe(text);
  });
});

describe('markdownText', () => {
  it('turns line breaks into hard breaks and blank lines into paragraphs', () => {
    expect(markdownText('one\ntwo\n\n  three\n\n\n- four')).toBe('one\\\ntwo\n\nthree\n\n\\- four');
  });

  it('drops leading whitespace, which would start a code block', () => {
    expect(markdownText('a\n        code')).toBe('a\\\ncode');
  });

  it('keeps an escaped backslash at the end of a line apart from the hard break', () => {
    expect(markdownText('ends with \\\nnext')).toBe('ends with \\\\\\\nnext');
  });
});

describe('codeSpan', () => {
  it.each([
    ['src/a.ts', '`src/a.ts`'],
    ['a`b', '``a`b``'],
    ['`a', '`` `a ``'],
    ['a``b`', '``` a``b` ```'],
    [' a ', '`  a  `'],
  ])('%s', (input, expected) => {
    expect(codeSpan(input)).toBe(expected);
  });
});

const view = (
  id: string,
  status: ViewEntry['status'],
  more: Partial<ViewEntry> = {},
): ViewEntry => ({
  id,
  title: `Title ${id}`,
  type: 'bug',
  status,
  severity: 'low',
  area: 'web',
  files: [],
  finding: 'F.',
  trigger: 'T.',
  logged: '2026-12-01',
  blocks: [],
  missing_files: [],
  ...more,
});

describe('renderMarkdown', () => {
  const base = { hiddenDecisions: 0, showAllHint: 'offscope render --format md --all' };

  it('says when there is nothing to show, and how many decisions are left out', () => {
    expect(renderMarkdown({ ...base, entries: [], empty: 'No open entries.' })).toBe(
      '# Out-of-scope findings\n\nNo open entries.\n',
    );
    expect(
      renderMarkdown({ ...base, entries: [], hiddenDecisions: 2, empty: 'No open entries.' }),
    ).toBe(
      '# Out-of-scope findings\n\nNo open entries. 2 wontfix decisions not shown; `offscope render --format md --all` includes them.\n',
    );
  });

  it('gives the decisions their own section', () => {
    const md = renderMarkdown({
      ...base,
      empty: '',
      entries: [view('TODO-1', 'open'), view('TODO-2', 'wontfix', { resolution: 'Tolerated.' })],
    });
    expect(md.indexOf('## Open work')).toBeLessThan(md.indexOf('## Decisions (wontfix)'));
    expect(md).toContain('1 open, 1 wontfix.');
    expect(md).toContain('**Resolution:** Tolerated.');
  });

  it('leaves out the open work section when only decisions are shown', () => {
    const md = renderMarkdown({
      ...base,
      empty: '',
      entries: [view('TODO-2', 'wontfix', { resolution: 'Tolerated.' })],
    });
    expect(md).not.toContain('## Open work');
    expect(md).toContain('0 open, 1 wontfix.');
  });
});

describe('the Resolved section', () => {
  const info = {
    available: true,
    reason: null,
    commits: 4,
    skipped: 0,
    missing: 0,
    shallow: false,
    complete: true,
  };
  const base = { entries: [], hiddenDecisions: 0, showAllHint: 'x', empty: 'No open entries.' };

  it('is a summary and a table, with commit subjects and titles escaped', () => {
    const md = renderMarkdown({
      ...base,
      history: {
        file: 'TODO.yaml',
        info: { ...info, shallow: true, complete: false },
        resolved: [
          resolvedEntry('TODO-2', {
            title: '| <img src=x> [link](http://x)',
            resolved_by: {
              hash: 'a'.repeat(40),
              short: 'aaaaaaa',
              date: '2026-11-10',
              subject: `fix: *all* | the \`things\` ${cp(0x1b)}`,
            },
          }),
          resolvedEntry('TODO-1', { title: undefined, days_open: null }),
        ],
      },
    });
    expect(md).toBe(`# Out-of-scope findings

No open entries.

## Resolved

2 resolved, median 9 days open. This is a shallow clone: entries resolved before its oldest commit are missing, and entries of that commit count as logged there.

| ID | Resolved | Days open | Commit | Title |
| --- | --- | --- | --- | --- |
| TODO-2 | 2026-11-10 | 9 | \`aaaaaaa\` fix: \\*all\\* \\| the \\\`things\\\` \\\\u001b | \\| \\<img src=x\\> \\[link\\](http://x) |
| TODO-1 | 2026-11-10 | \\- | \`0001aaa\` fix TODO-1 | (no title) |
`);
  });

  it('says when nothing was resolved', () => {
    const md = renderMarkdown({ ...base, history: { file: 'TODO.yaml', info, resolved: [] } });
    expect(md).toContain('## Resolved\n\nNo resolved entries in the git history.\n');
  });
});
