/**
 * The JSON Schema of format v1 (docs/spec.md, "JSON Schema"), derived from the zod model so that
 * the two cannot drift apart. It describes the structure of the file and of each entry; rules
 * that relate values (references, ids against next_id, dates, git history) are checked by
 * `offscope check` only.
 */
import * as z from 'zod';
import { FORMAT_VERSION, logFileSchema } from './model';

/**
 * The schema's stable public address and `$id`. `init` writes it into every new log as the
 * yaml-language-server modeline, so it never changes within format v1. Served from the main
 * branch of the repository.
 */
export const SCHEMA_URL =
  'https://raw.githubusercontent.com/regoczy/offscope/main/schema/offscope.v1.schema.json';

/** Draft-07: the draft editors (yaml-language-server among them) support most widely. */
export function logJsonSchema(): Record<string, unknown> {
  const generated = z.toJSONSchema(logFileSchema, { target: 'draft-07', io: 'input' });
  const { $schema, ...rest } = generated;
  return {
    $schema,
    $id: SCHEMA_URL,
    title: `offscope log, format version ${FORMAT_VERSION}`,
    description:
      'An out-of-scope findings log (TODO.yaml), managed by offscope. This schema covers the structure of the file; "offscope check" is the authority on every rule.',
    ...rest,
  };
}
