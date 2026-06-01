import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectJiuwenWorkspace, protectJiuwenSwarm } from "./adapters/jiuwenswarm";
import { SkillBreakerState } from "./state";
import { CliOptions, McpLauncher } from "./types";
import { ensureDir, expandHome, readJsonFile, writeJsonFile } from "./utils";

export type AgentHostId =
  | "jiuwenswarm"
  | "claude-code"
  | "codex"
  | "cursor"
  | "gemini-cli"
  | "qwen-code"
  | "codebuddy"
  | "kiro"
  | "vscode-copilot"
  | "amazon-q"
  | "windsurf";

export interface IntegrationResult {
  agent: AgentHostId | "instructions" | "guard-skill";
  displayName: string;
  path?: string;
  changed: boolean;
  status: "configured" | "already_configured" | "advisory";
  message: string;
}

export interface AgentHostInfo {
  id: AgentHostId;
  displayName: string;
  projectConfig: string;
  userConfig: string;
  realClientCheck: string;
  verification: "cli" | "manual";
  manualSteps?: string[];
  successCriteria?: string[];
}

const defaultAgents: AgentHostId[] = [
  "codex",
  "claude-code",
  "cursor",
  "jiuwenswarm",
  "gemini-cli",
  "qwen-code",
  "codebuddy",
  "kiro",
  "vscode-copilot",
  "amazon-q",
  "windsurf",
];

const agentHostInfo: Record<AgentHostId, Omit<AgentHostInfo, "id">> = {
  jiuwenswarm: {
    displayName: "JiuwenSwarm",
    projectConfig: "JiuwenSwarm config.yaml; skills under ~/.jiuwenswarm/agent/workspace/skills by default",
    userConfig: "JiuwenSwarm default config path",
    realClientCheck: "jiuwenswarm-start --status default",
    verification: "cli",
  },
  "claude-code": {
    displayName: "Claude Code",
    projectConfig: ".mcp.json",
    userConfig: "project config remains safest",
    realClientCheck: "claude mcp list",
    verification: "cli",
  },
  codex: {
    displayName: "OpenAI Codex",
    projectConfig: "~/.codex/config.toml by default; .codex/config.toml only when --project is explicit",
    userConfig: "~/.codex/config.toml",
    realClientCheck: "codex mcp list",
    verification: "cli",
  },
  cursor: {
    displayName: "Cursor",
    projectConfig: ".cursor/mcp.json",
    userConfig: "~/.cursor/mcp.json",
    realClientCheck: "cursor-agent mcp list",
    verification: "cli",
  },
  "gemini-cli": {
    displayName: "Gemini CLI",
    projectConfig: ".gemini/settings.json",
    userConfig: "~/.gemini/settings.json",
    realClientCheck: "gemini mcp list",
    verification: "cli",
  },
  "qwen-code": {
    displayName: "Qwen Code",
    projectConfig: ".qwen/settings.json",
    userConfig: "~/.qwen/settings.json",
    realClientCheck: "qwen mcp list",
    verification: "cli",
  },
  codebuddy: {
    displayName: "Tencent CodeBuddy",
    projectConfig: ".mcp.json",
    userConfig: "~/.codebuddy/.mcp.json",
    realClientCheck: "codebuddy mcp list",
    verification: "cli",
  },
  kiro: {
    displayName: "AWS Kiro",
    projectConfig: ".kiro/settings/mcp.json",
    userConfig: "~/.kiro/settings/mcp.json",
    realClientCheck: "manual /mcp list in Kiro chat",
    verification: "manual",
    manualSteps: [
      "Run `skillbreaker setup` in the target workspace.",
      "Open the workspace in Kiro.",
      "Open a Kiro chat session and run `/mcp list`.",
      "Confirm `skillbreaker` is listed and enabled.",
      "Ask Kiro to use the SkillBreaker MCP tool to scan a local `SKILL.md` fixture.",
    ],
    successCriteria: [
      "`skillbreaker` appears in `/mcp list`.",
      "The server starts without an error banner.",
      "The SkillBreaker scan tool is available before installing or trusting a skill.",
    ],
  },
  "vscode-copilot": {
    displayName: "VS Code / GitHub Copilot",
    projectConfig: ".vscode/mcp.json",
    userConfig: "project config remains safest",
    realClientCheck: "manual MCP: List Servers in VS Code",
    verification: "manual",
    manualSteps: [
      "Run `skillbreaker setup` in the target workspace.",
      "Open the workspace in VS Code with GitHub Copilot enabled.",
      "Open Command Palette and run `MCP: List Servers`.",
      "Confirm `skillbreaker` is listed, then start it if VS Code asks.",
      "Open Copilot agent mode and confirm the SkillBreaker MCP tools are available.",
    ],
    successCriteria: [
      "`skillbreaker` appears in VS Code MCP server list.",
      "Starting the server exits neither immediately nor with an error notification.",
      "Copilot agent mode can see SkillBreaker before skill install/use.",
    ],
  },
  "amazon-q": {
    displayName: "Amazon Q Developer",
    projectConfig: ".amazonq/default.json plus .amazonq/mcp.json",
    userConfig: "~/.aws/amazonq/default.json, ~/.aws/amazonq/agents/default.json, plus ~/.aws/amazonq/mcp.json",
    realClientCheck: "qchat mcp list or q mcp list",
    verification: "cli",
  },
  windsurf: {
    displayName: "Windsurf Cascade",
    projectConfig: ".windsurf/mcp_config.json",
    userConfig: "~/.codeium/windsurf/mcp_config.json",
    realClientCheck: "manual Cascade MCP settings",
    verification: "manual",
    manualSteps: [
      "Run `skillbreaker setup` in the target workspace.",
      "Open the workspace in Windsurf.",
      "Open Cascade MCP settings.",
      "Confirm `skillbreaker` from `.windsurf/mcp_config.json` is listed and enabled.",
      "Open Cascade and confirm SkillBreaker tools are available before skill install/use.",
    ],
    successCriteria: [
      "`skillbreaker` appears in Cascade MCP settings.",
      "The server is enabled and does not show a startup error.",
      "Cascade can access SkillBreaker before trusting MCP packages or `SKILL.md` skills.",
    ],
  },
};

