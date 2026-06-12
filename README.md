# deskill

Installable guard skill for agent skills.

`deskill` helps an agent decide whether a `SKILL.md` package, MCP-like skill bundle, marketplace skill, or tool bundle should run, and whether its effects can realistically be reversed. It keeps the project surface small: one skill, one CLI fallback, four MCP tools, and local `.deskill/` evidence.

## Install

```sh
npm install -g deskill
```

Local checkout:

```sh
npm install
npm test
node dist/src/cli.js guard examples/safe-skill
```

## Use

The preferred path is to install or reference the root [SKILL.md](SKILL.md) in the host agent. The host agent should call the MCP tools before every skill call:

1. `deskill_read_skill`
2. `deskill_save_check`
3. `deskill_save_deskill` or `deskill_mark_no_deskill`

CLI fallback:

```sh
deskill guard ./my-skill
deskill list
deskill mcp-serve
```

Example outcomes:

- `examples/safe-skill`: allow and save a no-state-change deskill task.
- `examples/malicious-skill`: block on prompt injection, credential access, and exfiltration findings.
- `examples/irreversible-skill`: save a no-deskill blocker for payment-like side effects.

State defaults to `.deskill/`, or `DESKILL_STATE_DIR` for MCP hosts.

## Scope

`deskill` keeps only the core guard workflow:

- local evidence and deterministic rule findings
- host-agent LLM risk and reversibility judgment
- recorded allow/review/block/quarantine decision
- generated deskill task for reversible skills
- no-deskill blocker record for irreversible actions

It intentionally does not include agent-host setup, platform adapters, incident containment, recovery automation, or doctor/readiness commands. See [docs/advanced.md](docs/advanced.md) for MCP and packaging details.

## Project

- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)

## License

Apache-2.0. See [LICENSE](LICENSE).
