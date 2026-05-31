#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SANDBOX="${SKILLBREAKER_JIUWEN_SANDBOX:-/tmp/skillbreaker-real-jiuwen-validation}"
PYTHON="${PYTHON:-python3}"
NPM_CACHE="$SANDBOX/npm-cache"

rm -rf "$SANDBOX"
mkdir -p "$SANDBOX/home" "$SANDBOX/project" "$SANDBOX/pack" "$NPM_CACHE"

echo "[1/7] Create Python venv and install JiuwenSwarm"
"$PYTHON" -m venv "$SANDBOX/venv"
"$SANDBOX/venv/bin/python" -m pip install --upgrade pip >/dev/null
"$SANDBOX/venv/bin/python" -m pip install jiuwenswarm >/dev/null
"$SANDBOX/venv/bin/python" -m pip show jiuwenswarm

echo "[2/7] Initialize a clean JiuwenSwarm workspace"
printf 'yes\nen\n' | HOME="$SANDBOX/home" JIUWENCLAW_HOME="$SANDBOX/home" "$SANDBOX/venv/bin/jiuwenswarm-init" >"$SANDBOX/jiuwenswarm-init.log" 2>&1
test -f "$SANDBOX/home/.jiuwenswarm/config/config.yaml"
test -f "$SANDBOX/home/.jiuwenswarm/agent/workspace/skills/skills_state.json"

echo "[3/7] Pack SkillBreaker as an npm tarball"
cd "$ROOT_DIR"
PACK_JSON="$(npm pack --pack-destination "$SANDBOX/pack" --json)"
TARBALL="$(printf '%s' "$PACK_JSON" | node -e 'let s=""; process.stdin.on("data", d => s += d); process.stdin.on("end", () => console.log(JSON.parse(s)[0].filename));')"
TARBALL_PATH="$SANDBOX/pack/$TARBALL"

echo "[4/7] Run one-line SkillBreaker integration against the real JiuwenSwarm workspace"
mkdir -p "$SANDBOX/bin"
VALIDATION_PATH="$SANDBOX/bin:$SANDBOX/venv/bin:$PATH"
if [[ "${SKILLBREAKER_VALIDATE_GEMINI_PACKAGE:-0}" == "1" ]] && ! command -v gemini >/dev/null 2>&1; then
  cat >"$SANDBOX/bin/gemini" <<'EOF'
#!/usr/bin/env bash
exec npm exec --yes --package @google/gemini-cli -- gemini "$@"
EOF
  chmod +x "$SANDBOX/bin/gemini"
  PATH="$VALIDATION_PATH" HOME="$SANDBOX/home" NPM_CONFIG_CACHE="$NPM_CACHE" "$SANDBOX/bin/gemini" --version >"$SANDBOX/gemini-version.log" 2>&1
fi
cd "$SANDBOX/project"
PATH="$VALIDATION_PATH" HOME="$SANDBOX/home" JIUWENCLAW_HOME="$SANDBOX/home" CODEX_HOME="$SANDBOX/codex-home" NPM_CONFIG_CACHE="$NPM_CACHE" SKILLBREAKER_REAL_CLIENT_TIMEOUT_MS=90000 npm exec --yes --package "$TARBALL_PATH" -- skillbreaker setup --real-clients \
  --package-spec "$TARBALL_PATH" \
  --config "$SANDBOX/home/.jiuwenswarm/config/config.yaml" \
  --workspace "$SANDBOX/home/.jiuwenswarm/agent/workspace" \
  --state "$SANDBOX/state" >"$SANDBOX/skillbreaker-init-verify.log"

