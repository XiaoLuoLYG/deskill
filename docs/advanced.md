# Advanced

## MCP Tools

`deskill mcp-serve` exposes exactly four tools:

| Tool | Purpose |
| --- | --- |
| `deskill_read_skill` | Load package evidence, metadata, files, hash, and local rule findings. |
| `deskill_save_check` | Persist the host agent LLM verdict and reasoning. |
| `deskill_save_deskill` | Persist a concrete recovery/deskill task for reversible skills. |
| `deskill_mark_no_deskill` | Persist blockers when reliable rollback is not possible. |

Use `DESKILL_STATE_DIR` to choose a state location for MCP hosts. Otherwise, state defaults to `.deskill/` in the current working directory.

## Package Boundary

The npm package intentionally includes only:

- built CLI/MCP runtime under `dist/src`
- root `SKILL.md`
- README, changelog, license, security, contributing, and code of conduct
- this advanced note
- the three example skills

It does not ship local state directories, demo recordings, generated agent configs, Superpowers specs/plans, old platform setup scripts, or host-specific adapters.

## Migration Note

Earlier prototypes used the name SkillBreaker and included setup, doctor, incident, recovery, and platform-adapter commands. `deskill` keeps only the installable guard skill core.
