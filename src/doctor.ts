import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { detectJiuwenWorkspace } from "./adapters/jiuwenswarm";
import { AgentHostId, parseAgentList } from "./integrations";
import { CliOptions, McpLauncher } from "./types";
import { expandHome, readJsonFile } from "./utils";

export interface DoctorCheck {
  name: string;
  path?: string;
  ok: boolean;
  optional?: boolean;
  message: string;
}

export interface DoctorReport {
  projectRoot: string;
  checks: DoctorCheck[];
  clientChecks?: DoctorCheck[];
  probe?: DoctorCheck;
  requireRealClients: boolean;
  matrix: DoctorMatrixRow[];
}

export interface DoctorMatrixRow {
  agent: AgentHostId;
  displayName: string;
  config: "ok" | "missing";
  realClient: "ok" | "failed" | "manual_needed" | "not_checked";
  status: "real_client_ok" | "config_ok" | "manual_needed" | "failed";
  configPath?: string;
  configMessage: string;
  realClientMessage?: string;
}

export async function runDoctor(options: CliOptions = {}): Promise<DoctorReport> {
  const projectRoot = path.resolve(expandHome(options.project || process.cwd()));
  const requireRealClients = !!options.requireRealClients;
  const agents = doctorAgents(options);
  const checks: DoctorCheck[] = [];
  if (agents.has("claude-code")) checks.push(checkJsonMcp("Claude Code", path.join(projectRoot, ".mcp.json"), "mcpServers"));
  if (agents.has("codex")) checks.push(checkCodex(projectRoot));
  if (agents.has("cursor")) checks.push(checkJsonMcp("Cursor", path.join(projectRoot, ".cursor", "mcp.json"), "mcpServers"));
  if (agents.has("gemini-cli")) checks.push(checkJsonMcp("Gemini CLI", path.join(projectRoot, ".gemini", "settings.json"), "mcpServers"));
  if (agents.has("qwen-code")) checks.push(checkJsonMcp("Qwen Code", path.join(projectRoot, ".qwen", "settings.json"), "mcpServers"));
  if (agents.has("codebuddy")) checks.push(checkCodeBuddy(projectRoot));
  if (agents.has("kiro")) checks.push(checkKiro(projectRoot));
  if (agents.has("vscode-copilot")) checks.push(checkJsonMcp("VS Code / GitHub Copilot", path.join(projectRoot, ".vscode", "mcp.json"), "servers"));
  if (agents.has("amazon-q")) {
    checks.push(checkAnyJsonMcp("Amazon Q Developer", [
      path.join(projectRoot, ".amazonq", "default.json"),
      path.join(projectRoot, ".amazonq", "mcp.json"),
      path.join(process.env.HOME || "", ".aws", "amazonq", "default.json"),
      path.join(process.env.HOME || "", ".aws", "amazonq", "agents", "default.json"),
      path.join(process.env.HOME || "", ".aws", "amazonq", "mcp.json"),
    ], "mcpServers"));
  }
  if (agents.has("windsurf")) checks.push(checkJsonMcp("Windsurf Cascade", path.join(projectRoot, ".windsurf", "mcp_config.json"), "mcpServers"));
  if (agents.has("jiuwenswarm")) checks.push(checkJiuwen(options));
  if (!options.skipInstructions) checks.push(checkInstructions(projectRoot));
  if (!options.skipGuardSkill) checks.push(checkGuardSurfaces(projectRoot, options, agents));
  const launcher = findProbeLauncher(projectRoot);
  const probe = launcher
    ? await probeMcpServer(launcher)
    : {
        name: "MCP handshake",
        ok: false,
        message: "No project MCP launcher found to probe.",
      };
  const clientChecks = options.realClients || requireRealClients ? await checkRealClients(projectRoot, agents, options.env || process.env) : undefined;
  const matrix = buildDoctorMatrix(agents, checks, clientChecks);
  return { projectRoot, checks, clientChecks, probe, requireRealClients, matrix };
}

