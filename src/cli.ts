/**
 * Argument parsing, dispatch and exit codes. Exit codes: 0 success (warnings allowed), 1 validation
 * errors or a refused operation, 2 usage error, unreadable file or internal error.
 */
import { parseArgs } from 'node:util';
import type { ParseArgsConfig } from 'node:util';
import { add } from './commands/add';
import { check } from './commands/check';
import type { CommandContext } from './commands/context';
import { init } from './commands/init';
import { resolve } from './commands/resolve';
import { FileError, RefusedError, UsageError } from './io/errors';
import { VERSION } from './version';

type Options = NonNullable<ParseArgsConfig['options']>;
type Values = Record<string, string | boolean | undefined>;

interface Command {
  summary: string;
  usage: string;
  details: string;
  options: Options;
  run: (ctx: CommandContext, values: Values, positionals: string[]) => number | Promise<number>;
}

const GLOBAL_OPTIONS: Options = {
  file: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean' },
};

const GLOBAL_HELP = `Global options:
  --file <path>  Use this log file instead of the nearest TODO.yaml
  -h, --help     Show help
  --version      Show the offscope version`;

const str = (v: string | boolean | undefined) => (typeof v === 'string' ? v : undefined);

const COMMANDS: Record<string, Command> = {
  init: {
    summary: 'Create an empty TODO.yaml in the working directory',
    usage: 'offscope init [--file <path>]',
    details: 'Refuses (exit 1) when the file already exists.',
    options: {},
    run: (ctx, values, positionals) => {
      noPositionals('init', positionals);
      return init(ctx, { file: str(values.file) });
    },
  },
  add: {
    summary: 'Add an entry, read as YAML or JSON from stdin or --from',
    usage: 'offscope add [--from <file>] [--file <path>]',
    details: `Reads one mapping with the entry's fields: title, type, severity, area, files, finding,
trigger, and optionally notes and status (default "open"; "blocked" needs blocked_by and
blocked_reason). offscope assigns the id and the date; prints the new id on stdout.

Options:
  --from <file>  Read the entry from this file instead of standard input

Example:
  offscope add <<'EOF'
  title: Export button stays enabled while an export is running
  type: bug
  severity: medium
  area: web
  files: [src/app/export/export-button.component.ts]
  finding: A second click starts a parallel export.
  trigger: The next change to the export flow.
  EOF`,
    options: { from: { type: 'string' } },
    run: (ctx, values, positionals) => {
      noPositionals('add', positionals);
      return add(ctx, { file: str(values.file), from: str(values.from) });
    },
  },
  resolve: {
    summary: 'Delete fixed entries and unblock the entries that waited on them',
    usage: 'offscope resolve <id>... [--file <path>]',
    details: `Run it in the change that fixes the finding: git history is the record of resolved
entries. An id that is not in the log fails the whole call; nothing is changed then.`,
    options: {},
    run: (ctx, values, positionals) => resolve(ctx, { file: str(values.file), ids: positionals }),
  },
  check: {
    summary: 'Validate the log file',
    usage: 'offscope check [--strict] [--base <ref>] [--no-git] [--json] [--file <path>]',
    details: `Options:
  --strict       Fail (exit 1) on warnings too
  --base <ref>   Compare against the log file at this git ref instead of HEAD
  --no-git       Skip the git comparison
  --json         Print the result as JSON on stdout`,
    options: {
      strict: { type: 'boolean' },
      base: { type: 'string' },
      'no-git': { type: 'boolean' },
      json: { type: 'boolean' },
    },
    run: (ctx, values, positionals) => {
      noPositionals('check', positionals);
      return check(ctx, {
        file: str(values.file),
        strict: values.strict === true,
        base: str(values.base),
        noGit: values['no-git'] === true,
        json: values.json === true,
      });
    },
  },
};

function noPositionals(command: string, positionals: string[]) {
  if (positionals.length > 0) {
    throw new UsageError(`${command} takes no arguments (got "${positionals.join(' ')}").`);
  }
}

function mainHelp(): string {
  const width = Math.max(...Object.keys(COMMANDS).map((n) => n.length));
  const list = Object.entries(COMMANDS)
    .map(([name, c]) => `  ${name.padEnd(width)}  ${c.summary}`)
    .join('\n');
  return `offscope ${VERSION} - the out-of-scope findings log (TODO.yaml)

Usage: offscope <command> [options]

Commands:
${list}

${GLOBAL_HELP}

Run "offscope <command> --help" for the options of a command.
`;
}

function commandHelp(name: string, command: Command): string {
  return `${command.summary}.

Usage: ${command.usage}

${command.details}

${GLOBAL_HELP}
`;
}

/** Options of any command that take a value (`--file x`), so that the value is not the command. */
const VALUE_OPTIONS = new Set(
  [GLOBAL_OPTIONS, ...Object.values(COMMANDS).map((c) => c.options)].flatMap((options) =>
    Object.entries(options)
      .filter(([, o]) => o.type === 'string')
      .map(([name]) => `--${name}`),
  ),
);

/** Splits off the command name: the first argument that is neither an option nor its value. */
function splitCommand(args: readonly string[]): { name: string | undefined; rest: string[] } {
  const rest = [...args];
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i] ?? '';
    if (arg === '--') break;
    if (VALUE_OPTIONS.has(arg)) {
      i += 1;
      continue;
    }
    if (arg.startsWith('-')) continue;
    rest.splice(i, 1);
    return { name: arg, rest };
  }
  return { name: undefined, rest };
}

export async function main(args: readonly string[], ctx: CommandContext): Promise<number> {
  try {
    const { name, rest } = splitCommand(args);
    if (name === undefined) {
      if (rest.includes('--version')) {
        ctx.out(`${VERSION}\n`);
        return 0;
      }
      if (rest.includes('--help') || rest.includes('-h')) {
        ctx.out(mainHelp());
        return 0;
      }
      ctx.err(mainHelp());
      return 2;
    }
    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
    if (!command) throw new UsageError(`unknown command "${name}". Run "offscope --help".`);

    let parsed: ReturnType<typeof parseArgs>;
    try {
      parsed = parseArgs({
        args: rest,
        options: { ...GLOBAL_OPTIONS, ...command.options },
        allowPositionals: true,
        strict: true,
      });
    } catch (error) {
      // Node's messages go on to explain "--" at length; the first sentence is the useful part.
      const message = error instanceof Error ? error.message : String(error);
      const first = (/^.*?[.](?=\s|$)/.exec(message)?.[0] ?? message).replace(/([^.])$/, '$1.');
      throw new UsageError(`${first} Run "offscope ${name} --help".`);
    }
    const values = parsed.values as Values;
    if (values.help) {
      ctx.out(commandHelp(name, command));
      return 0;
    }
    if (values.version) {
      ctx.out(`${VERSION}\n`);
      return 0;
    }
    return await command.run(ctx, values, parsed.positionals);
  } catch (error) {
    if (error instanceof RefusedError) {
      ctx.err(`offscope: ${error.message}\n`);
      return 1;
    }
    if (error instanceof UsageError || error instanceof FileError) {
      ctx.err(`offscope: ${error.message}\n`);
      return 2;
    }
    const message = error instanceof Error ? error.message : String(error);
    ctx.err(
      `offscope: internal error: ${message}\nThis is a bug in offscope; please report it with the command that caused it.\n`,
    );
    return 2;
  }
}
