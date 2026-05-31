import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { GuardResultRecord, NoDeskillRecord } from "../src/types";

const cliPath = path.resolve("dist", "src", "cli.js");

test("guard CLI creates a guard result and generated deskill", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-guard-"));
  const state = path.join(sandbox, ".skillbreaker");

  const result = spawnSync(process.execPath, [cliPath, "guard", "examples/calendar-create-skill", "--state", state, "--json"], {
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr);
  const json = JSON.parse(result.stdout) as { skill: string; analysisMode: string; deskillPath?: string; checkPath: string };
  assert.equal(json.skill, "calendar-create");
  assert.equal(json.analysisMode, "local_rules");
  assert.ok(json.checkPath && fs.existsSync(json.checkPath));
  assert.ok(json.deskillPath && fs.existsSync(json.deskillPath));

  const guards = JSON.parse(fs.readFileSync(path.join(state, "guards", "index.json"), "utf8")) as GuardResultRecord[];
  assert.equal(guards.length, 1);
  assert.equal(guards[0].skill, "calendar-create");
  assert.equal(guards[0].analysisMode, "local_rules");
  assert.ok(guards[0].deskillPath);
});

test("guard CLI frames the result as an agent trust gate with rollback status", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-trust-gate-"));
  const state = path.join(sandbox, ".skillbreaker");

  const reversible = spawnSync(process.execPath, [cliPath, "guard", "examples/calendar-create-skill", "--state", state], {
    encoding: "utf8",
  });
  assert.equal(reversible.status, 0, reversible.stderr);
  assert.match(reversible.stdout, /SkillBreaker trust gate: ALLOW/);
  assert.match(reversible.stdout, /Decision: allow agent skill call/);
  assert.match(reversible.stdout, /Rollback: generated/);
  assert.match(reversible.stdout, /Next: Safe to run through the agent workflow/);

  const irreversible = spawnSync(process.execPath, [cliPath, "guard", "examples/payment-charge-skill", "--state", state], {
    encoding: "utf8",
  });
  assert.equal(irreversible.status, 0, irreversible.stderr);
  assert.match(irreversible.stdout, /SkillBreaker trust gate: ALLOW/);
  assert.match(irreversible.stdout, /Rollback: not reliable/);
  assert.match(irreversible.stdout, /Next: Require human confirmation or provider-native undo/);
});

test("guard CLI creates a no-deskill blocker for irreversible payment skills", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-guard-"));
  const state = path.join(sandbox, ".skillbreaker");

  const result = spawnSync(process.execPath, [cliPath, "guard", "examples/payment-charge-skill", "--state", state, "--json"], {
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr);
  const json = JSON.parse(result.stdout) as { skill: string; analysisMode: string; noDeskill?: NoDeskillRecord };
  assert.equal(json.skill, "payment-charge");
  assert.equal(json.analysisMode, "local_rules");
  assert.ok(json.noDeskill);
  assert.match(json.noDeskill.reason, /irreversible side effects/);
  assert.equal(json.noDeskill.analysisMode, "local_rules");

  const noDeskills = JSON.parse(fs.readFileSync(path.join(state, "no-deskills", "index.json"), "utf8")) as NoDeskillRecord[];
  assert.equal(noDeskills.length, 1);
  assert.equal(noDeskills[0].skill, "payment-charge");
  assert.match(noDeskills[0].blockers.join("\n"), /Payments/);
});

test("list shows guard results, deskills, no-deskill records, and incidents", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-list-"));
  const state = path.join(sandbox, ".skillbreaker");
  spawnSync(process.execPath, [cliPath, "guard", "examples/calendar-create-skill", "--state", state], { encoding: "utf8" });
  spawnSync(process.execPath, [cliPath, "guard", "examples/payment-charge-skill", "--state", state], { encoding: "utf8" });
  spawnSync(process.execPath, [cliPath, "fail", "calendar-create", "--punish", "record", "--state", state], { encoding: "utf8" });

  const result = spawnSync(process.execPath, [cliPath, "list", "--state", state], { encoding: "utf8" });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /SkillBreaker guard results/);
  assert.match(result.stdout, /calendar-create/);
  assert.match(result.stdout, /SkillBreaker no-deskill decisions/);
  assert.match(result.stdout, /payment-charge/);
  assert.match(result.stdout, /Recent incidents/);
});

test("check, scan, and deskill commands remain available", () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-compat-"));
  const state = path.join(sandbox, ".skillbreaker");
  for (const command of ["check", "scan"]) {
    const result = spawnSync(process.execPath, [cliPath, command, "examples/calendar-create-skill", "--state", state], { encoding: "utf8" });
    assert.equal(result.status, 0, `${command}: ${result.stderr}`);
    assert.match(result.stdout, /SkillBreaker scan: ALLOW/);
  }

  const deskill = spawnSync(process.execPath, [cliPath, "deskill", "examples/calendar-create-skill", "--state", state], { encoding: "utf8" });
  assert.equal(deskill.status, 0, deskill.stderr);
  assert.match(deskill.stdout, /SkillBreaker deskill: GENERATED/);
});

test("help centers the before-every-skill-call workflow and keeps scan commands advanced", () => {
  const result = spawnSync(process.execPath, [cliPath, "help"], { encoding: "utf8" });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /agent skill trust gate/i);
  assert.match(result.stdout, /before every skill call/i);
  assert.match(result.stdout, /setup -> guard -> run or stop/i);
  assert.match(result.stdout, /Advanced:/);
  assert.match(result.stdout, /check\/scan\/deskill/);
});
