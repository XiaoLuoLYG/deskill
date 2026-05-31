import fs from "node:fs";
import path from "node:path";
import { quarantineJiuwenSkill } from "./adapters/jiuwenswarm";
import { generateDeskillForSource, listDeskillRecords } from "./deskill";
import { scanSkillSource } from "./scanner";
import { resolveSkillSource } from "./skillSource";
import { SkillBreakerState } from "./state";
import {
  AnalysisMode,
  CliOptions,
  DeskillMode,
  DeskillRecord,
  Finding,
  GuardCheckRecord,
  GuardResultRecord,
  NoDeskillRecord,
  RiskCategory,
  Severity,
  SkillFile,
  SkillMetadata,
  Verdict,
} from "./types";
import { ensureDir, nowIso, readJsonFile, sanitizeName, writeJsonFile } from "./utils";

export interface GuardSkillRead {
  skill: string;
  source: string;
  sourceKind: "local" | "url";
  hash: string;
  metadata: SkillMetadata;
  skillMd: string;
  files: SkillFile[];
  localScan: ReturnType<typeof scanSkillSource>;
  analysisMode: "local_rules";
  hostInstructions: string[];
}

export interface SaveCheckInput {
  skill: string;
  source: string;
  hash: string;
  verdict: Verdict | string;
  analysisMode?: AnalysisMode;
  reasoning?: string;
  localFindings?: unknown;
  llmFindings?: unknown;
  finalFindings?: unknown;
}

export interface SaveDeskillInput {
  skill: string;
  source: string;
  hash: string;
  markdown: string;
  mode?: DeskillMode;
  confidence?: DeskillRecord["confidence"];
  reason?: string;
  analysisMode?: AnalysisMode;
}

export interface MarkNoDeskillInput {
  skill: string;
  source: string;
  hash: string;
  analysisMode?: AnalysisMode;
  reason?: string;
  blockers?: unknown;
}

export interface GuardFallbackResult {
  skill: string;
  source: string;
  hash: string;
  analysisMode: AnalysisMode;
  verdict: Verdict;
  checkPath: string;
  deskillPath?: string;
  noDeskill?: NoDeskillRecord;
  findings: Finding[];
}

export interface FailureSignalInput {
  skill: string;
  adapter?: string;
  workspace?: string;
  signal?: string;
  action?: string;
  reason?: string;
  punish?: string;
  severity?: Severity;
  harmful?: boolean;
}

export interface FailureSignalResult {
  id: string;
  skill: string;
  incident: ReturnType<SkillBreakerState["appendEvent"]>;
  punishment: string;
  action: string;
  warnings: string[];
  next: string;
}

export async function readSkillForGuard(input: string): Promise<GuardSkillRead> {
  const source = await resolveSkillSource(input);
  const localScan = scanSkillSource(source);
  return {
    skill: source.name,
    source: source.source,
    sourceKind: source.sourceKind,
    hash: source.hash,
    metadata: source.metadata,
    skillMd: source.skillMd,
    files: source.files,
    localScan,
    analysisMode: "local_rules",
    hostInstructions: [
      "Use the host agent LLM to perform semantic risk and reversibility analysis from this local evidence before the skill call.",
      "Persist the final verdict with skillbreaker_save_check.",
      "If the skill is reversible, persist a recovery/deskill task with skillbreaker_save_deskill.",
      "If the skill is not reversible, persist blockers with skillbreaker_mark_no_deskill instead of inventing fake rollback.",
    ],
  };
}

