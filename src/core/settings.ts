/**
 * Adding the offscope wiring to a Claude Code settings file (`.claude/settings.json`), given as
 * text: `enabledPlugins` gets `"offscope@offscope": true` and `extraKnownMarketplaces` the
 * marketplace on GitHub. The file belongs to the team, so what is missing is inserted as text and
 * every other byte stays as it was - indentation, one-line arrays, key order, line endings, a byte
 * order mark. The result is parsed and compared with the intended value before it is returned; a
 * layout the insertion cannot handle is refused, never rewritten.
 */
import { MARKETPLACE_NAME, MARKETPLACE_REPO, PLUGIN_ID } from './claude';

/** What `init --claude` adds: the plugin's `enabledPlugins` entry, the marketplace entry. */
export type SettingsAddition = 'plugin' | 'marketplace';

export type SettingsResult =
  | {
      kind: 'created' | 'updated';
      text: string;
      added: SettingsAddition[];
      /** The file switches the plugin off (`false`), which is the team's choice and is kept. */
      pluginDisabled: boolean;
    }
  | { kind: 'unchanged'; pluginDisabled: boolean }
  | { kind: 'refused'; reason: string };

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = Record<string, Json>;

const MARKETPLACE_VALUE: JsonObject = {
  source: { source: 'github', repo: MARKETPLACE_REPO },
};

const isObject = (v: unknown): v is JsonObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const BOM = '\uFEFF';

/**
 * The settings text with the offscope wiring, or why it was not added. `null` is a file that does
 * not exist: it is created with two spaces and LF.
 */
export function mergeClaudeSettings(text: string | null): SettingsResult {
  if (text === null) {
    const value = { enabledPlugins: { [PLUGIN_ID]: true }, ...marketplaces() };
    return {
      kind: 'created',
      text: `${JSON.stringify(value, null, 2)}\n`,
      added: ['plugin', 'marketplace'],
      pluginDisabled: false,
    };
  }
  const bom = text.startsWith(BOM) ? BOM : '';
  const body = text.slice(bom.length);
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch (error) {
    const at = /line \d+ column \d+/.exec(error instanceof Error ? error.message : '');
    return refused(`it is not valid JSON${at ? ` (${at[0]})` : ''}`);
  }
  if (!isObject(value)) return refused('its top level is not a JSON object');

  const plugins = value.enabledPlugins;
  if (plugins !== undefined && !isObject(plugins)) {
    return refused('"enabledPlugins" is not an object');
  }
  const pluginValue = plugins && Object.hasOwn(plugins, PLUGIN_ID) ? plugins[PLUGIN_ID] : undefined;
  if (pluginValue !== undefined && typeof pluginValue !== 'boolean') {
    return refused(`"enabledPlugins" sets "${PLUGIN_ID}" to something other than true or false`);
  }
  const markets = value.extraKnownMarketplaces;
  if (markets !== undefined && !isObject(markets)) {
    return refused('"extraKnownMarketplaces" is not an object');
  }
  const market =
    markets && Object.hasOwn(markets, MARKETPLACE_NAME) ? markets[MARKETPLACE_NAME] : undefined;
  if (market !== undefined && !isObject(market)) {
    return refused(
      `"extraKnownMarketplaces" sets "${MARKETPLACE_NAME}" to something other than an object`,
    );
  }
  const pluginDisabled = pluginValue === false;

  const added: SettingsAddition[] = [];
  const intended = structuredClone(value);
  let result = body;
  try {
    if (pluginValue === undefined) {
      result =
        plugins === undefined
          ? addMember(result, [], 'enabledPlugins', { [PLUGIN_ID]: true })
          : addMember(result, ['enabledPlugins'], PLUGIN_ID, true);
      intended.enabledPlugins = { ...(plugins ?? {}), [PLUGIN_ID]: true };
      added.push('plugin');
    }
    if (market === undefined) {
      result =
        markets === undefined
          ? addMember(result, [], 'extraKnownMarketplaces', marketplaces().extraKnownMarketplaces)
          : addMember(result, ['extraKnownMarketplaces'], MARKETPLACE_NAME, MARKETPLACE_VALUE);
      intended.extraKnownMarketplaces = {
        ...(markets ?? {}),
        [MARKETPLACE_NAME]: MARKETPLACE_VALUE,
      };
      added.push('marketplace');
    }
  } catch (error) {
    if (error instanceof LayoutRefusal) return refused(error.message);
    throw error;
  }
  if (added.length === 0) return { kind: 'unchanged', pluginDisabled };

  let check: unknown;
  try {
    check = JSON.parse(result);
  } catch {
    check = undefined;
  }
  if (!jsonEqual(check, intended)) {
    return refused('the result would not read back as intended; add the entries by hand');
  }
  return { kind: 'updated', text: bom + result, added, pluginDisabled };
}

