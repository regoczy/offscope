/** What a command gets from the CLI: the environment, never globals. */
export interface CommandContext {
  cwd: string;
  /** The current instant; commands derive the local date from it. */
  now: Date;
  out: (text: string) => void;
  err: (text: string) => void;
  /** All of standard input, or null when it is a terminal (nothing was piped in). */
  readStdin: () => Promise<string | null>;
}

export interface CommandOptions {
  file?: string | undefined;
}
