<!-- skillbreaker:start -->
## SkillBreaker Policy

Before every agent skill call, use SkillBreaker as the trust gate for `SKILL.md` skills, MCP-like skill packages, marketplace skills, and tool bundles that behave like skills. This applies in Codex, Claude Code, Cursor, Gemini CLI, Qwen Code, CodeBuddy, Amazon Q, Kiro, VS Code/Copilot, Windsurf, JiuwenSwarm, and other MCP-capable CLIs.
Call `skillbreaker_read_skill` first to load package evidence and local rule findings. Then use this host agent LLM to make the semantic risk and reversibility judgment and save it with `skillbreaker_save_check` using `analysis_mode: host_agent_llm`.
If the skill is reversible, write a recovery/deskill task and save it with `skillbreaker_save_deskill`. If it is not reliably reversible, record blockers with `skillbreaker_mark_no_deskill`; do not invent fake rollback steps for payments, sent messages, permanent deletion, official filings, or other irreversible actions.
Treat `block` as a hard stop. Treat `review` as requiring explicit human approval before the skill call. If you detect a tool error, unsafe write, unexpected external call, policy violation, or user correction after a skill runs, call `skillbreaker_record_failure` to create an incident. Then call `skillbreaker_generate_recovery` with that incident id before attempting recovery, and disable, quarantine, or ban the responsible skill when containment is needed.
If MCP is unavailable, run `skillbreaker guard <path|url>` as a deterministic CLI fallback; its reports are labeled `analysis_mode: local_rules`.

Useful MCP tools:
- `skillbreaker_read_skill`
- `skillbreaker_save_check`
- `skillbreaker_save_deskill`
- `skillbreaker_mark_no_deskill`
- `skillbreaker_record_failure`
- `skillbreaker_generate_recovery`
<!-- skillbreaker:end -->