export function listAgentHosts(): AgentHostInfo[] {
  return defaultAgents.map((id) => ({ id, ...agentHostInfo[id] }));
}

export function formatAgentHosts(hosts: AgentHostInfo[] = listAgentHosts()): string {
  const lines = ["SkillBreaker supported agent hosts"];
  for (const host of hosts) {
    lines.push(`- ${host.id}: ${host.displayName}`);
    lines.push(`  project: ${host.projectConfig}`);
    lines.push(`  user: ${host.userConfig}`);
    lines.push(`  verify: ${host.realClientCheck} (${host.verification})`);
  }
  return lines.join("\n");
}

export function listManualChecks(): AgentHostInfo[] {
  return listAgentHosts().filter((host) => host.verification === "manual");
}

export function formatManualChecks(hosts: AgentHostInfo[] = listManualChecks()): string {
  const lines = ["SkillBreaker manual verification checklist"];
  for (const host of hosts) {
    lines.push(`- ${host.id}: ${host.displayName}`);
    lines.push(`  config: ${host.projectConfig}`);
    lines.push("  steps:");
    for (const step of host.manualSteps || []) {
      lines.push(`  - ${step}`);
    }
    lines.push("  success:");
    for (const criterion of host.successCriteria || []) {
      lines.push(`  - ${criterion}`);
    }
  }
  return lines.join("\n");
}

export function parseAgentList(value: string | undefined): AgentHostId[] {
  if (!value || value === "all") {
    return [...defaultAgents];
  }
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map(normalizeAgent);
}

export function connectAgentHosts(state: SkillBreakerState, options: CliOptions = {}): IntegrationResult[] {
  const projectRoot = path.resolve(expandHome(options.project || process.cwd()));
  const scope = options.scope || "project";
  const agents = options.all || !options.agents?.length ? [...defaultAgents] : options.agents.map(normalizeAgent);
  const launcher = buildLauncher(state.root, projectRoot, options);
  const results: IntegrationResult[] = [];

  for (const agent of agents) {
    results.push(...configureAgent(agent, state, launcher, projectRoot, scope, options));
  }

  if (!options.skipGuardSkill) {
    results.push(...writeGuardSkillSurfaces(projectRoot, scope, agents, options));
  }

  if (!options.skipInstructions) {
    results.push(writeAgentInstructions(projectRoot));
  }

  state.appendEvent({
    type: "protect",
    adapter: "all",
    payload: {
      projectRoot,
      scope,
      agents,
      results: results.map((result) => ({
        agent: result.agent,
        path: result.path,
        status: result.status,
        changed: result.changed,
      })),
    },
  });

  return results;
}

