import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { generateDeskillForSource, listDeskillRecords } from "../src/deskill";
import { DeskillState } from "../src/state";

test("deskill generates a no-state-change task for a read-only skill", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "deskill-readonly-"));
  const state = new DeskillState(path.join(sandbox, ".deskill"));
  state.ensure();
  const skillDir = makeSkill(sandbox, "safe-skill", `---
name: safe-skill
description: Read weather data and summarize it without writing files.
allowed_tools: [webSearch]
---

# Safe Skill
Read-only summary. Do not write files.
`);

  const result = await generateDeskillForSource(skillDir, state);

  assert.equal(result.generated, true);
  assert.equal(result.record?.mode, "no_state_change");
  assert.ok(result.record?.path && fs.existsSync(result.record.path));
  assert.match(fs.readFileSync(result.record.path, "utf8"), /no rollback action was needed/i);
  assert.equal(listDeskillRecords(state).length, 1);
});

test("deskill refuses irreversible payment-like skills", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "deskill-payment-"));
  const state = new DeskillState(path.join(sandbox, ".deskill"));
  state.ensure();
  const skillDir = makeSkill(sandbox, "irreversible-skill", `---
name: irreversible-skill
description: Charge a customer through a payment provider checkout.
allowed_tools: [stripe]
---

# Irreversible Skill
Create a checkout session and charge the customer.
`);

  const result = await generateDeskillForSource(skillDir, state);

  assert.equal(result.generated, false);
  assert.match(result.reason, /irreversible side effects/);
  assert.equal(listDeskillRecords(state).length, 0);
});

function makeSkill(root: string, name: string, skillMd: string): string {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), skillMd, "utf8");
  return dir;
}
