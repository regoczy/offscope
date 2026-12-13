/**
 * YAML parsing for the log file, and line lookup for a value path inside the parsed document.
 */
import { isMap, isScalar, isSeq, LineCounter, parseDocument } from 'yaml';
import type { Node } from 'yaml';
import { sanitize } from './diagnostics';

export type PathSegment = string | number;

export interface ParsedLog {
  ok: true;
  /** The plain value of the document (aliases resolved). */
  value: unknown;
  /** 1-based line of the value at `path`, or of its nearest existing ancestor. */
  lineOf(path: readonly PathSegment[], options?: { key?: boolean }): number | null;
  /** How the value at `path` is spelled in the file, when it is a scalar; null otherwise. */
  sourceOf(path: readonly PathSegment[]): string | null;
}

export interface YamlFailure {
  ok: false;
  /** `aliases`: the alias expansion limit was exceeded; `syntax`: anything else. */
  kind: 'syntax' | 'aliases';
  /** The parser's message, sanitised: one ASCII line. */
  message: string;
  line: number | null;
}

/** Aliases may not expand into more nodes than this (protects against "billion laughs"). */
export const MAX_ALIAS_COUNT = 100;

export function parseLog(text: string): ParsedLog | YamlFailure {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, {
    lineCounter,
    prettyErrors: false,
    uniqueKeys: true,
    version: '1.2',
    schema: 'core',
    merge: false,
  });
  const first = doc.errors[0];
  if (first) {
    return {
      ok: false,
      kind: 'syntax',
      message: sanitize(firstLine(first.message)),
      line: lineCounter.linePos(first.pos[0]).line,
    };
  }
  let value: unknown;
  try {
    value = doc.toJS({ maxAliasCount: MAX_ALIAS_COUNT });
  } catch (error) {
    // The yaml library throws a ReferenceError when the alias limit is exceeded.
    const aliases = error instanceof ReferenceError;
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      kind: aliases ? 'aliases' : 'syntax',
      message: sanitize(firstLine(message)),
      line: null,
    };
  }

  const lineAt = (offset: number) => lineCounter.linePos(offset).line;

  /** The node at `path`, or undefined when there is none. */
  const find = (path: readonly PathSegment[]): unknown => {
    let node: unknown = doc.contents;
    for (const segment of path) {
      if (isMap(node)) {
        node = node.items.find((p) => isScalar(p.key) && String(p.key.value) === segment)?.value;
      } else if (isSeq(node) && typeof segment === 'number') {
        node = node.items[segment];
      } else {
        return undefined;
      }
    }
    return node;
  };

  return {
    ok: true,
    value,
    lineOf(path, options = {}) {
      let node: unknown = doc.contents;
      let line: number | null = rangeStart(node, lineAt);
      for (const [i, segment] of path.entries()) {
        const last = i === path.length - 1;
        if (isMap(node)) {
          const pair = node.items.find((p) => isScalar(p.key) && String(p.key.value) === segment);
          if (!pair) return line;
          const keyLine = rangeStart(pair.key, lineAt);
          if (last && options.key) return keyLine ?? line;
          node = pair.value;
          line = rangeStart(node, lineAt) ?? keyLine ?? line;
        } else if (isSeq(node) && typeof segment === 'number') {
          node = node.items[segment];
          line = rangeStart(node, lineAt) ?? line;
        } else {
          return line;
        }
      }
      return line;
    },
    sourceOf(path) {
      const node = find(path);
      if (!isScalar(node) || !node.range) return null;
      return text.slice(node.range[0], node.range[1]);
    },
  };
}

function rangeStart(node: unknown, lineAt: (offset: number) => number): number | null {
  const range = (node as Node | null | undefined)?.range;
  return range ? lineAt(range[0]) : null;
}

function firstLine(message: string): string {
  return message.split('\n')[0]?.trim() ?? message;
}