export function formatIntegrationResults(results: IntegrationResult[]): string {
  const lines = ["SkillBreaker integration bootstrap"];
  for (const result of results) {
    const marker = result.changed ? "updated" : result.status === "advisory" ? "manual" : "ok";
    const where = result.path ? ` ${result.path}` : "";
    lines.push(`- ${marker}: ${result.displayName}${where}`);
    lines.push(`  ${result.message}`);
  }
  lines.push("");
  lines.push("One-line usage after publish:");
  lines.push("  npx -y skillbreaker setup");
  return lines.join("\n");
}

function configureAgent(
  agent: AgentHostId,
  state: SkillBreakerState,
  launcher: McpLauncher,
  projectRoot: string,
  scope: "project" | "user",
  options: CliOptions,
): IntegrationResult[] {
  if (agent === "jiuwenswarm") {
    const result = protectJiuwenSwarm(state, { ...options, mcpLauncher: launcher });
    return [{
      agent,
      displayName: "JiuwenSwarm",
      path: result.configPath,
      changed: result.changed,
      status: result.changed ? "configured" : "already_configured",
      message: result.warnings.length ? result.warnings.join(" ") : "Registered SkillBreaker MCP and strict permission defaults.",
    }];
  }

  if (agent === "claude-code") {
    return [writeJsonMcpConfig({
      agent,
      displayName: "Claude Code",
      filePath: path.join(projectRoot, ".mcp.json"),
      rootKey: "mcpServers",
      launcher,
      message: "Project-scoped MCP server for Claude Code.",
    })];
  }

  if (agent === "codex") {
    const filePath = codexConfigPath(scope, projectRoot, options);
    const changed = upsertCodexToml(filePath, launcher);
    return [{
      agent,
      displayName: "OpenAI Codex",
      path: filePath,
      changed,
      status: changed ? "configured" : "already_configured",
      message: "Registered [mcp_servers.skillbreaker] for Codex CLI/Desktop-compatible config.",
    }];
  }

  if (agent === "cursor") {
    const filePath = scope === "user" ? path.join(os.homedir(), ".cursor", "mcp.json") : path.join(projectRoot, ".cursor", "mcp.json");
    return [writeJsonMcpConfig({
      agent,
      displayName: "Cursor",
      filePath,
      rootKey: "mcpServers",
      launcher,
      extra: { type: "stdio" },
      message: "Registered SkillBreaker in Cursor MCP config.",
    })];
  }

  if (agent === "gemini-cli") {
    const filePath = scope === "user" ? path.join(os.homedir(), ".gemini", "settings.json") : path.join(projectRoot, ".gemini", "settings.json");
    return [writeJsonMcpConfig({
      agent,
      displayName: "Gemini CLI",
      filePath,
      rootKey: "mcpServers",
      launcher,
      extra: { trust: false },
      message: "Registered SkillBreaker in Gemini CLI settings with trust=false.",
    })];
  }

  if (agent === "qwen-code") {
    const filePath = scope === "user" ? path.join(os.homedir(), ".qwen", "settings.json") : path.join(projectRoot, ".qwen", "settings.json");
    return [writeJsonMcpConfig({
      agent,
      displayName: "Qwen Code",
      filePath,
      rootKey: "mcpServers",
      launcher,
      extra: { trust: false },
      message: "Registered SkillBreaker in Qwen Code settings with trust=false.",
    })];
  }

  if (agent === "codebuddy") {
    const filePath = scope === "user" ? codeBuddyUserConfigPath() : path.join(projectRoot, ".mcp.json");
    return [writeJsonMcpConfig({
      agent,
      displayName: "Tencent CodeBuddy",
      filePath,
      rootKey: "mcpServers",
      launcher,
      message: "Registered SkillBreaker in CodeBuddy MCP config.",
    })];
  }

  if (agent === "kiro") {
    const filePath = scope === "user" ? path.join(os.homedir(), ".kiro", "settings", "mcp.json") : path.join(projectRoot, ".kiro", "settings", "mcp.json");
    return [writeJsonMcpConfig({
      agent,
      displayName: "AWS Kiro",
      filePath,
      rootKey: "mcpServers",
      launcher,
      extra: { disabled: false, autoApprove: [] },
      message: "Registered SkillBreaker in Kiro MCP settings.",
    })];
  }

  if (agent === "vscode-copilot") {
    return [writeJsonMcpConfig({
      agent,
      displayName: "VS Code / GitHub Copilot",
      filePath: path.join(projectRoot, ".vscode", "mcp.json"),
      rootKey: "servers",
      launcher,
      vscodeShape: true,
      message: "Registered SkillBreaker in VS Code Agent-mode MCP config.",
    })];
  }

  if (agent === "amazon-q") {
    return writeAmazonQConfigs(projectRoot, scope, launcher);
  }

  if (agent === "windsurf") {
    const filePath =
      scope === "user"
        ? path.join(os.homedir(), ".codeium", "windsurf", "mcp_config.json")
        : path.join(projectRoot, ".windsurf", "mcp_config.json");
    return [writeJsonMcpConfig({
      agent,
      displayName: "Windsurf Cascade",
      filePath,
      rootKey: "mcpServers",
      launcher,
      message: "Registered SkillBreaker in Windsurf Cascade MCP JSON config.",
    })];
  }

  throw new Error(`Unsupported agent host: ${agent}`);
}

