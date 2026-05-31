import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseFrontmatter } from "../frontmatter";
import { McpLauncher, ScanReport, SkillSource } from "../types";
import { SkillBreakerState } from "../state";
import { copyDir, ensureDir, expandHome, moveDir, nowIso, pathExists, readJsonFile, sanitizeName } from "../utils";

export interface JiuwenOptions {
  workspace?: string;
  config?: string;
  force?: boolean;
  mcpLauncher?: McpLauncher;
}

export interface JiuwenSkillInfo {
  name: string;
  path: string;
  version?: string;
  author?: string;
  description?: string;
  allowedTools: string[];
  evolutionsCount: number;
}

interface JiuwenLayout {
  dataRoot?: string;
  agentWorkspace: string;
}

export function detectJiuwenWorkspace(explicit?: string): string {
  return resolveJiuwenLayout(explicit).agentWorkspace;
}

function resolveJiuwenLayout(explicit?: string): JiuwenLayout {
  if (explicit) {
    const resolved = path.resolve(expandHome(explicit));
    if (pathExists(path.join(resolved, "skills"))) {
      return { agentWorkspace: resolved };
    }
    if (looksLikeJiuwenDataRoot(resolved)) {
      return { dataRoot: resolved, agentWorkspace: path.join(resolved, "agent", "workspace") };
    }
    if (pathExists(path.join(resolved, "workspace", "skills"))) {
      return { dataRoot: resolved, agentWorkspace: path.join(resolved, "workspace") };
    }
    return { agentWorkspace: resolved };
  }

  if (process.env.JIUWENSWARM_WORKSPACE) {
    return { agentWorkspace: path.resolve(expandHome(process.env.JIUWENSWARM_WORKSPACE)) };
  }

  const dataRoot = path.resolve(
    expandHome(process.env.JIUWENSWARM_DATA_DIR || path.join(process.env.JIUWENSWARM_HOME || os.homedir(), ".jiuwenswarm")),
  );
  return { dataRoot, agentWorkspace: path.join(dataRoot, "agent", "workspace") };
}

function looksLikeJiuwenDataRoot(candidate: string): boolean {
  return (
    pathExists(path.join(candidate, "config")) ||
    pathExists(path.join(candidate, "agent")) ||
    path.basename(candidate) === ".jiuwenswarm"
  );
}

export function detectLegacyJiuwenWorkspace(explicit?: string): string {
  const candidates = [
    explicit,
    process.env.JIUWENSWARM_WORKSPACE,
    path.join(process.cwd(), "workspace"),
    path.join(process.cwd(), ".jiuwenswarm", "workspace"),
    path.join(os.homedir(), ".jiuwenswarm", "workspace"),
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    const resolved = path.resolve(expandHome(candidate));
    if (pathExists(path.join(resolved, "skills")) || pathExists(resolved)) {
      return resolved;
    }
  }
  return path.resolve(expandHome(explicit || path.join(os.homedir(), ".jiuwenswarm", "workspace")));
}

export function jiuwenSkillsDir(workspace?: string): string {
  return path.join(detectJiuwenWorkspace(workspace), "skills");
}

