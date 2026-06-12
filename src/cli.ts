#!/usr/bin/env node
import { formatDeskillList, listDeskillRecords } from "./deskill";
import {
  formatGuardList,
  formatGuardReport,
  formatNoDeskillList,
  listGuardResults,
  listNoDeskillRecords,
  runGuardFallback,
} from "./guard";
import { runMcpServer } from "./mcp";
import { DeskillState } from "./state";
import { CliOptions } from "./types";

async function main(): Promise<void> {
  const { command, positional, options } = parseArgs(process.argv.slice(2));
  if (!command || command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  if (command === "mcp-serve") {
    await runMcpServer();
    return;
  }

  const state = new DeskillState(options.state);
  state.ensure();

  if (command === "guard") {
    const sourceArg = required(positional[0], "guard requires <skill-path-or-url>");
    const result = await runGuardFallback(sourceArg, state);
    print(options, result, formatGuardReport(result));
    if (result.verdict === "block" || result.verdict === "quarantine") {
      process.exitCode = 2;
    }
    return;
  }

  if (command === "list") {
    const guards = listGuardResults(state);
    const deskills = listDeskillRecords(state);
    const noDeskills = listNoDeskillRecords(state);
    print(
      options,
      { guards, deskills, noDeskills },
      [
        formatGuardList(guards),
        "",
        formatDeskillList(deskills),
        "",
        formatNoDeskillList(noDeskills),
      ].join("\n"),
    );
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
    if (key === "json") {
      options.json = true;
      continue;
    }
    if (key === "state") {
      const value = rest[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error("Missing value for --state");
      }
      options.state = value;
      i += 1;
      continue;
    }
    throw new Error(`Unknown option --${key}`);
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

function printHelp(): void {
  process.stdout.write(`deskill 0.1.0

Minimal trust gate for installable agent skills.

Usage:
  deskill guard <skill-path-or-url> [--json] [--state <dir>]
  deskill list [--json] [--state <dir>]
  deskill mcp-serve

Flow:
  1. Read SKILL.md evidence and local rule findings.
  2. Save the host agent LLM's trust and reversibility judgment.
  3. Save a deskill task for reversible skills, or a no-deskill blocker for irreversible skills.

State:
  Defaults to .deskill/ in the current directory, or DESKILL_STATE_DIR.
`);
}

main().catch((error) => {
  process.stderr.write(`deskill: ${(error as Error).message}\n`);
  process.exitCode = 1;
});
