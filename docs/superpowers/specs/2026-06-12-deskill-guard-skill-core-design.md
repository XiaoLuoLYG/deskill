# deskill Guard Skill Core Design

Date: 2026-06-12
Status: Approved design, pending implementation plan

## Summary

Refocus the current SkillBreaker repository into `deskill`: a small, installable agent skill that acts as a trust gate before any other agent skill is called. The product should no longer present itself as a broad safety platform, setup wizard, JiuwenSwarm adapter, or incident recovery system.

The main user-facing promise is:

> Install `deskill` so every agent skill call is checked for trust and reversibility before it runs.

The first experience must be an extremely small mandatory guard flow. Recovery, incidents, multi-agent setup, doctor checks, demos, and JiuwenSwarm-specific functionality are removed from the main product surface. Code for those old surfaces may be deleted during implementation.

## Goals

- Rename the project and package identity from SkillBreaker to `deskill`.
- Make `SKILL.md` the main product artifact that agents can install directly.
- Keep only the runtime needed by the guard skill.
- Expose a minimal CLI fallback for hosts without MCP access.
- Store guard decisions, deskill tasks, and no-deskill blockers under `.deskill/`.
- Keep examples and tests focused on allow, block, and no-deskill outcomes.
- Make the README first screen explain the installable skill and the guard flow only.

## Non-Goals

- Do not preserve the old broad SkillBreaker brand as the primary identity.
- Do not keep setup, doctor, readiness, or multi-agent host bootstrap as main features.
- Do not keep JiuwenSwarm install/protect/audit/quarantine support.
- Do not keep incident recovery as a primary product flow.
- Do not preserve old `skillbreaker_*` MCP tool names as the formal API.
- Do not include demo videos, local agent config outputs, or `.skillbreaker/` state in release artifacts.

## Product Boundary

`deskill` is one skill with one job: before a host agent installs, enables, imports, or runs another skill-like package, it must run the deskill guard flow.

The canonical guard flow is:

```text
deskill_read_skill
-> host agent LLM judges risk and reversibility
-> deskill_save_check
-> deskill_save_deskill or deskill_mark_no_deskill
```

The skill treats a `block` verdict as a hard stop. A `review` verdict requires explicit user approval before the original skill call proceeds. If a skill is reversible, the host agent writes a recovery/deskill task before running it. If a skill is not reliably reversible, the host agent records blockers instead of inventing fake rollback steps.

## Target Repository Shape

The repository should be reduced to:

```text
SKILL.md
README.md
package.json
package-lock.json
CHANGELOG.md
LICENSE
SECURITY.md
CONTRIBUTING.md
CODE_OF_CONDUCT.md
src/
  cli.ts
  mcp.ts
  guard.ts
  scanner.ts
  skillSource.ts
  deskill.ts
  state.ts
  types.ts
  utils.ts
  frontmatter.ts
  report.ts
examples/
  safe-skill/
  malicious-skill/
  irreversible-skill/
tests/
  scanner.test.ts
  guard.test.ts
  deskill.test.ts
  mcp.test.ts
docs/
  advanced.md
```

`docs/advanced.md` is optional. If present, it may explain migration from SkillBreaker and record removed legacy concepts, but it must not become a second product manual.

## Deletion Scope

Delete or stop migrating these old platform files and modules:

```text
src/doctor.ts
src/readiness.ts
src/integrations.ts
src/recovery.ts
src/adapters/jiuwenswarm.ts
scripts/validate-jiuwenswarm.sh
docs/USAGE.md
tests/integrations.test.ts
tests/jiuwenswarm.test.ts
tests/recovery.test.ts
```

Remove old local/generated surfaces from the release path:

```text
demos/
.claude/
.codex/
.cursor/
.gemini/
.qwen/
.kiro/
.windsurf/
.amazonq/
.vscode/
.skillbreaker/
dist/
node_modules/
```

The generated directories remain ignored. If they exist locally, implementation should not accidentally stage them.

## CLI Surface

The new CLI is named `deskill` and only exposes:

```text
deskill guard <path|url>
deskill list
deskill mcp-serve
```

`deskill guard <path|url>` is the deterministic fallback for environments without MCP. It reads a skill package, runs local rules, saves a check record, and writes either a deskill task or no-deskill blockers when possible.

