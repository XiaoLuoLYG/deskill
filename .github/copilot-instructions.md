<!-- skillbreaker:start -->
## SkillBreaker Guard

For GitHub Copilot, before every agent skill call involving a `SKILL.md` package, MCP-like tool package, marketplace skill, or JiuwenSwarm skill, use SkillBreaker as the trust gate.

- Prefer the MCP workflow: call `skillbreaker_read_skill`, use this host LLM for semantic risk and reversibility analysis, then save the verdict with `skillbreaker_save_check` and `analysis_mode: host_agent_llm`.
- Generate and save a reversible recovery/deskill task with `skillbreaker_save_deskill`, or record no-deskill blockers with `skillbreaker_mark_no_deskill`.
- If MCP is unavailable, run `skillbreaker guard <path-or-url>` and clearly label it as `analysis_mode: local_rules`.
- A `block` verdict is a hard stop.
- A `review` verdict requires explicit human approval before the skill call.
- On suspected harmful skill behavior, call `skillbreaker_record_failure`, generate recovery with `skillbreaker_generate_recovery`, and quarantine, disable, uninstall, or ban the skill.
<!-- skillbreaker:end -->
