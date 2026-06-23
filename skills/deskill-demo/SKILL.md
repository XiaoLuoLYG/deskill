---
name: deskill-demo
description: Run or explain a visible deskill demonstration using small example skills. Use when the user wants to see deskill inspect, risk-check, reversibility-check, save receipts, or complete guard output without touching live external systems.
---

# deskill-demo

Show deskill behavior with safe local examples.

## Demo Targets

Prefer existing examples when available:

```text
examples/safe-skill
examples/malicious-skill
examples/irreversible-skill
.claude/skills/create-schedule-event
```

If examples are missing, create temporary local fixtures only under an approved workspace or temp directory.

## Modes

- `inspect`: show package evidence only
- `risk`: show risk findings only
- `reversibility`: show rollback/no-deskill decision only
- `save`: show generated receipts only
- `full`: run the complete `deskill` process

## Output

Make the demo visible and brief:

```text
deskill demo
Mode: ...
Target: ...
Expected lesson: ...
Output: ...
Generated files: ...
```

Do not call external calendars, payment providers, messaging systems, or live APIs during demos.
