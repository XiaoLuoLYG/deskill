# Changelog

All notable changes to deskill are documented here.

This project follows semantic versioning.

## Unreleased

- Reworked the README around a skill-first install and slash-call flow.
- Added a short quickstart for the main skill and separately callable subskills.
- Added the `skills/` pack with `deskill`, `deskill-inspect`, `deskill-risk`, `deskill-reversibility`, `deskill-save`, and `deskill-demo`.
- Removed internal Superpowers planning docs from the public documentation tree.

## 0.1.0 - 2026-06-13

- Renamed the project and package to `deskill`.
- Added root `SKILL.md` as the primary installable agent skill artifact.
- Kept the runtime surface to `deskill guard`, `deskill list`, and `deskill mcp-serve`.
- Kept the MCP surface to `deskill_read_skill`, `deskill_save_check`, `deskill_save_deskill`, and `deskill_mark_no_deskill`.
- Moved local guard evidence to `.deskill/`.
- Removed host setup, doctor, readiness, incident recovery, and JiuwenSwarm adapter surfaces from the published package.
- Replaced broad demos with three fixtures: safe, malicious, and irreversible skills.

## Migration Note

Older pre-release prototypes used the name SkillBreaker. That name is retained here only for migration history.
