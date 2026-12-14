// prepublishOnly: refuses to publish a version whose CHANGELOG.md section is missing or still
// says "unreleased". The release sets the date; this only makes sure it was not forgotten.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Why `changelog` is not ready for `version`, or null when it is. */
export function changelogProblem(changelog, version) {
  const heading = changelog
    .split(/\r?\n/)
    .find((line) => line.startsWith('## ') && line.slice(3).split(/\s/)[0] === version);
  if (heading === undefined) return `CHANGELOG.md has no section "## ${version} – <date>".`;
  if (/unreleased/i.test(heading)) {
    return `CHANGELOG.md still heads ${version} "${heading.slice(3)}"; replace "unreleased" with the release date.`;
  }
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  const problem = changelogProblem(read('CHANGELOG.md'), JSON.parse(read('package.json')).version);
  if (problem !== null) {
    console.error(`offscope: ${problem}`);
    process.exit(1);
  }
}
