/** `offscope schema`: the JSON Schema of format v1 (docs/spec.md, "schema"). */
import { logJsonSchema } from '../core/schema';
import { asciiJson } from '../render/text';
import type { CommandContext } from './context';

export function schema(ctx: CommandContext): number {
  ctx.out(asciiJson(logJsonSchema()));
  return 0;
}