const marketplaces = (): { extraKnownMarketplaces: JsonObject } => ({
  extraKnownMarketplaces: { [MARKETPLACE_NAME]: MARKETPLACE_VALUE },
});

const refused = (reason: string): SettingsResult => ({ kind: 'refused', reason });

class LayoutRefusal extends Error {}

// --- Where things are: a scanner over text that JSON.parse has accepted -----------------------

interface ObjectNode {
  type: 'object';
  start: number;
  /** One past the closing brace. */
  end: number;
  members: Member[];
}
type JsonNode = ObjectNode | { type: 'other'; start: number; end: number };
interface Member {
  key: string;
  keyStart: number;
  keyEnd: number;
  value: JsonNode;
}

const isSpace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

function skipSpace(text: string, i: number): number {
  while (isSpace(text[i])) i += 1;
  return i;
}

function stringEnd(text: string, i: number): number {
  for (let j = i + 1; j < text.length; j += 1) {
    if (text[j] === '\\') j += 1;
    else if (text[j] === '"') return j + 1;
  }
  throw new LayoutRefusal('it has an unterminated string');
}

function expectChar(text: string, i: number, char: string): void {
  if (text[i] !== char) throw new LayoutRefusal('its layout could not be read');
}

function scanValue(text: string, start: number): JsonNode {
  const c = text[start];
  if (c === '{') {
    const members: Member[] = [];
    let i = skipSpace(text, start + 1);
    if (text[i] === '}') return { type: 'object', start, end: i + 1, members };
    for (;;) {
      expectChar(text, i, '"');
      const keyEnd = stringEnd(text, i);
      const key = JSON.parse(text.slice(i, keyEnd)) as string;
      const colon = skipSpace(text, keyEnd);
      expectChar(text, colon, ':');
      const value = scanValue(text, skipSpace(text, colon + 1));
      members.push({ key, keyStart: i, keyEnd, value });
      i = skipSpace(text, value.end);
      if (text[i] === '}') return { type: 'object', start, end: i + 1, members };
      expectChar(text, i, ',');
      i = skipSpace(text, i + 1);
    }
  }
  if (c === '[') {
    let i = skipSpace(text, start + 1);
    if (text[i] === ']') return { type: 'other', start, end: i + 1 };
    for (;;) {
      const item = scanValue(text, i);
      i = skipSpace(text, item.end);
      if (text[i] === ']') return { type: 'other', start, end: i + 1 };
      expectChar(text, i, ',');
      i = skipSpace(text, i + 1);
    }
  }
  if (c === '"') return { type: 'other', start, end: stringEnd(text, start) };
  let end = start;
  while (end < text.length && !isSpace(text[end]) && !',]}'.includes(text[end] ?? '')) end += 1;
  if (end === start) throw new LayoutRefusal('its layout could not be read');
  return { type: 'other', start, end };
}

/** The leading spaces and tabs of the line that contains `pos`. */
function lineIndent(text: string, pos: number): string {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? '';
}

// --- Inserting a member -----------------------------------------------------------------------

/**
 * Adds `"key": value` as the last member of the object at `path` (keys from the root). The
 * object's own layout decides the form: a member on a line of its own, indented like the last
 * member, when the closing brace is on a later line; otherwise on the same line, with the
 * separators the object uses. An empty object is opened over lines when its parent spans lines.
 */
