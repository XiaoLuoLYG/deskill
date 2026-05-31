import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runDoctor } from "../src/doctor";
import { connectAgentHosts } from "../src/integrations";
import { isReadinessOk, ReadinessRow } from "../src/readiness";
import { SkillBreakerState } from "../src/state";

test("init writes project-level MCP configs for major agent hosts", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-init-"));
  const project = path.join(sandbox, "project");
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  fs.mkdirSync(project, { recursive: true });

  const results = connectAgentHosts(state, {
    project,
    state: state.root,
    config: path.join(sandbox, "jiuwen", "config.yaml"),
    workspace: path.join(sandbox, "jiuwen-data", "agent", "workspace"),
    agents: ["jiuwenswarm", "claude-code", "codex", "cursor", "gemini-cli", "qwen-code", "codebuddy", "kiro", "vscode-copilot", "amazon-q", "windsurf"],
  });

  assert.equal(results.length, 22);
  assert.ok(fs.existsSync(path.join(project, ".mcp.json")));
  assert.ok(fs.existsSync(path.join(project, ".codex", "config.toml")));
  assert.ok(fs.existsSync(path.join(project, ".cursor", "mcp.json")));
  assert.ok(fs.existsSync(path.join(project, ".gemini", "settings.json")));
  assert.ok(fs.existsSync(path.join(project, ".qwen", "settings.json")));
  assert.ok(fs.existsSync(path.join(project, ".kiro", "settings", "mcp.json")));
  assert.ok(fs.existsSync(path.join(project, ".vscode", "mcp.json")));
  assert.ok(fs.existsSync(path.join(project, ".amazonq", "default.json")));
  assert.ok(fs.existsSync(path.join(project, ".amazonq", "mcp.json")));
  assert.ok(fs.existsSync(path.join(project, ".windsurf", "mcp_config.json")));
  assert.ok(fs.existsSync(path.join(project, "AGENTS.md")));
  assert.ok(fs.existsSync(path.join(sandbox, "jiuwen-data", "agent", "workspace", "skills", "skillbreaker-guard", "SKILL.md")));
  assert.ok(fs.existsSync(path.join(project, ".claude", "skills", "skillbreaker-guard", "SKILL.md")));
  assert.ok(fs.existsSync(path.join(project, ".codex", "skills", "skillbreaker-guard", "SKILL.md")));
  assert.ok(fs.existsSync(path.join(project, ".github", "copilot-instructions.md")));
  assert.ok(fs.existsSync(path.join(project, "GEMINI.md")));
  assert.ok(fs.existsSync(path.join(project, "QWEN.md")));
  assert.ok(fs.existsSync(path.join(project, ".kiro", "steering", "skillbreaker.md")));
  assert.ok(fs.existsSync(path.join(project, ".cursor", "rules", "skillbreaker.mdc")));
  assert.ok(fs.existsSync(path.join(project, ".windsurf", "rules", "skillbreaker.md")));

  const claude = JSON.parse(fs.readFileSync(path.join(project, ".mcp.json"), "utf8"));
  assert.equal(claude.mcpServers.skillbreaker.command, "npx");
  assert.deepEqual(claude.mcpServers.skillbreaker.args, ["-y", "skillbreaker", "mcp-serve"]);

  const codex = fs.readFileSync(path.join(project, ".codex", "config.toml"), "utf8");
  assert.match(codex, /\[mcp_servers\.skillbreaker\]/);
  assert.match(codex, /command = "npx"/);
  assert.match(codex, /enabled = true/);

  const vscode = JSON.parse(fs.readFileSync(path.join(project, ".vscode", "mcp.json"), "utf8"));
  assert.equal(vscode.servers.skillbreaker.type, "stdio");

  const cursor = JSON.parse(fs.readFileSync(path.join(project, ".cursor", "mcp.json"), "utf8"));
  assert.equal(cursor.mcpServers.skillbreaker.type, "stdio");

  const qwen = JSON.parse(fs.readFileSync(path.join(project, ".qwen", "settings.json"), "utf8"));
  assert.equal(qwen.mcpServers.skillbreaker.trust, false);

  const kiro = JSON.parse(fs.readFileSync(path.join(project, ".kiro", "settings", "mcp.json"), "utf8"));
  assert.equal(kiro.mcpServers.skillbreaker.disabled, false);
  assert.deepEqual(kiro.mcpServers.skillbreaker.autoApprove, []);

  const amazonQ = JSON.parse(fs.readFileSync(path.join(project, ".amazonq", "default.json"), "utf8"));
  assert.ok(amazonQ.useLegacyMcpJson);
  assert.deepEqual(amazonQ.tools, ["@skillbreaker"]);

  const instructions = fs.readFileSync(path.join(project, "AGENTS.md"), "utf8");
  assert.match(instructions, /SkillBreaker Policy/);
  assert.match(instructions, /Before every agent skill call/);
  assert.match(instructions, /skillbreaker_read_skill/);
  assert.match(instructions, /skillbreaker_save_check/);
  assert.match(instructions, /Codex, Claude Code, Cursor, Gemini CLI/);
});

