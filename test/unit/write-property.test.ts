// A randomised property test of the writer (TODO-4, ported from the R1 review): random logs in the
// layouts the writer supports, a random sequence of `resolve` and `add`, and after every step the
// invariants – the result parses to the intended value, passes `check`, and every byte outside the
// touched entries is unchanged. Fixed seeds: a failure is reproducible from its seed.
import { describe, expect, it } from 'vitest';
import { checkLog } from '../../src/core/check';
import { parseLog } from '../../src/core/document';
import { addEntry } from '../../src/write/add';
import { resolveEntries } from '../../src/write/resolve';

const TODAY = '2026-12-14';
const SEEDS = Array.from({ length: 40 }, (_, i) => 0x5eed + i * 7919);
const STEPS = 8;

/** mulberry32: a small deterministic generator, so that no dependency is needed. */
function random(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    int: (n: number) => Math.floor(next() * n),
    chance: (p: number) => next() < p,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T,
  };
}
type Random = ReturnType<typeof random>;

interface Style {
  eol: '\n' | '\r\n';
  /** The column of an entry's `-`. */
  dash: 0 | 2;
  /** Whether nested lists are indented under their key. */
  indentSeq: boolean;
}

function scalar(r: Random, pad: string, key: string, words: string): string[] {
  if (r.chance(0.5)) return [`${pad}${key}: ${words}`];
  return [`${pad}${key}: >-`, `${pad}  ${words}`];
}

/** The lines of one entry (no blank or comment lines inside), `blockers` already logged ids. */
function entryLines(r: Random, s: Style, n: number, blockers: readonly string[]): string[] {
  const pad = ' '.repeat(s.dash);
  const key = `${pad}  `;
  const item = s.indentSeq ? `${key}  - ` : `${key}- `;
  const kind = r.int(blockers.length > 0 ? 3 : 2);
  const lines = [`${pad}- id: TODO-${n}`, ...scalar(r, key, 'title', `Finding number ${n}`)];
  lines.push(`${key}type: ${r.pick(['bug', 'improvement'])}`);
  if (kind === 0) lines.push(`${key}status: open`);
  if (kind === 1) {
    lines.push(`${key}status: wontfix`, ...scalar(r, key, 'resolution', 'Not worth it.'));
  }
  if (kind === 2) {
    const refs = [...new Set([r.pick(blockers), r.pick(blockers)])];
    lines.push(`${key}status: blocked`, `${key}blocked_by:`, ...refs.map((id) => `${item}${id}`));
    lines.push(...scalar(r, key, 'blocked_reason', 'Waits for the others.'));
  }
  lines.push(`${key}severity: ${r.pick(['low', 'medium', 'high'])}`, `${key}area: web`);
  if (r.chance(0.3)) lines.push(`${key}files: []`);
  else lines.push(`${key}files:`, `${item}src/file-${n}.ts`);
  lines.push(...scalar(r, key, 'finding', `Something about ${n} is off.`));
  lines.push(...scalar(r, key, 'trigger', 'When it is touched.'));
  lines.push(`${key}logged: 2026-12-0${1 + (n % 9)}`);
  return lines;
}

function generateLog(r: Random): { text: string; style: Style; count: number } {
  const style: Style = {
    eol: r.pick(['\n', '\r\n'] as const),
    dash: r.pick([0, 2] as const),
    indentSeq: r.chance(0.5),
  };
  const count = 1 + r.int(7);
  const lines = r.chance(0.5) ? ['# Out-of-scope findings log, managed by offscope.'] : [];
  lines.push('version: 1', `next_id: ${count + 1 + r.int(3)}`, 'todos:');
  // Only open and blocked entries may block another one.
  const blockers: string[] = [];
  for (let n = 1; n <= count; n += 1) {
    if (n > 1 && r.chance(0.4)) lines.push('');
    if (n > 1 && r.chance(0.2)) lines.push(`${' '.repeat(style.dash)}# Before TODO-${n}.`);
    const entry = entryLines(r, style, n, blockers);
    lines.push(...entry);
    if (!entry.some((l) => l.endsWith('status: wontfix'))) blockers.push(`TODO-${n}`);
  }
  return { text: `${lines.join(style.eol)}${style.eol}`, style, count };
}

const NEW_FIELDS = {
  title: 'Added by the property test',
  type: 'bug',
  status: 'open',
  severity: 'low',
  area: 'api',
  files: ['src/new.ts'],
  finding: 'A finding that is long enough to be folded when the writer chooses to fold it.',
  trigger: 'Never.',
};

interface Block {
  id: string;
  text: string;
  blockedBy: string[];
}

/** The entries of a log as the generator wrote them: from `- id:` to the entry's last line. */
function blocks(text: string, s: Style): Block[] {
  const lines = text.split(s.eol);
  const start = new RegExp(`^ {${s.dash}}- id: (\\S+)$`);
  const result: Block[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const id = start.exec(lines[i] ?? '')?.[1];
    if (id === undefined) continue;
    let end = i + 1;
    while (
      end < lines.length &&
      /^\s{3,}\S/.test(lines[end] ?? '') &&
      !start.test(lines[end] ?? '')
    )
      end += 1;
    const own = lines.slice(i, end);
    const blockedBy = own.filter((l) => /^\s+- TODO-\d+$/.test(l)).map((l) => l.trim().slice(2));
    result.push({ id, text: own.join(s.eol), blockedBy });
  }
  return result;
}

/** The lines above `todos:` with the value of `next_id` blanked out. */
function header(text: string): string {
  return text.slice(0, text.indexOf('todos:')).replace(/next_id: \d+/, 'next_id: _');
}

function checkResult(before: string, after: string, expected: unknown) {
  const parsed = parseLog(after);
  expect(parsed.ok && parsed.value).toEqual(expected);
  const check = checkLog({
    text: after,
    latestDate: TODAY,
    pathExists: () => true,
    base: { kind: 'skipped', ref: null, reason: 'test' },
  });
  expect(check.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  expect(header(after)).toBe(header(before));
}

describe('the writer under random layouts and operations', () => {
  it.each(SEEDS)('seed %i', (seed) => {
    const r = random(seed);
    const generated = generateLog(r);
    const s = generated.style;
    let text = generated.text;
    // The generated log itself is valid, and every entry is found: the invariants have teeth.
    const initial = parseLog(text);
    checkResult(text, text, initial.ok && initial.value);
    expect(blocks(text, s)).toHaveLength(generated.count);
    for (let step = 0; step < STEPS; step += 1) {
      const before = blocks(text, s);
      if (before.length > 0 && r.chance(0.6)) {
        const ids = [
          ...new Set([r.pick(before).id, ...(r.chance(0.3) ? [r.pick(before).id] : [])]),
        ];
        const result = resolveEntries(text, ids);
        checkResult(text, result.text, result.expected);
        for (const b of before) {
          if (ids.includes(b.id)) {
            expect(result.text).not.toContain(`- id: ${b.id}${s.eol}`);
          } else if (!b.blockedBy.some((id) => ids.includes(id))) {
            expect(result.text).toContain(b.text);
          }
        }
        text = result.text;
      } else {
        const result = addEntry(text, NEW_FIELDS, TODAY);
        checkResult(text, result.text, result.expected);
        for (const b of before) expect(result.text).toContain(b.text);
        expect(result.text.split(s.eol).length).toBeGreaterThan(text.split(s.eol).length);
        if (s.eol === '\r\n') expect(result.text.replace(/\r\n/g, '')).not.toContain('\n');
        text = result.text;
      }
    }
  });
});
