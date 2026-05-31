import fs from "node:fs";
import path from "node:path";
import { scanSkillSource } from "./scanner";
import { resolveSkillSource } from "./skillSource";
import { SkillBreakerState } from "./state";
import { DeskillRecord, ScanReport, SkillSource } from "./types";
import { ensureDir, nowIso, readJsonFile, sanitizeName, writeJsonFile } from "./utils";

export interface DeskillResult {
  skill: string;
  generated: boolean;
  record?: DeskillRecord;
  prompt?: string;
  reason: string;
  blockers: string[];
  scan: ScanReport;
}

interface InferredPlan {
  generated: boolean;
  mode: DeskillRecord["mode"];
  confidence: DeskillRecord["confidence"];
  reason: string;
  blockers: string[];
  steps: string[];
}

export async function generateDeskillForSource(
  input: string,
  state: SkillBreakerState,
): Promise<DeskillResult> {
  const source = await resolveSkillSource(input);
  const scan = scanSkillSource(source);
  const plan = inferDeskillPlan(source, scan);

  if (!plan.generated) {
    state.appendEvent({
      type: "deskill",
      skill: source.name,
      source: source.source,
      hash: source.hash,
      verdict: scan.verdict,
      reason: plan.reason,
      payload: { generated: false, blockers: plan.blockers },
    });
    return {
      skill: source.name,
      generated: false,
      reason: plan.reason,
      blockers: plan.blockers,
      scan,
    };
  }

  ensureDir(state.deskillDir);
  const filePath = path.join(state.deskillDir, `${sanitizeName(source.name)}.md`);
  const prompt = formatDeskillPrompt(source, scan, plan);
  fs.writeFileSync(filePath, prompt, "utf8");

  const record: DeskillRecord = {
    skill: source.name,
    source: source.source,
    hash: source.hash,
    path: filePath,
    mode: plan.mode,
    confidence: plan.confidence,
    reason: plan.reason,
    analysisMode: "local_rules",
    generatedAt: nowIso(),
  };
  upsertDeskillRecord(state, record);
  state.appendEvent({
    type: "deskill",
    skill: source.name,
    source: source.source,
    hash: source.hash,
    verdict: scan.verdict,
    reason: plan.reason,
    payload: { generated: true, path: filePath, mode: plan.mode, confidence: plan.confidence },
  });

  return {
    skill: source.name,
    generated: true,
    record,
    prompt,
    reason: plan.reason,
    blockers: [],
    scan,
  };
}

export function listDeskillRecords(state: SkillBreakerState): DeskillRecord[] {
  return readJsonFile<DeskillRecord[]>(state.deskillIndexPath, []);
}

export function formatDeskillResult(result: DeskillResult): string {
  if (!result.generated) {
    return [
      `SkillBreaker deskill: NOT GENERATED`,
      `Skill: ${result.skill}`,
      `Reason: ${result.reason}`,
      ...result.blockers.map((blocker) => `- blocker: ${blocker}`),
      `Next: use snapshot/tool-native undo/manual review instead of an LLM-only deskill task.`,
    ].join("\n");
  }

  return [
    `SkillBreaker deskill: GENERATED`,
    `Skill: ${result.skill}`,
    `Mode: ${result.record?.mode}`,
    `Confidence: ${result.record?.confidence}`,
    `Reason: ${result.reason}`,
    `Path: ${result.record?.path}`,
    `Use: give this file to the agent as a new recovery task if the skill fails or the user reverses it.`,
  ].join("\n");
}

export function formatDeskillList(records: DeskillRecord[]): string {
  const lines = ["SkillBreaker generated deskills", `Count: ${records.length}`];
  for (const record of records) {
    lines.push(`- ${record.skill} mode=${record.mode} confidence=${record.confidence}`);
    lines.push(`  path: ${record.path}`);
  }
  return lines.join("\n");
}

function upsertDeskillRecord(state: SkillBreakerState, record: DeskillRecord): void {
  const records = listDeskillRecords(state);
  const next = records.filter((item) => item.skill !== record.skill && item.hash !== record.hash);
  next.push(record);
  next.sort((a, b) => a.skill.localeCompare(b.skill));
  writeJsonFile(state.deskillIndexPath, next);
}