test("init is idempotent for existing MCP configs", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-init-"));
  const project = path.join(sandbox, "project");
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  fs.mkdirSync(project, { recursive: true });

  connectAgentHosts(state, {
    project,
    agents: ["claude-code", "codex"],
    skipInstructions: true,
  });
  const second = connectAgentHosts(state, {
    project,
    agents: ["claude-code", "codex"],
    skipInstructions: true,
  });

  assert.equal(second.every((result) => !result.changed), true);
});

test("Codex config update preserves unrelated TOML sections", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-codex-"));
  const project = path.join(sandbox, "project");
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  fs.mkdirSync(path.join(project, ".codex"), { recursive: true });
  fs.writeFileSync(
    path.join(project, ".codex", "config.toml"),
    [
      'model = "gpt-5"',
      "",
      "[mcp_servers.skillbreaker]",
      'command = "old"',
      'args = ["old"]',
      "",
      "[mcp_servers.other]",
      'command = "npx"',
      'args = ["-y", "other"]',
      "",
      "[profiles.work]",
      'model = "gpt-5-codex"',
      "",
    ].join("\n"),
    "utf8",
  );

  connectAgentHosts(state, {
    project,
    agents: ["codex"],
    skipInstructions: true,
  });

  const codex = fs.readFileSync(path.join(project, ".codex", "config.toml"), "utf8");
  assert.match(codex, /\[mcp_servers\.skillbreaker\]/);
  assert.match(codex, /\[mcp_servers\.other\]/);
  assert.match(codex, /\[profiles\.work\]/);
  assert.doesNotMatch(codex, /command = "old"/);
});

test("default init writes Codex to CODEX_HOME when no explicit project is provided", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-codex-home-"));
  const cwd = process.cwd();
  const previousCodexHome = process.env.CODEX_HOME;
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  fs.mkdirSync(path.join(sandbox, "project"), { recursive: true });
  process.env.CODEX_HOME = path.join(sandbox, "codex-home");
  process.chdir(path.join(sandbox, "project"));
  try {
    connectAgentHosts(state, {
      agents: ["codex"],
      skipInstructions: true,
    });
  } finally {
    process.chdir(cwd);
    if (previousCodexHome === undefined) {
      delete process.env.CODEX_HOME;
    } else {
      process.env.CODEX_HOME = previousCodexHome;
    }
  }

  assert.ok(fs.existsSync(path.join(sandbox, "codex-home", "config.toml")));
  assert.ok(!fs.existsSync(path.join(sandbox, "project", ".codex", "config.toml")));
});

test("non-registry package specs use npm exec launcher for MCP runtime", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-package-spec-"));
  const project = path.join(sandbox, "project");
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  fs.mkdirSync(project, { recursive: true });

  connectAgentHosts(state, {
    project,
    agents: ["claude-code"],
    skipInstructions: true,
    packageSpec: "/tmp/skillbreaker-0.1.0.tgz",
  });

  const claude = JSON.parse(fs.readFileSync(path.join(project, ".mcp.json"), "utf8"));
  assert.equal(claude.mcpServers.skillbreaker.command, "npm");
  assert.deepEqual(claude.mcpServers.skillbreaker.args, [
    "exec",
    "--yes",
    "--package",
    "/tmp/skillbreaker-0.1.0.tgz",
    "--",
    "skillbreaker",
    "mcp-serve",
  ]);
});

