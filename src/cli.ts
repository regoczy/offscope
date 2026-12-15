/**
 * Argument parsing, dispatch and exit codes. Exit codes: 0 success (warnings allowed), 1 validation
 * errors or a refused operation, 2 usage error, unreadable file or internal error.
 */
import { parseArgs } from 'node:util';
import type { ParseArgsConfig } from 'node:util';
import { add } from './commands/add';
import { check } from './commands/check';
import type { CommandContext } from './commands/context';
import { FILTER_HELP, FILTER_OPTIONS, readFilter } from './commands/filters';
import type { OptionValues } from './commands/filters';
import { guide } from './commands/guide';
import { history } from './commands/history';
import { hook } from './commands/hook';
import { init } from './commands/init';
import { list } from './commands/list';
import { related } from './commands/related';
import { render } from './commands/render';
import { resolve } from './commands/resolve';
import { schema } from './commands/schema';
import { view } from './commands/view';
import { FileError, RefusedError, UsageError } from './io/errors';
import { ISSUES_URL, VERSION } from './version';

type Options = NonNullable<ParseArgsConfig['options']>;
type Values = OptionValues;

interface Command {
  summary: string;
  usage: string;
  details: string;
  options: Options;
  /** Options whose value may be left out (`--diff`, `--diff=<ref>`), with the value they then get. */
  optionalValues?: Record<string, string>;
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

const str = (v: Values[string]) => (typeof v === 'string' ? v : undefined);

const COMMANDS: Record<string, Command> = {
  init: {
    summary: 'Create an empty TODO.yaml in the working directory',
    usage: 'offscope init [--claude] [--file <path>]',
    details: `Refuses (exit 1) when the file already exists.

Options:
  --claude  Set the repository up for Claude Code as well: create TODO.yaml unless an offscope
            log is there already, enable the offscope plugin in .claude/settings.json, and add
            the convention as .claude/rules/offscope.md, which every session loads, with or
            without the plugin. Existing files keep their content; prints a paragraph for the
            commit or pull request when it changed something. Run it where sessions start, the
            top of the repository; not with --file.`,
    options: { claude: { type: 'boolean' } },
    run: (ctx, values, positionals) => {
      noPositionals('init', positionals);
      return init(ctx, { file: str(values.file), claude: values.claude === true });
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
  list: {
    summary: 'List the open entries; --all adds the wontfix decisions',
    usage: 'offscope list [filters] [--all] [--json] [--file <path>]',
    details: `Prints the open work - open and blocked entries, in log order - as a table, then the
counts. The wontfix decisions are counted, and shown with --all.

${FILTER_HELP}

Options:
  --json              Print the entries as JSON on stdout (always with the decisions)`,
    options: { ...FILTER_OPTIONS, json: { type: 'boolean' } },
    run: (ctx, values, positionals) => {
      noPositionals('list', positionals);
      return list(ctx, {
        file: str(values.file),
        filter: readFilter(values),
        json: values.json === true,
      });
    },
  },
  related: {
    summary: 'Show the entries whose files overlap the given or the changed paths',
    usage: 'offscope related [<path>...] [--diff[=<ref>]] [--staged] [--json] [--file <path>]',
    details: `Paths are relative to the working directory. An entry matches when one of its files equals
a path, or one of the two is a directory that contains the other (case-sensitive, as git
compares; an existing path is first spelled as the file system spells it). Entries of every status are shown, wontfix decisions included. The exit code is 0
whether or not anything matches.

Options:
  --diff[=<ref>]  Add the files changed against <ref> (default HEAD), staged or not, and the
                  untracked files. A ref needs the equals sign: --diff=main
  --staged        Add the staged files
  --json          Print the result as JSON on stdout`,
    options: {
      diff: { type: 'string' },
      staged: { type: 'boolean' },
      json: { type: 'boolean' },
    },
    optionalValues: { diff: 'HEAD' },
    run: (ctx, values, positionals) =>
      related(ctx, {
        file: str(values.file),
        paths: positionals,
        diff: str(values.diff),
        staged: values.staged === true,
        json: values.json === true,
      }),
  },
  render: {
    summary: 'Render the log as Markdown or as an HTML page',
    usage:
      'offscope render --format md|html [-o <file>] [filters] [--all] [--[no-]history] [--file <path>]',
    details: `Markdown: the open work - a summary, a table and one section per entry - for a pull request
or an issue. The wontfix decisions are counted, and included with --all.

HTML: one self-contained page with search, filters and sorting; it makes no network request. It
always includes the wontfix decisions, on their own tab; the filters narrow the entries. A
Resolved tab lists the entries resolved in the git history of the log.
"offscope view" writes the page of the whole log and opens it.

Options:
  --format md|html     The output format
  -o, --output <file>  Write to this file instead of standard output
  --history            Include the resolved entries, read from git history (the default for
                       html; for md only with this option)
  --no-history         Leave them out

${FILTER_HELP}`,
    options: {
      ...FILTER_OPTIONS,
      format: { type: 'string' },
      output: { type: 'string', short: 'o' },
      history: { type: 'boolean' },
      'no-history': { type: 'boolean' },
    },
    run: (ctx, values, positionals) => {
      noPositionals('render', positionals);
      return render(ctx, {
        file: str(values.file),
        format: str(values.format),
        output: str(values.output),
        filter: readFilter(values),
        history: historyChoice(values),
      });
    },
  },
  view: {
    summary: 'Open the log as an HTML page in the browser',
    usage: 'offscope view [--no-open] [--no-history] [-o <file>] [--file <path>]',
    details: `Writes the HTML page of the whole log - search, filters, sorting, and a prompt to copy for
each entry, and the entries resolved in its git history - into a private directory under the OS
temp directory, prints its path and opens it in the default browser. The page is read-only and
makes no network request; run "view" again after the log changed.

Options:
  --no-open            Write the page and print its path, but do not open it
  --no-history         Leave out the resolved entries (no git history is read)
  -o, --output <file>  Write the page to this file instead`,
    options: {
      'no-open': { type: 'boolean' },
      'no-history': { type: 'boolean' },
      output: { type: 'string', short: 'o' },
    },
    run: (ctx, values, positionals) => {
      noPositionals('view', positionals);
      return view(ctx, {
        file: str(values.file),
        output: str(values.output),
        open: values['no-open'] !== true,
        history: values['no-history'] !== true,
      });
    },
  },
  history: {
    summary: 'Show the resolved entries, read from the git history of the log',
    usage: 'offscope history [<id>] [--json] [--file <path>]',
    details: `Resolved entries are not stored: resolving deletes them, and git history is the record.
Without an id: the resolved entries, newest first - when each was logged and resolved, the days it
was open, and the commit that resolved it. With an id: that entry's last text and both commits; for
an id that is still in the log, the entry and the commit that logged it.

Options:
  --json  Print the result as JSON on stdout`,
    options: { json: { type: 'boolean' } },
    run: (ctx, values, positionals) => {
      if (positionals.length > 1) {
        throw new UsageError(`history takes at most one id (got "${positionals.join(' ')}").`);
      }
      return history(ctx, {
        file: str(values.file),
        id: positionals[0],
        json: values.json === true,
      });
    },
  },
  guide: {
    summary: 'Print the logging convention, written for a coding agent',
    usage: 'offscope guide',
    details: `When to log an out-of-scope finding, how to fill each field, and the commands. The
offscope plugin for Claude Code ships the same text as its "log" skill, and
"offscope init --claude" points every Claude Code session at it. For other coding agents, point
the agent instructions of the project (AGENTS.md, for example) at "offscope guide".`,
    options: {},
    run: (ctx, _values, positionals) => {
      noPositionals('guide', positionals);
      return guide(ctx);
    },
  },
  hook: {
    summary: 'The Claude Code hook entry point (reads the hook input on stdin)',
    usage: 'offscope hook',
    details: `Run by the offscope plugin's hooks, not by hand. SessionStart: tells the session that the
repository logs findings with offscope. PostToolUse of Edit, Write and NotebookEdit: checks an
edited TODO.yaml (errors: exit 2, reported to Claude), and names the open entries whose files
overlap another edited file, once per session. Silent in a repository without a log; any other
failure exits 0.`,
    options: {},
    run: (ctx) => hook(ctx),
  },
  schema: {
    summary: 'Print the JSON Schema of the log format',
    usage: 'offscope schema',
    details: `For editor support while the log is typed. The schema describes the structure of the file
and of each entry; "offscope check" remains the authority on every rule.`,
    options: {},
    run: (ctx, _values, positionals) => {
      noPositionals('schema', positionals);
      return schema(ctx);
    },
  },
};

/** `--history` is true, `--no-history` false, neither undefined; both are a usage error. */
function historyChoice(values: Values): boolean | undefined {
  if (values.history === true && values['no-history'] === true) {
    throw new UsageError('--history and --no-history exclude each other.');
  }
  if (values.history === true) return true;
  return values['no-history'] === true ? false : undefined;
}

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

/**
 * Options of any command that take a value (`--file x`, `-o x`), so that the value is not taken
 * for the command. An option whose value is optional takes it only after an equals sign.
 */
const VALUE_OPTIONS = new Set(
  [
    { options: GLOBAL_OPTIONS, optional: {} },
    ...Object.values(COMMANDS).map((c) => ({
      options: c.options,
      optional: c.optionalValues ?? {},
    })),
  ].flatMap(({ options, optional }) =>
    Object.entries(options)
      .filter(([name, o]) => o.type === 'string' && !Object.hasOwn(optional, name))
      .flatMap(([name, o]) => [`--${name}`, ...(o.short ? [`-${o.short}`] : [])]),
  ),
);

/** An optional-value option given without one (`--diff`) gets its default (`--diff=HEAD`). */
function fillOptionalValues(args: readonly string[], command: Command): string[] {
  const optional = command.optionalValues ?? {};
  const end = args.indexOf('--');
  return args.map((arg, i) => {
    if (end !== -1 && i > end) return arg;
    const name = arg.startsWith('--') ? arg.slice(2) : '';
    const value = Object.hasOwn(optional, name) ? optional[name] : undefined;
    return value === undefined ? arg : `${arg}=${value}`;
  });
}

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
        args: fillOptionalValues(rest, command),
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
      `offscope: internal error: ${message}\nThis is a bug in offscope; please report it with the command that caused it at ${ISSUES_URL}\n`,
    );
    return 2;
  }
}
