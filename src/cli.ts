#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { protectJiuwenSwarm, installJiuwenSkill, listJiuwenSkills, quarantineJiuwenSkill, writeJiuwenEvolutionSuggestion } from "./adapters/jiuwenswarm";
import { formatDeskillList, formatDeskillResult, generateDeskillForSource, listDeskillRecords } from "./deskill";
import { formatDoctorReport, isDoctorOk, runDoctor } from "./doctor";
import { connectAgentHosts, formatAgentHosts, formatIntegrationResults, formatManualChecks, listAgentHosts, listManualChecks, parseAgentList } from "./integrations";
import { runMcpServer } from "./mcp";
import { formatReadiness, isReadinessOk, runReadinessCheck } from "./readiness";
import { formatAudit, formatScanReport } from "./report";
import { generateRecoveryTask } from "./recovery";
import { scanSkillSource } from "./scanner";
import { resolveSkillSource } from "./skillSource";
import { SkillBreakerState } from "./state";
import { CliOptions, RegistryEntry, Severity } from "./types";
import { nowIso, sanitizeName } from "./utils";
import {
  failureInputFromCli,
  formatFailureSignal,
  formatGuardList,
  formatGuardReport,
  formatNoDeskillList,
  listGuardResults,
  listNoDeskillRecords,
  recordFailureSignal,
  runGuardFallback,
} from "./guard";

