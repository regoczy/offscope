// Regenerates schema/offscope.v1.schema.json from the built CLI (`offscope schema`). A test keeps
// the committed file in sync with the zod model; run `npm run build && npm run schema` after
// changing the model.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../dist/offscope.mjs', import.meta.url));
const target = fileURLToPath(new URL('../schema/offscope.v1.schema.json', import.meta.url));
const schema = execFileSync(process.execPath, [cli, 'schema'], { encoding: 'utf8' });
mkdirSync(fileURLToPath(new URL('../schema/', import.meta.url)), { recursive: true });
writeFileSync(target, schema);
console.log(`Wrote ${target}`);
