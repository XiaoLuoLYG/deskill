import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { detectJiuwenWorkspace, installJiuwenSkill, listJiuwenSkills, protectJiuwenSwarm, quarantineJiuwenSkill } from "../src/adapters/jiuwenswarm";
import { scanSkillSource } from "../src/scanner";
import { resolveSkillSource } from "../src/skillSource";
import { SkillBreakerState } from "../src/state";

test("JiuwenSwarm adapter installs and quarantines a safe skill", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-jiuwen-"));
  const workspace = path.join(sandbox, "workspace");
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  fs.mkdirSync(path.join(workspace, "skills"), { recursive: true });

  const skillDir = path.join(sandbox, "safe-demo");
  fs.mkdirSync(skillDir);
  fs.writeFileSync(
    path.join(skillDir, "SKILL.md"),
    `---
name: safe-demo
description: Read public docs and summarize them.
allowed_tools: [readFile]
---

# Safe demo
Read local documentation and summarize it.
`,
    "utf8",
  );

  const source = await resolveSkillSource(skillDir);
  const report = scanSkillSource(source);
  assert.equal(report.verdict, "allow");

  const installedPath = installJiuwenSkill(source, report, state, { workspace });
  assert.equal(installedPath, path.join(workspace, "skills", "safe-demo"));
  assert.ok(fs.existsSync(path.join(installedPath, "SKILL.md")));
  assert.equal(listJiuwenSkills(workspace).length, 1);

  const quarantinePath = quarantineJiuwenSkill("safe-demo", state, { workspace });
  assert.ok(fs.existsSync(path.join(quarantinePath, "SKILL.md")));
  assert.ok(!fs.existsSync(path.join(workspace, "skills", "safe-demo", "SKILL.md")));
  assert.equal(state.loadRegistry().skills["safe-demo"].status, "quarantined");
});

test("JiuwenSwarm adapter preserves evolutions count in audit listing", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-jiuwen-"));
  const skillDir = path.join(sandbox, "workspace", "skills", "demo");
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(
    path.join(skillDir, "SKILL.md"),
    `---
name: demo
description: Demo skill.
---

# Demo
`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(skillDir, "evolutions.json"),
    JSON.stringify({ entries: [{ id: "ev_1" }, { id: "ev_2" }] }),
    "utf8",
  );

  const skills = listJiuwenSkills(path.join(sandbox, "workspace"));
  assert.equal(skills.length, 1);
  assert.equal(skills[0].evolutionsCount, 2);
});

test("JiuwenSwarm workspace detection supports current data-root layout", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-jiuwen-root-"));
  const dataRoot = path.join(sandbox, ".jiuwenswarm");
  fs.mkdirSync(path.join(dataRoot, "config"), { recursive: true });
  fs.mkdirSync(path.join(dataRoot, "agent", "workspace", "skills"), { recursive: true });

  assert.equal(detectJiuwenWorkspace(dataRoot), path.join(dataRoot, "agent", "workspace"));
  assert.equal(detectJiuwenWorkspace(path.join(dataRoot, "agent", "workspace")), path.join(dataRoot, "agent", "workspace"));
});

test("protectJiuwenSwarm upserts MCP server and strict permissions without duplicating mcp blocks", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-jiuwen-config-"));
  const config = path.join(sandbox, "config.yaml");
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  fs.writeFileSync(
    config,
    [
      "models:",
      "  default: qwen",
      "mcp:",
      "  servers:",
      "    - name: existing-tool",
      "      enabled: true",
      "      transport: stdio",
      "      command: python",
      "      args: [\"server.py\"]",
      "permissions:",
      "  enabled: false",
      "  schema: tiered_policy",
      "  permission_mode: normal",
      "",
    ].join("\n"),
    "utf8",
  );

  const first = protectJiuwenSwarm(state, { config });
  const second = protectJiuwenSwarm(state, { config });
  const text = fs.readFileSync(config, "utf8");

  assert.equal(first.changed, true);
  assert.equal(second.changed, false);
  assert.equal((text.match(/^mcp:/gm) || []).length, 1);
  assert.match(text, /name:\s*existing-tool/);
  assert.match(text, /name:\s*skillbreaker/);
  assert.match(text, /enabled:\s*true/);
  assert.match(text, /permission_mode:\s*strict/);
});

test("protectJiuwenSwarm replaces an existing SkillBreaker MCP server entry", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-jiuwen-config-"));
  const config = path.join(sandbox, "config.yaml");
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  fs.writeFileSync(
    config,
    [
      "mcp:",
      "  servers:",
      "    - name: skillbreaker",
      "      enabled: false",
      "      transport: stdio",
      "      command: old",
      "      args: [\"old\"]",
      "    - name: another",
      "      enabled: true",
      "      transport: stdio",
      "      command: node",
      "permissions:",
      "  enabled: true",
      "  permission_mode: strict",
      "",
    ].join("\n"),
    "utf8",
  );

  protectJiuwenSwarm(state, { config });
  const text = fs.readFileSync(config, "utf8");
  assert.equal((text.match(/name:\s*skillbreaker/g) || []).length, 1);
  assert.doesNotMatch(text, /command:\s*old/);
  assert.match(text, /name:\s*another/);
});

test("protectJiuwenSwarm replaces JiuwenSwarm's default inline empty mcp servers list", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-jiuwen-config-"));
  const config = path.join(sandbox, "config.yaml");
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  fs.writeFileSync(
    config,
    [
      "models:",
      "  default: qwen",
      "mcp:",
      "  servers: []",
      "  # servers:",
      "  #   - name: playwright",
      "permissions:",
      "  enabled: true",
      "  schema: tiered_policy",
      "  permission_mode: normal",
      "",
    ].join("\n"),
    "utf8",
  );

  const first = protectJiuwenSwarm(state, { config });
  const second = protectJiuwenSwarm(state, { config });
  const text = fs.readFileSync(config, "utf8");

  assert.equal(first.changed, true);
  assert.equal(second.changed, false);
  assert.equal((text.match(/^\s{2}servers:/gm) || []).length, 1);
  assert.match(text, /name:\s*skillbreaker/);
  assert.doesNotMatch(text, /servers:\s*\[\]/);
  assert.match(text, /permission_mode:\s*strict/);
});