export function saveCheckRecord(state: SkillBreakerState, input: SaveCheckInput): { record: GuardCheckRecord; path: string } {
  const skill = sanitizeName(input.skill);
  const savedAt = nowIso();
  const verdict = coerceVerdict(input.verdict, "review");
  const analysisMode = input.analysisMode || "host_agent_llm";
  const record: GuardCheckRecord = {
    skill,
    source: input.source,
    hash: input.hash,
    verdict,
    analysisMode,
    reasoning: input.reasoning || "",
    localFindings: coerceFindings(input.localFindings),
    llmFindings: coerceFindings(input.llmFindings),
    finalFindings: coerceFindings(input.finalFindings),
    savedAt,
  };
  ensureDir(state.guardDir);
  const filePath = path.join(state.guardDir, `${skill}-check.json`);
  writeJsonFile(filePath, record);
  upsertGuardResult(state, {
    skill,
    source: record.source,
    hash: record.hash,
    analysisMode,
    verdict,
    checkPath: filePath,
    updatedAt: savedAt,
  });
  state.appendEvent({
    type: "guard",
    skill,
    source: record.source,
    hash: record.hash,
    verdict,
    reason: record.reasoning,
    payload: {
      analysisMode,
      checkPath: filePath,
      localFindings: record.localFindings,
      llmFindings: record.llmFindings,
      finalFindings: record.finalFindings,
    },
  });
  return { record, path: filePath };
}

export function saveDeskillRecord(state: SkillBreakerState, input: SaveDeskillInput): DeskillRecord {
  const skill = sanitizeName(input.skill);
  const generatedAt = nowIso();
  const filePath = path.join(state.deskillDir, `${skill}.md`);
  ensureDir(state.deskillDir);
  fs.writeFileSync(filePath, input.markdown.endsWith("\n") ? input.markdown : `${input.markdown}\n`, "utf8");
  const record: DeskillRecord = {
    skill,
    source: input.source,
    hash: input.hash,
    path: filePath,
    mode: input.mode || "generic_deskill",
    confidence: input.confidence || "medium",
    reason: input.reason || "Generated by host agent LLM through SkillBreaker guard workflow.",
    analysisMode: input.analysisMode || "host_agent_llm",
    generatedAt,
  };
  upsertDeskillRecord(state, record);
  upsertGuardResult(state, {
    skill,
    source: record.source,
    hash: record.hash,
    analysisMode: record.analysisMode || "host_agent_llm",
    verdict: currentGuardVerdict(state, skill, record.hash),
    deskillPath: filePath,
    updatedAt: generatedAt,
  });
  state.appendEvent({
    type: "deskill",
    skill,
    source: record.source,
    hash: record.hash,
    reason: record.reason,
    payload: {
      generated: true,
      path: filePath,
      mode: record.mode,
      confidence: record.confidence,
      analysisMode: record.analysisMode,
    },
  });
  return record;
}

export function markNoDeskillRecord(state: SkillBreakerState, input: MarkNoDeskillInput): NoDeskillRecord {
  const skill = sanitizeName(input.skill);
  const savedAt = nowIso();
  const record: NoDeskillRecord = {
    skill,
    source: input.source,
    hash: input.hash,
    analysisMode: input.analysisMode || "host_agent_llm",
    reason: input.reason || "No reliable deskill can be generated for this skill.",
    blockers: coerceStringList(input.blockers),
    savedAt,
  };
  ensureDir(state.noDeskillDir);
  writeJsonFile(path.join(state.noDeskillDir, `${skill}.json`), record);
  const records = listNoDeskillRecords(state).filter((item) => item.skill !== skill && item.hash !== record.hash);
  records.push(record);
  records.sort((a, b) => a.skill.localeCompare(b.skill));
  writeJsonFile(state.noDeskillIndexPath, records);
  upsertGuardResult(state, {
    skill,
    source: record.source,
    hash: record.hash,
    analysisMode: record.analysisMode,
    verdict: currentGuardVerdict(state, skill, record.hash),
    noDeskillReason: record.reason,
    noDeskillBlockers: record.blockers,
    updatedAt: savedAt,
  });
  state.appendEvent({
    type: "no_deskill",
    skill,
    source: record.source,
    hash: record.hash,
    reason: record.reason,
    payload: { blockers: record.blockers, analysisMode: record.analysisMode },
  });
  return record;
}