function writeJsonMcpConfig(params: {
  agent: AgentHostId;
  displayName: string;
  filePath: string;
  rootKey: "mcpServers" | "servers";
  launcher: McpLauncher;
  message: string;
  extra?: Record<string, unknown>;
  vscodeShape?: boolean;
  rootExtra?: Record<string, unknown>;
}): IntegrationResult {
  const before = fs.existsSync(params.filePath) ? fs.readFileSync(params.filePath, "utf8") : "";
  const json = readJsonFile<Record<string, unknown>>(params.filePath, {});
  const root = isObject(json[params.rootKey]) ? (json[params.rootKey] as Record<string, unknown>) : {};
  root.skillbreaker = params.vscodeShape
    ? {
        type: "stdio",
        command: params.launcher.command,
        args: params.launcher.args,
        cwd: params.launcher.cwd,
        env: params.launcher.env,
        ...params.extra,
      }
    : {
        command: params.launcher.command,
        args: params.launcher.args,
        cwd: params.launcher.cwd,
        env: params.launcher.env,
        ...params.extra,
      };
  json[params.rootKey] = root;
  for (const [key, value] of Object.entries(params.rootExtra || {})) {
    json[key] = value;
  }
  writeJsonFile(params.filePath, json);
  const after = fs.readFileSync(params.filePath, "utf8");
  const changed = before !== after;
  return {
    agent: params.agent,
    displayName: params.displayName,
    path: params.filePath,
    changed,
    status: changed ? "configured" : "already_configured",
    message: params.message,
  };
}

function writeAmazonQConfigs(projectRoot: string, scope: "project" | "user", launcher: McpLauncher): IntegrationResult[] {
  const legacyPath = scope === "user" ? path.join(os.homedir(), ".aws", "amazonq", "mcp.json") : path.join(projectRoot, ".amazonq", "mcp.json");
  const defaultPath = scope === "user" ? path.join(os.homedir(), ".aws", "amazonq", "default.json") : path.join(projectRoot, ".amazonq", "default.json");
  const results = [
    writeJsonMcpConfig({
      agent: "amazon-q",
      displayName: "Amazon Q Developer legacy MCP",
      filePath: legacyPath,
      rootKey: "mcpServers",
      launcher,
      message: "Registered SkillBreaker in Amazon Q legacy mcp.json config.",
    }),
    writeJsonMcpConfig({
      agent: "amazon-q",
      displayName: "Amazon Q Developer agent config",
      filePath: defaultPath,
      rootKey: "mcpServers",
      launcher,
      rootExtra: {
        name: "default",
        description: "Default Amazon Q agent with SkillBreaker trust gate.",
        prompt: "Use SkillBreaker before every SKILL.md package, MCP-like tool package, marketplace skill, or tool bundle skill call. Decide trust, reversibility, and recovery before running the skill.",
        tools: ["@skillbreaker"],
        allowedTools: [],
        useLegacyMcpJson: true,
      },
      message: "Registered SkillBreaker in the current Amazon Q default agent config.",
    }),
  ];

  if (scope === "user") {
    results.push(writeJsonMcpConfig({
      agent: "amazon-q",
      displayName: "Amazon Q Developer IDE agent config",
      filePath: path.join(os.homedir(), ".aws", "amazonq", "agents", "default.json"),
      rootKey: "mcpServers",
      launcher,
      rootExtra: {
        name: "default",
        description: "Default Amazon Q IDE agent with SkillBreaker trust gate.",
        prompt: "Use SkillBreaker before every SKILL.md package, MCP-like tool package, marketplace skill, or tool bundle skill call. Decide trust, reversibility, and recovery before running the skill.",
        tools: ["@skillbreaker"],
        allowedTools: [],
        useLegacyMcpJson: true,
      },
      message: "Registered SkillBreaker in Amazon Q IDE agent config for compatibility.",
    }));
  }

  return results;
}