function doctorAgents(options: CliOptions): Set<AgentHostId> {
  const agents = options.agents?.length ? parseAgentList(options.agents.join(",")) : parseAgentList(undefined);
  return new Set(agents);
}

export function formatDoctorReport(report: DoctorReport): string {
  const ok = isDoctorOk(report);
  const lines = [`SkillBreaker doctor: ${ok ? "OK" : "NEEDS ATTENTION"}`];
  lines.push(`Project: ${report.projectRoot}`);
  for (const check of report.checks) {
    lines.push(`- ${check.ok ? "ok" : "missing"}: ${check.name}${check.path ? ` ${check.path}` : ""}`);
    lines.push(`  ${check.message}`);
  }
  if (report.clientChecks?.length) {
    lines.push("Real client checks:");
    for (const check of report.clientChecks) {
      const marker = check.ok ? "ok" : check.optional ? "skipped" : "failed";
      lines.push(`- ${marker}: ${check.name}`);
      lines.push(`  ${check.message}`);
    }
  }
  if (report.matrix.length) {
    lines.push("Host matrix:");
    for (const row of report.matrix) {
      lines.push(`- ${row.status}: ${row.displayName} config=${row.config} real=${row.realClient}`);
      if (row.realClientMessage && row.realClient !== "ok") {
        lines.push(`  ${row.realClientMessage}`);
      }
    }
  }
  if (report.probe) {
    lines.push(`- ${report.probe.ok ? "ok" : "failed"}: ${report.probe.name}`);
    lines.push(`  ${report.probe.message}`);
  }
  return lines.join("\n");
}

export function isDoctorOk(report: DoctorReport): boolean {
  return report.checks.every((check) => check.ok) && !!report.probe?.ok && areClientChecksOk(report);
}

function areClientChecksOk(report: DoctorReport): boolean {
  const checks = report.clientChecks || [];
  if (report.requireRealClients) {
    return checks.length > 0 && checks.every((check) => check.ok);
  }
  return checks.every((check) => check.ok || check.optional);
}

const hostChecks: Record<AgentHostId, { displayName: string; configCheckName: string; clientCheckName: string }> = {
  jiuwenswarm: {
    displayName: "JiuwenSwarm",
    configCheckName: "JiuwenSwarm",
    clientCheckName: "JiuwenSwarm CLI",
  },
  "claude-code": {
    displayName: "Claude Code",
    configCheckName: "Claude Code",
    clientCheckName: "Claude Code CLI",
  },
  codex: {
    displayName: "OpenAI Codex",
    configCheckName: "OpenAI Codex",
    clientCheckName: "OpenAI Codex CLI",
  },
  cursor: {
    displayName: "Cursor",
    configCheckName: "Cursor",
    clientCheckName: "Cursor Agent CLI",
  },
  "gemini-cli": {
    displayName: "Gemini CLI",
    configCheckName: "Gemini CLI",
    clientCheckName: "Gemini CLI",
  },
  "qwen-code": {
    displayName: "Qwen Code",
    configCheckName: "Qwen Code",
    clientCheckName: "Qwen Code CLI",
  },
  codebuddy: {
    displayName: "Tencent CodeBuddy",
    configCheckName: "Tencent CodeBuddy",
    clientCheckName: "CodeBuddy CLI",
  },
  kiro: {
    displayName: "AWS Kiro",
    configCheckName: "AWS Kiro",
    clientCheckName: "Kiro CLI",
  },
  "vscode-copilot": {
    displayName: "VS Code / GitHub Copilot",
    configCheckName: "VS Code / GitHub Copilot",
    clientCheckName: "VS Code CLI",
  },
  "amazon-q": {
    displayName: "Amazon Q Developer",
    configCheckName: "Amazon Q Developer",
    clientCheckName: "Amazon Q CLI",
  },
  windsurf: {
    displayName: "Windsurf Cascade",
    configCheckName: "Windsurf Cascade",
    clientCheckName: "Windsurf CLI",
  },
};

