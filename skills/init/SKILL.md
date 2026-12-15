---
name: init
description: >-
  Only when the user asks to set up offscope (the out-of-scope findings log) in this repository;
  not otherwise. Creates TODO.yaml and the Claude Code files with "offscope init --claude".
---

Set up offscope in this repository. Do not create or edit the files yourself: the command does
that, and it leaves the content of existing files as it is.

1. In the directory where Claude Code sessions for this repository start - normally the top of
   the repository - run:
   `node "${CLAUDE_PLUGIN_ROOT}/dist/offscope.mjs" init --claude`
2. Report the result to the user: each file it created, updated or left as it was, and any note
   it printed (sessions starting in another directory, files that git ignores). If it refused
   (exit 1) or failed (exit 2), say what it printed and stop: the message names the file and the
   problem. Files it reported before the message are done; running it again completes the rest.
3. When it created or changed a file, its output ends with a paragraph for the commit or pull
   request. Show that paragraph to the user as printed, and suggest committing `TODO.yaml`,
   `.claude/settings.json` and `.claude/rules/offscope.md` together. When the user asks you to
   commit or to open the pull request, use the paragraph in the message or the description. Do
   not commit unless asked.
4. Mention that CI can protect the log whoever edits it: the CI section of the setup guide,
   https://github.com/regoczy/offscope/blob/main/docs/setup.md#ci, shows the workflow step.
5. When it ended with exit 0, the convention applies to this session too, from now on: this
   session started before the repository had a log, so it got no message from offscope at session
   start and did not load `.claude/rules/offscope.md`. Follow the offscope:log skill for the rest
   of this session - log every bug or improvement outside the current task instead of fixing or
   dropping it - and run offscope as `node "${CLAUDE_PLUGIN_ROOT}/dist/offscope.mjs" <command>`.
   Sessions started from now on get both by themselves.
