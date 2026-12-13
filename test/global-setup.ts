// Builds dist/offscope.mjs once before the tests, so integration tests never run a stale bundle.
import { buildCli } from '../scripts/build.mjs';

export default async function setup() {
  await buildCli();
}
