// The Claude Code settings merge of `init --claude`: what is missing is inserted as text, the rest
// of the file stays byte for byte, and a file it cannot handle is refused.
import { describe, expect, it } from 'vitest';
import { mergeClaudeSettings } from '../../src/core/settings';

const PLUGIN = '"offscope@offscope": true';
const MARKET = '"source": "github",\n';

/** The merged text; fails the test when the file was not updated. */
function updated(text: string): string {
  const result = mergeClaudeSettings(text);
  if (result.kind !== 'updated')
    throw new Error(`expected an update, got ${JSON.stringify(result)}`);
  return result.text;
}

/**
 * Checks that `after` is `before` with text inserted at one place (`replaced` characters of
 * `before` may be replaced there, for an empty object that is opened).
 */
function expectInsertionOnly(before: string, after: string, replaced = 0) {
  let prefix = 0;
  while (prefix < before.length && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  expect(before.length - prefix - suffix).toBeLessThanOrEqual(replaced);
}

const WIRED = {
  enabledPlugins: { 'offscope@offscope': true },
  extraKnownMarketplaces: {
    offscope: { source: { source: 'github', repo: 'regoczy/offscope' } },
  },
};

describe('mergeClaudeSettings', () => {
  it('creates a missing file with two spaces and LF', () => {
    const result = mergeClaudeSettings(null);
    expect(result).toMatchObject({ kind: 'created', added: ['plugin', 'marketplace'] });
    const text = result.kind === 'created' ? result.text : '';
    expect(text).toBe(`${JSON.stringify(WIRED, null, 2)}\n`);
    expect(text).not.toContain('\r');
  });

  it('opens an empty object', () => {
    for (const before of ['{}', '{}\n', '{ }\n', '{\n}\n']) {
      const after = updated(before);
      expect(JSON.parse(after)).toEqual(WIRED);
      expect(after).toBe(`${JSON.stringify(WIRED, null, 2)}${before.endsWith('\n') ? '\n' : ''}`);
    }
  });

  it('appends both keys after the last member, keeping everything else', () => {
    const before =
      '{\n  "permissions": {\n    "allow": ["Bash(npm run gate)", "Read"],\n    "deny": []\n  },\n  "model": "opus"\n}\n';
    const after = updated(before);
    expectInsertionOnly(before, after);
    expect(after).toBe(
      `${before.slice(0, -3)},\n  "enabledPlugins": {\n    ${PLUGIN}\n  },\n  "extraKnownMarketplaces": {\n    "offscope": {\n      "source": {\n        ${MARKET}        "repo": "regoczy/offscope"\n      }\n    }\n  }\n}\n`,
    );
  });

  it('adds to existing enabledPlugins and extraKnownMarketplaces objects', () => {
    const before =
      '{\n  "enabledPlugins": {\n    "other@market": true\n  },\n  "extraKnownMarketplaces": {\n    "market": { "source": { "source": "github", "repo": "a/b" } }\n  }\n}\n';
    const after = updated(before);
    expect(JSON.parse(after)).toEqual({
      enabledPlugins: { 'other@market': true, 'offscope@offscope': true },
      extraKnownMarketplaces: {
        market: { source: { source: 'github', repo: 'a/b' } },
        ...WIRED.extraKnownMarketplaces,
      },
    });
    expect(after).toContain(`"other@market": true,\n    ${PLUGIN}\n  },`);
  });

  it('opens empty enabledPlugins and extraKnownMarketplaces objects', () => {
    const before = '{\n  "enabledPlugins": {},\n  "extraKnownMarketplaces": {}\n}\n';
    const after = updated(before);
    expect(JSON.parse(after)).toEqual(WIRED);
    expect(after).toContain(`"enabledPlugins": {\n    ${PLUGIN}\n  },\n`);
  });

  it('changes nothing when both are there', () => {
    const text = `${JSON.stringify(WIRED, null, 4)}\n`;
    expect(mergeClaudeSettings(text)).toEqual({ kind: 'unchanged', pluginDisabled: false });
  });

  it('keeps false set by the team, and a marketplace entry that points elsewhere', () => {
    const off = '{\n  "enabledPlugins": { "offscope@offscope": false }\n}\n';
    const result = mergeClaudeSettings(off);
    expect(result).toMatchObject({ kind: 'updated', added: ['marketplace'], pluginDisabled: true });
    expect(JSON.parse(updated(off))).toMatchObject({
      enabledPlugins: { 'offscope@offscope': false },
    });

    const fork = JSON.stringify({
      enabledPlugins: { 'offscope@offscope': false },
      extraKnownMarketplaces: { offscope: { source: { source: 'github', repo: 'fork/offscope' } } },
    });
    expect(mergeClaudeSettings(fork)).toEqual({ kind: 'unchanged', pluginDisabled: true });
  });

  it('keeps CRLF line endings, a missing final newline and four-space indentation', () => {
    const before =
      '{\r\n    "permissions": { "allow": ["Read"] },\r\n    "enabledPlugins": {}\r\n}';
    const after = updated(before);
    expect(after.replace(/\r\n/g, '')).not.toContain('\n');
    expect(after.endsWith('}')).toBe(true);
    expect(after).toContain(`"enabledPlugins": {\r\n        ${PLUGIN}\r\n    },\r\n`);
    expect(after).toContain('\r\n                "source": "github",\r\n');
    expect(after.startsWith('{\r\n    "permissions": { "allow": ["Read"] },\r\n')).toBe(true);
    expect(JSON.parse(after)).toMatchObject(WIRED);
  });

  it('keeps a byte order mark', () => {
    const before = '\uFEFF{\n  "model": "opus"\n}\n';
    const after = updated(before);
    expect(after.startsWith('\uFEFF{\n  "model": "opus",\n  "enabledPlugins"')).toBe(true);
    expectInsertionOnly(before, after);
  });

  it('indents with tabs when the file does', () => {
    const before = '{\n\t"model": "opus"\n}\n';
    const after = updated(before);
    expectInsertionOnly(before, after);
    expect(after).toContain(`\t"enabledPlugins": {\n\t\t${PLUGIN}\n\t},\n`);
    expect(after).toContain('\n\t\t\t\t"repo": "regoczy/offscope"\n');
  });

  it('writes into a one-line file on one line, with its separators', () => {
    const spaced = '{ "model": "opus", "enabledPlugins": { "a@b": true } }\n';
    const after = updated(spaced);
    expect(after).toBe(
      '{ "model": "opus", "enabledPlugins": { "a@b": true, "offscope@offscope": true }, "extraKnownMarketplaces": {"offscope": {"source": {"source": "github", "repo": "regoczy/offscope"}}} }\n',
    );

    const compact = '{"model":"opus"}';
    expect(updated(compact)).toBe(
      '{"model":"opus","enabledPlugins":{"offscope@offscope":true},"extraKnownMarketplaces":{"offscope":{"source":{"source":"github","repo":"regoczy/offscope"}}}}',
    );

    const emptyInside = '{"enabledPlugins": {}}';
    expect(updated(emptyInside)).toMatch(/^\{"enabledPlugins": \{"offscope@offscope": true\}, /);

    // An empty object takes the separators of its parent (review PF, F8).
    expect(updated('{"enabledPlugins":{}}')).toBe(
      '{"enabledPlugins":{"offscope@offscope":true},"extraKnownMarketplaces":{"offscope":{"source":{"source":"github","repo":"regoczy/offscope"}}}}',
    );
    expect(updated('{"model":"opus" ,"enabledPlugins":{}}')).toMatch(
      /^\{"model":"opus" ,"enabledPlugins":\{"offscope@offscope":true\} ,"extraKnownMarketplaces":/,
    );
  });

  it('keeps strings with braces, quotes and escapes intact', () => {
    const before =
      '{\n  "note": "a } \\" { , : [",\n  "list": [{ "x": "]" }, 1, null, -2.5e3]\n}\n';
    const after = updated(before);
    expectInsertionOnly(before, after);
    expect(JSON.parse(after)).toMatchObject({ note: 'a } " { , : [', ...WIRED });
  });

  it('refuses a file that is not valid JSON, naming the place when it can', () => {
    for (const text of ['', '{', '{ "a": 1, }', '// comment\n{}', '{"a": 1}{}']) {
      const result = mergeClaudeSettings(text);
      expect(result.kind).toBe('refused');
      expect(result.kind === 'refused' ? result.reason : '').toMatch(/^it is not valid JSON/);
    }
  });

  it('refuses keys of the wrong type', () => {
    const cases: [unknown, string][] = [
      [[], 'its top level is not a JSON object'],
      ['text', 'its top level is not a JSON object'],
      [{ enabledPlugins: [] }, '"enabledPlugins" is not an object'],
      [{ enabledPlugins: { 'offscope@offscope': 'yes' } }, 'something other than true or false'],
      [{ extraKnownMarketplaces: true }, '"extraKnownMarketplaces" is not an object'],
      [{ extraKnownMarketplaces: { offscope: 'x' } }, 'something other than an object'],
    ];
    for (const [value, reason] of cases) {
      const result = mergeClaudeSettings(JSON.stringify(value));
      expect(result.kind).toBe('refused');
      expect(result.kind === 'refused' ? result.reason : '').toContain(reason);
    }
  });

  it('refuses a layout it cannot edit safely: a key it would edit named twice', () => {
    const text = '{\n  "enabledPlugins": {},\n  "enabledPlugins": { "a@b": true }\n}\n';
    expect(mergeClaudeSettings(text)).toEqual({
      kind: 'refused',
      reason: 'it names "enabledPlugins" more than once',
    });
  });

  it('reports what it added', () => {
    const plugin = mergeClaudeSettings(
      JSON.stringify({ extraKnownMarketplaces: WIRED.extraKnownMarketplaces }),
    );
    expect(plugin).toMatchObject({ kind: 'updated', added: ['plugin'], pluginDisabled: false });
  });
});
