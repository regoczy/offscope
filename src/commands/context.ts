/** What a command gets from the CLI: the environment, never globals. */
export interface CommandContext {
  cwd: string;
  /** The current instant; commands derive the local date from it. */
  now: Date;
  out: (text: string) => void;
  err: (text: string) => void;
  /** All of standard input as bytes, or null when it is a terminal (nothing was piped in). */
  readStdin: () => Promise<Uint8Array | null>;
  /** The path of the running CLI script (`process.argv[1]`); the hook names it to the session. */
  script?: string | undefined;
}

export interface CommandOptions {
  file?: string | undefined;
}