export function listJiuwenSkills(workspace?: string): JiuwenSkillInfo[] {
  const skillsDir = jiuwenSkillsDir(workspace);
  if (!fs.existsSync(skillsDir)) {
    return [];
  }
  const out: JiuwenSkillInfo[] = [];
  for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith("_")) {
      continue;
    }
    const skillDir = path.join(skillsDir, entry.name);
    const skillMdPath = path.join(skillDir, "SKILL.md");
    if (!fs.existsSync(skillMdPath)) {
      continue;
    }
    const skillMd = fs.readFileSync(skillMdPath, "utf8");
    const { metadata } = parseFrontmatter(skillMd);
    const evolution = readJsonFile<{ entries?: unknown[] }>(path.join(skillDir, "evolutions.json"), { entries: [] });
    out.push({
      name: sanitizeName(String(metadata.name || entry.name)),
      path: skillDir,
      version: metadata.version ? String(metadata.version) : undefined,
      author: metadata.author ? String(metadata.author) : undefined,
      description: metadata.description ? String(metadata.description) : undefined,
      allowedTools: Array.isArray(metadata.allowed_tools) ? metadata.allowed_tools.map(String) : [],
      evolutionsCount: Array.isArray(evolution.entries) ? evolution.entries.length : 0,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function installJiuwenSkill(
  skill: SkillSource,
  report: ScanReport,
  state: SkillBreakerState,
  options: JiuwenOptions = {},
): string {
  const workspace = detectJiuwenWorkspace(options.workspace);
  const skillsDir = path.join(workspace, "skills");
  const targetDir = path.join(skillsDir, skill.name);
  ensureDir(skillsDir);

  if (fs.existsSync(targetDir)) {
    if (!options.force) {
      throw new Error(`Skill already exists in JiuwenSwarm workspace: ${targetDir}. Use --force to replace it.`);
    }
    fs.rmSync(targetDir, { recursive: true, force: true });
  }

  if (skill.rootDir) {
    copyDir(skill.rootDir, targetDir);
  } else {
    ensureDir(targetDir);
    fs.writeFileSync(path.join(targetDir, "SKILL.md"), skill.skillMd, "utf8");
  }

  state.upsertSkill({
    name: skill.name,
    source: skill.source,
    adapter: "jiuwenswarm",
    hash: skill.hash,
    version: skill.metadata.version ? String(skill.metadata.version) : undefined,
    author: skill.metadata.author ? String(skill.metadata.author) : undefined,
    verdict: report.verdict,
    status: report.verdict === "review" ? "review" : "installed",
    workspace,
    installedPath: targetDir,
    updatedAt: nowIso(),
  });

  state.appendEvent({
    type: "install",
    skill: skill.name,
    adapter: "jiuwenswarm",
    source: skill.source,
    hash: skill.hash,
    verdict: report.verdict,
    payload: { installedPath: targetDir, workspace },
  });

  return targetDir;
}

export function quarantineJiuwenSkill(skillName: string, state: SkillBreakerState, options: JiuwenOptions = {}): string {
  const name = sanitizeName(skillName);
  const workspace = detectJiuwenWorkspace(options.workspace);
  const sourceDir = path.join(workspace, "skills", name);
  if (!fs.existsSync(sourceDir)) {
    throw new Error(`JiuwenSwarm skill is not active or does not exist: ${sourceDir}`);
  }
  const quarantinePath = path.join(state.quarantineDir, `${name}-${Date.now()}`);
  moveDir(sourceDir, quarantinePath);
  try {
    state.updateSkill(name, {
      status: "quarantined",
      quarantinePath,
      workspace,
    });
  } catch {
    state.upsertSkill({
      name,
      source: sourceDir,
      adapter: "jiuwenswarm",
      hash: "unknown",
      verdict: "quarantine",
      status: "quarantined",
      workspace,
      quarantinePath,
      updatedAt: nowIso(),
    });
  }
  state.appendEvent({
    type: "quarantine",
    skill: name,
    adapter: "jiuwenswarm",
    reason: "skill moved out of JiuwenSwarm active skills directory",
    payload: { workspace, quarantinePath },
  });
  return quarantinePath;
}

export function protectJiuwenSwarm(state: SkillBreakerState, options: JiuwenOptions = {}): { configPath: string; changed: boolean; warnings: string[] } {
  const configPath = detectJiuwenConfig(options.config);
  ensureDir(path.dirname(configPath));
  let text = fs.existsSync(configPath) ? fs.readFileSync(configPath, "utf8") : "";
  const original = text;
  const warnings: string[] = [];

  text = upsertMcpServerBlock(text, buildMcpEntry(state.root, options.mcpLauncher), warnings);
  text = upsertPermissionsBlock(text);

  fs.writeFileSync(configPath, text, "utf8");
  const changed = text !== original;
  state.appendEvent({
    type: "protect",
    adapter: "jiuwenswarm",
    payload: { configPath, changed, warnings },
  });
  return { configPath, changed, warnings };
}

function upsertMcpServerBlock(text: string, entry: string, warnings: string[]): string {
  const normalized = text.trimEnd();
  const lines = normalized.split(/\r?\n/);
  const mcpIdx = lines.findIndex((line) => line.trim() === "mcp:" && /^[A-Za-z0-9_-]+:\s*$/.test(line));
  if (mcpIdx === -1) {
    return appendBlock(normalized, `mcp:\n  servers:\n${entry}`);
  }

  const mcpEnd = findNextTopLevelIndex(lines, mcpIdx + 1);
  const sectionEnd = mcpEnd === -1 ? lines.length : mcpEnd;
  const serversIdx = lines.findIndex((line, idx) => idx > mcpIdx && idx < sectionEnd && /^\s{2}servers\s*:/.test(line));
  const entryLines = entry.split("\n");
  if (serversIdx === -1) {
    warnings.push("Could not locate mcp.servers; inserted a new mcp.servers block.");
    lines.splice(mcpIdx + 1, 0, "  servers:", ...entryLines);
    return `${lines.join("\n").trimEnd()}\n`;
  }

  if (!/^\s{2}servers:\s*$/.test(lines[serversIdx])) {
    lines.splice(serversIdx, 1, "  servers:", ...entryLines);
    return `${lines.join("\n").trimEnd()}\n`;
  }

  const existingStart = findSkillBreakerServerStart(lines, serversIdx + 1, sectionEnd);
  if (existingStart !== -1) {
    const existingEnd = findNextServerItemOrSectionEnd(lines, existingStart + 1, sectionEnd);
    lines.splice(existingStart, existingEnd - existingStart, ...entryLines);
  } else {
    lines.splice(serversIdx + 1, 0, ...entryLines);
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function findNextTopLevelIndex(lines: string[], start: number): number {
  for (let i = start; i < lines.length; i += 1) {
    if (/^[A-Za-z0-9_-]+:\s*$/.test(lines[i])) {
      return i;
    }
  }
  return -1;
}

function findSkillBreakerServerStart(lines: string[], start: number, end: number): number {
  for (let i = start; i < end; i += 1) {
    if (/^\s{4}-\s+name:\s*skillbreaker\b/.test(lines[i])) {
      return i;
    }
  }
  return -1;
}

function findNextServerItemOrSectionEnd(lines: string[], start: number, end: number): number {
  for (let i = start; i < end; i += 1) {
    if (
      /^\s{4}-\s+name:\s*/.test(lines[i]) ||
      /^\s{2}[A-Za-z0-9_-]+:\s*/.test(lines[i]) ||
      /^\s{0,2}#/.test(lines[i]) ||
      lines[i].trim() === ""
    ) {
      return i;
    }
  }
  return end;
}

function upsertPermissionsBlock(text: string): string {
  const normalized = text.trimEnd();
  const safeBlock = [
    "permissions:",
    "  enabled: true",
    "  schema: tiered_policy",
    "  permission_mode: strict",
    "  external_directory:",
    '    "*": ask',
  ].join("\n");
  if (!/^permissions:\s*$/m.test(normalized)) {
    return appendBlock(normalized, safeBlock);
  }
  const lines = normalized.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === "permissions:");
  const end = findNextTopLevelIndex(lines, start + 1);
  const finalEnd = end === -1 ? lines.length : end;
  const blockLines = lines.slice(start, finalEnd);
  const replacement = setYamlScalarInBlock(blockLines, "enabled", "true");
  const replacement2 = setYamlScalarInBlock(replacement, "schema", "tiered_policy");
  const replacement3 = setYamlScalarInBlock(replacement2, "permission_mode", "strict");
  lines.splice(start, finalEnd - start, ...replacement3);
  return `${lines.join("\n").trimEnd()}\n`;
}

function setYamlScalarInBlock(blockLines: string[], key: string, value: string): string[] {
  const idx = blockLines.findIndex((line) => new RegExp(`^\\s{2}${key}:`).test(line));
  if (idx === -1) {
    return [...blockLines.slice(0, 1), `  ${key}: ${value}`, ...blockLines.slice(1)];
  }
  const next = [...blockLines];
  next[idx] = `  ${key}: ${value}`;
  return next;
}

export function writeJiuwenEvolutionSuggestion(
  workspace: string | undefined,
  skillName: string,
  incidentId: string,
  content: string,
): string {
  const skillDir = path.join(detectJiuwenWorkspace(workspace), "skills", sanitizeName(skillName));
  const evolutionPath = path.join(skillDir, "evolutions.json");
  ensureDir(skillDir);
  const current = readJsonFile<{ skill_id?: string; version?: string; updated_at?: string; entries?: unknown[] }>(evolutionPath, {
    skill_id: skillName,
    version: "1.0.0",
    updated_at: nowIso(),
    entries: [],
  });
  current.skill_id = current.skill_id || skillName;
  current.version = current.version || "1.0.0";
  current.updated_at = nowIso();
  current.entries = Array.isArray(current.entries) ? current.entries : [];
  current.entries.push({
    id: `skillbreaker_${incidentId}`,
    source: "skillbreaker_recovery",
    timestamp: nowIso(),
    context: `SkillBreaker incident ${incidentId}`,
    change: {
      section: "Troubleshooting",
      action: "append",
      content,
      relevant: true,
    },
    applied: false,
  });
  fs.writeFileSync(evolutionPath, `${JSON.stringify(current, null, 2)}\n`, "utf8");
  return evolutionPath;
}

function detectJiuwenConfig(explicit?: string): string {
  const configDir = process.env.JIUWENSWARM_CONFIG_DIR;
  const candidates = [
    explicit,
    configDir ? path.join(configDir, "config.yaml") : undefined,
    path.join(process.cwd(), "config", "config.yaml"),
    path.join(process.cwd(), "config.yaml"),
    path.join(os.homedir(), ".jiuwenswarm", "config", "config.yaml"),
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    const resolved = path.resolve(expandHome(candidate));
    if (fs.existsSync(resolved) || explicit === candidate) {
      return resolved;
    }
  }
  return path.join(os.homedir(), ".jiuwenswarm", "config", "config.yaml");
}

function buildMcpEntry(stateRoot: string, launcher?: McpLauncher): string {
  const command = launcher?.command || "npx";
  const args = launcher?.args || ["-y", "skillbreaker", "mcp-serve"];
  const cwd = launcher?.cwd || process.cwd();
  const env = launcher?.env || { SKILLBREAKER_STATE_DIR: stateRoot };
  return [
    "    - name: skillbreaker",
    "      enabled: true",
    "      transport: stdio",
    `      command: ${JSON.stringify(command)}`,
    `      args: ${JSON.stringify(args)}`,
    `      cwd: ${JSON.stringify(cwd)}`,
    "      env:",
    `        SKILLBREAKER_STATE_DIR: ${JSON.stringify(env.SKILLBREAKER_STATE_DIR || stateRoot)}`,
  ].join("\n");
}

function appendBlock(text: string, block: string): string {
  const prefix = text.trim() ? `${text.replace(/\s*$/, "\n\n")}` : "";
  return `${prefix}${block}\n`;
}