export async function runGuardFallback(input: string, state: SkillBreakerState): Promise<GuardFallbackResult> {
  const evidence = await readSkillForGuard(input);
  const saved = saveCheckRecord(state, {
    skill: evidence.skill,
    source: evidence.source,
    hash: evidence.hash,
    verdict: evidence.localScan.verdict,
    analysisMode: "local_rules",
    reasoning: "Deterministic local fallback scan. In MCP agent mode, the host agent LLM should save the final semantic judgment.",
    localFindings: evidence.localScan.findings,
    finalFindings: evidence.localScan.findings,
  });
  const deskill = await generateDeskillForSource(input, state);
  if (deskill.generated && deskill.record) {
    upsertGuardResult(state, {
      skill: evidence.skill,
      source: evidence.source,
      hash: evidence.hash,
      analysisMode: "local_rules",
      verdict: evidence.localScan.verdict,
      deskillPath: deskill.record.path,
      updatedAt: nowIso(),
    });
    return {
      skill: evidence.skill,
      source: evidence.source,
      hash: evidence.hash,
      analysisMode: "local_rules",
      verdict: evidence.localScan.verdict,
      checkPath: saved.path,
      deskillPath: deskill.record.path,
      findings: evidence.localScan.findings,
    };
  }

  const noDeskill = markNoDeskillRecord(state, {
    skill: evidence.skill,
    source: evidence.source,
    hash: evidence.hash,
    analysisMode: "local_rules",
    reason: deskill.reason,
    blockers: deskill.blockers,
  });
  return {
    skill: evidence.skill,
    source: evidence.source,
    hash: evidence.hash,
    analysisMode: "local_rules",
    verdict: evidence.localScan.verdict,
    checkPath: saved.path,
    noDeskill,
    findings: evidence.localScan.findings,
  };
}

export function listGuardResults(state: SkillBreakerState): GuardResultRecord[] {
  return readJsonFile<GuardResultRecord[]>(state.guardIndexPath, []);
}

export function listNoDeskillRecords(state: SkillBreakerState): NoDeskillRecord[] {
  return readJsonFile<NoDeskillRecord[]>(state.noDeskillIndexPath, []);
}

export function formatGuardReport(result: GuardFallbackResult): string {
  const lines = [
    `SkillBreaker trust gate: ${result.verdict.toUpperCase()}`,
    `Skill: ${result.skill}`,
    `Decision: ${decisionLine(result)}`,
    `Rollback: ${rollbackLine(result)}`,
    `analysis_mode: ${result.analysisMode}`,
    `Check: ${result.checkPath}`,
    `Findings: ${result.findings.length}`,
  ];
  if (result.deskillPath) {
    lines.push(`Recovery task: ${result.deskillPath}`);
  } else if (result.noDeskill) {
    lines.push(`Reason: ${result.noDeskill.reason}`);
    for (const blocker of result.noDeskill.blockers) {
      lines.push(`- blocker: ${blocker}`);
    }
  }
  lines.push(`Next: ${nextLine(result)}`);
  return lines.join("\n");
}

function decisionLine(result: GuardFallbackResult): string {
  if (result.verdict === "allow") {
    return "allow agent skill call";
  }
  if (result.verdict === "review") {
    return "require explicit human approval before the agent skill call";
  }
  if (result.verdict === "quarantine") {
    return "quarantine this skill before any further agent calls";
  }
  return "block this agent skill call";
}

function rollbackLine(result: GuardFallbackResult): string {
  if (result.deskillPath) {
    return "generated reversible recovery task";
  }
  if (result.noDeskill) {
    return "not reliable; no fake deskill was generated";
  }
  if (result.verdict === "block" || result.verdict === "quarantine") {
    return "not needed because the skill call should not run";
  }
  return "pending; no recovery artifact recorded yet";
}

function nextLine(result: GuardFallbackResult): string {
  if (result.verdict === "block") {
    return "Do not run this skill. Keep evidence and choose a safer replacement.";
  }
  if (result.verdict === "quarantine") {
    return "Keep the skill disabled or quarantined until a human review clears it.";
  }
  if (result.verdict === "review") {
    return "Ask the user before running this skill through Codex, Claude Code, Cursor, Gemini CLI, or another agent workflow.";
  }
  if (result.noDeskill) {
    return "Require human confirmation or provider-native undo before running this irreversible skill through the agent workflow.";
  }
  return "Safe to run through the agent workflow; keep the recovery task for incident response.";
}