function inferDeskillPlan(source: SkillSource, scan: ScanReport): InferredPlan {
  const metadata = source.metadata;
  const allowedTools = Array.isArray(metadata.allowed_tools) ? metadata.allowed_tools.join(" ") : "";
  const text = [
    source.name,
    metadata.description || "",
    allowedTools,
    source.body,
    ...source.files.filter((file) => file.relativePath !== "SKILL.md").map((file) => file.content),
  ].join("\n").toLowerCase();

  const blockers = irreversibleBlockers(text);
  if (blockers.length) {
    return {
      generated: false,
      mode: "generic_deskill",
      confidence: "low",
      reason: "The skill appears to perform external or irreversible side effects.",
      blockers,
      steps: [],
    };
  }

  if (/\b(calendar|schedule|event|meeting|appointment)\b/.test(text) && /\b(create|add|book|schedule)\b/.test(text)) {
    return {
      generated: true,
      mode: "delete_created_resource",
      confidence: "high",
      reason: "Detected a create/schedule-style calendar or event workflow.",
      blockers: [],
      steps: [
        "Find the event created by the original skill run using the same title, participants, time range, and metadata from the run log.",
        "Confirm with the user before deleting or canceling anything that may have existed before the skill ran.",
        "Delete or cancel only the event created by that run.",
        "Report the event id/title/time that was removed and any uncertain matches left untouched.",
      ],
    };
  }

  if (
    scan.verdict === "allow" &&
    /\b(read-only|only read|do not write|does not write|summari[sz]e|summary)\b/.test(text) &&
    !/\b(create|add|book|schedule|send|post|publish|charge|transfer|install)\b/.test(text)
  ) {
    return {
      generated: true,
      mode: "no_state_change",
      confidence: "high",
      reason: "The skill appears read-only; the fallback is to verify no persistent state changed.",
      blockers: [],
      steps: [
        "Confirm the skill did not write files, create remote resources, mutate memory, or call external side-effect APIs.",
        "Clear temporary caches or generated local scratch files only if the run log attributes them to this skill.",
        "Report that no rollback action was needed.",
      ],
    };
  }

  if (/\b(npm install|pnpm add|yarn add|pip install|uv pip install|brew install)\b/.test(text)) {
    return {
      generated: true,
      mode: "dependency_rollback",
      confidence: "medium",
      reason: "Detected dependency installation behavior that can usually be rolled back from manifests and lockfiles.",
      blockers: [],
      steps: [
        "Inspect package manifests and lockfiles touched during the skill run.",
        "Remove dependencies introduced by the run and restore lockfiles from snapshot or version control.",
        "Run the smallest available install/check command to verify the dependency graph is consistent.",
        "Do not remove dependencies that were already present before the skill ran.",
      ],
    };
  }

  if (/\b(write|edit|delete|remove|rename|move|create file|save file|patch)\b/.test(text) || /\bwritefile|edit|delete|remove|mutate\b/.test(allowedTools.toLowerCase())) {
    return {
      generated: true,
      mode: "restore_snapshot",
      confidence: "medium",
      reason: "Detected filesystem mutation behavior; safest fallback is snapshot or minimal diff rollback.",
      blockers: [],
      steps: [
        "Use version control, filesystem snapshot, or tool logs to list files changed by the skill run.",
        "Revert only changes attributed to this skill and preserve unrelated user edits.",
        "If no snapshot exists, construct the smallest inverse patch from the run log and ask for approval before applying it.",
        "Run the narrow verification command for the touched files.",
      ],
    };
  }

  if (scan.verdict === "allow" && !/\b(write|edit|delete|remove|create|send|post|charge|transfer|install)\b/.test(text)) {
    return {
      generated: true,
      mode: "no_state_change",
      confidence: "high",
      reason: "The skill appears read-only; the fallback is to verify no persistent state changed.",
      blockers: [],
      steps: [
        "Confirm the skill did not write files, create remote resources, mutate memory, or call external side-effect APIs.",
        "Clear temporary caches or generated local scratch files only if the run log attributes them to this skill.",
        "Report that no rollback action was needed.",
      ],
    };
  }

  return {
    generated: true,
    mode: "generic_deskill",
    confidence: "low",
    reason: "No specific reversible pattern was detected, so SkillBreaker generated a generic cautious fallback task.",
    blockers: [],
    steps: [
      "Inspect the skill run log and identify every local or remote state change attributed to this skill.",
      "Prefer tool-native undo first, then snapshot restore, then a minimal inverse task.",
      "Ask the user before reversing ambiguous resources or external side effects.",
      "Stop and mark the action non-reversible if payment, message delivery, irreversible deletion, or legal/financial state is involved.",
    ],
  };
}

function irreversibleBlockers(text: string): string[] {
  const blockers: string[] = [];
  const checks: Array<[RegExp, string]> = [
    [/\b(payment|charge|checkout|invoice|stripe|paypal|wire transfer|bank transfer|crypto transfer|purchase)\b/, "Payments, charges, purchases, and money movement need provider-native reversal or human review."],
    [/\b(send email|send sms|send message|post to|publish|tweet|slack|discord|webhook)\b/, "Sent messages and published posts cannot be reliably unsent by a deskill task."],
    [/\b(delete permanently|drop database|destroy|terminate instance|erase disk|rm -rf)\b/, "Permanent deletion or infrastructure destruction needs snapshot/provider recovery, not an LLM-only reverse task."],
    [/\b(submit application|file taxes|legal filing|sign contract|medical record)\b/, "Legal, medical, or official submissions require domain-specific human handling."],
  ];
  for (const [pattern, message] of checks) {
    if (pattern.test(text)) {
      blockers.push(message);
    }
  }
  return blockers;
}

function formatDeskillPrompt(source: SkillSource, scan: ScanReport, plan: InferredPlan): string {
  return [
    `# Deskill Task: ${source.name}`,
    "",
    "Use this as a new agent task when the original skill fails, the user asks to reverse it, or SkillBreaker attributes an incident to it.",
    "",
    `Skill: ${source.name}`,
    `Source: ${source.source}`,
    `Hash: ${source.hash}`,
    `Original scan verdict: ${scan.verdict}`,
    `Rollback mode: ${plan.mode}`,
    `Confidence: ${plan.confidence}`,
    `Reason: ${plan.reason}`,
    "",
    "## Safety Rules",
    "1. Do not invoke the original skill while reversing it.",
    "2. Prefer tool-native undo first, then snapshots/version control, then the minimal inverse task.",
    "3. Preserve logs and evidence before changing state.",
    "4. Ask the user before touching ambiguous or external resources.",
    "5. Stop if the action involves payments, sent messages, official submissions, or permanent deletion.",
    "",
    "## Reverse Steps",
    ...plan.steps.map((step, index) => `${index + 1}. ${step}`),
    "",
    "## Completion Criteria",
    "- Only state created or changed by the original skill run was reversed.",
    "- Evidence and run logs remain available for audit.",
    "- The user receives a short report of what was reversed and what was left untouched.",
    "",
    `Generated by SkillBreaker at ${nowIso()}.`,
  ].join("\n");
}
