# Advanced

This page is for host integrations and maintainers. New users should start with the [Quickstart](quickstart.md).

## MCP Surface

`deskill mcp-serve` exposes four tools:

| Tool | Purpose |
| --- | --- |
| `deskill_read_skill` | Load `SKILL.md`, linked package files, metadata, hash, and local rule findings. |
| `deskill_save_check` | Persist the host agent's final trust and reversibility verdict. |
| `deskill_save_deskill` | Persist a concrete undo task for a skill that can be reversed. |
| `deskill_mark_no_deskill` | Persist blockers when reliable rollback is not possible. |

Use `DESKILL_STATE_DIR` to choose a state location. Otherwise, state defaults to `.deskill/` in the current working directory.

## Decision Model

`deskill` separates local evidence from final judgment:

1. The runtime reads the skill package and reports obvious local risk signals.
2. The host agent or CLI fallback records a verdict: `allow`, `review`, `block`, or `quarantine`.
3. Reversible skills get a bounded deskill task.
4. Irreversible skills get a no-deskill receipt instead of fake rollback text.

## Package Boundary

The npm package is intentionally small:

- built CLI/MCP runtime under `dist/src`
- root `SKILL.md`
- installable skill pack under `skills/`
- `agents/` metadata
- README, changelog, license, security, contributing, and code of conduct
- the three example skills
- `docs/quickstart.md` and this integration note

It does not ship local state directories, raw demo workspaces, generated agent configs, or old platform adapters.

## Migration Note

Earlier pre-release prototypes used the name SkillBreaker and included setup wizards, doctor checks, incident recovery, and platform adapters. `deskill` keeps only the installable guard skill core.
