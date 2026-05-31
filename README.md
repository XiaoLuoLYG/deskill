# SkillBreaker

SkillBreaker is an agent-native trust gate for skills.

Before an agent runs a `SKILL.md` package, MCP-like tool package, marketplace skill, or tool bundle that behaves like a skill, SkillBreaker answers three questions:

```text
Can the agent trust this skill?
Can the skill's actions be recovered?
What should happen if the skill goes wrong?
```

Security scanners find risky skills. SkillBreaker controls whether agents may run them, records the trust decision, generates a recovery task when rollback is realistic, and refuses fake rollback for irreversible actions.

## Core Workflow

```text
setup -> guard -> run or stop
```

| Command | User-facing purpose |
| --- | --- |
| `skillbreaker setup` | Seamlessly install SkillBreaker into Codex, Claude Code, Cursor, Gemini CLI, and other supported agent workflows. |
| `skillbreaker guard <skill>` | Main trust-gate command. Read evidence, judge risk and reversibility, then produce an allow/review/block decision plus rollback status. |
| `skillbreaker fail <skill>` | Record a failed, reversed, or harmful skill signal and choose containment. |
| `skillbreaker recover <incident-id>` | Generate an incident recovery task from the ledger, available recovery task, and no-deskill blockers. |
| `skillbreaker list` | Show trust-gate decisions, recovery tasks, no-deskill blockers, and incidents. |

Advanced commands such as `check`, `scan`, `deskill`, `install`, `protect`, `audit`, `doctor`, and `manual-checks` remain available for automation, adapters, and diagnostics, but they are not the primary user path.

## Quick Start

Published package:

```sh
npx -y skillbreaker setup
```

Local checkout:

```sh
npm install
npm test
node dist/src/cli.js setup --launcher local
```

After setup, ask your agent:

```text
Before you run any new skill, use SkillBreaker as the trust gate.
```

CLI fallback when an agent host is not available:

```sh
skillbreaker guard examples/calendar-create-skill
skillbreaker guard examples/payment-charge-skill
```

Use a smaller agent set:

```sh
skillbreaker setup --agents codex,claude-code,cursor,gemini-cli
```

Supported setup targets currently include OpenAI Codex, Claude Code, Cursor, Gemini CLI, Qwen Code, Tencent CodeBuddy, AWS Kiro, VS Code / GitHub Copilot, Amazon Q Developer, Windsurf Cascade, and JiuwenSwarm.

## What Guard Returns

Reversible skill:

```text
SkillBreaker trust gate: ALLOW
Skill: calendar-create
Decision: allow agent skill call
Rollback: generated reversible recovery task
analysis_mode: local_rules
Check: .skillbreaker/guards/calendar-create-check.json
Findings: 0
Recovery task: .skillbreaker/deskills/calendar-create.md
Next: Safe to run through the agent workflow; keep the recovery task for incident response.
```

Irreversible skill:

```text
SkillBreaker trust gate: ALLOW
Skill: payment-charge
Decision: allow agent skill call
Rollback: not reliable; no fake deskill was generated
analysis_mode: local_rules
Reason: The skill appears to perform external or irreversible side effects.
- blocker: Payments, charges, purchases, and money movement need provider-native reversal or human review.
Next: Require human confirmation or provider-native undo before running this irreversible skill through the agent workflow.
```

Verdicts:

- `ALLOW`: the agent may run the skill, subject to the rollback status.
- `REVIEW`: the agent must ask for explicit human approval before the skill call.
- `BLOCK`: the agent must not run the skill.
- `QUARANTINE`: keep the skill disabled until review clears it.

Rollback status:

- `generated`: SkillBreaker wrote a recovery/deskill task that can be used during incident response.
- `not reliable`: SkillBreaker recorded blockers instead of inventing a fake rollback.
- `pending`: no recovery artifact has been recorded yet.

## MCP Host Workflow

Agent clients should use this sequence before a skill call:

1. `skillbreaker_read_skill`: read package content, metadata, hash, and deterministic local findings.
2. Host LLM analyzes semantic risk and reversibility.
3. `skillbreaker_save_check`: persist the allow/review/block/quarantine verdict with `analysis_mode: host_agent_llm`.
4. `skillbreaker_save_deskill`: persist a recovery task when the skill is realistically reversible.
5. `skillbreaker_mark_no_deskill`: persist blockers when rollback would be fake or unsafe.

On suspected harmful behavior:

1. `skillbreaker_record_failure`: record the failed, reversed, or harmful signal.
2. `skillbreaker_generate_recovery`: generate the recovery task.
3. `skillbreaker_disable_skill` or adapter-specific containment: quarantine, disable, uninstall, or ban the skill.

The default path does not require a SkillBreaker API key. Codex, Claude Code, Cursor, Gemini CLI, and other MCP-capable hosts use their already configured model for the semantic judgment. CLI-only usage remains deterministic and local, labeled as `analysis_mode: local_rules`.

## State Directory

SkillBreaker writes local state under `.skillbreaker/` by default:

```text
.skillbreaker/
  registry.json
  ledger.jsonl
  guards/
    index.json
    <skill>-check.json
  deskills/
    index.json
    <skill>.md
  no-deskills/
    index.json
    <skill>.json
  quarantine/
  recovery/
```

Use `--state <dir>` or `SKILLBREAKER_STATE_DIR` to choose a different state directory.

## Advanced Commands

These are kept for scripting and compatibility:

- `check` / `scan`: deterministic local scan only.
- `deskill`: generate only the recovery/deskill task for a package.
- `init` / `connect`: lower-level setup aliases.
- `install` / `protect` / `audit`: JiuwenSwarm adapter support.
- `quarantine` / `disable` / `ban`: containment commands.
- `agents` / `readiness` / `doctor` / `manual-checks`: setup diagnostics.
- `mcp-serve`: stdio MCP server launched by agent clients.

Full command details are in [docs/USAGE.md](docs/USAGE.md).

## Development

```sh
npm install
npm test
npm_config_cache=/private/tmp/skillbreaker-npm-cache npm pack --dry-run
```

## License

Apache-2.0. See [LICENSE](LICENSE).