async function main(): Promise<void> {
  const { command, positional, options } = parseArgs(process.argv.slice(2));
  if (!command) {
    if (process.stdin.isTTY && process.stdout.isTTY) {
      await runInteractiveGuide(options);
    } else {
      printHelp();
    }
    return;
  }
  if (command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  if (command === "start" || command === "guide" || command === "wizard") {
    await runInteractiveGuide(options);
    return;
  }

  if (command === "mcp-serve") {
    await runMcpServer();
    return;
  }

  if (command === "agents" || command === "hosts") {
    const hosts = listAgentHosts();
    print(options, { hosts }, formatAgentHosts(hosts));
    return;
  }

  if (command === "manual-checks" || command === "manual") {
    const checks = listManualChecks();
    print(options, { checks }, formatManualChecks(checks));
    return;
  }

  if (command === "readiness" || command === "doctor-clients") {
    const clients = runReadinessCheck(options.agents);
    print(options, { clients }, formatReadiness(clients));
    if (options.requireRealClients && !isReadinessOk(clients)) {
      process.exitCode = 2;
    }
    return;
  }

  const state = new SkillBreakerState(options.state);
  state.ensure();

  if (command === "setup") {
    if (!options.agents?.length) {
      options.all = true;
    }
    if (!options.noVerify) {
      options.verify = true;
    }
  }

  if (command === "init" || command === "connect" || command === "setup") {
    const results = connectAgentHosts(state, options);
    if (options.verify) {
      const report = await runDoctor(options);
      print(
        options,
        { integration: results, doctor: report },
        `${formatIntegrationResults(results)}\n\n${formatDoctorReport(report)}`,
      );
      if (!isDoctorOk(report)) {
        process.exitCode = 2;
      }
    } else {
      print(options, results, formatIntegrationResults(results));
    }
    return;
  }

  if (command === "doctor") {
    const report = await runDoctor(options);
    print(options, report, formatDoctorReport(report));
    if (!isDoctorOk(report)) {
      process.exitCode = 2;
    }
    return;
  }

  if (command === "guard") {
    const sourceArg = required(positional[0], "guard requires <path|url>");
    const result = await runGuardFallback(sourceArg, state);
    print(options, result, formatGuardReport(result));
    if (result.verdict === "block") {
      process.exitCode = 2;
    }
    return;
  }

  if (command === "scan" || command === "check") {
    const sourceArg = required(positional[0], `${command} requires <path|url>`);
    const source = await resolveSkillSource(sourceArg);
    const report = scanSkillSource(source);
    state.appendEvent({
      type: "scan",
      skill: report.name,
      adapter: options.adapter || "generic",
      source: report.source,
      hash: report.hash,
      verdict: report.verdict,
      payload: { score: report.score, findings: report.findings },
    });
    print(options, report, formatScanReport(report));
    if (report.verdict === "block") {
      process.exitCode = 2;
    }
    return;
  }

  if (command === "deskill") {
    const sourceArg = required(positional[0], "deskill requires <path|url>");
    const result = await generateDeskillForSource(sourceArg, state);
    print(options, result, formatDeskillResult(result));
    if (!result.generated) {
      process.exitCode = 2;
    }
    return;
  }

  if (command === "list") {
    const guards = listGuardResults(state);
    const deskills = listDeskillRecords(state);
    const noDeskills = listNoDeskillRecords(state);
    const incidents = state.readEvents().filter((event) => event.type === "incident").slice(-12);
    print(
      options,
      { guards, deskills, noDeskills, incidents },
      [
        formatGuardList(guards),
        "",
        formatDeskillList(deskills),
        "",
        formatNoDeskillList(noDeskills),
        "",
        "Recent incidents",
        incidents.length ? incidents.map((event) => `- ${event.id} skill=${event.skill || "unknown"} reason=${event.reason || ""}`).join("\n") : "none",
      ].join("\n"),
    );
    return;
  }

  if (command === "install") {
    const sourceArg = required(positional[0], "install requires <path|url>");
    const adapter = options.adapter || "jiuwenswarm";
    const source = await resolveSkillSource(sourceArg);
    const report = scanSkillSource(source);
    const denied = state.isDenied(report.name, report.source, report.hash);
    if (denied) {
      state.appendEvent({
        type: "install_blocked",
        skill: report.name,
        adapter,
        source: report.source,
        hash: report.hash,
        verdict: "block",
        reason: `denylist ${denied.type}:${denied.value}`,
      });
      throw new Error(`Install blocked by denylist: ${denied.reason}`);
    }
    if (report.verdict === "block" || (report.verdict === "review" && !options.allowReview)) {
      state.upsertSkill(registryEntryFromReport(report, adapter, report.verdict === "review" ? "review" : "blocked", options.workspace));
      state.appendEvent({
        type: "install_blocked",
        skill: report.name,
        adapter,
        source: report.source,
        hash: report.hash,
        verdict: report.verdict,
        reason: report.verdict === "review" ? "review verdict requires --allow-review" : "blocked by scanner",
        payload: { findings: report.findings },
      });
      print(options, report, formatScanReport(report));
      process.exitCode = 2;
      return;
    }
    if (adapter !== "jiuwenswarm") {
      throw new Error(`Unsupported install adapter: ${adapter}`);
    }
    const installedPath = installJiuwenSkill(source, report, state, options);
    print(options, { report, installedPath }, `${formatScanReport(report)}\nInstalled to: ${installedPath}`);
    return;
  }

  if (command === "protect") {
    const adapter = options.adapter || "jiuwenswarm";
    if (adapter !== "jiuwenswarm") {
      throw new Error(`Unsupported protect adapter: ${adapter}`);
    }
    const result = protectJiuwenSwarm(state, options);
    const text = [
      `SkillBreaker protect: ${result.changed ? "updated" : "already configured"}`,
      `Config: ${result.configPath}`,
      ...result.warnings.map((warning) => `Warning: ${warning}`),
    ].join("\n");
    print(options, result, text);
    return;
  }

  if (command === "audit") {
    const adapter = options.adapter || "jiuwenswarm";
    const events = state.readEvents();
    const installedSkills = adapter === "jiuwenswarm" ? listJiuwenSkills(options.workspace) : [];
    state.appendEvent({
      type: "audit",
      adapter,
      payload: { installedSkills: installedSkills.length },
    });
    print(options, { events, installedSkills }, formatAudit(events, installedSkills as unknown as Array<Record<string, unknown>>));
    return;
  }

  if (command === "quarantine" || command === "disable") {
    const skillName = required(positional[0], `${command} requires <skill>`);
    const adapter = options.adapter || "jiuwenswarm";
    if (adapter !== "jiuwenswarm") {
      throw new Error(`Unsupported quarantine adapter: ${adapter}`);
    }
    const quarantinePath = quarantineJiuwenSkill(skillName, state, options);
    print(options, { skill: skillName, quarantinePath }, `Quarantined ${sanitizeName(skillName)}\nEvidence preserved at: ${quarantinePath}`);
    return;
  }

  if (command === "restore" || command === "recover") {
    const incidentId = required(positional[0], `${command} requires <incident-id>`);
    const result = generateRecoveryTask(state, incidentId);
    if (options.writeEvolution && result.incident.adapter === "jiuwenswarm" && result.incident.skill) {
      const evolutionPath = writeJiuwenEvolutionSuggestion(options.workspace, result.incident.skill, result.incident.id, result.prompt);
      state.appendEvent({
        type: "restore",
        skill: result.incident.skill,
        adapter: "jiuwenswarm",
        reason: "wrote JiuwenSwarm evolutions.json suggestion",
        payload: { incidentId: result.incident.id, evolutionPath },
      });
    }
    print(options, result, `Recovery task written: ${result.recoveryPath}`);
    return;
  }

  if (command === "record-incident" || command === "fail") {
    const skillName = sanitizeName(required(positional[0], `${command} requires <skill>`));
    if (command === "record-incident" && !options.punish) {
      options.punish = "record";
    }
    const result = recordFailureSignal(state, failureInputFromCli(skillName, options));
    print(options, result, formatFailureSignal(result));
    return;
  }

  if (command === "ban") {
    const skillName = sanitizeName(required(positional[0], "ban requires <skill>"));
    const registry = state.loadRegistry();
    const entry = registry.skills[skillName];
    state.addDenylist({ type: "name", value: skillName, reason: options.reason || "manual ban" });
    if (entry) {
      state.updateSkill(skillName, { status: "banned" });
    }
    state.appendEvent({
      type: "ban",
      skill: skillName,
      adapter: options.adapter || entry?.adapter || "generic",
      reason: options.reason || "manual ban",
    });
    print(options, { skill: skillName }, `Banned ${skillName}`);
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

function parseArgs(args: string[]): { command?: string; positional: string[]; options: CliOptions } {
  const [command, ...rest] = args;
  const positional: string[] = [];
  const options: CliOptions = {};

  for (let i = 0; i < rest.length; i += 1) {
    const item = rest[i];
    if (!item.startsWith("--")) {
      positional.push(item);
      continue;
    }
    const key = item.slice(2);
    if (key === "json") options.json = true;
    else if (key === "force") options.force = true;
    else if (key === "allow-review") options.allowReview = true;
    else if (key === "write-evolution") options.writeEvolution = true;
    else if (key === "harmful") options.harmful = true;
    else if (key === "not-harmful") options.harmful = false;
    else if (key === "all") options.all = true;
    else if (key === "skip-instructions") options.skipInstructions = true;
    else if (key === "skip-guard-skill") options.skipGuardSkill = true;
    else if (key === "verify") options.verify = true;
    else if (key === "no-verify") options.noVerify = true;
    else if (key === "real-clients") options.realClients = true;
    else if (key === "require-real-clients" || key === "strict-real-clients") {
      options.realClients = true;
      options.requireRealClients = true;
    }
    else {
      const value = rest[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error(`Missing value for --${key}`);
      }
      i += 1;
      if (key === "adapter") options.adapter = value;
      else if (key === "workspace") options.workspace = value;
      else if (key === "state") options.state = value;
      else if (key === "config") options.config = value;
      else if (key === "project") options.project = value;
      else if (key === "agents") options.agents = parseAgentList(value);
      else if (key === "launcher") {
        if (value !== "npx" && value !== "local") {
          throw new Error("--launcher must be npx or local");
        }
        options.launcher = value;
      }
      else if (key === "package-spec") options.packageSpec = value;
      else if (key === "scope") {
        if (value !== "project" && value !== "user") {
          throw new Error("--scope must be project or user");
        }
        options.scope = value;
      }
      else if (key === "reason") options.reason = value;
      else if (key === "action") options.action = value;
      else if (key === "signal") options.signal = value;
      else if (key === "punish") options.punish = value;
      else if (key === "severity") options.severity = value as Severity;
      else throw new Error(`Unknown option --${key}`);
    }
  }

  return { command, positional, options };
}

function required(value: string | undefined, message: string): string {
  if (!value) {
    throw new Error(message);
  }
  return value;
}

function print(options: CliOptions, jsonValue: unknown, text: string): void {
  if (options.json) {
    process.stdout.write(`${JSON.stringify(jsonValue, null, 2)}\n`);
  } else {
    process.stdout.write(`${text}\n`);
  }
}

function registryEntryFromReport(
  report: ReturnType<typeof scanSkillSource>,
  adapter: string,
  status: RegistryEntry["status"],
  workspace?: string,
): RegistryEntry {
  return {
    name: report.name,
    source: report.source,
    adapter,
    hash: report.hash,
    version: report.metadata.version ? String(report.metadata.version) : undefined,
    author: report.metadata.author ? String(report.metadata.author) : undefined,
    verdict: report.verdict,
    status,
    workspace,
    updatedAt: nowIso(),
  };
}

async function runInteractiveGuide(options: CliOptions): Promise<void> {
  const rl = createInterface({ input, output });
  try {
    process.stdout.write("SkillBreaker quick guide\n");
    process.stdout.write("1) setup agents\n2) guard a skill call\n3) check only\n4) generate a recovery/deskill task only\n5) report a failed skill\n6) list results\n");
    const choice = (await rl.question("Choose 1-6: ")).trim();
    const state = new SkillBreakerState(options.state);
    state.ensure();

    if (choice === "1") {
      const agents = (await rl.question("Agents comma-list, or Enter for all: ")).trim();
      const setupOptions: CliOptions = { ...options, all: !agents, verify: true };
      if (agents) {
        setupOptions.agents = parseAgentList(agents);
      }
      const results = connectAgentHosts(state, setupOptions);
      const report = await runDoctor(setupOptions);
      process.stdout.write(`${formatIntegrationResults(results)}\n\n${formatDoctorReport(report)}\n`);
      if (!isDoctorOk(report)) {
        process.exitCode = 2;
      }
      return;
    }

    if (choice === "2") {
      const skillPath = (await rl.question("Skill path or URL: ")).trim();
      if (!skillPath) throw new Error("A skill path or URL is required.");
      const result = await runGuardFallback(skillPath, state);
      process.stdout.write(`${formatGuardReport(result)}\n`);
      if (result.verdict === "block") process.exitCode = 2;
      return;
    }

    if (choice === "3") {
      const skillPath = (await rl.question("Skill path or URL: ")).trim();
      if (!skillPath) throw new Error("A skill path or URL is required.");
      const source = await resolveSkillSource(skillPath);
      const report = scanSkillSource(source);
      state.appendEvent({ type: "scan", skill: report.name, source: report.source, hash: report.hash, verdict: report.verdict, payload: { score: report.score, findings: report.findings } });
      process.stdout.write(`${formatScanReport(report)}\n`);
      if (report.verdict === "block") process.exitCode = 2;
      return;
    }

    if (choice === "4") {
      const skillPath = (await rl.question("Skill path or URL: ")).trim();
      if (!skillPath) throw new Error("A skill path or URL is required.");
      const result = await generateDeskillForSource(skillPath, state);
      process.stdout.write(`${formatDeskillResult(result)}\n`);
      if (!result.generated) process.exitCode = 2;
      return;
    }

    if (choice === "5") {
      const skill = sanitizeName((await rl.question("Skill name: ")).trim());
      if (!skill) throw new Error("A skill name is required.");
      const signal = (await rl.question("Signal (failed/reversed/harmful), default failed: ")).trim() || "failed";
      const punish = (await rl.question("Punishment (disable/ban/record), default disable: ")).trim() || "disable";
      const result = recordFailureSignal(state, failureInputFromCli(skill, { ...options, signal, punish }));
      process.stdout.write(`${formatFailureSignal(result)}\n`);
      return;
    }

    if (choice === "6") {
      process.stdout.write(`${formatGuardList(listGuardResults(state))}\n\n${formatDeskillList(listDeskillRecords(state))}\n\n${formatNoDeskillList(listNoDeskillRecords(state))}\n`);
      return;
    }

    printHelp();
  } finally {
    rl.close();
  }
}

function printHelp(): void {
  process.stdout.write(`SkillBreaker 0.1.0

Agent skill trust gate: before every skill call, decide whether the agent may run it and whether the action can be recovered.

Usage:
  skillbreaker setup [--agents <list>] [--project <dir>] [--launcher npx|local]
  skillbreaker guard <skill-path-or-url> [--json]
  skillbreaker fail <skill> [--signal failed|reversed|harmful] [--punish disable|ban|record]
  skillbreaker recover <incident-id>
  skillbreaker list [--json]
  skillbreaker start

Core flow:
  setup -> guard -> run or stop

For agents:
  skillbreaker setup
  # Codex, Claude Code, Cursor, Gemini CLI, and other MCP-capable CLIs call SkillBreaker before each SKILL.md/MCP package/tool-skill invocation.

CLI fallback:
  skillbreaker guard ./my-skill

Modes:
  host_agent_llm: agent host reads local evidence, judges risk/reversibility, and saves the decision.
  local_rules: CLI fallback; deterministic scan plus rollback/no-rollback artifact.

Advanced:
  check/scan/deskill, init/connect, install/protect/audit/quarantine/ban,
  agents/readiness/doctor/manual-checks, mcp-serve

State:
  Defaults to .skillbreaker/ in the current directory, or SKILLBREAKER_STATE_DIR.
`);
}

main().catch((error) => {
  process.stderr.write(`skillbreaker: ${(error as Error).message}\n`);
  process.exitCode = 1;
});
