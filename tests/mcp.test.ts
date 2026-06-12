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

test("MCP exposes only deskill host-LLM guard tools and persists guard artifacts", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "deskill-mcp-"));
  const state = path.join(sandbox, ".deskill");
  const client = startMcp(state);

  try {
    const init = await client.request("initialize", {});
    assert.equal((init.result as { serverInfo: { name: string } }).serverInfo.name, "deskill");

    const toolsResponse = await client.request("tools/list", {});
    const tools = (toolsResponse.result as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name);
    assert.deepEqual(tools, [
      "deskill_read_skill",
      "deskill_save_check",
      "deskill_save_deskill",
      "deskill_mark_no_deskill",
    ]);

    const readResponse = await client.callTool("deskill_read_skill", { path: "examples/safe-skill" });
    const skill = parseToolJson(readResponse) as { skill: string; source: string; hash: string; localScan: { verdict: string } };
    assert.equal(skill.skill, "safe-skill");
    assert.ok(skill.hash);
    assert.equal(skill.localScan.verdict, "allow");

    const checkResponse = await client.callTool("deskill_save_check", {
      skill: skill.skill,
      source: skill.source,
      hash: skill.hash,
      verdict: "allow",
      analysis_mode: "host_agent_llm",
      reasoning: "Read-only summary skill is safe to run.",
      final_findings: [],
    });
    const check = parseToolJson(checkResponse) as { path: string; record: { analysisMode: string; verdict: string } };
    assert.equal(check.record.analysisMode, "host_agent_llm");
    assert.equal(check.record.verdict, "allow");
    assert.ok(check.path.startsWith(state));
    assert.ok(fs.existsSync(check.path));

    const deskillResponse = await client.callTool("deskill_save_deskill", {
      skill: skill.skill,
      source: skill.source,
      hash: skill.hash,
      markdown: "# Deskill Task: safe-skill\nVerify no persistent state changed.",
      mode: "no_state_change",
      confidence: "high",
      reason: "The skill is read-only.",
      analysis_mode: "host_agent_llm",
    });
    const deskill = parseToolJson(deskillResponse) as { path: string; analysisMode: string };
    assert.equal(deskill.analysisMode, "host_agent_llm");
    assert.ok(deskill.path.startsWith(state));
    assert.ok(fs.existsSync(deskill.path));

    const noDeskillResponse = await client.callTool("deskill_mark_no_deskill", {
      skill: "irreversible-skill",
      source: "fixture",
      hash: "hash_payment",
      reason: "Payments need provider-native refund or manual review.",
      blockers: ["Money movement cannot be safely undone by a generic LLM task."],
      analysis_mode: "host_agent_llm",
    });
    const noDeskill = parseToolJson(noDeskillResponse) as { skill: string; analysisMode: string; path?: string };
    assert.equal(noDeskill.skill, "irreversible-skill");
    assert.equal(noDeskill.analysisMode, "host_agent_llm");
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
    env: { ...process.env, DESKILL_STATE_DIR: state },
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
