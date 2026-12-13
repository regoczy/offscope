/** Failures that end a command with exit code 2 and a one-line message, never a stack trace. */
export class UsageError extends Error {
  override readonly name = 'UsageError';
}

export class FileError extends Error {
  override readonly name = 'FileError';
}
