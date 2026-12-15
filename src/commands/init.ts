/**
 * `offscope init`: create an empty v1 log; never overwrite one. With `--claude`, also wire the
 * repository for Claude Code: the plugin in `.claude/settings.json` and the convention in
 * `.claude/rules/offscope.md`.
 */
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import {
  CLAUDE_SETTINGS_FILE,
  PLUGIN_ID,
  RULE_FILE,
  pullRequestParagraph,
  ruleFileText,
} from '../core/claude';
import { looksLikeOffscopeLog } from '../core/hook';
import { LOG_FILE_NAME } from '../core/model';
import { mergeClaudeSettings } from '../core/settings';
import type { SettingsAddition } from '../core/settings';
import { emptyLog } from '../core/template';
import { FileError, RefusedError, UsageError } from '../io/errors';
import { caseVariant, directoryNames } from '../io/discover';
import { decodeUtf8, describeFsError, readLogFile, replaceFile } from '../io/files';
import { workTreePlace } from '../io/git';
import type { CommandContext, CommandOptions } from './context';
import { displayPath } from './paths';

export interface InitOptions extends CommandOptions {
  /** Also add the Claude Code wiring next to the log. */
  claude?: boolean | undefined;
}

export async function init(ctx: CommandContext, options: InitOptions): Promise<number> {
  if (options.claude !== true) return createLog(ctx, options.file);
  if (options.file !== undefined) {
    throw new UsageError(
      '--claude and --file exclude each other: Claude Code reads its settings in the directory a session starts in, so the setup goes next to TODO.yaml in the working directory.',
    );
  }
  return initClaude(ctx);
}

/** Plain `init`: create the log, refuse (exit 1) when the file exists. */
function createLog(ctx: CommandContext, file: string | undefined): number {
  const target = file !== undefined ? resolve(ctx.cwd, file) : join(ctx.cwd, LOG_FILE_NAME);
  const shown = displayPath(ctx.cwd, target);
  if (createExclusive(target, emptyLog(), shown) === 'exists') {
    ctx.err(`offscope: ${existsMessage(target, shown)}; nothing was changed.\n`);
    return 1;
  }
  ctx.out(`Created ${shown}. Log findings with "offscope add"; validate with "offscope check".\n`);
  return 0;
}

/**
 * `init --claude`: the log, the settings and the rule file, in this order. Each is reported as
 * created, updated or already in place as soon as it is handled, so a refusal or a failed write
 * later still leaves the list of what was done before the message; running again completes it.
 */
