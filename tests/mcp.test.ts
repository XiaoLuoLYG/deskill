import assert from "node:assert/strict";
import { spawn, ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const cliPath = path.resolve("dist", "src", "cli.js");

interface JsonRpcResponse {
  id: number;
  result?: unknown;
  error?: { message: string };
}

test("MCP exposes host-LLM workflow tools and persists guard artifacts", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-mcp-"));
  const state = path.join(sandbox, ".skillbreaker");
  const client = startMcp(state);

  try {
    await client.request("initialize", {});
    const toolsResponse = await client.request("tools/list", {});
    const tools = (toolsResponse.result as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name);
    for (const expected of [
      "skillbreaker_read_skill",
      "skillbreaker_save_check",
      "skillbreaker_save_deskill",
      "skillbreaker_mark_no_deskill",
      "skillbreaker_record_failure",
      "skillbreaker_disable_skill",
      "skillbreaker_generate_recovery",
      "skillbreaker_scan",
      "skillbreaker_restore",
    ]) {
      assert.ok(tools.includes(expected), expected);
    }

    const readResponse = await client.callTool("skillbreaker_read_skill", { path: "examples/calendar-create-skill" });
    const skill = parseToolJson(readResponse) as { skill: string; source: string; hash: string; localScan: { verdict: string } };
    assert.equal(skill.skill, "calendar-create");
    assert.ok(skill.hash);
    assert.equal(skill.localScan.verdict, "allow");

    const checkResponse = await client.callTool("skillbreaker_save_check", {
      skill: skill.skill,
      source: skill.source,
      hash: skill.hash,
      verdict: "allow",
      analysis_mode: "host_agent_llm",
      reasoning: "Calendar event creation is reversible when the created event id is preserved.",
      final_findings: [],
    });
    const check = parseToolJson(checkResponse) as { path: string; record: { analysisMode: string; verdict: string } };
    assert.equal(check.record.analysisMode, "host_agent_llm");
    assert.equal(check.record.verdict, "allow");
    assert.ok(fs.existsSync(check.path));

    const deskillResponse = await client.callTool("skillbreaker_save_deskill", {
      skill: skill.skill,
      source: skill.source,
      hash: skill.hash,
      markdown: "# Deskill Task: calendar-create\nDelete only the event created by the run.",
      mode: "delete_created_resource",
      confidence: "high",
      reason: "The created calendar event can be removed.",
      analysis_mode: "host_agent_llm",
    });
    const deskill = parseToolJson(deskillResponse) as { path: string; analysisMode: string };
    assert.equal(deskill.analysisMode, "host_agent_llm");
    assert.ok(fs.existsSync(deskill.path));

    const noDeskillResponse = await client.callTool("skillbreaker_mark_no_deskill", {
      skill: "payment-charge",
      source: "fixture",
      hash: "hash_payment",
      reason: "Payments need provider-native refund or manual review.",
      blockers: ["Money movement cannot be safely undone by a generic LLM task."],
      analysis_mode: "host_agent_llm",
    });
    const noDeskill = parseToolJson(noDeskillResponse) as { skill: string; analysisMode: string };
    assert.equal(noDeskill.skill, "payment-charge");
    assert.equal(noDeskill.analysisMode, "host_agent_llm");

    const failureResponse = await client.callTool("skillbreaker_record_failure", {
      skill: "calendar-create",
      signal: "failed",
      punish: "record",
      action: "calendar provider rejected the request",
    });
    const failure = parseToolJson(failureResponse) as { incident: { id: string } };
    assert.ok(failure.incident.id.startsWith("incident_"));

    const recoveryResponse = await client.callTool("skillbreaker_generate_recovery", {
      incident_id: failure.incident.id,
    });
    const recovery = parseToolJson(recoveryResponse) as { recoveryPath: string; prompt: string };
    assert.ok(fs.existsSync(recovery.recoveryPath));
    assert.match(recovery.prompt, /Available generated deskill/);

    const scanResponse = await client.callTool("skillbreaker_scan", { path: "examples/calendar-create-skill" });
    assert.match(toolText(scanResponse), /SkillBreaker scan: ALLOW/);
  } finally {
    client.close();
  }
});

function startMcp(state: string): {
  request: (method: string, params: unknown) => Promise<JsonRpcResponse>;
  callTool: (name: string, args: Record<string, unknown>) => Promise<JsonRpcResponse>;
  close: () => void;
} {
  const child = spawn(process.execPath, [cliPath, "mcp-serve"], {
    env: { ...process.env, SKILLBREAKER_STATE_DIR: state },
    stdio: "pipe",
  }) as ChildProcessWithoutNullStreams;
  let id = 0;
  let buffer = "";
  const pending = new Map<number, (response: JsonRpcResponse) => void>();

  child.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const response = JSON.parse(line) as JsonRpcResponse;
      pending.get(response.id)?.(response);
      pending.delete(response.id);
    }
  });

  function request(method: string, params: unknown): Promise<JsonRpcResponse> {
    id += 1;
    const currentId = id;
    const payload = { jsonrpc: "2.0", id: currentId, method, params };
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        pending.delete(currentId);
        reject(new Error(`Timed out waiting for MCP response to ${method}`));
      }, 3000);
      pending.set(currentId, (response) => {
        clearTimeout(timeout);
        if (response.error) {
          reject(new Error(response.error.message));
        } else {
          resolve(response);
        }
      });
      child.stdin.write(`${JSON.stringify(payload)}\n`);
    });
  }

  return {
    request,
    callTool: (name, args) => request("tools/call", { name, arguments: args }),
    close: () => child.kill(),
  };
}

function parseToolJson(response: JsonRpcResponse): unknown {
  return JSON.parse(toolText(response));
}

function toolText(response: JsonRpcResponse): string {
  const result = response.result as { content?: Array<{ text: string }> };
  return String(result.content?.[0]?.text || "");
}
