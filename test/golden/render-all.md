# Out-of-scope findings

3 open (1 blocked), 1 wontfix.

## Open work

| ID | Type | Severity | Status | Area | Title |
| --- | --- | --- | --- | --- | --- |
| TODO-1 | bug | medium | open | web | Export button stays enabled |
| TODO-3 | improvement | low | blocked | api | Retry \| policy \*is\* \[dup\](http://x) \<img src=x\> \# \`code\` \\u001b\[31m |
| TODO-6 | bug | high | open | api | Café menu – 日本 |

### TODO-1: Export button stays enabled

- Type: bug
- Severity: medium
- Status: open
- Blocks: TODO-3
- Area: web
- Files: `src/app/export.ts`
- Logged: 2026-12-01

**Finding:** Something is off.

**Trigger:** When touched.

**Notes:** Disable the button:\
\- in the component\
1\. then in the service

### TODO-3: Retry \| policy \*is\* \[dup\](http://x) \<img src=x\> \# \`code\` \\u001b\[31m

- Type: improvement
- Severity: low
- Status: blocked by TODO-1
- Area: api
- Files: `src/gone.ts` (missing), ``a`b`` (missing)
- Logged: 2026-12-01

**Blocked because:** Waits for the export fix.

**Finding:** Something is off.

**Trigger:** When touched.

### TODO-6: Café menu – 日本

- Type: bug
- Severity: high
- Status: open
- Area: api
- Files: none
- Logged: 2026-12-01

**Finding:** Something is off.

**Trigger:** When touched.

## Decisions (wontfix)

| ID | Type | Severity | Status | Area | Title |
| --- | --- | --- | --- | --- | --- |
| TODO-5 | improvement | low | wontfix | web | Legacy menu stays |

### TODO-5: Legacy menu stays

- Type: improvement
- Severity: low
- Status: wontfix
- Area: web
- Files: `src/app`
- Logged: 2026-12-01

**Resolution:** Tolerated until the redesign.

**Finding:** Something is off.

**Trigger:** When touched.
