---
name: deskill
description: Use when an agent is about to call, install, or trust a SKILL.md package, MCP-like skill bundle, marketplace skill, or tool bundle and needs a recorded trust and reversibility decision.
---

# deskill

Use this guard before a host agent runs an agent skill. The purpose is to decide whether the skill may run and whether the run can be reversed without inventing fake rollback.

## Workflow

1. Call `deskill_read_skill` with the local path or URL. Read the package evidence, metadata, hash, files, and local rule findings.
2. Use the host agent LLM to judge semantic risk, user intent fit, and reversibility. Treat local rule findings as evidence, not as the final judgment.
3. Call `deskill_save_check` with `analysis_mode: host_agent_llm`, the verdict, reasoning, and final findings.
4. If the skill is reliably reversible, write a concrete recovery task and call `deskill_save_deskill`.
5. If the skill is not reliably reversible, call `deskill_mark_no_deskill` with blockers. Do not write imaginary rollback steps.

## Verdict Rules

| Verdict | Required action |
| --- | --- |
| `allow` | The skill may run after the check and deskill/no-deskill record is saved. |
| `review` | Ask the user for explicit approval before the skill call. |
| `block` | Do not run the skill. Keep the saved evidence and choose a safer path. |
| `quarantine` | Treat as blocked and isolate the package according to the host's normal containment process. |

## Reversibility Rules

Generate a deskill task only when the reverse action is specific and bounded:

- read-only work: verify no persistent state changed
- local file edits: revert only files attributed to the skill run
- created resources: delete only the resource created by that run
- dependency installs: remove only dependencies introduced by that run

Mark no-deskill for payments, sent messages, public posts, permanent deletion, legal or medical filings, official submissions, and ambiguous external side effects. Require provider-native undo or human review for those cases.

## CLI Fallback

Use the CLI only when MCP tools are unavailable:

```sh
deskill guard ./path-or-url
deskill list
deskill mcp-serve
```

CLI fallback uses deterministic local rules and saves records under `.deskill/`. Host-agent MCP mode should prefer `analysis_mode: host_agent_llm`.

## Common Mistakes

- Running the skill before saving the check.
- Treating a local scanner block as the whole review instead of doing semantic host-agent judgment.
- Creating generic rollback text for irreversible effects.
- Reversing state that was not created by the skill run.
- Continuing after `block` or `quarantine`.
