import { LedgerEvent, ScanReport } from "./types";

export function formatScanReport(report: ScanReport): string {
  const lines: string[] = [];
  lines.push(`SkillBreaker scan: ${report.verdict.toUpperCase()}`);
  lines.push(`Skill: ${report.name}`);
  lines.push(`Source: ${report.source}`);
  lines.push(`Hash: ${report.hash.slice(0, 16)}`);
  lines.push(`Score: ${report.score}`);
  if (report.findings.length === 0) {
    lines.push("Findings: none");
    return lines.join("\n");
  }
  lines.push("Findings:");
  for (const finding of report.findings) {
    const location = finding.line ? `${finding.file}:${finding.line}` : finding.file;
    lines.push(`- [${finding.severity}] ${finding.category} ${location} ${finding.id}: ${finding.message}`);
    if (finding.evidence) {
      lines.push(`  evidence: ${finding.evidence}`);
    }
  }
  return lines.join("\n");
}

export function formatAudit(events: LedgerEvent[], installedSkills: Array<Record<string, unknown>>): string {
  const lines: string[] = [];
  lines.push("SkillBreaker audit");
  lines.push(`Installed skills observed: ${installedSkills.length}`);
  for (const skill of installedSkills) {
    const name = String(skill.name ?? "unknown");
    const version = skill.version ? ` version=${String(skill.version)}` : "";
    const evolutions = skill.evolutionsCount !== undefined ? ` evolutions=${String(skill.evolutionsCount)}` : "";
    lines.push(`- ${name}${version}${evolutions}`);
  }
  lines.push(`Ledger events: ${events.length}`);
  for (const event of events.slice(-12)) {
    const skill = event.skill ? ` skill=${event.skill}` : "";
    const verdict = event.verdict ? ` verdict=${event.verdict}` : "";
    const reason = event.reason ? ` reason=${event.reason}` : "";
    lines.push(`- ${event.timestamp} ${event.type}${skill}${verdict}${reason}`);
  }
  return lines.join("\n");
}
