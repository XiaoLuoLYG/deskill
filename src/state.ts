import path from "node:path";
import { LedgerEvent } from "./types";
import { appendJsonLine, ensureDir, expandHome, makeId, nowIso, readJsonLines } from "./utils";

export class DeskillState {
  readonly root: string;
  readonly ledgerPath: string;
  readonly deskillDir: string;
  readonly deskillIndexPath: string;
  readonly guardDir: string;
  readonly guardIndexPath: string;
  readonly noDeskillDir: string;
  readonly noDeskillIndexPath: string;

  constructor(root?: string) {
    this.root = path.resolve(expandHome(root || process.env.DESKILL_STATE_DIR || path.join(process.cwd(), ".deskill")));
    this.ledgerPath = path.join(this.root, "ledger.jsonl");
    this.deskillDir = path.join(this.root, "deskills");
    this.deskillIndexPath = path.join(this.deskillDir, "index.json");
    this.guardDir = path.join(this.root, "guards");
    this.guardIndexPath = path.join(this.guardDir, "index.json");
    this.noDeskillDir = path.join(this.root, "no-deskills");
    this.noDeskillIndexPath = path.join(this.noDeskillDir, "index.json");
  }

  ensure(): void {
    ensureDir(this.root);
    ensureDir(this.deskillDir);
    ensureDir(this.guardDir);
    ensureDir(this.noDeskillDir);
  }

  appendEvent(event: Omit<LedgerEvent, "id" | "timestamp"> & { id?: string; timestamp?: string }): LedgerEvent {
    const fullEvent: LedgerEvent = {
      id: event.id || makeId(event.type),
      timestamp: event.timestamp || nowIso(),
      ...event,
    };
    appendJsonLine(this.ledgerPath, fullEvent);
    return fullEvent;
  }

  readEvents(): LedgerEvent[] {
    return readJsonLines<LedgerEvent>(this.ledgerPath);
  }
}
