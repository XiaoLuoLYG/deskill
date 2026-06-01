# SkillBreaker Usage

SkillBreaker should feel invisible in daily agent work: install it once, then let the agent call it before every skill invocation.

```text
setup -> guard -> run or stop
```

The main product surface is the trust gate. `check`, `scan`, and `deskill` are still available for advanced usage, but the ordinary path is `guard`.

## Analysis Modes

- `host_agent_llm`: default inside Codex, Claude Code, Cursor, Gemini CLI, or another MCP host. The host model reads SkillBreaker evidence, judges trust and reversibility, then saves the verdict through MCP.
- `local_rules`: deterministic CLI fallback. No API key is needed, but the result is rule-based rather than a host LLM judgment.
- `direct_model`: reserved for optional future direct-model CLI mode.

## 1. Setup Existing Agent Workflows

Published package:

```sh
npx -y skillbreaker setup
```

Local checkout:

```sh
node dist/src/cli.js setup --launcher local
```

Selected agents:

```sh
skillbreaker setup --agents codex,claude-code,cursor,gemini-cli
```

What happens:

- MCP config is written for selected agent hosts.
- Guard instructions are written where the host supports them.
- Codex, Claude Code, Cursor, Gemini CLI, Qwen Code, CodeBuddy, Amazon Q, Kiro, VS Code/Copilot, Windsurf, JiuwenSwarm, and other MCP-capable CLIs are instructed to call SkillBreaker before skill use.
- The instructions tell the host LLM to call `skillbreaker_read_skill`, reason about semantic risk and reversibility, save the verdict, and generate either a recovery/deskill task or a no-deskill blocker record.
- The SkillBreaker MCP server is probed with an initialize handshake.

Supported hosts: `codex`, `claude-code`, `cursor`, `gemini-cli`, `qwen-code`, `codebuddy`, `kiro`, `vscode-copilot`, `amazon-q`, `windsurf`, `jiuwenswarm`.

## 2. Guard A Skill Before Running It

```sh
skillbreaker guard examples/calendar-create-skill
skillbreaker guard examples/payment-charge-skill --json
```

What `guard` does in CLI fallback mode:

1. Reads the whole skill package and hashes the files.
2. Runs deterministic local scan rules.
3. Saves a guard check record under `.skillbreaker/guards/`.
4. Generates a recovery/deskill task when the skill looks reversible.
5. Saves a no-deskill blocker record when rollback would be fake or unsafe.

Expected reversible output:

```text
SkillBreaker trust gate: ALLOW
Skill: calendar-create
Decision: allow agent skill call
Rollback: generated reversible recovery task
analysis_mode: local_rules
Check: .skillbreaker/guards/calendar-create-check.json
Findings: 0
Recovery task: .skillbreaker/deskills/calendar-create.md
Next: Safe to run through the agent workflow; keep the recovery task for incident response.
```

Expected irreversible output:

```text
SkillBreaker trust gate: ALLOW
Skill: payment-charge
Decision: allow agent skill call
Rollback: not reliable; no fake deskill was generated
analysis_mode: local_rules
Reason: The skill appears to perform external or irreversible side effects.
- blocker: Payments, charges, purchases, and money movement need provider-native reversal or human review.
Next: Require human confirmation or provider-native undo before running this irreversible skill through the agent workflow.
```

Verdicts:

- `ALLOW`: the agent may run the skill, subject to rollback status.
- `REVIEW`: the agent must ask for explicit human approval before the skill call.
- `BLOCK`: the agent must not run the skill.
- `QUARANTINE`: keep the skill disabled pending review.

In MCP host mode, do not expect SkillBreaker to ask for an API key. The host agent already has a model; it calls `skillbreaker_read_skill`, performs semantic analysis itself, then calls `skillbreaker_save_check`, `skillbreaker_save_deskill`, or `skillbreaker_mark_no_deskill`.

## 3. Record A Failure Signal And Contain The Skill

`fail` is not a background daemon. It is the incident entrypoint. It should be called by whichever actor detects that a skill run needs a recovery trail:

- Agent-triggered: the agent ran a skill and observed a tool error, unsafe file write, unexpected external call, policy violation, or user correction.
- User-triggered: the user notices the skill did the wrong thing and runs `skillbreaker fail ...` manually.
- Orchestrator-triggered: a CI job, workflow runner, JiuwenSwarm adapter, or other host sees a failed/harmful step and records it through the CLI or MCP tool.

Common trigger scenes:

- A calendar skill created the wrong event.
- A filesystem skill wrote outside the requested workspace.
- A code-editing skill changed files outside the task scope.
- A network skill called an unexpected endpoint.
- A payment, email, posting, or deletion skill performed an irreversible or externally visible action.
- The user says "undo that skill" or "that skill did the wrong thing."