function buildDoctorMatrix(
  agents: Set<AgentHostId>,
  checks: DoctorCheck[],
  clientChecks?: DoctorCheck[],
): DoctorMatrixRow[] {
  return [...agents].map((agent) => {
    const meta = hostChecks[agent];
    const configCheck = checks.find((check) => check.name === meta.configCheckName);
    const clientCheck = clientChecks?.find((check) => check.name === meta.clientCheckName);
    const config: DoctorMatrixRow["config"] = configCheck?.ok ? "ok" : "missing";
    const realClient = realClientStatus(clientCheck, !!clientChecks);
    return {
      agent,
      displayName: meta.displayName,
      config,
      realClient,
      status: matrixStatus(config, realClient),
      configPath: configCheck?.path,
      configMessage: configCheck?.message || "Config check was not run.",
      realClientMessage: clientCheck?.message,
    };
  });
}

function realClientStatus(check: DoctorCheck | undefined, requested: boolean): DoctorMatrixRow["realClient"] {
  if (!requested) {
    return "not_checked";
  }
  if (!check) {
    return "failed";
  }
  if (check.ok) {
    return "ok";
  }
  return check.optional ? "manual_needed" : "failed";
}

function matrixStatus(config: DoctorMatrixRow["config"], realClient: DoctorMatrixRow["realClient"]): DoctorMatrixRow["status"] {
  if (config !== "ok" || realClient === "failed") {
    return "failed";
  }
  if (realClient === "ok") {
    return "real_client_ok";
  }
  if (realClient === "manual_needed") {
    return "manual_needed";
  }
  return "config_ok";
}

function resolveCommand(command: string, env: Record<string, string | undefined>): string | undefined {
  const hasPath = command.includes("/") || (process.platform === "win32" && /[\\/]/.test(command));
  const candidates = hasPath
    ? [command]
    : (env.PATH || "")
        .split(path.delimiter)
        .filter(Boolean)
        .flatMap((dir) => executableCandidates(path.join(dir, command), env));
  return candidates.find(isExecutable);
}

function executableCandidates(candidate: string, env: Record<string, string | undefined>): string[] {
  if (process.platform !== "win32") {
    return [candidate];
  }
  const extensions = (env.PATHEXT || ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean);
  return path.extname(candidate) ? [candidate] : [candidate, ...extensions.map((extension) => `${candidate}${extension}`)];
}

