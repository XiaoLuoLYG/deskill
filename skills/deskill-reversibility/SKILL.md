---
name: deskill-reversibility
description: Decide whether a target skill's effects can be reversed with a specific, bounded deskill task. Use when the user wants rollback, undo, recovery, no-deskill blockers, or reversibility analysis for a skill package or skill-run plan.
---

# deskill-reversibility

Decide whether undo is real or fake.

## Input

Accept a target path/URL, `deskill-inspect` evidence, `deskill-risk` findings, or a described skill-run plan.

## Rules

Generate a deskill task only when the reverse action is specific and bounded:

- read-only work: verify no persistent state changed
- local file edits: revert only files attributed to the run
- created resources: delete only resources created by that run
- dependency installs: remove only dependencies introduced by that run

Mark no-deskill for payments, sent messages, public posts, permanent deletion, legal or medical filings, official submissions, and ambiguous external side effects.

## Output

```text
deskill reversibility
Mode: no_state_change | restore_snapshot | delete_created_resource | dependency_rollback | no_deskill
Confidence: high | medium | low
Reverse task preview: ...
Blockers: ...
```

Do not claim rollback is possible unless the target resource, file, or dependency can be identified.
