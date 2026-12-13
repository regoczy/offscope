// The diagnostics table in docs/spec.md is the documented contract; it must list exactly the codes
// the implementation can produce, with the same severity and rule.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CODES } from '../../src/core/diagnostics';

const spec = readFileSync(new URL('../../docs/spec.md', import.meta.url), 'utf8');

function specCodes(): Record<string, { severity: string; rule: string }> {
  const section = spec.split(/^## /m).find((s) => s.startsWith('Diagnostics'));
  if (!section) throw new Error('docs/spec.md has no "## Diagnostics" section');
  const rows: Record<string, { severity: string; rule: string }> = {};
  for (const line of section.split('\n')) {
    const match = /^\| `([a-z-]+)` \| (error|warning) \| ([0-9W]+) \|/.exec(line);
    if (match?.[1] && match[2] && match[3]) {
      rows[match[1]] = { severity: match[2], rule: match[3] };
    }
  }
  return rows;
}

describe('docs/spec.md', () => {
  it('lists every diagnostic code with its severity and rule', () => {
    const expected = Object.fromEntries(
      Object.entries(CODES).map(([code, info]) => [
        code,
        { severity: info.severity, rule: info.rule },
      ]),
    );
    expect(specCodes()).toEqual(expected);
  });
});
