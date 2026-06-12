import { Finding } from "./types";

export function formatFindingLines(findings: Finding[]): string[] {
  if (findings.length === 0) {
    return ["Findings: none"];
  }

  const lines = ["Findings:"];
  for (const finding of findings) {
    const location = finding.line ? `${finding.file}:${finding.line}` : finding.file;
    lines.push(`- [${finding.severity}] ${finding.category} ${location}: ${finding.message}`);
    if (finding.evidence) {
      lines.push(`  evidence: ${finding.evidence}`);
    }
  }
  return lines;
}
