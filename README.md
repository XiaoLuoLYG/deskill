# deskill

A tiny trust gate for agent skills.

Before an agent runs a `SKILL.md` package, `deskill` asks three plain questions:

1. What files and instructions are inside this skill?
2. Is anything risky, hidden, destructive, or irreversible?
3. If the skill runs, can we undo what it did without pretending?

## Install As A Skill

Install the whole skill pack into Claude Code:

```sh
git clone https://github.com/XiaoLuoLYG/deskill.git /tmp/deskill
mkdir -p ~/.claude/skills
cp -R /tmp/deskill/skills/* ~/.claude/skills/
```

Install the same pack into Codex:

```sh
git clone https://github.com/XiaoLuoLYG/deskill.git /tmp/deskill
mkdir -p ~/.codex/skills
cp -R /tmp/deskill/skills/* ~/.codex/skills/
```

Restart or refresh the agent session. The first experience should be a direct skill call, not a Node command:

```text
/deskill .claude/skills/create-schedule-event
```

The agent should show the guard as short visible steps:

```text
deskill process
1/6 Target: create-schedule-event (...)
2/6 Evidence read: SKILL.md
3/6 Risk signals: none
4/6 Reversibility: generated reversible deskill task
5/6 Generated: check .deskill/guards/create-schedule-event-check.json; deskill task .deskill/deskills/create-schedule-event.md
6/6 Verdict: allow - safe to run through the host agent workflow
```

## Skills

Each skill can be called separately, or `deskill` can run the complete flow.

| Skill | Call | Purpose |
| --- | --- | --- |
| `deskill` | `/deskill path-or-url` | Full inspect -> risk -> reversibility -> save -> verdict flow |
| `deskill-inspect` | `/deskill-inspect path-or-url` | Read package files, metadata, scripts, and evidence |
| `deskill-risk` | `/deskill-risk path-or-url` | Analyze risk signals and verdict candidate |
| `deskill-reversibility` | `/deskill-reversibility path-or-url` | Decide whether rollback is real or no-deskill |
| `deskill-save` | `/deskill-save` | Persist an already-completed analysis |
| `deskill-demo` | `/deskill-demo full` | Show a visible local demo with examples |

## Demo Flow

For a recording, create or open a small test skill, then show the subskills one by one:

```text
/deskill-inspect .claude/skills/create-schedule-event
/deskill-risk .claude/skills/create-schedule-event
/deskill-reversibility .claude/skills/create-schedule-event
/deskill-save
/deskill-demo full
/deskill .claude/skills/create-schedule-event
```

Expected outcomes:

| Example | Result |
| --- | --- |
| `safe-skill` | allowed, with a small deskill task saved |
| `malicious-skill` | blocked before it can read credentials or exfiltrate data |
| `irreversible-skill` | allowed only with a no-deskill warning, because payments need provider-native undo |

## What It Saves

`deskill` writes small local receipts under `.deskill/`:

```text
.deskill/
  guards/        # what was checked and the final verdict
  deskills/      # concrete undo tasks when rollback is realistic
  no-deskills/   # blockers when rollback would be fake
  ledger.jsonl   # lightweight audit trail
```

You do not need this folder for the first experience. It exists so future agents can see what was allowed, blocked, or not reversible.

## Core Architecture

The product is intentionally small:

```text
SKILL.md              compatibility entrypoint for direct installs
skills/               installable skill pack with main and subskills
src/guard.ts          optional CLI fallback that reads a skill and saves receipts
src/scanner.ts        local rules for obvious risk signals
src/mcp.ts            four MCP tools for host integrations
examples/             three tiny fixtures: safe, malicious, irreversible
docs/quickstart.md    skill-first walkthrough
docs/advanced.md      integration notes
```

MCP hosts use only four tools:

```text
deskill_read_skill
deskill_save_check
deskill_save_deskill
deskill_mark_no_deskill
```

## Optional Runtime

The Node CLI is only a deterministic fallback for tests, hosts, and automation:

```sh
npm install
npm run build
deskill guard <skill-path-or-url>
deskill list
deskill mcp-serve
```

Local development:

```sh
npm test
npm run release:check
```

## Learn More

- [Quickstart](docs/quickstart.md)
- [Advanced integration notes](docs/advanced.md)
- [Security policy](SECURITY.md)

## License

Apache-2.0. See [LICENSE](LICENSE).