async function initClaude(ctx: CommandContext): Promise<number> {
  let changed = false;

  // The log: created when missing; an existing file must be an offscope log.
  const log = join(ctx.cwd, LOG_FILE_NAME);
  if (createExclusive(log, emptyLog(), LOG_FILE_NAME) === 'created') {
    ctx.out(`Created ${LOG_FILE_NAME}.\n`);
    changed = true;
  } else {
    if (!directoryNames(ctx.cwd).includes(LOG_FILE_NAME)) {
      throw new RefusedError(`${existsMessage(log, LOG_FILE_NAME)}; nothing was changed.`);
    }
    if (!looksLikeOffscopeLog(readLogFile(log, LOG_FILE_NAME).text)) {
      throw new RefusedError(
        `${LOG_FILE_NAME} exists but is not an offscope log (it has no top-level "version:" or "next_id:" line); nothing was changed.`,
      );
    }
    ctx.out(`${LOG_FILE_NAME}: already an offscope log.\n`);
  }

  // The settings: the plugin and its marketplace, added to what the file has.
  const settings = join(ctx.cwd, ...CLAUDE_SETTINGS_FILE.split('/'));
  const current = readOptional(settings);
  if (current?.encoding) {
    throw new RefusedError(settingsRefusal('it is not UTF-8'));
  }
  const merged = mergeClaudeSettings(current === null ? null : current.text);
  const off = ` It switches the offscope plugin off ("${PLUGIN_ID}": false); that is left as it is.`;
  switch (merged.kind) {
    case 'refused':
      throw new RefusedError(settingsRefusal(merged.reason));
    case 'unchanged':
      ctx.out(`${CLAUDE_SETTINGS_FILE}: already set up.${merged.pluginDisabled ? off : ''}\n`);
      break;
    case 'created':
      makeParent(settings, CLAUDE_SETTINGS_FILE);
      createExclusive(settings, merged.text, CLAUDE_SETTINGS_FILE, true);
      ctx.out(`Created ${CLAUDE_SETTINGS_FILE}: ${describeAdded(merged.added)}.\n`);
      changed = true;
      break;
    case 'updated':
      await replaceFile(settings, merged.text, CLAUDE_SETTINGS_FILE);
      ctx.out(
        `Updated ${CLAUDE_SETTINGS_FILE}: ${describeAdded(merged.added)}.${merged.pluginDisabled ? off : ''}\n`,
      );
      changed = true;
      break;
  }

  // The rule file: created when missing; an existing one is the team's and is left alone.
  const rule = join(ctx.cwd, ...RULE_FILE.split('/'));
  if (exists(rule)) {
    ctx.out(`${RULE_FILE}: exists, left as it is.\n`);
  } else {
    makeParent(rule, RULE_FILE);
    createExclusive(rule, ruleFileText(), RULE_FILE, true);
    ctx.out(`Created ${RULE_FILE}: the convention for every Claude Code session here.\n`);
    changed = true;
  }

  const place = await workTreePlace(ctx.cwd, [CLAUDE_SETTINGS_FILE, RULE_FILE]);
  if (place !== null && place.prefix !== '') {
    ctx.err(
      `Note: this directory is not the top of its git work tree. Claude Code reads ${CLAUDE_SETTINGS_FILE} and .claude/rules/ in the directory a session starts in: start sessions here for this setup to apply.\n`,
    );
  }
  if (place !== null && place.ignored.length > 0) {
    const them = place.ignored.length === 1 ? 'it' : 'them';
    ctx.err(
      `Note: git ignores ${place.ignored.join(' and ')}, so the other developers will not get ${them}. Commit ${them} with "git add --force", or change the ignore rule.\n`,
    );
  }

  if (changed) ctx.out(`\n${pullRequestParagraph()}\n`);
  return 0;
}

function describeAdded(added: readonly SettingsAddition[]): string {
  const parts = added.map((a) =>
    a === 'plugin' ? 'enables the offscope plugin' : 'declares its marketplace',
  );
  return parts.join(' and ');
}

function settingsRefusal(reason: string): string {
  return `${CLAUDE_SETTINGS_FILE} was not changed: ${reason}. Fix it, then run "offscope init --claude" again.`;
}

/** Creates a file exclusively; 'exists' when there is one already (never overwritten). */
function createExclusive(
  path: string,
  content: string,
  shown: string,
  mustCreate = false,
): 'created' | 'exists' {
  try {
    // 'wx': create exclusively, so an existing file is never overwritten, even in a race.
    writeFileSync(path, content, { encoding: 'utf8', flag: 'wx' });
    return 'created';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST' && !mustCreate) return 'exists';
    throw new FileError(`cannot create ${shown}: ${describeFsError(error)}`);
  }
}

/** "TODO.yaml already exists", naming a file that differs only in case. */
function existsMessage(target: string, shown: string): string {
  // On a case-insensitive file system the existing file may be spelled differently.
  const variant = caseVariant(directoryNames(dirname(target)), basename(target));
  const hint =
    variant === null
      ? ''
      : ` (as ${variant}; the log must be named ${basename(target)} in exact case - rename it)`;
  return `${shown} already exists${hint}`;
}

function makeParent(path: string, shown: string): void {
  try {
    mkdirSync(dirname(path), { recursive: true });
  } catch (error) {
    throw new FileError(`cannot create ${shown}: ${describeFsError(error)}`);
  }
}

function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/** A file's content, or null when it does not exist. */
function readOptional(path: string): ReturnType<typeof decodeUtf8> | null {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new FileError(`cannot read ${CLAUDE_SETTINGS_FILE}: ${describeFsError(error)}`);
  }
  return decodeUtf8(bytes);
}
