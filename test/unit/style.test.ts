// The page's stylesheet (src/view/style.css): contrast of both themes, and the layout rules that
// keep long ids and file names inside a narrow window.
import { style } from 'offscope:view-assets';
import { describe, expect, it } from 'vitest';

/** The custom properties of the first block that `start` opens. */
function variables(start: string): Map<string, string> {
  const from = style.indexOf(start);
  const block = style.slice(from, style.indexOf('}', from));
  return new Map(
    [...block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1] ?? '', m[2] ?? '']),
  );
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG 2.1 contrast ratio of two colours. */
function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** The declarations of the rule with exactly this selector. */
function rule(selector: string): string {
  const at = style.indexOf(`\n${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  return style.slice(at, style.indexOf('}', at));
}

const LIGHT = variables(':root {');
const DARK = variables('@media (prefers-color-scheme: dark)');

describe.each([
  ['light', LIGHT],
  ['dark', DARK],
])('the %s theme', (_name, theme) => {
  const color = (name: string) => {
    const value = theme.get(name) ?? LIGHT.get(name);
    expect(value, name).toBeDefined();
    return value ?? '';
  };

  it('gives text, muted text and the colours of states 4.5:1 on every surface', () => {
    for (const surface of ['--surface', '--surface-2', '--bg']) {
      for (const text of ['--text', '--muted', '--accent', '--high', '--medium', '--resolved']) {
        expect(contrast(color(text), color(surface)), `${text} on ${surface}`).toBeGreaterThan(4.5);
      }
    }
  });

  it('gives the boundary of a control 3:1 against the surfaces it sits on', () => {
    for (const surface of ['--surface', '--surface-2', '--bg']) {
      expect(contrast(color('--control-border'), color(surface)), surface).toBeGreaterThan(3);
    }
  });
});

describe('the rules', () => {
  it('outline the search, the sort box, the chips and the buttons as controls', () => {
    for (const selector of ['.search', '.results-bar select', '.chip', '.button']) {
      expect(rule(selector)).toContain('border: 1px solid var(--control-border)');
    }
  });

  it('mute an empty chip without fading it below the text contrast', () => {
    const zero = rule(".chip-zero:not([aria-pressed='true'])");
    expect(zero).not.toContain('opacity');
    expect(zero).toContain('color: var(--muted)');
  });

  it('let a long id widen its row and a long file name wrap', () => {
    expect(rule('.entry > details > summary')).toContain(
      'grid-template-columns: 1rem minmax(5.5rem, max-content) minmax(0, 1fr) auto',
    );
    expect(rule('.meta code')).toContain('overflow-wrap: anywhere');
  });
});