function isExecutable(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function checkRealClients(projectRoot: string, agents: Set<AgentHostId>, env: Record<string, string | undefined>): Promise<DoctorCheck[]> {
  const checks: DoctorCheck[] = [];
  if (agents.has("claude-code")) checks.push(await checkCliMcpList("Claude Code CLI", "claude", ["mcp", "list"], projectRoot, /skillbreaker[\s\S]*(Connected|✓)/i, env));
  if (agents.has("codex")) checks.push(await checkCliMcpList("OpenAI Codex CLI", "codex", ["mcp", "list"], projectRoot, /\bskillbreaker\b/i, env));
  if (agents.has("gemini-cli")) checks.push(await checkCliMcpList("Gemini CLI", "gemini", ["mcp", "list"], projectRoot, /\bskillbreaker\b/i, env));
  if (agents.has("qwen-code")) checks.push(await checkCliMcpList("Qwen Code CLI", "qwen", ["mcp", "list"], projectRoot, /\bskillbreaker\b/i, env));
  if (agents.has("codebuddy")) checks.push(await checkCliMcpList("CodeBuddy CLI", "codebuddy", ["mcp", "list"], projectRoot, /\bskillbreaker\b/i, env));
  if (agents.has("kiro")) {
    checks.push(checkConfigOnlyClient(
      "Kiro CLI",
      "kiro-cli",
      "Kiro MCP recognition is usually checked inside an interactive Kiro chat session; config and MCP handshake are checked above.",
      "Open Kiro in the workspace and run /mcp list to confirm skillbreaker is loaded.",
      env,
    ));
  }
  if (agents.has("cursor")) checks.push(await checkCliMcpList("Cursor Agent CLI", "cursor-agent", ["mcp", "list"], projectRoot, /\bskillbreaker\b/i, env));
  if (agents.has("vscode-copilot")) {
    checks.push(checkConfigOnlyClient(
      "VS Code CLI",
      "code",
      "VS Code/Copilot MCP recognition is UI/session based; config and MCP handshake are checked above.",
      "Open the workspace in VS Code, open Command Palette, run MCP: List Servers, and confirm skillbreaker is listed and starts.",
      env,
    ));
  }
  if (agents.has("amazon-q")) {
    checks.push(await checkFirstAvailableCliMcpList("Amazon Q CLI", [
      { command: "qchat", args: ["mcp", "list"] },
      { command: "q", args: ["mcp", "list"] },
    ], projectRoot, /\bskillbreaker\b/i, "Install and sign in to Amazon Q Developer CLI, then run qchat mcp list or q mcp list and confirm skillbreaker is listed.", env));
  }
  if (agents.has("windsurf")) {
    checks.push(checkConfigOnlyClient(
      "Windsurf CLI",
      "windsurf",
      "Windsurf MCP recognition is usually UI/session based; config and MCP handshake are checked above.",
      "Open Windsurf, open Cascade MCP settings, and confirm skillbreaker from .windsurf/mcp_config.json is enabled.",
      env,
    ));
  }
  if (agents.has("jiuwenswarm")) checks.push(await checkCliMcpList("JiuwenSwarm CLI", "jiuwenswarm-start", ["--status", "default"], projectRoot, /(Instance|Status|Workspace)/i, env));
  return checks;
}

function checkConfigOnlyClient(name: string, command: string, message: string, manualAction: string, env: Record<string, string | undefined>): DoctorCheck {
  if (!resolveCommand(command, env)) {
    return {
      name,
      ok: false,
      optional: true,
      message: `${command} is not installed on PATH; ${message} Manual verification: ${manualAction}`,
    };
  }
  return {
    name,
    ok: false,
    optional: true,
    message: `${command} is installed, but SkillBreaker does not assume a stable non-interactive MCP recognition command for this client yet. ${message} Manual verification: ${manualAction}`,
  };
}

async function checkCliMcpList(name: string, command: string, args: string[], cwd: string, pattern: RegExp, env: Record<string, string | undefined>): Promise<DoctorCheck> {
  const executable = resolveCommand(command, env);
  if (!executable) {
    return {
      name,
      ok: false,
      optional: true,
      message: `${command} is not installed on PATH.`,
    };
  }
  const result = await runCommand(executable, args, cwd, realClientTimeoutMs(), env);
  const output = `${result.stdout}\n${result.stderr}`;
  const ok = result.code === 0 && pattern.test(output);
  return {
    name,
    ok,
    message: ok
      ? `${command} ${args.join(" ")} recognizes SkillBreaker.`
      : `${command} ${args.join(" ")} did not show a usable SkillBreaker entry. code=${result.code} output=${output.slice(0, 500)}`,
  };
}

async function checkFirstAvailableCliMcpList(
  name: string,
  candidates: Array<{ command: string; args: string[] }>,
  cwd: string,
  pattern: RegExp,
  manualAction?: string,
  env: Record<string, string | undefined> = process.env,
): Promise<DoctorCheck> {
  const missing: string[] = [];
  const failures: string[] = [];
  for (const candidate of candidates) {
    const executable = resolveCommand(candidate.command, env);
    if (!executable) {
      missing.push(candidate.command);
      continue;
    }
    const result = await runCommand(executable, candidate.args, cwd, realClientTimeoutMs(), env);
    const output = `${result.stdout}\n${result.stderr}`;
    if (result.code === 0 && pattern.test(output)) {
      return {
        name,
        ok: true,
        message: `${candidate.command} ${candidate.args.join(" ")} recognizes SkillBreaker.`,
      };
    }
    failures.push(`${candidate.command} ${candidate.args.join(" ")} code=${result.code} output=${output.slice(0, 300)}`);
  }
  if (failures.length) {
    return {
      name,
      ok: false,
      message: `${name} did not show a usable SkillBreaker entry. ${failures.join(" | ")}`,
    };
  }
  return {
    name,
    ok: false,
    optional: true,
    message: `${missing.join(" or ")} is not installed on PATH.${manualAction ? ` Manual verification: ${manualAction}` : ""}`,
  };
}

function runCommand(command: string, args: string[], cwd: string, timeoutMs: number, env: Record<string, string | undefined>): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill();
      resolve({ code: null, stdout, stderr: `${stderr}\nTimed out after ${timeoutMs}ms` });
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      clearTimeout(timeout);
      resolve({ code: null, stdout, stderr: error.message });
    });
    child.on("exit", (code) => {
      clearTimeout(timeout);
      resolve({ code, stdout, stderr });
    });
  });
}