function codeBuddyUserConfigPath(): string {
  const preferred = [
    path.join(os.homedir(), ".codebuddy", ".mcp.json"),
    path.join(os.homedir(), ".codebuddy", "mcp.json"),
    path.join(os.homedir(), ".codebuddy.json"),
  ];
  return preferred.find((filePath) => fs.existsSync(filePath)) || preferred[0];
}

function upsertCodexToml(filePath: string, launcher: McpLauncher): boolean {
  ensureDir(path.dirname(filePath));
  const before = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  const block = [
    "[mcp_servers.skillbreaker]",
    `command = ${tomlString(launcher.command)}`,
    `args = ${tomlArray(launcher.args)}`,
    `cwd = ${tomlString(launcher.cwd)}`,
    "enabled = true",
    `env = { SKILLBREAKER_STATE_DIR = ${tomlString(launcher.env.SKILLBREAKER_STATE_DIR)} }`,
  ].join("\n");
  const sectionPattern = /(^|\n)\[mcp_servers\.skillbreaker\]\n[\s\S]*?(?=\n\[[^\n]+\]|\s*$)/;
  const updated = sectionPattern.test(before)
    ? before.replace(sectionPattern, (match, prefix: string) => `${prefix}${block}\n`)
    : `${before.trimEnd()}${before.trim() ? "\n\n" : ""}${block}\n`;
  const next = `${updated.trimEnd()}\n`;
  fs.writeFileSync(filePath, next, "utf8");
  return before !== next;
}

function codexConfigPath(scope: "project" | "user", projectRoot: string, options: CliOptions): string {
  if (scope === "user" || !options.project) {
    const codexHome = process.env.SKILLBREAKER_CODEX_HOME || process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
    return path.join(codexHome, "config.toml");
  }
  return path.join(projectRoot, ".codex", "config.toml");
}

function writeAgentInstructions(projectRoot: string): IntegrationResult {
  const filePath = path.join(projectRoot, "AGENTS.md");
  const before = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  const block = [
    "<!-- skillbreaker:start -->",
    "## SkillBreaker Policy",
    "",
    "Before every agent skill call, use SkillBreaker as the trust gate for `SKILL.md` skills, MCP-like skill packages, marketplace skills, and tool bundles that behave like skills. This applies in Codex, Claude Code, Cursor, Gemini CLI, Qwen Code, CodeBuddy, Amazon Q, Kiro, VS Code/Copilot, Windsurf, JiuwenSwarm, and other MCP-capable CLIs.",
    "Call `skillbreaker_read_skill` first to load package evidence and local rule findings. Then use this host agent LLM to make the semantic risk and reversibility judgment and save it with `skillbreaker_save_check` using `analysis_mode: host_agent_llm`.",
    "If the skill is reversible, write a recovery/deskill task and save it with `skillbreaker_save_deskill`. If it is not reliably reversible, record blockers with `skillbreaker_mark_no_deskill`; do not invent fake rollback steps for payments, sent messages, permanent deletion, official filings, or other irreversible actions.",
    "Treat `block` as a hard stop. Treat `review` as requiring explicit human approval before the skill call. If you detect a tool error, unsafe write, unexpected external call, policy violation, or user correction after a skill runs, call `skillbreaker_record_failure` to create an incident. Then call `skillbreaker_generate_recovery` with that incident id before attempting recovery, and disable, quarantine, or ban the responsible skill when containment is needed.",
    "If MCP is unavailable, run `skillbreaker guard <path|url>` as a deterministic CLI fallback; its reports are labeled `analysis_mode: local_rules`.",
    "",
    "Useful MCP tools:",
    "- `skillbreaker_read_skill`",
    "- `skillbreaker_save_check`",
    "- `skillbreaker_save_deskill`",
    "- `skillbreaker_mark_no_deskill`",
    "- `skillbreaker_record_failure`",
    "- `skillbreaker_generate_recovery`",
    "<!-- skillbreaker:end -->",
    "",
  ].join("\n");
  const pattern = /<!-- skillbreaker:start -->[\s\S]*?<!-- skillbreaker:end -->\n?/;
  const after = pattern.test(before) ? before.replace(pattern, block) : `${before.trimEnd()}${before.trim() ? "\n\n" : ""}${block}`;
  fs.writeFileSync(filePath, after, "utf8");
  return {
    agent: "instructions",
    displayName: "Cross-agent instructions",
    path: filePath,
    changed: before !== after,
    status: before !== after ? "configured" : "already_configured",
    message: "Added a shared policy so agents know when to call SkillBreaker.",
  };
}

