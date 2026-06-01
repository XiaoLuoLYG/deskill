import type { AgentHostId } from "./integrations";

export type Verdict = "allow" | "review" | "block" | "quarantine";

export type Severity = "info" | "low" | "medium" | "high" | "critical";

export type AnalysisMode = "host_agent_llm" | "local_rules" | "direct_model";

export type DeskillMode =
  | "delete_created_resource"
  | "restore_snapshot"
  | "dependency_rollback"
  | "tool_native_undo"
  | "no_state_change"
  | "generic_deskill";

export type RiskCategory =
  | "prompt_injection"
  | "credential_access"
  | "network_exfiltration"
  | "destructive_shell"
  | "filesystem_escape"
  | "dependency_risk"
  | "semantic_mismatch"
  | "typosquat"
  | "opaque_payload"
  | "metadata_quality";

export interface SkillMetadata {
  name?: string;
  description?: string;
  version?: string;
  author?: string;
  tags?: string[];
  allowed_tools?: string[];
  [key: string]: unknown;
}

export interface SkillFile {
  relativePath: string;
  absolutePath?: string;
  content: string;
  size: number;
}

export interface SkillSource {
  source: string;
  sourceKind: "local" | "url";
  rootDir?: string;
  skillMdPath?: string;
  files: SkillFile[];
  skillMd: string;
  body: string;
  metadata: SkillMetadata;
  name: string;
  hash: string;
}

export interface Finding {
  id: string;
  category: RiskCategory;
  severity: Severity;
  message: string;
  evidence: string;
  file: string;
  line?: number;
}

export interface ScanReport {
  source: string;
  name: string;
  hash: string;
  metadata: SkillMetadata;
  verdict: Verdict;
  score: number;
  findings: Finding[];
  scannedAt: string;
}

export interface RegistryEntry {
  name: string;
  source: string;
  adapter: string;
  hash: string;
  version?: string;
  author?: string;
  verdict: Verdict;
  status: "available" | "installed" | "review" | "blocked" | "quarantined" | "uninstalled" | "banned";
  workspace?: string;
  installedPath?: string;
  quarantinePath?: string;
  lastIncidentId?: string;
  updatedAt: string;
}

export interface DeskillRecord {
  skill: string;
  source: string;
  hash: string;
  path: string;
  mode: DeskillMode;
  confidence: "high" | "medium" | "low";
  reason: string;
  analysisMode?: AnalysisMode;
  generatedAt: string;
}

export interface GuardCheckRecord {
  skill: string;
  source: string;
  hash: string;
  verdict: Verdict;
  analysisMode: AnalysisMode;
  reasoning: string;
  localFindings: Finding[];
  llmFindings: Finding[];
  finalFindings: Finding[];
  savedAt: string;
}

export interface NoDeskillRecord {
  skill: string;
  source: string;
  hash: string;
  analysisMode: AnalysisMode;
  reason: string;
  blockers: string[];
  savedAt: string;
}

export interface GuardResultRecord {
  skill: string;
  source: string;
  hash: string;
  analysisMode: AnalysisMode;
  verdict: Verdict;
  checkPath?: string;
  deskillPath?: string;
  noDeskillReason?: string;
  noDeskillBlockers?: string[];
  updatedAt: string;
}

export interface DenylistEntry {
  type: "name" | "hash" | "source";
  value: string;
  reason: string;
  createdAt: string;
}

export interface McpLauncher {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
}

export interface Registry {
  version: 1;
  skills: Record<string, RegistryEntry>;
  denylist: DenylistEntry[];
}

export interface LedgerEvent {
  id: string;
  timestamp: string;
  type:
    | "scan"
    | "install"
    | "install_blocked"
    | "protect"
    | "audit"
    | "guard"
    | "deskill"
    | "no_deskill"
    | "incident"
    | "restore"
    | "quarantine"
    | "uninstall"
    | "ban";
  skill?: string;
  adapter?: string;
  source?: string;
  hash?: string;
  verdict?: Verdict;
  severity?: Severity;
  reason?: string;
  payload?: Record<string, unknown>;
}

export interface CliOptions {
  adapter?: string;
  workspace?: string;
  state?: string;
  config?: string;
  project?: string;
  agents?: AgentHostId[];
  scope?: "project" | "user";
  launcher?: "npx" | "local";
  packageSpec?: string;
  json?: boolean;
  force?: boolean;
  allowReview?: boolean;
  writeEvolution?: boolean;
  all?: boolean;
  skipInstructions?: boolean;
  skipGuardSkill?: boolean;
  verify?: boolean;
  noVerify?: boolean;
  realClients?: boolean;
  requireRealClients?: boolean;
  env?: Record<string, string | undefined>;
  reason?: string;
  action?: string;
  signal?: string;
  punish?: string;
  severity?: Severity;
  harmful?: boolean;
}