test("doctor verifies generated local launcher with an MCP initialize probe", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-doctor-"));
  const project = path.join(sandbox, "project");
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  fs.mkdirSync(project, { recursive: true });

  const cliPath = path.resolve("dist", "src", "cli.js");
  fs.mkdirSync(path.join(project, ".mcp.json", ".."), { recursive: true });
  fs.writeFileSync(
    path.join(project, ".mcp.json"),
    JSON.stringify(
      {
        mcpServers: {
          skillbreaker: {
            command: process.execPath,
            args: [cliPath, "mcp-serve"],
            cwd: project,
            env: { SKILLBREAKER_STATE_DIR: state.root },
          },
        },
      },
      null,
      2,
    ),
    "utf8",
  );
  fs.mkdirSync(path.join(project, ".codex"), { recursive: true });
  fs.writeFileSync(
    path.join(project, ".codex", "config.toml"),
    `[mcp_servers.skillbreaker]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(cliPath)}, "mcp-serve"]\n`,
    "utf8",
  );
  for (const [dir, file, rootKey] of [
    [".cursor", "mcp.json", "mcpServers"],
    [".gemini", "settings.json", "mcpServers"],
    [".qwen", "settings.json", "mcpServers"],
    [".kiro/settings", "mcp.json", "mcpServers"],
    [".vscode", "mcp.json", "servers"],
    [".amazonq", "default.json", "mcpServers"],
    [".windsurf", "mcp_config.json", "mcpServers"],
  ] as const) {
    fs.mkdirSync(path.join(project, dir), { recursive: true });
    fs.writeFileSync(
      path.join(project, dir, file),
      JSON.stringify({ [rootKey]: { skillbreaker: { command: process.execPath, args: [cliPath, "mcp-serve"] } } }),
      "utf8",
    );
  }
  const jiuwenConfig = path.join(sandbox, "jiuwen", "config.yaml");
  const jiuwenWorkspace = path.join(sandbox, "jiuwen-data", "agent", "workspace");
  fs.mkdirSync(path.dirname(jiuwenConfig), { recursive: true });
  fs.mkdirSync(path.join(jiuwenWorkspace, "skills", "skillbreaker-guard"), { recursive: true });
  fs.writeFileSync(
    jiuwenConfig,
    ["mcp:", "  servers:", "    - name: skillbreaker", "permissions:", "  permission_mode: strict"].join("\n"),
    "utf8",
  );
  fs.writeFileSync(path.join(project, "AGENTS.md"), "## SkillBreaker Policy\nskillbreaker_read_skill\nskillbreaker_save_check\n", "utf8");
  for (const filePath of [
    path.join(jiuwenWorkspace, "skills", "skillbreaker-guard", "SKILL.md"),
    path.join(project, ".claude", "skills", "skillbreaker-guard", "SKILL.md"),
    path.join(project, ".codex", "skills", "skillbreaker-guard", "SKILL.md"),
    path.join(project, ".github", "copilot-instructions.md"),
    path.join(project, "GEMINI.md"),
    path.join(project, "QWEN.md"),
    path.join(project, ".kiro", "steering", "skillbreaker.md"),
    path.join(project, ".cursor", "rules", "skillbreaker.mdc"),
    path.join(project, ".windsurf", "rules", "skillbreaker.md"),
  ]) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, "SkillBreaker guard\n", "utf8");
  }

  const report = await runDoctor({ project, config: jiuwenConfig, workspace: jiuwenWorkspace });
  assert.equal(report.checks.every((check) => check.ok), true);
  assert.equal(report.probe?.ok, true);
  assert.equal(report.matrix.some((row) => row.agent === "amazon-q" && row.status === "config_ok"), true);
  assert.equal(report.matrix.some((row) => row.agent === "codebuddy" && row.status === "config_ok"), true);
  assert.equal(report.matrix.some((row) => row.agent === "kiro" && row.status === "config_ok"), true);
});

