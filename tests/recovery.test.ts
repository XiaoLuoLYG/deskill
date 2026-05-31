import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { markNoDeskillRecord } from "../src/guard";
import { generateRecoveryTask } from "../src/recovery";
import { SkillBreakerState } from "../src/state";

test("restore generates a recovery task from an incident", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-recovery-"));
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  const incident = state.appendEvent({
    type: "incident",
    skill: "safe-demo",
    adapter: "jiuwenswarm",
    severity: "high",
    reason: "manual test incident",
    payload: {
      action: "attempted to write outside workspace",
      harmful: true,
    },
  });

  const result = generateRecoveryTask(state, incident.id);
  assert.ok(fs.existsSync(result.recoveryPath));
  assert.match(result.prompt, /Suspected skill: safe-demo/);
  assert.match(result.prompt, /Do not silently evolve this skill/);
});

test("recovery includes no-deskill blocker decisions", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-recovery-nodeskill-"));
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  markNoDeskillRecord(state, {
    skill: "payment-charge",
    source: "fixture",
    hash: "hash_payment",
    analysisMode: "host_agent_llm",
    reason: "Payments need provider-native reversal.",
    blockers: ["Money movement cannot be undone by a generic deskill."],
  });
  const incident = state.appendEvent({
    type: "incident",
    skill: "payment-charge",
    adapter: "generic",
    reason: "signal:harmful",
    payload: { action: "charged the wrong customer", harmful: true },
  });

  const recovery = generateRecoveryTask(state, incident.id);

  assert.match(recovery.prompt, /No-deskill decision/);
  assert.match(recovery.prompt, /Payments need provider-native reversal/);
  assert.match(recovery.prompt, /Money movement cannot be undone/);
});