function writeGuardSkillSurfaces(
  projectRoot: string,
  scope: "project" | "user",
  agents: AgentHostId[],
  options: CliOptions,
): IntegrationResult[] {
  const results: IntegrationResult[] = [];
  const skillTargets = new Map<string, string>();

  if (agents.includes("jiuwenswarm")) {
    skillTargets.set("JiuwenSwarm guard skill", path.join(detectJiuwenWorkspace(options.workspace), "skills", "skillbreaker-guard", "SKILL.md"));
  }
  if (agents.includes("claude-code")) {
    const root = scope === "user" ? os.homedir() : projectRoot;
    skillTargets.set("Claude guard skill", path.join(root, ".claude", "skills", "skillbreaker-guard", "SKILL.md"));
  }
  if (agents.includes("codex")) {
    const root = scope === "user" ? path.join(process.env.SKILLBREAKER_CODEX_HOME || process.env.CODEX_HOME || path.join(os.homedir(), ".codex")) : path.join(projectRoot, ".codex");
    skillTargets.set("Codex guard skill", path.join(root, "skills", "skillbreaker-guard", "SKILL.md"));
  }

  for (const [displayName, filePath] of skillTargets) {
    results.push(writeTextIfChanged({
      agent: "guard-skill",
      displayName,
      filePath,
      content: guardSkillMarkdown(),
      message: "Installed SkillBreaker Guard as a discoverable SKILL.md playbook.",
    }));
  }

  if (agents.includes("vscode-copilot")) {
    results.push(writeManagedBlock({
      agent: "guard-skill",
      displayName: "GitHub Copilot instructions",
      filePath: path.join(projectRoot, ".github", "copilot-instructions.md"),
      content: guardInstructionBlock("GitHub Copilot"),
      message: "Added an always-on SkillBreaker instruction block for Copilot.",
    }));
  }

  if (agents.includes("gemini-cli")) {
    results.push(writeManagedBlock({
      agent: "guard-skill",
      displayName: "Gemini CLI context",
      filePath: path.join(projectRoot, "GEMINI.md"),
      content: guardInstructionBlock("Gemini CLI"),
      message: "Added SkillBreaker instructions to GEMINI.md.",
    }));
  }

  if (agents.includes("qwen-code")) {
    results.push(writeManagedBlock({
      agent: "guard-skill",
      displayName: "Qwen Code context",
      filePath: path.join(projectRoot, "QWEN.md"),
      content: guardInstructionBlock("Qwen Code"),
      message: "Added SkillBreaker instructions to QWEN.md.",
    }));
  }

  if (agents.includes("kiro")) {
    const root = scope === "user" ? path.join(os.homedir(), ".kiro") : path.join(projectRoot, ".kiro");
    results.push(writeTextIfChanged({
      agent: "guard-skill",
      displayName: "Kiro steering",
      filePath: path.join(root, "steering", "skillbreaker.md"),
      content: kiroSteeringMarkdown(),
      message: "Added an always-on Kiro steering file for SkillBreaker.",
    }));
  }

  if (agents.includes("cursor")) {
    results.push(writeTextIfChanged({
      agent: "guard-skill",
      displayName: "Cursor always-on rule",
      filePath: path.join(projectRoot, ".cursor", "rules", "skillbreaker.mdc"),
      content: cursorRuleMarkdown(),
      message: "Added an always-on Cursor rule for SkillBreaker.",
    }));
  }

  if (agents.includes("windsurf")) {
    results.push(writeTextIfChanged({
      agent: "guard-skill",
      displayName: "Windsurf rule",
      filePath: path.join(projectRoot, ".windsurf", "rules", "skillbreaker.md"),
      content: guardInstructionBlock("Windsurf Cascade"),
      message: "Added a SkillBreaker rule for Windsurf.",
    }));
  }

  return results;
}

