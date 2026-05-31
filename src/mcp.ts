import readline from "node:readline";
import { formatScanReport } from "./report";
import { scanSkillSource } from "./scanner";
import { resolveSkillSource } from "./skillSource";
import { SkillBreakerState } from "./state";
import { generateRecoveryTask } from "./recovery";
import {
  disableSkill,
  readSkillForGuard,
  recordFailureSignal,
  saveCheckRecord,
  saveDeskillRecord,
  markNoDeskillRecord,
} from "./guard";
import { AnalysisMode, DeskillMode, Severity } from "./types";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export async function runMcpServer(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
  const state = new SkillBreakerState();
  state.ensure();

  rl.on("line", (line) => {
    void handleLine(line, state);
  });
}

async function handleLine(line: string, state: SkillBreakerState): Promise<void> {
  let req: JsonRpcRequest;
  try {
    req = JSON.parse(line) as JsonRpcRequest;
  } catch {
    return;
  }

  if (req.method.startsWith("notifications/")) {
    return;
  }

  try {
    const result = await dispatch(req, state);
    respond(req.id, result);
  } catch (error) {
    respond(req.id, undefined, { code: -32000, message: (error as Error).message });
  }
}

async function dispatch(req: JsonRpcRequest, state: SkillBreakerState): Promise<unknown> {
  if (req.method === "initialize") {
    return {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "skillbreaker", version: "0.1.0" },
    };
  }
  if (req.method === "tools/list") {
    return {
      tools: [
        {
          name: "skillbreaker_read_skill",
          description: "Read a SKILL.md package, metadata, files, hash, and deterministic local rule findings for host-LLM review.",
          inputSchema: {
            type: "object",
            properties: { path: { type: "string" } },
            required: ["path"],
          },
        },
        {
          name: "skillbreaker_save_check",
          description: "Persist the host agent LLM's final skill trust/reversibility verdict, reasoning, and findings.",
          inputSchema: {
            type: "object",
            properties: {
              skill: { type: "string" },
              source: { type: "string" },
              hash: { type: "string" },
              verdict: { type: "string", enum: ["allow", "review", "block", "quarantine"] },
              analysis_mode: { type: "string", enum: ["host_agent_llm", "local_rules", "direct_model"] },
              reasoning: { type: "string" },
              local_findings: { type: "array" },
              llm_findings: { type: "array" },
              final_findings: { type: "array" },
            },
            required: ["skill", "source", "hash", "verdict"],
          },
        },
        {
          name: "skillbreaker_save_deskill",
          description: "Persist a generated recovery/deskill markdown task written by the host agent LLM.",
          inputSchema: {
            type: "object",
            properties: {
              skill: { type: "string" },
              source: { type: "string" },
              hash: { type: "string" },
              markdown: { type: "string" },
              mode: { type: "string" },
              confidence: { type: "string", enum: ["high", "medium", "low"] },
              reason: { type: "string" },
              analysis_mode: { type: "string", enum: ["host_agent_llm", "local_rules", "direct_model"] },
            },
            required: ["skill", "source", "hash", "markdown"],
          },
        },
        {
          name: "skillbreaker_mark_no_deskill",
          description: "Persist that no reliable rollback can be generated and record blockers.",
          inputSchema: {
            type: "object",
            properties: {
              skill: { type: "string" },
              source: { type: "string" },
              hash: { type: "string" },
              reason: { type: "string" },
              blockers: { type: "array", items: { type: "string" } },
              analysis_mode: { type: "string", enum: ["host_agent_llm", "local_rules", "direct_model"] },
            },
            required: ["skill", "source", "hash", "reason"],
          },
        },
        {
          name: "skillbreaker_record_failure",
          description: "Record a failed, reversed, or harmful skill signal and choose punishment.",
          inputSchema: {
            type: "object",
            properties: {
              skill: { type: "string" },
              adapter: { type: "string" },
              workspace: { type: "string" },
              signal: { type: "string" },
              action: { type: "string" },
              reason: { type: "string" },
              punish: { type: "string", enum: ["disable", "quarantine", "uninstall", "ban", "record"] },
              severity: { type: "string", enum: ["info", "low", "medium", "high", "critical"] },
              harmful: { type: "boolean" },
            },
            required: ["skill"],
          },
        },
        {
          name: "skillbreaker_disable_skill",
          description: "Disable or quarantine a skill where the active adapter supports it.",
          inputSchema: {
            type: "object",
            properties: {
              skill: { type: "string" },
              adapter: { type: "string" },
              workspace: { type: "string" },
            },
            required: ["skill"],
          },
        },
        {
          name: "skillbreaker_generate_recovery",
          description: "Generate a recovery task for a SkillBreaker incident id.",
          inputSchema: {
            type: "object",
            properties: { incident_id: { type: "string" } },
            required: ["incident_id"],
          },
        },
        {
          name: "skillbreaker_scan",
          description: "Compatibility alias: scan a local or remote SKILL.md package with local rules.",
          inputSchema: {
            type: "object",
            properties: { path: { type: "string" } },
            required: ["path"],
          },
        },
        {
          name: "skillbreaker_restore",
          description: "Compatibility alias for skillbreaker_generate_recovery.",
          inputSchema: {
            type: "object",
            properties: { incident_id: { type: "string" } },
            required: ["incident_id"],
          },
        },
      ],
    };
  }
  if (req.method === "tools/call") {
    const name = String(req.params?.name || "");
    const args = (req.params?.arguments || {}) as Record<string, unknown>;
    if (name === "skillbreaker_read_skill") {
      return jsonText(await readSkillForGuard(requiredString(args.path, "path")));
    }
    if (name === "skillbreaker_save_check") {
      return jsonText(saveCheckRecord(state, {
        skill: requiredString(args.skill, "skill"),
        source: requiredString(args.source, "source"),
        hash: requiredString(args.hash, "hash"),
        verdict: requiredString(args.verdict, "verdict"),
        analysisMode: analysisMode(args.analysis_mode || args.analysisMode),
        reasoning: stringValue(args.reasoning),
        localFindings: args.local_findings || args.localFindings,
        llmFindings: args.llm_findings || args.llmFindings,
        finalFindings: args.final_findings || args.finalFindings,
      }));
    }
    if (name === "skillbreaker_save_deskill") {
      return jsonText(saveDeskillRecord(state, {
        skill: requiredString(args.skill, "skill"),
        source: requiredString(args.source, "source"),
        hash: requiredString(args.hash, "hash"),
        markdown: requiredString(args.markdown, "markdown"),
        mode: deskillMode(args.mode),
        confidence: confidence(args.confidence),
        reason: stringValue(args.reason),
        analysisMode: analysisMode(args.analysis_mode || args.analysisMode),
      }));
    }
    if (name === "skillbreaker_mark_no_deskill") {
      return jsonText(markNoDeskillRecord(state, {
        skill: requiredString(args.skill, "skill"),
        source: requiredString(args.source, "source"),
        hash: requiredString(args.hash, "hash"),
        reason: stringValue(args.reason),
        blockers: args.blockers,
        analysisMode: analysisMode(args.analysis_mode || args.analysisMode),
      }));
    }
    if (name === "skillbreaker_record_failure") {
      return jsonText(recordFailureSignal(state, {
        skill: requiredString(args.skill, "skill"),
        adapter: stringValue(args.adapter),
        workspace: stringValue(args.workspace),
        signal: stringValue(args.signal),
        action: stringValue(args.action),
        reason: stringValue(args.reason),
        punish: stringValue(args.punish),
        severity: severity(args.severity),
        harmful: typeof args.harmful === "boolean" ? args.harmful : undefined,
      }));
    }
    if (name === "skillbreaker_disable_skill") {
      return jsonText(disableSkill(state, {
        skill: requiredString(args.skill, "skill"),
        adapter: stringValue(args.adapter),
        workspace: stringValue(args.workspace),
      }));
    }
    if (name === "skillbreaker_generate_recovery") {
      const result = generateRecoveryTask(state, requiredString(args.incident_id, "incident_id"));
      return jsonText(result);
    }
    if (name === "skillbreaker_scan") {
      const source = await resolveSkillSource(requiredString(args.path, "path"));
      const report = scanSkillSource(source);
      return { content: [{ type: "text", text: formatScanReport(report) }] };
    }
    if (name === "skillbreaker_restore") {
      const result = generateRecoveryTask(state, requiredString(args.incident_id, "incident_id"));
      return { content: [{ type: "text", text: result.prompt }] };
    }
    throw new Error(`Unknown tool: ${name}`);
  }
  throw new Error(`Unsupported method: ${req.method}`);
}

