// The prepublishOnly check: a release never ships a changelog that says "unreleased".
import { describe, expect, it } from 'vitest';
import { changelogProblem } from '../../scripts/check-changelog.mjs';

const LOG = (heading: string) => `# Changelog\n\nIntro.\n\n${heading}\n\n- A change.\n`;

describe('changelogProblem', () => {
  it('accepts a dated section of the version', () => {
    expect(changelogProblem(LOG('## 0.1.0 – 2026-12-20'), '0.1.0')).toBeNull();
    expect(
      changelogProblem(LOG('## 0.1.0 – 2026-12-20').replace(/\n/g, '\r\n'), '0.1.0'),
    ).toBeNull();
  });

  it('refuses a section that is still unreleased', () => {
    expect(changelogProblem(LOG('## 0.1.0 – unreleased'), '0.1.0')).toContain('unreleased');
  });

  it('refuses a changelog without a section of the version', () => {
    expect(changelogProblem(LOG('## 0.1.0 – 2026-12-20'), '0.1.1')).toContain('no section');
    expect(changelogProblem(LOG('## 0.1.01 – 2026-12-20'), '0.1.0')).toContain('no section');
  });
});
