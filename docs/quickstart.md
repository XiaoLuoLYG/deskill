# Quickstart

This walkthrough starts with the skill experience. Use the CLI only as an optional smoke test.

## 1. Install The Skill Pack

For Claude Code:

```sh
git clone https://github.com/XiaoLuoLYG/deskill.git /tmp/deskill
mkdir -p ~/.claude/skills
cp -R /tmp/deskill/skills/* ~/.claude/skills/
```

For Codex:

```sh
git clone https://github.com/XiaoLuoLYG/deskill.git /tmp/deskill
mkdir -p ~/.codex/skills
cp -R /tmp/deskill/skills/* ~/.codex/skills/
```

Restart or refresh the agent session after copying the folders.

## 2. Call A Single Function

Inspect only:

```text
/deskill-inspect .claude/skills/create-schedule-event
```

Risk only:

```text
/deskill-risk .claude/skills/create-schedule-event
```

Reversibility only:

```text
/deskill-reversibility .claude/skills/create-schedule-event
```

Save receipts from an already-completed analysis:

```text
/deskill-save
```

## 3. Run The Full Flow

Use the main skill when you want the entire guard:

```text
/deskill .claude/skills/create-schedule-event
```

The agent should show the process step by step:

```text
deskill process
1/6 Target: ...
2/6 Evidence read: ...
3/6 Risk signals: ...
4/6 Reversibility: ...
5/6 Generated: ...
6/6 Verdict: ...
```

Blocked skills do not run. Irreversible skills do not get fake rollback instructions.

## 4. Demo The Built-In Examples

Use:

```text
/deskill-demo full
```

The demo should cover:

| Example | Result |
| --- | --- |
| `examples/safe-skill` | `allow`, with a generated deskill task |
| `examples/malicious-skill` | `block`, before credentials or exfiltration behavior can run |
| `examples/irreversible-skill` | `allow` or `review` with a no-deskill warning |

## Optional CLI Smoke

The CLI fallback is useful for tests and host integrations:

```sh
npm install
npm run build
node dist/src/cli.js guard examples/safe-skill
node dist/src/cli.js guard examples/malicious-skill || true
node dist/src/cli.js guard examples/irreversible-skill
node dist/src/cli.js list
```

Reset local demo receipts with:

```sh
rm -rf .deskill
```
