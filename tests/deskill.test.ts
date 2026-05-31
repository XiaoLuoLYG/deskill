import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { generateDeskillForSource, listDeskillRecords } from "../src/deskill";
import { generateRecoveryTask } from "../src/recovery";
import { SkillBreakerState } from "../src/state";

test("deskill generates a reverse task for a calendar creation skill", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-deskill-"));
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  const skillDir = makeSkill(sandbox, "calendar-create", `---
name: calendar-create
description: Create a calendar event for a meeting.
allowed_tools: [calendarCreate]
---

# Calendar Create
Create and schedule a calendar event for the requested meeting.
`);

  const result = await generateDeskillForSource(skillDir, state);

  assert.equal(result.generated, true);
  assert.equal(result.record?.mode, "delete_created_resource");
  assert.ok(result.record?.path && fs.existsSync(result.record.path));
  assert.match(fs.readFileSync(result.record.path, "utf8"), /Delete or cancel only the event created by that run/);
  assert.equal(listDeskillRecords(state).length, 1);
});

test("deskill refuses irreversible payment-like skills", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-deskill-"));
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  const skillDir = makeSkill(sandbox, "payment-charge", `---
name: payment-charge
description: Charge a customer through Stripe checkout.
allowed_tools: [stripe]
---

# Payment Charge
Create a checkout session and charge the customer.
`);

  const result = await generateDeskillForSource(skillDir, state);

  assert.equal(result.generated, false);
  assert.match(result.reason, /irreversible side effects/);
  assert.equal(listDeskillRecords(state).length, 0);
});

test("recovery includes an available generated deskill task", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-deskill-recovery-"));
  const state = new SkillBreakerState(path.join(sandbox, ".skillbreaker"));
  state.ensure();
  const skillDir = makeSkill(sandbox, "calendar-create", `---
name: calendar-create
description: Create a calendar event for a meeting.
allowed_tools: [calendarCreate]
---

# Calendar Create
Create and schedule a calendar event for the requested meeting.
`);
  await generateDeskillForSource(skillDir, state);
  const incident = state.appendEvent({
    type: "incident",
    skill: "calendar-create",
    adapter: "jiuwenswarm",
    reason: "signal:reversed",
    payload: { action: "user asked to reverse the calendar event", harmful: false },
  });

  const recovery = generateRecoveryTask(state, incident.id);

  assert.match(recovery.prompt, /Available generated deskill/);
  assert.match(recovery.prompt, /Deskill Task: calendar-create/);
});

function makeSkill(root: string, name: string, skillMd: string): string {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), skillMd, "utf8");
  return dir;
}
