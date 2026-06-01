# SkillBreaker

Trust every agent skill before it runs.

SkillBreaker is a runtime trust gate for agent skills, MCP-like tool packages, marketplace skills, and tool bundles. It sits between the agent and the skill call, decides whether the call should proceed, and prepares recovery before state changes happen.

Most scanners stop at detection. SkillBreaker turns risk signals into an operating decision:

- run, review, block, or quarantine
- reversible, no-deskill, or recovery-ready
- incident recorded, skill contained, recovery task generated

Use SkillBreaker when agents can install or run third-party skills and every skill call needs a clear answer: can it be trusted, can it be reversed, and what happens if it fails?

## Core Features

### Agent-Native Trust Gate

Run SkillBreaker before each skill call:

```sh
skillbreaker guard ./my-skill
```

The guard result tells the agent whether to run, ask for review, block, or quarantine the skill.

### Reversibility Check

SkillBreaker checks whether the skill's effects can realistically be undone. Safe create/update workflows can receive a recovery task. Irreversible actions such as payments, sent messages, filings, and permanent deletion are marked as no-deskill instead of receiving fake rollback steps.

### Recovery Task Generation

For reversible skills, SkillBreaker writes a recovery/deskill task under `.skillbreaker/deskills/`. Agents can use this task later if the user asks to undo the skill or if an incident is recorded.

### Incident And Containment Flow

When an agent, user, or orchestrator detects a failed or harmful skill run:

```sh
skillbreaker fail my-skill --signal harmful --punish disable
skillbreaker recover incident_xxx
```

`fail` records the incident and applies containment when supported. `recover` generates a recovery task from the incident, the earlier guard decision, and any available deskill or no-deskill record.

### Works With Existing Agent Workflows

SkillBreaker connects to Codex, Claude Code, Cursor, Gemini CLI, Qwen Code, CodeBuddy, Kiro, VS Code / GitHub Copilot, Amazon Q Developer, Windsurf, JiuwenSwarm, and other MCP-capable hosts.

It can run as an MCP server inside the host agent or as a deterministic CLI fallback.

## Install

```sh
npx -y skillbreaker setup
```

Limit setup to selected hosts:

```sh
skillbreaker setup --agents codex,claude-code,cursor,gemini-cli
```

Local checkout:

```sh
npm install
npm test
node dist/src/cli.js setup --launcher local
```

## Commands

| Command | Purpose |
| --- | --- |
| `skillbreaker setup` | Connect SkillBreaker to agent workflows. |
| `skillbreaker guard <skill>` | Decide whether a skill call should proceed. |
| `skillbreaker fail <skill>` | Record a failed or harmful skill run. |
| `skillbreaker recover <incident-id>` | Generate a recovery task for an incident. |
| `skillbreaker list` | Show guard decisions, recovery tasks, blockers, and incidents. |

Advanced commands such as `check`, `scan`, `deskill`, `install`, `protect`, `audit`, `doctor`, and `manual-checks` are available for automation and diagnostics.

See [docs/USAGE.md](docs/USAGE.md) for the full CLI and MCP workflow.

## Project

- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)

## License

Apache-2.0. See [LICENSE](LICENSE).