function realClientTimeoutMs(): number {
  const raw = process.env.SKILLBREAKER_REAL_CLIENT_TIMEOUT_MS;
  const parsed = raw ? Number(raw) : 45000;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 45000;
}

function checkJsonMcp(name: string, filePath: string, rootKey: "mcpServers" | "servers"): DoctorCheck {
  if (!fs.existsSync(filePath)) {
    return { name, path: filePath, ok: false, message: "Config file is missing." };
  }
  const json = readJsonFile<Record<string, unknown>>(filePath, {});
  const root = json[rootKey] as Record<string, unknown> | undefined;
  const server = root?.skillbreaker as Record<string, unknown> | undefined;
  const ok = !!server?.command && Array.isArray(server.args);
  return {
    name,
    path: filePath,
    ok,
    message: ok ? "SkillBreaker MCP server is configured." : `Missing ${rootKey}.skillbreaker command/args.`,
  };
}

function checkAnyJsonMcp(name: string, filePaths: string[], rootKey: "mcpServers" | "servers"): DoctorCheck {
  const existing = filePaths.filter((filePath) => filePath && fs.existsSync(filePath));
  if (!existing.length) {
    return {
      name,
      path: filePaths[0],
      ok: false,
      message: `Config file is missing. Checked: ${filePaths.filter(Boolean).join(", ")}`,
    };
  }
  const checks = existing.map((filePath) => checkJsonMcp(name, filePath, rootKey));
  const ok = checks.some((check) => check.ok);
  return {
    name,
    path: checks.find((check) => check.ok)?.path || checks[0].path,
    ok,
    message: ok
      ? `SkillBreaker MCP server is configured. Also checked: ${existing.join(", ")}`
      : `SkillBreaker MCP server was not found in checked configs: ${existing.join(", ")}`,
  };
}

function checkCodex(projectRoot: string): DoctorCheck {
  const projectPath = path.join(projectRoot, ".codex", "config.toml");
  const userPath = path.join(process.env.SKILLBREAKER_CODEX_HOME || process.env.CODEX_HOME || path.join(osHomedir(), ".codex"), "config.toml");
  const filePath = fs.existsSync(projectPath) ? projectPath : userPath;
  if (!fs.existsSync(filePath)) {
    return { name: "OpenAI Codex", path: filePath, ok: false, message: "Config file is missing." };
  }
  const text = fs.readFileSync(filePath, "utf8");
  const ok = /\[mcp_servers\.skillbreaker\]/.test(text) && /command\s*=/.test(text) && /args\s*=/.test(text);
  return {
    name: "OpenAI Codex",
    path: filePath,
    ok,
    message: ok ? "SkillBreaker MCP server is configured." : "Missing [mcp_servers.skillbreaker] command/args.",
  };
}