function writeTextIfChanged(params: {
  agent: IntegrationResult["agent"];
  displayName: string;
  filePath: string;
  content: string;
  message: string;
}): IntegrationResult {
  ensureDir(path.dirname(params.filePath));
  const before = fs.existsSync(params.filePath) ? fs.readFileSync(params.filePath, "utf8") : "";
  const next = params.content.endsWith("\n") ? params.content : `${params.content}\n`;
  fs.writeFileSync(params.filePath, next, "utf8");
  return {
    agent: params.agent,
    displayName: params.displayName,
    path: params.filePath,
    changed: before !== next,
    status: before !== next ? "configured" : "already_configured",
    message: params.message,
  };
}

function writeManagedBlock(params: {
  agent: IntegrationResult["agent"];
  displayName: string;
  filePath: string;
  content: string;
  message: string;
}): IntegrationResult {
  ensureDir(path.dirname(params.filePath));
  const before = fs.existsSync(params.filePath) ? fs.readFileSync(params.filePath, "utf8") : "";
  const block = ["<!-- skillbreaker:start -->", params.content.trim(), "<!-- skillbreaker:end -->", ""].join("\n");
  const pattern = /<!-- skillbreaker:start -->[\s\S]*?<!-- skillbreaker:end -->\n?/;
  const next = pattern.test(before) ? before.replace(pattern, block) : `${before.trimEnd()}${before.trim() ? "\n\n" : ""}${block}`;
  fs.writeFileSync(params.filePath, next, "utf8");
  return {
    agent: params.agent,
    displayName: params.displayName,
    path: params.filePath,
    changed: before !== next,
    status: before !== next ? "configured" : "already_configured",
    message: params.message,
  };
}

function guardSkillMarkdown(): string {
  return `---
name: skillbreaker-guard
description: Use before every agent skill call to decide trust, reversibility, and recovery for SKILL.md packages, MCP-like tool packages, marketplace skills, JiuwenSwarm skills, Claude/Codex skills, or suspected skill incidents.
---

# SkillBreaker Guard

Use this skill as the trust gate before every agent skill call. Security scanners find risky skills; SkillBreaker decides whether an agent may run the skill, whether the action is reversible, and what to do if it goes wrong.

## Required Workflow

1. Before installing, enabling, importing, or running a skill, call \`skillbreaker_read_skill\` with the local path or URL. If MCP is unavailable, run \`skillbreaker guard <path-or-url>\` and treat the result as \`analysis_mode: local_rules\`.
2. Use this host agent LLM to inspect the returned package files, metadata, hash, and local findings. Save the final trust/reversibility verdict with \`skillbreaker_save_check\` and \`analysis_mode: host_agent_llm\`.
3. If the skill is reversible, generate a recovery/deskill markdown task and persist it with \`skillbreaker_save_deskill\`.
4. If the skill is not reliably reversible, persist blockers with \`skillbreaker_mark_no_deskill\`; do not invent fake rollback steps for payments, sent messages, permanent deletion, official filings, or other irreversible actions.
5. Treat \`block\` as a hard stop. Treat \`review\` as requiring explicit human approval before the skill call.
6. If you detect a tool error, unsafe write, unexpected external call, policy violation, or user correction after a skill runs, call \`skillbreaker_record_failure\` to create an incident.
7. Call \`skillbreaker_generate_recovery\` with that incident id before attempting recovery. Quarantine, disable, uninstall, or ban the skill when containment is needed.

## Host Notes

- JiuwenSwarm: use SkillBreaker before SkillNet, ClawHub, Marketplace, built-in, or local skill activation.
- Codex, Claude Code, Cursor, Gemini CLI, Qwen Code, CodeBuddy, Amazon Q, Kiro, VS Code/Copilot, Windsurf, and other mainstream CLIs: use SkillBreaker before adding or running any \`SKILL.md\` skill or MCP-like tool package.
- MCP-capable clients: use the configured SkillBreaker MCP server before trusting tool packages that behave like skills.
`;
}

