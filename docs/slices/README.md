# Handoff notes

Every build slice (S1–S7) and fix pass (R1-fix, …) ends with a handoff note here:
`SN-handoff.md` (or `RN-fix-handoff.md`). It is addressed to the fresh session that implements the
next step, which reads **all** earlier notes before starting. Keep it to about 60 lines: what the
next session needs and cannot easily see in the code, the spec or `git log`.

The plan says what was intended; the spec and these notes say what was actually built. Where they
disagree, the code, the spec and the notes win.

## Template

```markdown
# SN – <title>: handoff

- **Date:** YYYY-MM-DD
- **Commit:** <subject of the slice's commit>
- **Per-slice plan:** docs/plans/YYYY-MM-DD-sN-<name>.md

## What was built
<Commands, modules and behaviour added; one bullet each, with file paths.>

## Deviations from the plan
<Each one also has a line in the spec's decisions table. "None" if none.>

## Layout changes
<Directories or modules that differ from the plan's §7. "None" if none.>

## For the next slices
<Things that are easy to get wrong: invariants, helpers to reuse, traps found on the way.>

## Open questions and logged findings
<Questions for the user; ids of entries added to TODO.yaml during the slice.>

## Verification
<What the gate covers; what was checked by hand, and how.>
```
