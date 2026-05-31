import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AgentHostId, listAgentHosts } from "./integrations";

export interface ReadinessRow {
  id: AgentHostId;
  displayName: string;
  verification: "cli" | "manual";
  status: "ready" | "manual_ready" | "missing";
  commands: string[];
  foundCommands: string[];
  appCandidates: string[];
  foundApps: string[];
  nextStep: string;
}

const commandCandidates: Record<AgentHostId, string[]> = {
  jiuwenswarm: ["jiuwenswarm-start"],
  "claude-code": ["claude"],
  codex: ["codex"],
  cursor: ["cursor-agent"],
  "gemini-cli": ["gemini"],
  "qwen-code": ["qwen"],
  codebuddy: ["codebuddy"],
  kiro: ["kiro-cli"],
  "vscode-copilot": ["code"],
  "amazon-q": ["qchat", "q"],
  windsurf: ["windsurf"],
};

const appCandidates: Record<AgentHostId, string[]> = {
  jiuwenswarm: [],
  "claude-code": [],
  codex: [],
  cursor: [
    "/Applications/Cursor.app",
    path.join(os.homedir(), "Applications", "Cursor.app"),
  ],
  "gemini-cli": [],
  "qwen-code": [],
  codebuddy: [],
  kiro: [
    "/Applications/Kiro.app",
    path.join(os.homedir(), "Applications", "Kiro.app"),
  ],
  "vscode-copilot": [
    "/Applications/Visual Studio Code.app",
    path.join(os.homedir(), "Applications", "Visual Studio Code.app"),
  ],
  "amazon-q": [
    "/Applications/Amazon Q.app",
    "/Applications/Amazon Q Developer.app",
    path.join(os.homedir(), "Applications", "Amazon Q.app"),
    path.join(os.homedir(), "Applications", "Amazon Q Developer.app"),
  ],
  windsurf: [
    "/Applications/Windsurf.app",
    path.join(os.homedir(), "Applications", "Windsurf.app"),
  ],
};

export function runReadinessCheck(agents?: AgentHostId[]): ReadinessRow[] {
  const selected = agents ? new Set(agents) : undefined;
  return listAgentHosts().filter((host) => !selected || selected.has(host.id)).map((host) => {
    const commands = commandCandidates[host.id] || [];
    const foundCommands = commands.filter(commandExists);
    const candidates = appCandidates[host.id] || [];
    const foundApps = candidates.filter((candidate) => fs.existsSync(candidate));
    const ready = foundCommands.length > 0 || foundApps.length > 0;
    const status: ReadinessRow["status"] = host.verification === "manual"
      ? ready ? "manual_ready" : "missing"
      : ready ? "ready" : "missing";
    return {
      id: host.id,
      displayName: host.displayName,
      verification: host.verification,
      status,
      commands,
      foundCommands,
      appCandidates: candidates,
      foundApps,
      nextStep: nextStep(host.id, status),
    };
  });
}

export function isReadinessOk(rows: ReadinessRow[]): boolean {
  return rows.every((row) => row.status !== "missing");
}

export function formatReadiness(rows: ReadinessRow[]): string {
  const ready = rows.filter((row) => row.status === "ready").length;
  const manualReady = rows.filter((row) => row.status === "manual_ready").length;
  const missing = rows.filter((row) => row.status === "missing").length;
  const lines = [
    "SkillBreaker local client readiness",
    `Summary: ready=${ready}, manual_ready=${manualReady}, missing=${missing}`,
  ];
  for (const row of rows) {
    lines.push(`- ${row.status}: ${row.id} (${row.displayName})`);
    lines.push(`  commands: ${row.foundCommands.length ? row.foundCommands.join(", ") : `missing: ${row.commands.join(", ") || "none"}`}`);
    if (row.appCandidates.length) {
      lines.push(`  apps: ${row.foundApps.length ? row.foundApps.join(", ") : "missing"}`);
    }
    lines.push(`  next: ${row.nextStep}`);
  }
  return lines.join("\n");
}

function nextStep(id: AgentHostId, status: ReadinessRow["status"]): string {
  if (status === "ready") {
    return `Run skillbreaker doctor --real-clients --agents ${id}.`;
  }
  if (status === "manual_ready") {
    return `Run skillbreaker manual-checks, then complete the ${id} GUI/session checklist.`;
  }
  if (id === "kiro" || id === "vscode-copilot" || id === "windsurf") {
    return `Install/open the desktop client, then run skillbreaker init --all --verify and skillbreaker manual-checks.`;
  }
  return `Install and sign in to the client CLI, then run skillbreaker doctor --real-clients --agents ${id}.`;
}

function commandExists(command: string): boolean {
  const result = spawnSync(process.platform === "win32" ? "where" : "sh", process.platform === "win32" ? [command] : ["-lc", `command -v ${shellQuote(command)}`], {
    stdio: "ignore",
  });
  return result.status === 0;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}
