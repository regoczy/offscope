# Reviews

Review steps (R1, R2, R3) each produce one document here:
`YYYY-MM-DD-RN-<scope>.md`. A review is two sessions (plan decision D14): the review session writes
the document and changes no code; a later fix-pass session (RN-fix) works through it. The user may
veto findings in between by editing the document.

## Review document

Addressed to the fresh session that will fix the findings. Contents:

1. **Scope:** the slices and the commit range reviewed.
2. **Verification:** what was verified and how (gate run, adversarial inputs tried, documents
   compared), and what was not.
3. **Findings**, most severe first. Each with:
   - an id (`F1`, `F2`, …) and a severity (critical / high / medium / low);
   - the location as `file:line`;
   - how it was established: **reproduced**, **confirmed by reading**, or **plausible**;
   - a fix direction.

Decisions recorded in the plan's §2 or the spec's decisions table are not findings – unless the
review shows that a decision causes harm, which is then a finding against the decision, addressed
to the user.

## Fix pass

The fix-pass session reads the review document and, for every finding, either fixes it with a
regression test, or records in the document why it is not fixed: **rejected** (with the reason) or
**deferred** (with the id of the `TODO.yaml` entry that tracks it). It finishes like a build slice:
gate, handoff note `docs/slices/RN-fix-handoff.md`, progress table, commit.
