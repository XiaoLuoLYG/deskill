import path from "node:path";
import { DenylistEntry, LedgerEvent, Registry, RegistryEntry } from "./types";
import { appendJsonLine, ensureDir, expandHome, makeId, nowIso, readJsonFile, readJsonLines, writeJsonFile } from "./utils";

export class SkillBreakerState {
  readonly root: string;
  readonly registryPath: string;
  readonly ledgerPath: string;
  readonly quarantineDir: string;
  readonly recoveryDir: string;
  readonly deskillDir: string;
  readonly deskillIndexPath: string;
  readonly guardDir: string;
  readonly guardIndexPath: string;
  readonly noDeskillDir: string;
  readonly noDeskillIndexPath: string;

  constructor(root?: string) {
    this.root = path.resolve(expandHome(root || process.env.SKILLBREAKER_STATE_DIR || path.join(process.cwd(), ".skillbreaker")));
    this.registryPath = path.join(this.root, "registry.json");
    this.ledgerPath = path.join(this.root, "ledger.jsonl");
    this.quarantineDir = path.join(this.root, "quarantine");
    this.recoveryDir = path.join(this.root, "recovery");
    this.deskillDir = path.join(this.root, "deskills");
    this.deskillIndexPath = path.join(this.deskillDir, "index.json");
    this.guardDir = path.join(this.root, "guards");
    this.guardIndexPath = path.join(this.guardDir, "index.json");
    this.noDeskillDir = path.join(this.root, "no-deskills");
    this.noDeskillIndexPath = path.join(this.noDeskillDir, "index.json");
  }

  ensure(): void {
    ensureDir(this.root);
    ensureDir(this.quarantineDir);
    ensureDir(this.recoveryDir);
    ensureDir(this.deskillDir);
    ensureDir(this.guardDir);
    ensureDir(this.noDeskillDir);
    if (!this.loadRegistry()) {
      this.saveRegistry({ version: 1, skills: {}, denylist: [] });
    }
  }

  loadRegistry(): Registry {
    return readJsonFile<Registry>(this.registryPath, { version: 1, skills: {}, denylist: [] });
  }

  saveRegistry(registry: Registry): void {
    writeJsonFile(this.registryPath, registry);
  }

  upsertSkill(entry: RegistryEntry): void {
    const registry = this.loadRegistry();
    registry.skills[entry.name] = entry;
    this.saveRegistry(registry);
  }

  updateSkill(name: string, patch: Partial<RegistryEntry>): RegistryEntry {
    const registry = this.loadRegistry();
    const current = registry.skills[name];
    if (!current) {
      throw new Error(`No registry entry for skill: ${name}`);
    }
    const next = { ...current, ...patch, updatedAt: nowIso() };
    registry.skills[name] = next;
    this.saveRegistry(registry);
    return next;
  }

  addDenylist(entry: Omit<DenylistEntry, "createdAt">): void {
    const registry = this.loadRegistry();
    registry.denylist.push({ ...entry, createdAt: nowIso() });
    this.saveRegistry(registry);
  }

  isDenied(name: string, source: string, hash: string): DenylistEntry | undefined {
    const registry = this.loadRegistry();
    return registry.denylist.find((entry) => {
      if (entry.type === "name") return entry.value === name;
      if (entry.type === "source") return entry.value === source;
      return entry.value === hash;
    });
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

  findEvent(id: string): LedgerEvent | undefined {
    return this.readEvents().find((event) => event.id === id || event.payload?.incidentId === id);
  }
}
