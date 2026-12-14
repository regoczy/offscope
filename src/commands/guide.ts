/** `offscope guide`: print the canonical logging convention (docs/spec.md, "guide"). */
import { GUIDE_TEXT } from '../core/guide';
import type { CommandContext } from './context';

export function guide(ctx: CommandContext): number {
  ctx.out(GUIDE_TEXT);
  return 0;
}