function checkCodeBuddy(projectRoot: string): DoctorCheck {
  return checkAnyJsonMcp("Tencent CodeBuddy", [
    path.join(projectRoot, ".mcp.json"),
    path.join(projectRoot, "mcp.json"),
    path.join(process.env.HOME || "", ".codebuddy", ".mcp.json"),
    path.join(process.env.HOME || "", ".codebuddy", "mcp.json"),
    path.join(process.env.HOME || "", ".codebuddy.json"),
  ], "mcpServers");
}

function checkKiro(projectRoot: string): DoctorCheck {
  return checkAnyJsonMcp("AWS Kiro", [
    path.join(projectRoot, ".kiro", "settings", "mcp.json"),
    path.join(process.env.HOME || "", ".kiro", "settings", "mcp.json"),
    path.join(projectRoot, ".kiro", "mcp.json"),
    path.join(process.env.HOME || "", ".kiro", "mcp.json"),
  ], "mcpServers");
}

function osHomedir(): string {
  return process.env.HOME || process.env.USERPROFILE || "";
}

function checkJiuwen(options: CliOptions): DoctorCheck {
  const filePath =
    options.config ||
    (process.env.JIUWENSWARM_CONFIG_DIR
      ? path.join(process.env.JIUWENSWARM_CONFIG_DIR, "config.yaml")
      : path.join(process.env.HOME || "", ".jiuwenswarm", "config", "config.yaml"));
  if (!fs.existsSync(filePath)) {
    return { name: "JiuwenSwarm", path: filePath, ok: false, message: "Config file is missing." };
  }
  const text = fs.readFileSync(filePath, "utf8");
  const ok = /name:\s*skillbreaker\b/.test(text) && /permission_mode:\s*strict/.test(text);
  const workspace = detectJiuwenWorkspace(options.workspace);
  return {
    name: "JiuwenSwarm",
    path: filePath,
    ok,
    message: ok
      ? `SkillBreaker MCP and strict permissions are configured. Workspace: ${workspace}`
      : "Missing skillbreaker MCP entry or strict permission mode.",
  };
}

function checkInstructions(projectRoot: string): DoctorCheck {
  const filePath = path.join(projectRoot, "AGENTS.md");
  if (!fs.existsSync(filePath)) {
    return { name: "Cross-agent instructions", path: filePath, ok: false, message: "AGENTS.md is missing." };
  }
  const text = fs.readFileSync(filePath, "utf8");
  const ok = /SkillBreaker Policy/.test(text) && /skillbreaker_read_skill/.test(text) && /skillbreaker_save_check/.test(text);
  return {
    name: "Cross-agent instructions",
    path: filePath,
    ok,
    message: ok ? "Shared agent policy is present." : "SkillBreaker policy block is missing.",
  };
}

