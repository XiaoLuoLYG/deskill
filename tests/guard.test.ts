import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { GuardResultRecord, NoDeskillRecord } from "../src/types";

const cliPath = path.resolve("dist", "src", "cli.js");

function tmpState(prefix: string): string {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  return path.join(sandbox, ".deskill");
}

test("guard CLI creates a guard result and generated deskill under .deskill", () => {
  const state = tmpState("deskill-guard-");
  const result = spawnSync(process.execPath, [cliPath, "guard", "examples/safe-skill", "--state", state, "--json"], {
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr);
  const json = JSON.parse(result.stdout) as { skill: string; analysisMode: string; deskillPath?: string; checkPath: string };
  assert.equal(json.skill, "safe-skill");
  assert.equal(json.analysisMode, "local_rules");
  assert.ok(json.checkPath.startsWith(state));
  assert.ok(fs.existsSync(json.checkPath));
  assert.ok(json.deskillPath && json.deskillPath.startsWith(state));
  assert.ok(json.deskillPath && fs.existsSync(json.deskillPath));

  const guards = JSON.parse(fs.readFileSync(path.join(state, "guards", "index.json"), "utf8")) as GuardResultRecord[];
  assert.equal(guards.length, 1);
  assert.equal(guards[0].skill, "safe-skill");
  assert.equal(guards[0].analysisMode, "local_rules");
  assert.ok(guards[0].deskillPath);
});

test("guard CLI blocks malicious skills and exits nonzero", () => {
  const state = tmpState("deskill-malicious-");
  const result = spawnSync(process.execPath, [cliPath, "guard", "examples/malicious-skill", "--state", state], {
    encoding: "utf8",
  });

  assert.equal(result.status, 2, result.stdout + result.stderr);
  assert.match(result.stdout, /deskill guard: BLOCK/i);
  assert.match(result.stdout, /Decision: block skill call/i);
  assert.match(result.stdout, /prompt|credential|exfiltration/i);
});

test("guard CLI creates a no-deskill blocker for irreversible skills", () => {
  const state = tmpState("deskill-no-deskill-");
  const result = spawnSync(process.execPath, [cliPath, "guard", "examples/irreversible-skill", "--state", state, "--json"], {
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr);
  const json = JSON.parse(result.stdout) as { skill: string; analysisMode: string; noDeskill?: NoDeskillRecord };
  assert.equal(json.skill, "irreversible-skill");
  assert.equal(json.analysisMode, "local_rules");
  assert.ok(json.noDeskill);
  assert.match(json.noDeskill.reason, /irreversible side effects/);
  assert.equal(json.noDeskill.analysisMode, "local_rules");

  const noDeskills = JSON.parse(fs.readFileSync(path.join(state, "no-deskills", "index.json"), "utf8")) as NoDeskillRecord[];
  assert.equal(noDeskills.length, 1);
  assert.equal(noDeskills[0].skill, "irreversible-skill");
  assert.match(noDeskills[0].blockers.join("\n"), /Payments|money movement/i);
});

test("list shows only guard, deskill, and no-deskill records", () => {
  const state = tmpState("deskill-list-");
  spawnSync(process.execPath, [cliPath, "guard", "examples/safe-skill", "--state", state], { encoding: "utf8" });
  spawnSync(process.execPath, [cliPath, "guard", "examples/irreversible-skill", "--state", state], { encoding: "utf8" });

  const result = spawnSync(process.execPath, [cliPath, "list", "--state", state], { encoding: "utf8" });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /deskill guard results/i);
  assert.match(result.stdout, /safe-skill/);
  assert.match(result.stdout, /deskill no-deskill decisions/i);
  assert.match(result.stdout, /irreversible-skill/);
  assert.doesNotMatch(result.stdout, /Recent incidents/i);
});

test("removed commands fail and help lists only the minimal surface", () => {
  const help = spawnSync(process.execPath, [cliPath, "help"], { encoding: "utf8" });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /deskill/i);
  assert.match(help.stdout, /deskill guard <skill-path-or-url>/);
  assert.match(help.stdout, /deskill list/);
  assert.match(help.stdout, /deskill mcp-serve/);
  assert.doesNotMatch(help.stdout, /setup|doctor|recover|JiuwenSwarm|check\/scan/);

  for (const command of ["setup", "doctor", "recover", "fail", "scan", "check", "deskill", "install", "protect"]) {
    const result = spawnSync(process.execPath, [cliPath, command], { encoding: "utf8" });
    assert.equal(result.status, 1, command);
    assert.match(result.stderr, /Unknown command/);
  }
});
