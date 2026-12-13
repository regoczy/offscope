/**
 * A line model of a text, for line-based edits that leave every other byte as it is. Lines keep
 * their own terminators, so LF, CRLF and a missing final newline survive untouched.
 */
import { LayoutError } from './errors';

export class Lines {
  /** Offset of the first character of every line. */
  private readonly starts: number[] = [0];

  constructor(readonly text: string) {
    for (let i = 0; i < text.length; i += 1) {
      if (text[i] === '\n') this.starts.push(i + 1);
    }
    // A text that ends with a line break has no further line.
    if (this.starts.length > 1 && this.starts.at(-1) === text.length) this.starts.pop();
    if (text.length === 0) this.starts.length = 0;
  }

  get count(): number {
    return this.starts.length;
  }

  /** The line break the file uses: that of its first line, LF when it has none. */
  get eol(): string {
    const first = this.text.indexOf('\n');
    return first > 0 && this.text[first - 1] === '\r' ? '\r\n' : '\n';
  }

  /** True when the last line ends with a line break (or the text is empty). */
  get endsWithNewline(): boolean {
    return this.text.length === 0 || this.text.endsWith('\n');
  }

  /** 0-based line of an offset. An offset at the very end belongs to the last line. */
  lineOf(offset: number): number {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((this.starts[mid] ?? 0) <= offset) low = mid;
      else high = mid - 1;
    }
    return low;
  }

  /** Offset where line `i` starts; `count` gives the end of the text. */
  start(i: number): number {
    return i >= this.starts.length ? this.text.length : (this.starts[i] ?? 0);
  }

  /** Offset after line `i` including its terminator (the start of the next line). */
  end(i: number): number {
    return this.start(i + 1);
  }

  /** The content of line `i`, without its terminator. */
  content(i: number): string {
    return this.text.slice(this.start(i), this.end(i)).replace(/\r?\n$/, '');
  }

  isBlank(i: number): boolean {
    return this.content(i).trim() === '';
  }

  /** Column of the first non-space character (spaces only: YAML indents with spaces). */
  indent(i: number): number {
    const content = this.content(i);
    return content.length - content.trimStart().length;
  }

  isComment(i: number): boolean {
    return this.content(i).trimStart().startsWith('#');
  }

  /** Column of an offset within its line. */
  column(offset: number): number {
    return offset - this.start(this.lineOf(offset));
  }
}

export interface TextEdit {
  start: number;
  end: number;
  text: string;
}

/**
 * Applies edits that do not overlap (insertions at the same offset keep their order). Overlapping
 * edits mean a layout the editing code did not foresee: refused, never applied.
 */
export function applyEdits(text: string, edits: readonly TextEdit[]): string {
  const sorted = edits
    .map((edit, order) => ({ edit, order }))
    .sort((a, b) => a.edit.start - b.edit.start || a.order - b.order);
  let result = '';
  let cursor = 0;
  for (const { edit } of sorted) {
    if (edit.start < cursor) throw new LayoutError('the edits overlap in this layout');
    result += text.slice(cursor, edit.start) + edit.text;
    cursor = edit.end;
  }
  return result + text.slice(cursor);
}

/** Converts LF line breaks of generated text to the file's line break. */
export function withEol(text: string, eol: string): string {
  return eol === '\n' ? text : text.replace(/\n/g, eol);
}