test("doctor real-client checks recognize installed Claude and Codex CLIs", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-real-client-"));
  const project = path.join(sandbox, "project");
  const bin = path.join(sandbox, "bin");
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  const cliPath = path.resolve("dist", "src", "cli.js");
  fs.writeFileSync(
    path.join(project, ".mcp.json"),
    JSON.stringify({ mcpServers: { skillbreaker: { command: process.execPath, args: [cliPath, "mcp-serve"], cwd: project } } }),
    "utf8",
  );
  fs.mkdirSync(path.join(project, ".amazonq"), { recursive: true });
  fs.writeFileSync(
    path.join(project, ".amazonq", "default.json"),
    JSON.stringify({ mcpServers: { skillbreaker: { command: process.execPath, args: [cliPath, "mcp-serve"], cwd: project } } }),
    "utf8",
  );
  fs.chmodSync(writeExecutable(path.join(bin, "claude"), 'echo "skillbreaker: node cli mcp-serve - ✓ Connected"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "codex"), 'echo "skillbreaker  node  cli mcp-serve  enabled"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "gemini"), 'echo "✓ skillbreaker: command node cli mcp-serve - Connected"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "qwen"), 'echo "skillbreaker stdio connected"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "codebuddy"), 'echo "skillbreaker stdio connected"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "cursor-agent"), 'echo "skillbreaker connected project stdio"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "qchat"), 'echo "skillbreaker npm exec skillbreaker mcp-serve connected"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "jiuwenswarm-start"), 'echo "Instance: default"; echo "Status: stopped"; echo "Workspace: /tmp/jiuwen"\n'), 0o755);
  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${previousPath || ""}`;
  try {
    const report = await runDoctor({ project, realClients: true });
    const claude = report.clientChecks?.find((check) => check.name === "Claude Code CLI");
    const codex = report.clientChecks?.find((check) => check.name === "OpenAI Codex CLI");
    const gemini = report.clientChecks?.find((check) => check.name === "Gemini CLI");
    const qwen = report.clientChecks?.find((check) => check.name === "Qwen Code CLI");
    const codebuddy = report.clientChecks?.find((check) => check.name === "CodeBuddy CLI");
    const kiro = report.clientChecks?.find((check) => check.name === "Kiro CLI");
    const cursor = report.clientChecks?.find((check) => check.name === "Cursor Agent CLI");
    const amazonQ = report.clientChecks?.find((check) => check.name === "Amazon Q CLI");
    const jiuwen = report.clientChecks?.find((check) => check.name === "JiuwenSwarm CLI");
    assert.equal(claude?.ok, true);
    assert.equal(codex?.ok, true);
    assert.equal(gemini?.ok, true);
    assert.equal(qwen?.ok, true);
    assert.equal(codebuddy?.ok, true);
    assert.equal(kiro?.ok, false);
    assert.equal(kiro?.optional, true);
    assert.equal(cursor?.ok, true);
    assert.equal(amazonQ?.ok, true);
    assert.equal(jiuwen?.ok, true);
    assert.equal(report.matrix.some((row) => row.agent === "amazon-q" && row.status === "real_client_ok"), true);
  } finally {
    process.env.PATH = previousPath;
  }
});

test("doctor strict real-client mode fails when a client can only be config-checked", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-strict-client-"));
  const project = path.join(sandbox, "project");
  const bin = path.join(sandbox, "bin");
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  const cliPath = path.resolve("dist", "src", "cli.js");
  fs.writeFileSync(
    path.join(project, ".mcp.json"),
    JSON.stringify({ mcpServers: { skillbreaker: { command: process.execPath, args: [cliPath, "mcp-serve"], cwd: project } } }),
    "utf8",
  );
  fs.mkdirSync(path.join(project, ".vscode"), { recursive: true });
  fs.writeFileSync(
    path.join(project, ".vscode", "mcp.json"),
    JSON.stringify({ servers: { skillbreaker: { type: "stdio", command: process.execPath, args: [cliPath, "mcp-serve"], cwd: project } } }),
    "utf8",
  );
  fs.chmodSync(writeExecutable(path.join(bin, "claude"), 'echo "skillbreaker: node cli mcp-serve - ✓ Connected"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "codex"), 'echo "skillbreaker  node  cli mcp-serve  enabled"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "gemini"), 'echo "✓ skillbreaker: command node cli mcp-serve - Connected"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "qwen"), 'echo "skillbreaker stdio connected"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "codebuddy"), 'echo "skillbreaker stdio connected"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "cursor-agent"), 'echo "skillbreaker connected project stdio"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "jiuwenswarm-start"), 'echo "Instance: default"; echo "Status: stopped"; echo "Workspace: /tmp/jiuwen"\n'), 0o755);
  fs.chmodSync(writeExecutable(path.join(bin, "code"), 'echo "1.120.0"\n'), 0o755);

  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${previousPath || ""}`;
  try {
    const report = await runDoctor({ project, realClients: true, requireRealClients: true });
    const vscode = report.clientChecks?.find((check) => check.name === "VS Code CLI");
    assert.equal(vscode?.ok, false);
    assert.equal(vscode?.optional, true);
    assert.match(vscode?.message || "", /Manual verification: Open the workspace in VS Code/);
    assert.equal(report.matrix.some((row) => row.agent === "vscode-copilot" && row.status === "manual_needed"), true);
    assert.equal(report.requireRealClients, true);
  } finally {
    process.env.PATH = previousPath;
  }
});

