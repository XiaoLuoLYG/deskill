# Security Policy

SkillBreaker is a security-oriented guardrail for agent skills, but V1 should still be treated as defense in depth, not as a sandbox.

## Supported Versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

## Reporting A Vulnerability

Please do not open a public issue for vulnerabilities, bypasses, or exploit recipes.

If this repository is hosted on GitHub, use GitHub private vulnerability reporting when enabled. Otherwise, contact the maintainers privately through the repository owner's preferred security contact.

Include:

- Affected version or commit.
- Reproduction steps.
- Impact and likely affected command or adapter.
- Any relevant `SKILL.md` fixture or redacted sample.

## Scope

Relevant reports include:

- Skill scanner bypasses for credential exfiltration, destructive shell, prompt override, or hidden payloads.
- MCP server behavior that exposes unintended filesystem or process access.
- Quarantine, denylist, or registry behavior that can be bypassed.
- Adapter bugs that install a blocked skill or fail open.

Out of scope:

- Reports requiring malicious local administrator access.
- General model jailbreaks with no SkillBreaker-specific bypass.
- Denial-of-service reports that only exhaust local CPU or disk through expected local CLI usage.