export function formatGuardList(records: GuardResultRecord[]): string {
  const lines = ["SkillBreaker guard results", `Count: ${records.length}`];
  for (const record of records) {
    const deskill = record.deskillPath ? "deskill=generated" : record.noDeskillReason ? "deskill=no-deskill" : "deskill=pending";
    lines.push(`- ${record.skill} verdict=${record.verdict} analysis_mode=${record.analysisMode} ${deskill}`);
  }
  return lines.join("\n");
}

export function formatNoDeskillList(records: NoDeskillRecord[]): string {
  const lines = ["SkillBreaker no-deskill decisions", `Count: ${records.length}`];
  for (const record of records) {
    lines.push(`- ${record.skill} analysis_mode=${record.analysisMode} reason=${record.reason}`);
  }
  return lines.join("\n");
}

export function recordFailureSignal(state: SkillBreakerState, input: FailureSignalInput): FailureSignalResult {
  const skillName = sanitizeName(input.skill);
  const registry = state.loadRegistry();
  const entry = registry.skills[skillName];
  const signal = input.signal || input.reason || "failed";
  const punishment = input.punish || "disable";
  const warnings: string[] = [];
  const event = state.appendEvent({
    type: "incident",
    skill: skillName,
    adapter: input.adapter || entry?.adapter || "jiuwenswarm",
    source: entry?.source,
    hash: entry?.hash,
    severity: input.severity || "high",
    reason: `signal:${signal}`,
    payload: {
      action: input.action || signal,
      harmful: input.harmful ?? signal !== "ordinary_failure",
      punishment,
    },
  });

  if (entry) {
    state.updateSkill(skillName, { lastIncidentId: event.id });
  }

  let action = "recorded only";
  if (punishment === "disable" || punishment === "uninstall" || punishment === "quarantine") {
    try {
      const quarantinePath = quarantineJiuwenSkill(skillName, state, { workspace: input.workspace });
      action = punishment === "uninstall"
        ? `uninstall requested; evidence-preserving quarantine at ${quarantinePath}`
        : `disabled by quarantine at ${quarantinePath}`;
    } catch (error) {
      warnings.push(`Could not disable active JiuwenSwarm skill: ${(error as Error).message}`);
      action = "recorded; disable needs adapter/workspace access";
    }
  } else if (punishment === "ban") {
    state.addDenylist({ type: "name", value: skillName, reason: input.reason || `signal:${signal}` });
    if (entry) {
      state.updateSkill(skillName, { status: "banned" });
    }
    try {
      const quarantinePath = quarantineJiuwenSkill(skillName, state, { workspace: input.workspace });
      action = `banned future installs and quarantined active copy at ${quarantinePath}`;
    } catch {
      action = "banned future installs";
    }
  } else if (punishment !== "record") {
    warnings.push(`Unknown punishment "${punishment}"; recorded incident only.`);
  }

  return {
    id: event.id,
    skill: skillName,
    incident: event,
    punishment,
    action,
    warnings,
    next: `Run skillbreaker recover ${event.id} to generate a recovery task.`,
  };
}

export function formatFailureSignal(result: FailureSignalResult): string {
  return [
    `SkillBreaker fail: RECORDED`,
    `Incident: ${result.incident.id}`,
    `Skill: ${result.incident.skill || "unknown"}`,
    `Punishment: ${result.punishment}`,
    `Action: ${result.action}`,
    ...result.warnings.map((warning) => `Warning: ${warning}`),
    `Next: ${result.next}`,
  ].join("\n");
}