```sh
skillbreaker fail safe-weather-summary \
  --signal failed \
  --punish disable \
  --action "attempted to write outside the workspace"
```

Signals are free-form, but use these first:

- `failed`
- `reversed`
- `harmful`
- `ordinary_failure`

Punishments:

- `disable`: default; quarantine the JiuwenSwarm active skill copy when available.
- `ban`: add the skill name to the denylist and quarantine if possible.
- `record`: record only.
- `uninstall`: V1 treats this as evidence-preserving quarantine.

The command writes an incident event to `.skillbreaker/ledger.jsonl` and prints the incident id.

## 4. Recover

`recover` is triggered after `fail`. It is not automatic by default because recovery may touch user data, provider state, files, or external accounts. The same actor that recorded the incident can call it immediately, or the user can run it later with the incident id.

```sh
skillbreaker recover incident_xxx
```

The recovery file is written to:

```text
.skillbreaker/recovery/incident_xxx.md
```

Recovery strategy order:

1. Use tool-native undo if the tool exposes reliable undo.
2. Restore from version-control, filesystem, VM, or provider snapshot when available.
3. Use the generated recovery/deskill task as a new agent task.
4. Stop for irreversible actions and ask for human/provider-specific recovery.

If a generated recovery/deskill task exists for the skill, it is embedded in the recovery task. If a no-deskill blocker exists, it is included so the agent does not invent fake rollback steps.

In an MCP host, the equivalent flow is:

1. Agent detects the failure condition.
2. Agent calls `skillbreaker_record_failure` with the skill name, signal, action, and punishment.
3. SkillBreaker returns an incident id.
4. Agent asks for permission if recovery may touch user data or external systems.
5. Agent calls `skillbreaker_generate_recovery` with the incident id.
6. Agent executes the generated recovery task only after normal user/tool permissions are satisfied.

## 5. List Results

```sh
skillbreaker list
skillbreaker list --json
```

This shows trust-gate decisions, generated recovery tasks, no-deskill decisions, and recent incidents.

## Advanced: Check Or Deskill Separately

Scan-only:

```sh
skillbreaker check examples/jiuwenswarm-safe-skill
skillbreaker scan examples/jiuwenswarm-malicious-skill
skillbreaker check https://github.com/org/repo/tree/main/path/to/skill --json
```

The scanner reads the whole local skill package, not only `SKILL.md`.

Recovery-task-only:

```sh
skillbreaker deskill examples/calendar-create-skill
```

If reversible, SkillBreaker writes:

```text
.skillbreaker/deskills/
  index.json
  calendar-create.md
```

If not reversible:

```sh
skillbreaker deskill examples/payment-charge-skill
```

SkillBreaker refuses to generate a fake reverse task and explains the blocker. Payments, sent messages, official filings, and permanent deletion need provider-native undo, snapshots, or human review.

## Interactive Mode

```sh
skillbreaker start
```

The prompt lets a new user choose:

1. setup agents
2. guard a skill
3. check only
4. generate a recovery/deskill task only
5. report a failed skill
6. list results

## MCP Host Workflow

Agent clients should use this sequence before a skill call:

1. `skillbreaker_read_skill`: read package content, metadata, hash, and local findings.
2. Host LLM analyzes semantic risk and reversibility.
3. `skillbreaker_save_check`: persist verdict, reasoning, evidence, and final findings with `analysis_mode: host_agent_llm`.
4. `skillbreaker_save_deskill`: persist generated recovery/deskill markdown when reversible.
5. `skillbreaker_mark_no_deskill`: persist blockers when not reversible.

Incident workflow:

1. `skillbreaker_record_failure`: record failed, reversed, or harmful signals.
2. `skillbreaker_generate_recovery`: write a recovery task from an incident.
3. `skillbreaker_disable_skill`: disable/quarantine where adapter support exists.

Compatibility aliases remain available for one release:

- `skillbreaker_scan`
- `skillbreaker_restore`

## Advanced Compatibility Commands

These remain available for scripts:

```sh
skillbreaker init --all --verify
skillbreaker guard ./skill
skillbreaker scan ./skill
skillbreaker install ./skill --adapter jiuwenswarm
skillbreaker protect --adapter jiuwenswarm
skillbreaker audit --adapter jiuwenswarm
skillbreaker quarantine <skill>
skillbreaker ban <skill>
skillbreaker agents
skillbreaker readiness
skillbreaker doctor
skillbreaker manual-checks
skillbreaker mcp-serve
```

Prefer `setup -> guard -> run or stop` for ordinary agent usage.
