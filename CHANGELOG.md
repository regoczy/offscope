# Changelog

All notable changes to offscope. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [Semantic Versioning](https://semver.org/). While the version is 0.x, a minor
version may change the command line; the file format changes only with a new format `version` and
a migration.

## 0.1.1 – 2026-12-14

No change to the CLI, the format or the plugin. The first version published by the release
workflow through npm trusted publishing, so it carries a provenance attestation.

## 0.1.0 – 2026-12-14

The first release.

- **Format v1** of `TODO.yaml`: `version`, `next_id`, optional `id_prefix`, and entries with `type`
  (`bug` | `improvement`), `status` (`open` | `blocked` | `wontfix` – resolving deletes an entry),
  `severity`, `area`, `files`, `finding`, `trigger`, `notes` and `logged`. A JSON Schema for
  editors, and a modeline in every log that `init` creates.
- **`check`**: every rule of the format, stable diagnostic codes with a remedy, `--json`, warnings
  for paths that no longer exist (`--strict` fails on them), and a comparison with the committed
  version (or with `--base <ref>` in CI) so that ids are never reused.
- **`init`, `add`, `resolve`**: the tool writes the log – ids, dates, unblocking – with minimal
  diffs, verified before the file is replaced, under a lock.
- **`list`, `related`, `render --format md`**: the open work, the entries a change touches, and
  Markdown for pull requests.
- **`view`, `render --format html`**: one self-contained page with search, filters, decisions and
  the resolved entries; no network request.
- **`history`**: resolved entries read from git history.
- **Claude Code plugin**: the convention as the `offscope:log` skill (also `offscope guide`), the
  `offscope:fix` skill, and hooks that report an invalid log after an edit and name the open
  entries of a file when it is touched. A marketplace in the repository installs it from npm.
