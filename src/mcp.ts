import readline from "node:readline";
import {
  markNoDeskillRecord,
  readSkillForGuard,
  saveCheckRecord,
  saveDeskillRecord,
} from "./guard";
import { DeskillState } from "./state";
import { AnalysisMode, DeskillMode } from "./types";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export async function runMcpServer(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
  const state = new DeskillState();
  state.ensure();

  rl.on("line", (line) => {
    void handleLine(line, state);
  });
}

async function handleLine(line: string, state: DeskillState): Promise<void> {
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

async function dispatch(req: JsonRpcRequest, state: DeskillState): Promise<unknown> {
  if (req.method === "initialize") {
    return {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "deskill", version: "0.1.0" },
    };
  }
  if (req.method === "tools/list") {
    return {
      tools: [
        {
          name: "deskill_read_skill",
          description: "Read a SKILL.md package, metadata, files, hash, and deterministic local rule findings for host-LLM review.",
          inputSchema: {
            type: "object",
            properties: { path: { type: "string" } },
            required: ["path"],
          },
        },
        {
          name: "deskill_save_check",
          description: "Persist the host agent LLM's final skill trust and reversibility verdict.",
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
          name: "deskill_save_deskill",
          description: "Persist a recovery/deskill markdown task written by the host agent LLM.",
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
          name: "deskill_mark_no_deskill",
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
      ],
    };
  }
  if (req.method === "tools/call") {
    const name = String(req.params?.name || "");
    const args = (req.params?.arguments || {}) as Record<string, unknown>;
    if (name === "deskill_read_skill") {
      return jsonText(await readSkillForGuard(requiredString(args.path, "path")));
    }
    if (name === "deskill_save_check") {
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
    if (name === "deskill_save_deskill") {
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
    if (name === "deskill_mark_no_deskill") {
      return jsonText(markNoDeskillRecord(state, {
        skill: requiredString(args.skill, "skill"),
        source: requiredString(args.source, "source"),
        hash: requiredString(args.hash, "hash"),
        reason: stringValue(args.reason),
        blockers: args.blockers,
        analysisMode: analysisMode(args.analysis_mode || args.analysisMode),
      }));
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
