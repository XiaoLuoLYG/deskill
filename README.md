# SkillBreaker

SkillBreaker is a trust gate for agent skills.

Install it once, and your agent can check every skill before it runs:

- decide whether the skill should run
- understand whether the action can be recovered
- create a recovery task before anything goes wrong
- record and contain failed or harmful skill behavior

Skill scanners tell you what looks risky. SkillBreaker helps an agent decide what to do next: run, ask for review, block, or recover.

## Quick Start

```sh
npx -y skillbreaker setup
```

This connects SkillBreaker to supported agent workflows such as Codex, Claude Code, Cursor, Gemini CLI, Qwen Code, CodeBuddy, Kiro, VS Code / GitHub Copilot, Amazon Q Developer, Windsurf, and JiuwenSwarm.

For a local checkout:

```sh
npm install
npm test
node dist/src/cli.js setup --launcher local
```

## Core Flow

```text
setup -> guard -> run or stop
```

```sh
skillbreaker setup
skillbreaker guard ./my-skill
```

If the skill is safe and reversible, SkillBreaker saves a trust decision and a recovery task:

```text
SkillBreaker trust gate: ALLOW
Decision: allow agent skill call
Rollback: generated reversible recovery task
Recovery task: .skillbreaker/deskills/my-skill.md
```

If the skill has irreversible side effects, SkillBreaker does not invent fake rollback:

```text
SkillBreaker trust gate: ALLOW
Decision: allow agent skill call
Rollback: not reliable; no fake deskill was generated
Next: Require human confirmation or provider-native undo before running this irreversible skill.
```

## Failure And Recovery

`fail` is triggered when a skill run needs to be recorded as an incident. It can be called by:

- the agent, when it sees a tool error, unsafe write, unexpected external call, policy violation, or user correction after a skill ran
- the user, when they notice the skill did the wrong thing and want a recovery trail
- an orchestrator, when a workflow step returns a failed or harmful status

Example:

```sh
skillbreaker fail my-skill \
  --signal harmful \
  --punish disable \
  --action "wrote outside the workspace"
```

SkillBreaker writes the incident to `.skillbreaker/ledger.jsonl`, applies the chosen containment when supported, and prints an incident id.

`recover` is triggered after `fail`, using that incident id. The same agent, the user, or the orchestrator can call it:

```sh
skillbreaker recover incident_xxx
```

The recovery task is written to `.skillbreaker/recovery/incident_xxx.md`. It includes the incident evidence, the generated recovery/deskill task if one exists, and any no-deskill blockers if the action cannot be safely reversed.

## Commands

| Command | Purpose |
| --- | --- |
| `skillbreaker setup` | Connect SkillBreaker to existing agent workflows. |
| `skillbreaker guard <skill>` | Check trust, risk, and reversibility before a skill runs. |
| `skillbreaker fail <skill>` | Record a failed or harmful skill event and choose containment. |
| `skillbreaker recover <incident-id>` | Generate a recovery task from the incident record. |
| `skillbreaker list` | Show guard decisions, recovery tasks, blockers, and incidents. |

Advanced commands such as `check`, `scan`, `deskill`, `install`, `protect`, `audit`, `doctor`, and `manual-checks` are available for automation and diagnostics.

See [docs/USAGE.md](docs/USAGE.md) for the full CLI and MCP workflow.

## Development

```sh
npm install
npm test
npm_config_cache=/private/tmp/skillbreaker-npm-cache npm pack --dry-run
```

## License

Apache-2.0. See [LICENSE](LICENSE).