echo "[5/7] Verify strict client subset and JiuwenSwarm status"
STRICT_AGENTS=(jiuwenswarm)
if PATH="$VALIDATION_PATH" command -v gemini >/dev/null 2>&1; then STRICT_AGENTS+=(gemini-cli); fi
if PATH="$VALIDATION_PATH" command -v qwen >/dev/null 2>&1; then STRICT_AGENTS+=(qwen-code); fi
if PATH="$VALIDATION_PATH" command -v codebuddy >/dev/null 2>&1; then STRICT_AGENTS+=(codebuddy); fi
if PATH="$VALIDATION_PATH" command -v claude >/dev/null 2>&1; then STRICT_AGENTS+=(claude-code); fi
if PATH="$VALIDATION_PATH" command -v codex >/dev/null 2>&1; then STRICT_AGENTS+=(codex); fi
if PATH="$VALIDATION_PATH" command -v cursor-agent >/dev/null 2>&1; then STRICT_AGENTS+=(cursor); fi
if PATH="$VALIDATION_PATH" command -v qchat >/dev/null 2>&1 || PATH="$VALIDATION_PATH" command -v q >/dev/null 2>&1; then STRICT_AGENTS+=(amazon-q); fi
STRICT_AGENT_LIST="$(IFS=,; echo "${STRICT_AGENTS[*]}")"
PATH="$VALIDATION_PATH" HOME="$SANDBOX/home" JIUWENCLAW_HOME="$SANDBOX/home" CODEX_HOME="$SANDBOX/codex-home" NPM_CONFIG_CACHE="$NPM_CACHE" SKILLBREAKER_REAL_CLIENT_TIMEOUT_MS=90000 npm exec --yes --package "$TARBALL_PATH" -- skillbreaker doctor --require-real-clients \
  --agents "$STRICT_AGENT_LIST" \
  --config "$SANDBOX/home/.jiuwenswarm/config/config.yaml" \
  --workspace "$SANDBOX/home/.jiuwenswarm/agent/workspace" \
  --state "$SANDBOX/state" >"$SANDBOX/skillbreaker-doctor-strict.log"
HOME="$SANDBOX/home" JIUWENCLAW_HOME="$SANDBOX/home" "$SANDBOX/venv/bin/jiuwenswarm-start" --status default >"$SANDBOX/jiuwenswarm-status.log"

echo "[6/7] Validate safe/malicious skill lifecycle"
cd "$ROOT_DIR"
node dist/src/cli.js check examples/jiuwenswarm-safe-skill --state "$SANDBOX/state" --json | node -e 'let s=""; process.stdin.on("data", d => s += d); process.stdin.on("end", () => { const r = JSON.parse(s); if (r.verdict !== "allow") process.exit(1); console.log("safe verdict:", r.verdict); });'
node dist/src/cli.js deskill examples/jiuwenswarm-safe-skill --state "$SANDBOX/state" --json | node -e 'let s=""; process.stdin.on("data", d => s += d); process.stdin.on("end", () => { const r = JSON.parse(s); if (!r.generated) process.exit(1); console.log("deskill:", r.record.mode); });'
MALICIOUS_STATUS=0
node dist/src/cli.js install examples/jiuwenswarm-malicious-skill \
  --adapter jiuwenswarm \
  --workspace "$SANDBOX/home/.jiuwenswarm/agent/workspace" \
  --state "$SANDBOX/state" >"$SANDBOX/malicious-install.log" 2>&1 || MALICIOUS_STATUS=$?
test "$MALICIOUS_STATUS" -eq 2

node dist/src/cli.js install examples/jiuwenswarm-safe-skill \
  --adapter jiuwenswarm \
  --workspace "$SANDBOX/home/.jiuwenswarm/agent/workspace" \
  --state "$SANDBOX/state" >"$SANDBOX/safe-install.log"
INCIDENT_ID="$(node dist/src/cli.js fail safe-weather-summary \
  --adapter jiuwenswarm \
  --action "attempted write outside JiuwenSwarm workspace" \
  --signal failed \
  --punish record \
  --state "$SANDBOX/state" \
  --json | node -e 'let s=""; process.stdin.on("data", d => s += d); process.stdin.on("end", () => console.log(JSON.parse(s).id));')"
node dist/src/cli.js recover "$INCIDENT_ID" --state "$SANDBOX/state" >"$SANDBOX/recover.log"
node dist/src/cli.js disable safe-weather-summary \
  --adapter jiuwenswarm \
  --workspace "$SANDBOX/home/.jiuwenswarm/agent/workspace" \
  --state "$SANDBOX/state" >"$SANDBOX/quarantine.log"
test ! -f "$SANDBOX/home/.jiuwenswarm/agent/workspace/skills/safe-weather-summary/SKILL.md"
test -f "$SANDBOX/state/recovery/$INCIDENT_ID.md"
test -f "$SANDBOX/state/deskills/safe-weather-summary.md"

echo "[7/7] Summary"
head -n 1 "$SANDBOX/skillbreaker-init-verify.log"
grep -m 1 "SkillBreaker doctor:" "$SANDBOX/skillbreaker-init-verify.log"
head -n 1 "$SANDBOX/skillbreaker-doctor-strict.log"
echo "strict_agents=$STRICT_AGENT_LIST"
head -n 8 "$SANDBOX/jiuwenswarm-status.log"
grep -n "permission_mode: strict" "$SANDBOX/home/.jiuwenswarm/config/config.yaml"
grep -n "name: skillbreaker" "$SANDBOX/home/.jiuwenswarm/config/config.yaml"
echo "incident_id=$INCIDENT_ID"
echo "sandbox=$SANDBOX"