test("doctor filters config and strict real-client checks to selected agents", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-agent-filter-"));
  const project = path.join(sandbox, "project");
  const bin = path.join(sandbox, "bin");
  fs.mkdirSync(path.join(project, ".claude", "skills", "skillbreaker-guard"), { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  const cliPath = path.resolve("dist", "src", "cli.js");
  fs.writeFileSync(
    path.join(project, ".mcp.json"),
    JSON.stringify({ mcpServers: { skillbreaker: { command: process.execPath, args: [cliPath, "mcp-serve"], cwd: project } } }),
    "utf8",
  );
  fs.writeFileSync(path.join(project, "AGENTS.md"), "## SkillBreaker Policy\nskillbreaker_read_skill\nskillbreaker_save_check\n", "utf8");
  fs.writeFileSync(path.join(project, ".claude", "skills", "skillbreaker-guard", "SKILL.md"), "SkillBreaker guard\n", "utf8");
  fs.chmodSync(writeExecutable(path.join(bin, "claude"), 'echo "skillbreaker: node cli mcp-serve - ✓ Connected"\n'), 0o755);

  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${previousPath || ""}`;
  try {
    const report = await runDoctor({ project, agents: ["claude-code"], realClients: true, requireRealClients: true });
    assert.equal(report.checks.some((check) => check.name === "OpenAI Codex"), false);
    assert.equal(report.checks.every((check) => check.ok), true);
    assert.equal(report.clientChecks?.length, 1);
    assert.equal(report.matrix.length, 1);
    assert.equal(report.matrix[0].agent, "claude-code");
    assert.equal(report.matrix[0].status, "real_client_ok");
    assert.equal(report.clientChecks?.[0].name, "Claude Code CLI");
    assert.equal(report.clientChecks?.[0].ok, true);
    assert.equal(report.probe?.ok, true);
  } finally {
    process.env.PATH = previousPath;
  }
});

test("init --verify configures and runs doctor in one CLI invocation", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-init-verify-"));
  const project = path.join(sandbox, "project");
  const state = path.join(sandbox, ".skillbreaker");
  const jiuwenConfig = path.join(sandbox, "jiuwen", "config.yaml");
  const jiuwenWorkspace = path.join(sandbox, "jiuwen-data", "agent", "workspace");
  fs.mkdirSync(project, { recursive: true });
  const cliPath = path.resolve("dist", "src", "cli.js");
  const result = spawnSync(process.execPath, [
    cliPath,
    "init",
    "--agents",
    "claude-code",
    "--verify",
    "--launcher",
    "local",
    "--project",
    project,
    "--config",
    jiuwenConfig,
    "--workspace",
    jiuwenWorkspace,
    "--state",
    state,
  ], {
    cwd: project,
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /SkillBreaker integration bootstrap/);
  assert.match(result.stdout, /SkillBreaker doctor: OK/);
  assert.match(result.stdout, /Host matrix/);
  assert.ok(fs.existsSync(path.join(project, ".mcp.json")));
});

test("setup is the simple one-line bootstrap command", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-setup-"));
  const project = path.join(sandbox, "project");
  const state = path.join(sandbox, ".skillbreaker");
  const jiuwenConfig = path.join(sandbox, "jiuwen", "config.yaml");
  const jiuwenWorkspace = path.join(sandbox, "jiuwen-data", "agent", "workspace");
  fs.mkdirSync(project, { recursive: true });
  const cliPath = path.resolve("dist", "src", "cli.js");
  const result = spawnSync(process.execPath, [
    cliPath,
    "setup",
    "--agents",
    "jiuwenswarm,claude-code",
    "--launcher",
    "local",
    "--project",
    project,
    "--config",
    jiuwenConfig,
    "--workspace",
    jiuwenWorkspace,
    "--state",
    state,
  ], {
    cwd: project,
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /One-line usage after publish:\n  npx -y skillbreaker setup/);
  assert.match(result.stdout, /SkillBreaker doctor: OK/);
  assert.ok(fs.existsSync(path.join(project, ".mcp.json")));
  assert.ok(fs.existsSync(path.join(jiuwenWorkspace, "skills", "skillbreaker-guard", "SKILL.md")));
});

test("agents command prints the supported host matrix", () => {
  const cliPath = path.resolve("dist", "src", "cli.js");
  const textResult = spawnSync(process.execPath, [cliPath, "agents"], {
    encoding: "utf8",
  });
  assert.equal(textResult.status, 0, textResult.stderr || textResult.stdout);
  assert.match(textResult.stdout, /SkillBreaker supported agent hosts/);
  assert.match(textResult.stdout, /codebuddy: Tencent CodeBuddy/);
  assert.match(textResult.stdout, /kiro: AWS Kiro/);

  const jsonResult = spawnSync(process.execPath, [cliPath, "agents", "--json"], {
    encoding: "utf8",
  });
  assert.equal(jsonResult.status, 0, jsonResult.stderr || jsonResult.stdout);
  const parsed = JSON.parse(jsonResult.stdout);
  assert.equal(parsed.hosts.length, 11);
  assert.equal(parsed.hosts.some((host: { id: string; verification: string }) => host.id === "codebuddy" && host.verification === "cli"), true);
  assert.equal(parsed.hosts.some((host: { id: string; verification: string }) => host.id === "kiro" && host.verification === "manual"), true);
});

test("manual-checks command prints GUI session acceptance steps", () => {
  const cliPath = path.resolve("dist", "src", "cli.js");
  const textResult = spawnSync(process.execPath, [cliPath, "manual-checks"], {
    encoding: "utf8",
  });
  assert.equal(textResult.status, 0, textResult.stderr || textResult.stdout);
  assert.match(textResult.stdout, /SkillBreaker manual verification checklist/);
  assert.match(textResult.stdout, /kiro: AWS Kiro/);
  assert.match(textResult.stdout, /vscode-copilot: VS Code \/ GitHub Copilot/);
  assert.match(textResult.stdout, /windsurf: Windsurf Cascade/);

  const jsonResult = spawnSync(process.execPath, [cliPath, "manual-checks", "--json"], {
    encoding: "utf8",
  });
  assert.equal(jsonResult.status, 0, jsonResult.stderr || jsonResult.stdout);
  const parsed = JSON.parse(jsonResult.stdout);
  assert.equal(parsed.checks.length, 3);
  assert.equal(parsed.checks.every((host: { verification: string; manualSteps: string[] }) => host.verification === "manual" && host.manualSteps.length > 0), true);
});

test("readiness command reports local client availability", () => {
  const cliPath = path.resolve("dist", "src", "cli.js");
  const textResult = spawnSync(process.execPath, [cliPath, "readiness"], {
    encoding: "utf8",
  });
  assert.equal(textResult.status, 0, textResult.stderr || textResult.stdout);
  assert.match(textResult.stdout, /SkillBreaker local client readiness/);
  assert.match(textResult.stdout, /vscode-copilot/);

  const jsonResult = spawnSync(process.execPath, [cliPath, "readiness", "--json"], {
    encoding: "utf8",
  });
  assert.equal(jsonResult.status, 0, jsonResult.stderr || jsonResult.stdout);
  const parsed = JSON.parse(jsonResult.stdout);
  assert.equal(parsed.clients.length, 11);
  assert.equal(parsed.clients.every((client: { id: string; status: string; nextStep: string }) => client.id && client.status && client.nextStep), true);

  const filteredResult = spawnSync(process.execPath, [cliPath, "readiness", "--agents", "claude-code,kiro", "--json"], {
    encoding: "utf8",
  });
  assert.equal(filteredResult.status, 0, filteredResult.stderr || filteredResult.stdout);
  const filtered = JSON.parse(filteredResult.stdout);
  assert.deepEqual(filtered.clients.map((client: { id: string }) => client.id), ["claude-code", "kiro"]);
});

test("readiness strict predicate accepts installed or manually present clients only", () => {
  const base = {
    id: "claude-code",
    displayName: "Claude Code",
    verification: "cli",
    commands: [],
    foundCommands: [],
    appCandidates: [],
    foundApps: [],
    nextStep: "",
  } satisfies Omit<ReadinessRow, "status">;

  assert.equal(isReadinessOk([{ ...base, status: "ready" }]), true);
  assert.equal(isReadinessOk([{ ...base, status: "manual_ready", verification: "manual" }]), true);
  assert.equal(isReadinessOk([{ ...base, status: "missing" }]), false);
});

function writeExecutable(filePath: string, body: string): string {
  fs.writeFileSync(filePath, `#!/bin/sh\n${body}`, "utf8");
  return filePath;
}