function addMember(text: string, path: string[], key: string, value: Json): string {
  const root = scanValue(text, skipSpace(text, 0));
  if (root.type !== 'object') throw new LayoutRefusal('its top level is not a JSON object');
  const eol = /\r?\n/.exec(text)?.[0] ?? '\n';
  const unit = indentUnit(text, root);

  let object: ObjectNode = root;
  let parent: ObjectNode | null = null;
  for (const name of path) {
    const found = object.members.filter((m) => m.key === name);
    if (found.length > 1) {
      throw new LayoutRefusal(`it names "${name}" more than once`);
    }
    const next = found[0]?.value;
    if (next?.type !== 'object') throw new LayoutRefusal(`"${name}" is not an object`);
    parent = object;
    object = next;
  }
  const keyText = JSON.stringify(key);

  const last = object.members.at(-1);
  if (last === undefined) {
    const spansLines = (o: ObjectNode) => text.slice(o.start, o.end).includes('\n');
    const holder = parent?.members.find((m) => m.value === object);
    let replacement: string;
    if (parent === null || holder === undefined || spansLines(parent)) {
      const indent = lineIndent(text, object.start);
      const inner = indent + unit;
      replacement = `{${eol}${inner}${keyText}: ${block(value, unit, eol, inner)}${eol}${indent}}`;
    } else {
      // An empty object has no separators of its own: those of its parent.
      const { colon, comma } = oneLineSeparators(text, parent, holder);
      replacement = `{${keyText}${colon}${inline(value, colon, comma)}}`;
    }
    return text.slice(0, object.start) + replacement + text.slice(object.end);
  }

  const tail = text.slice(last.value.end, object.end - 1);
  let insertion: string;
  if (tail.includes('\n')) {
    const between = text.slice(last.keyEnd, last.value.start);
    const colon = between.includes('\n') ? ': ' : between;
    const indent = lineIndent(text, last.keyStart);
    insertion = `,${eol}${indent}${keyText}${colon}${block(value, unit, eol, indent)}`;
  } else {
    const { colon, comma } = oneLineSeparators(text, object, last);
    insertion = `${comma}${keyText}${colon}${inline(value, colon, comma)}`;
  }
  return text.slice(0, last.value.end) + insertion + text.slice(last.value.end);
}

/**
 * The separators an object on one line uses: the colon of `member` (one of its members) and the
 * gap between two neighbouring members. With one member there is no gap to copy: spaced when the
 * brace or the colon is (decision 102).
 */
function oneLineSeparators(
  text: string,
  object: ObjectNode,
  member: Member,
): { colon: string; comma: string } {
  const between = text.slice(member.keyEnd, member.value.start);
  const colon = between.includes('\n') ? ': ' : between;
  const [previous, last] = [object.members.at(-2), object.members.at(-1)];
  let gap: string;
  if (previous !== undefined && last !== undefined) {
    gap = text.slice(previous.value.end, last.keyStart);
  } else {
    gap = isSpace(text[object.start + 1]) || colon.endsWith(' ') ? ', ' : ',';
  }
  return { colon, comma: gap.includes('\n') ? ', ' : gap };
}

/** The file's indentation step: that of the root's first member, else two spaces. */
function indentUnit(text: string, root: ObjectNode): string {
  const first = root.members[0];
  if (first === undefined || !text.slice(root.start, first.keyStart).includes('\n')) return '  ';
  const outer = lineIndent(text, root.start);
  const inner = lineIndent(text, first.keyStart);
  return inner.startsWith(outer) && inner.length > outer.length ? inner.slice(outer.length) : '  ';
}

/** A value over several lines, its continuation lines indented by `indent`. */
function block(value: Json, unit: string, eol: string, indent: string): string {
  return JSON.stringify(value, null, unit).replace(/\n/g, eol + indent);
}

/** A value on one line, with the object's own separators. */
function inline(value: Json, colon: string, comma: string): string {
  if (!isObject(value)) return JSON.stringify(value);
  const members = Object.entries(value).map(
    ([k, v]) => `${JSON.stringify(k)}${colon}${inline(v, colon, comma)}`,
  );
  return `{${members.join(comma)}}`;
}

/** Structural equality of parsed JSON values (key order does not matter). */
function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => jsonEqual(item, b[i]))
    );
  }
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && jsonEqual(a[k], b[k]))
  );
}