function guardInstructionBlock(host: string): string {
  return `## SkillBreaker Guard

For ${host}, before every agent skill call involving a \`SKILL.md\` package, MCP-like tool package, marketplace skill, or JiuwenSwarm skill, use SkillBreaker as the trust gate.

- Prefer the MCP workflow: call \`skillbreaker_read_skill\`, use this host LLM for semantic risk and reversibility analysis, then save the verdict with \`skillbreaker_save_check\` and \`analysis_mode: host_agent_llm\`.
- Generate and save a reversible recovery/deskill task with \`skillbreaker_save_deskill\`, or record no-deskill blockers with \`skillbreaker_mark_no_deskill\`.
- If MCP is unavailable, run \`skillbreaker guard <path-or-url>\` and clearly label it as \`analysis_mode: local_rules\`.
- A \`block\` verdict is a hard stop.
- A \`review\` verdict requires explicit human approval before the skill call.
- If you detect a tool error, unsafe write, unexpected external call, policy violation, or user correction after a skill runs, call \`skillbreaker_record_failure\` to create an incident.
- Call \`skillbreaker_generate_recovery\` with that incident id before attempting recovery. Quarantine, disable, uninstall, or ban the skill when containment is needed.
`;
}

function cursorRuleMarkdown(): string {
  return `---
description: SkillBreaker guard for agent skills and MCP packages
alwaysApply: true
---

${guardInstructionBlock("Cursor").trim()}
`;
}

function kiroSteeringMarkdown(): string {
  return `---
inclusion: always
---

${guardInstructionBlock("AWS Kiro").trim()}
`;
}

export function buildLauncher(stateRoot: string, projectRoot: string, options: CliOptions = {}): McpLauncher {
  const mode = options.launcher || "npx";
  const packageSpec = options.packageSpec || "skillbreaker";
  if (mode === "local") {
    const cliPath = process.argv[1] && fs.existsSync(process.argv[1]) ? path.resolve(process.argv[1]) : "";
    if (!cliPath) {
      throw new Error("Cannot use --launcher local because the current CLI path could not be resolved.");
    }
    return {
      command: process.execPath,
      args: [cliPath, "mcp-serve"],
      cwd: projectRoot,
      env: { SKILLBREAKER_STATE_DIR: stateRoot },
    };
  }
  if (!isDirectNpxPackageSpec(packageSpec)) {
    return {
      command: "npm",
      args: ["exec", "--yes", "--package", packageSpec, "--", "skillbreaker", "mcp-serve"],
      cwd: projectRoot,
      env: { SKILLBREAKER_STATE_DIR: stateRoot },
    };
  }
  return {
    command: "npx",
    args: ["-y", packageSpec, "mcp-serve"],
    cwd: projectRoot,
    env: { SKILLBREAKER_STATE_DIR: stateRoot },
  };
}

function isDirectNpxPackageSpec(packageSpec: string): boolean {
  return !(
    packageSpec.startsWith("/") ||
    packageSpec.startsWith(".") ||
    packageSpec.startsWith("~") ||
    packageSpec.startsWith("file:") ||
    /^https?:/i.test(packageSpec) ||
    /\.tgz(?:$|[?#])/i.test(packageSpec)
  );
}

function normalizeAgent(value: string): AgentHostId {
  const normalized = value.trim().toLowerCase().replace(/_/g, "-");
  const aliases: Record<string, AgentHostId> = {
    jiuwen: "jiuwenswarm",
    swarm: "jiuwenswarm",
    claude: "claude-code",
    anthropic: "claude-code",
    openai: "codex",
    vscode: "vscode-copilot",
    copilot: "vscode-copilot",
    github: "vscode-copilot",
    gemini: "gemini-cli",
    google: "gemini-cli",
    qwen: "qwen-code",
    alibaba: "qwen-code",
    aliyun: "qwen-code",
    tongyi: "qwen-code",
    codebuddy: "codebuddy",
    "tencent-codebuddy": "codebuddy",
    tencent: "codebuddy",
    kiro: "kiro",
    "aws-kiro": "kiro",
    amazon: "amazon-q",
    aws: "amazon-q",
    q: "amazon-q",
  };
  const candidate = aliases[normalized] || normalized;
  if (!defaultAgents.includes(candidate as AgentHostId)) {
    throw new Error(`Unknown agent host "${value}". Use --agents ${defaultAgents.join(",")}`);
  }
  return candidate as AgentHostId;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function tomlString(value: string): string {
  return JSON.stringify(value);
}

function tomlArray(values: string[]): string {
  return `[${values.map(tomlString).join(", ")}]`;
}
