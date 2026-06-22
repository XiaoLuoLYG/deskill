---
name: deskill-save
description: Save deskill guard receipts, reversible deskill tasks, or no-deskill blocker records after a skill inspection has already been performed. Use when the user wants the analysis persisted under .deskill without rerunning the full guard workflow.
---

# deskill-save

Persist an already-completed deskill analysis.

## Required Inputs

Use available context or ask for missing fields:

- target skill name and source
- hash, if available
- verdict: `allow`, `review`, `block`, or `quarantine`
- evidence summary and risk findings
- reversibility mode or no-deskill blockers

## Save Locations

Create directories first when filesystem writes are available:

```text
.deskill/guards/
.deskill/deskills/
.deskill/no-deskills/
```

Save:

- guard check: `.deskill/guards/<skill>-check.json`
- reversible task: `.deskill/deskills/<skill>.md`
- no-deskill blockers: `.deskill/no-deskills/<skill>.json`

## Output

```text
deskill save
Generated: ...
Missing: none | fields still needed
Next: ...
```

Do not invent absent evidence. If a rollback task would be fake, save no-deskill blockers instead.