function checkGuardSurfaces(projectRoot: string, options: CliOptions, agents: Set<AgentHostId>): DoctorCheck {
  const codexHome = process.env.SKILLBREAKER_CODEX_HOME || process.env.CODEX_HOME || path.join(osHomedir(), ".codex");
  const codexProjectSkill = path.join(projectRoot, ".codex", "skills", "skillbreaker-guard", "SKILL.md");
  const codexUserSkill = path.join(codexHome, "skills", "skillbreaker-guard", "SKILL.md");
  const expected = [
    agents.has("jiuwenswarm") ? path.join(detectJiuwenWorkspace(options.workspace), "skills", "skillbreaker-guard", "SKILL.md") : undefined,
    agents.has("claude-code") ? path.join(projectRoot, ".claude", "skills", "skillbreaker-guard", "SKILL.md") : undefined,
    agents.has("codex") ? (fs.existsSync(codexProjectSkill) ? codexProjectSkill : codexUserSkill) : undefined,
    agents.has("vscode-copilot") ? path.join(projectRoot, ".github", "copilot-instructions.md") : undefined,
    agents.has("gemini-cli") ? path.join(projectRoot, "GEMINI.md") : undefined,
    agents.has("qwen-code") ? path.join(projectRoot, "QWEN.md") : undefined,
    agents.has("kiro") ? path.join(projectRoot, ".kiro", "steering", "skillbreaker.md") : undefined,
    agents.has("cursor") ? path.join(projectRoot, ".cursor", "rules", "skillbreaker.mdc") : undefined,
    agents.has("windsurf") ? path.join(projectRoot, ".windsurf", "rules", "skillbreaker.md") : undefined,
  ].filter(Boolean) as string[];
  const missing = expected.filter((filePath) => !fs.existsSync(filePath));
  const invalid = expected.filter((filePath) => fs.existsSync(filePath) && !/SkillBreaker/i.test(fs.readFileSync(filePath, "utf8")));
  const ok = missing.length === 0 && invalid.length === 0;
  return {
    name: "Guard skill and instruction surfaces",
    path: projectRoot,
    ok,
    message: ok
      ? "SkillBreaker guard skill/playbook is installed for JiuwenSwarm, Claude, Codex, Copilot, Gemini, Qwen, Kiro, Cursor, and Windsurf surfaces."
      : `Missing or invalid guard surfaces. missing=${missing.join(", ") || "none"} invalid=${invalid.join(", ") || "none"}`,
  };
}

function findProbeLauncher(projectRoot: string): McpLauncher | undefined {
  const claudePath = path.join(projectRoot, ".mcp.json");
  if (fs.existsSync(claudePath)) {
    const json = readJsonFile<Record<string, unknown>>(claudePath, {});
    const root = json.mcpServers as Record<string, unknown> | undefined;
    const server = root?.skillbreaker as Record<string, unknown> | undefined;
    if (server?.command && Array.isArray(server.args)) {
      return {
        command: String(server.command),
        args: server.args.map(String),
        cwd: typeof server.cwd === "string" ? server.cwd : projectRoot,
        env: isRecord(server.env) ? stringifyRecord(server.env) : {},
      };
    }
  }
  return undefined;
}

function probeMcpServer(launcher: McpLauncher): Promise<DoctorCheck> {
  return new Promise((resolve) => {
    const timeoutMs = realClientTimeoutMs();
    const child = spawn(launcher.command, launcher.args, {
      cwd: launcher.cwd,
      env: { ...process.env, ...launcher.env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill();
      resolve({
        name: "MCP handshake",
        ok: false,
        message: `Timed out waiting for initialize response after ${timeoutMs}ms.`,
      });
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
      const line = stdout.split(/\r?\n/).find(Boolean);
      if (!line) {
        return;
      }
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        const result = parsed.result as Record<string, unknown> | undefined;
        const serverInfo = result?.serverInfo as Record<string, unknown> | undefined;
        clearTimeout(timeout);
        child.kill();
        resolve({
          name: "MCP handshake",
          ok: serverInfo?.name === "skillbreaker",
          message:
            serverInfo?.name === "skillbreaker"
              ? "SkillBreaker MCP server responded to initialize."
              : `Unexpected initialize response: ${line.slice(0, 200)}`,
        });
      } catch {
        // Keep waiting for a complete JSON-RPC line.
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });

    child.on("error", (error) => {
      clearTimeout(timeout);
      resolve({ name: "MCP handshake", ok: false, message: error.message });
    });

    child.on("exit", (code) => {
      if (!stdout.trim()) {
        clearTimeout(timeout);
        resolve({
          name: "MCP handshake",
          ok: false,
          message: `MCP server exited before responding. code=${code} stderr=${stderr.slice(0, 300)}`,
        });
      }
    });

    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n`);
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function stringifyRecord(value: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, String(item)]));
}