function respond(id: JsonRpcRequest["id"], result?: unknown, error?: { code: number; message: string }): void {
  if (id === undefined) {
    return;
  }
  const payload = error ? { jsonrpc: "2.0", id, error } : { jsonrpc: "2.0", id, result };
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function jsonText(value: unknown): { content: Array<{ type: "text"; text: string }> } {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

function requiredString(value: unknown, name: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing required argument: ${name}`);
  }
  return value;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function analysisMode(value: unknown): AnalysisMode | undefined {
  if (value === "host_agent_llm" || value === "local_rules" || value === "direct_model") {
    return value;
  }
  return undefined;
}

function deskillMode(value: unknown): DeskillMode | undefined {
  if (
    value === "delete_created_resource" ||
    value === "restore_snapshot" ||
    value === "dependency_rollback" ||
    value === "tool_native_undo" ||
    value === "no_state_change" ||
    value === "generic_deskill"
  ) {
    return value;
  }
  return undefined;
}

function confidence(value: unknown): "high" | "medium" | "low" | undefined {
  if (value === "high" || value === "medium" || value === "low") {
    return value;
  }
  return undefined;
}

function severity(value: unknown): Severity | undefined {
  if (value === "info" || value === "low" || value === "medium" || value === "high" || value === "critical") {
    return value;
  }
  return undefined;
}
