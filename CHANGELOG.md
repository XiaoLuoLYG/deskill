# Changelog

All notable changes to SkillBreaker are documented here.

This project follows semantic versioning.

## 0.1.0 - 2026-06-01

- Added the `skillbreaker setup` bootstrap flow for major agent hosts.
- Added `skillbreaker guard` as the primary trust-gate command for agent skill calls.
- Added reversibility checks with generated recovery/deskill tasks for reversible skills.
- Added no-deskill blocker records for irreversible actions such as payments, sent messages, filings, and permanent deletion.
- Added incident recording and recovery task generation through `fail` and `recover`.
- Added MCP tools for host-agent workflows and deterministic CLI fallback mode.
- Added support for Codex, Claude Code, Cursor, Gemini CLI, Qwen Code, CodeBuddy, Kiro, VS Code / GitHub Copilot, Amazon Q Developer, Windsurf, and JiuwenSwarm.