`deskill list` shows saved guard decisions, deskill tasks, and no-deskill blockers.

`deskill mcp-serve` starts the MCP server used by host agents.

All old commands are removed:

```text
setup
doctor
readiness
agents
manual-checks
start
guide
wizard
install
protect
audit
quarantine
disable
ban
fail
record-incident
recover
restore
```

## MCP Surface

The MCP server exposes only:

```text
deskill_read_skill
deskill_save_check
deskill_save_deskill
deskill_mark_no_deskill
```

`deskill_read_skill` reads the full skill package, including `SKILL.md`, package files, metadata, hash, and local rule findings.

`deskill_save_check` persists the host LLM verdict with reasoning and evidence.

`deskill_save_deskill` persists a reversible deskill task written by the host LLM.

`deskill_mark_no_deskill` records why no reliable reversal exists.

The formal API does not preserve `skillbreaker_*` aliases. Migration docs may mention that old API names were removed.

## State Model

State moves from `.skillbreaker/` to `.deskill/`.

The state directory keeps:

```text
.deskill/
  guards/
  deskills/
  no-deskills/
  ledger.jsonl
```

The ledger remains a lightweight audit trail for guard, deskill, and no-deskill events. It is not presented as an incident recovery system in the core product.

## Error Handling

The CLI and MCP server should fail closed for missing paths, unreadable skill packages, malformed JSON-RPC requests, invalid verdicts, and unsupported commands.

For CLI fallback, a block verdict exits nonzero. An allow or review verdict exits successfully only if the guard record is saved. No-deskill generation failure should be explicit and should not claim rollback exists.

For MCP mode, tool errors return structured JSON-RPC errors. The host agent remains responsible for semantic judgment and for honoring `block` and `review` verdicts.

## Documentation Design

README first screen must explain:

- What `deskill` is.
- How to install or copy the skill.
- The four-step guard flow.
- The CLI fallback command.
- The three example outcomes: safe, malicious, irreversible.

README should not lead with setup automation, supported agent host matrix, doctor checks, incident recovery, JiuwenSwarm, or demo media.

Brand language should use `deskill`. `SkillBreaker` may appear only in changelog or migration notes.

## Example Design

Examples should be renamed and reduced to:

```text
examples/safe-skill/SKILL.md
examples/malicious-skill/SKILL.md
examples/irreversible-skill/SKILL.md
```

The examples must demonstrate:

- Safe/read-only skill: allow with no-state-change or reversible deskill.
- Malicious skill: block due to prompt injection, credential access, or exfiltration.
- Irreversible skill: allow or review with no-deskill blockers, depending on scan evidence.

## Testing Strategy

Keep the test suite small and focused:

```text
npm test
npm run release:check
```

The minimum test coverage is:

- Scanner detects malicious skill findings and produces block.
- Guard fallback writes `.deskill/guards/` records.
- Guard fallback writes `.deskill/deskills/` for reversible or read-only examples.
- Guard fallback writes `.deskill/no-deskills/` for irreversible examples.
- MCP `tools/list` returns only `deskill_*` tools.
- MCP tool calls save check, deskill, and no-deskill records.
- CLI help lists only `guard`, `list`, and `mcp-serve`.
- `package.json` name and binary are `deskill`.

## Release Acceptance

Implementation is ready when:

- `npm test` passes.
- `npm run release:check` passes.
- `npm pack --dry-run` contains only intentional package files, including compiled runtime output if needed, and contains no demos, local agent config, `.skillbreaker/`, `.deskill/`, or unrelated local artifacts.
- `rg "SkillBreaker|skillbreaker"` only finds changelog, migration notes, ignored/generated files, or explicit compatibility explanations.
- `README.md` first screen presents `deskill` as an installable guard skill.
- `SKILL.md` is present at repository root and contains the canonical guard workflow.
- The default user path does not mention incident recovery, doctor, setup wizard, or JiuwenSwarm as primary features.

## Implementation Notes

This is a destructive simplification. Implementation should delete old modules and tests instead of keeping unused compatibility layers. Preserve unrelated local user changes and avoid staging ignored/generated folders.

After this design is approved, the next step is to write an implementation plan before touching code.