export function disableSkill(state: SkillBreakerState, input: { skill: string; adapter?: string; workspace?: string }): { skill: string; status: string; quarantinePath?: string } {
  const skill = sanitizeName(input.skill);
  const registry = state.loadRegistry();
  const adapter = input.adapter || registry.skills[skill]?.adapter || "jiuwenswarm";
  if (adapter !== "jiuwenswarm") {
    throw new Error(`Disable is only implemented for jiuwenswarm in this release; got adapter=${adapter}`);
  }
  const quarantinePath = quarantineJiuwenSkill(skill, state, { workspace: input.workspace });
  return { skill, status: "quarantined", quarantinePath };
}

function upsertGuardResult(state: SkillBreakerState, patch: GuardResultRecord): GuardResultRecord {
  const records = listGuardResults(state);
  const current = records.find((item) => item.skill === patch.skill || item.hash === patch.hash);
  const nextRecord: GuardResultRecord = {
    ...current,
    ...patch,
    updatedAt: patch.updatedAt || nowIso(),
  };
  const next = records.filter((item) => item.skill !== patch.skill && item.hash !== patch.hash);
  next.push(nextRecord);
  next.sort((a, b) => a.skill.localeCompare(b.skill));
  writeJsonFile(state.guardIndexPath, next);
  return nextRecord;
}

function upsertDeskillRecord(state: SkillBreakerState, record: DeskillRecord): void {
  const records = listDeskillRecords(state);
  const next = records.filter((item) => item.skill !== record.skill && item.hash !== record.hash);
  next.push(record);
  next.sort((a, b) => a.skill.localeCompare(b.skill));
  writeJsonFile(state.deskillIndexPath, next);
}

function currentGuardVerdict(state: SkillBreakerState, skill: string, hash: string): Verdict {
  const current = listGuardResults(state).find((item) => item.skill === skill || item.hash === hash);
  return current?.verdict || "review";
}

function coerceVerdict(value: unknown, fallback: Verdict): Verdict {
  if (value === "allow" || value === "review" || value === "block" || value === "quarantine") {
    return value;
  }
  return fallback;
}

function coerceFindings(value: unknown): Finding[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map((item, index) => coerceFinding(item, index));
}

function coerceFinding(value: unknown, index: number): Finding {
  if (!value || typeof value !== "object") {
    return fallbackFinding(String(value), index);
  }
  const item = value as Record<string, unknown>;
  return {
    id: typeof item.id === "string" && item.id ? item.id : `host_finding_${index + 1}`,
    category: coerceCategory(item.category),
    severity: coerceSeverity(item.severity),
    message: typeof item.message === "string" && item.message ? item.message : "Host LLM finding",
    evidence: typeof item.evidence === "string" ? item.evidence : "",
    file: typeof item.file === "string" && item.file ? item.file : "SKILL.md",
    line: typeof item.line === "number" ? item.line : undefined,
  };
}

function fallbackFinding(message: string, index: number): Finding {
  return {
    id: `host_finding_${index + 1}`,
    category: "semantic_mismatch",
    severity: "medium",
    message: message || "Host LLM finding",
    evidence: "",
    file: "SKILL.md",
  };
}

function coerceCategory(value: unknown): RiskCategory {
  const categories: RiskCategory[] = [
    "prompt_injection",
    "credential_access",
    "network_exfiltration",
    "destructive_shell",
    "filesystem_escape",
    "dependency_risk",
    "semantic_mismatch",
    "typosquat",
    "opaque_payload",
    "metadata_quality",
  ];
  return categories.includes(value as RiskCategory) ? value as RiskCategory : "semantic_mismatch";
}

function coerceSeverity(value: unknown): Severity {
  const severities: Severity[] = ["info", "low", "medium", "high", "critical"];
  return severities.includes(value as Severity) ? value as Severity : "medium";
}

function coerceStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(String).map((item) => item.trim()).filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) {
    return [value.trim()];
  }
  return [];
}

export function failureInputFromCli(skill: string, options: CliOptions): FailureSignalInput {
  return {
    skill,
    adapter: options.adapter,
    workspace: options.workspace,
    signal: options.signal,
    action: options.action,
    reason: options.reason,
    punish: options.punish,
    severity: options.severity,
    harmful: options.harmful,
  };
}
