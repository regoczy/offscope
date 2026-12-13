/**
 * Syntax of a path in an entry's `files` list: relative to the root, forward slashes, no `.` or
 * `..` or empty segments, no glob characters.
 */

/** Why the path is not acceptable, or null when it is. */
export function pathSyntaxProblem(path: string): string | null {
  if (path.length === 0) return 'it is empty';
  if (path.includes('\\')) return 'it contains a backslash; use forward slashes';
  if (/[\r\n\t]/.test(path)) return 'it contains a line break or a tab';
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path)) {
    return 'it is absolute; paths are relative to the directory of the log file';
  }
  if (/[*?]/.test(path)) return 'it contains a glob character (* or ?); list paths, not patterns';
  const segments = path.split('/');
  if (segments.includes('..')) return 'it contains a ".." segment; paths stay inside the root';
  if (segments.includes('.')) return 'it contains a "." segment';
  if (segments.includes('')) {
    return path.endsWith('/')
      ? 'it ends with "/"; write directories without the trailing slash'
      : 'it contains an empty segment ("//")';
  }
  return null;
}

/** The canonical spelling of a path with a syntax problem, when one can be derived. */
export function suggestPath(path: string): string | null {
  // An absolute path cannot be made relative without knowing where the root is.
  if (path.startsWith('/') || path.startsWith('\\') || /^[A-Za-z]:/.test(path)) return null;
  const candidate = path
    .replace(/\\/g, '/')
    .split('/')
    .filter((s) => s !== '' && s !== '.')
    .join('/');
  return candidate !== path && pathSyntaxProblem(candidate) === null ? candidate : null;
}
