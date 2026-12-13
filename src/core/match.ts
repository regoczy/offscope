/**
 * The one path-matching rule (docs/spec.md, "related"): two root-relative paths overlap when they
 * are equal or one is a parent directory of the other. Paths are compared case-sensitively, as git
 * does. The root itself is written `.` and is a parent of every path.
 */

export const ROOT_PATH = '.';

export function pathsOverlap(a: string, b: string): boolean {
  if (a === b || a === ROOT_PATH || b === ROOT_PATH) return true;
  return b.startsWith(`${a}/`) || a.startsWith(`${b}/`);
}

/** The paths of `files` that overlap at least one of `queries`, in the order of `files`. */
export function matchFiles(files: readonly string[], queries: readonly string[]): string[] {
  return files.filter((file) => queries.some((query) => pathsOverlap(file, query)));
}
