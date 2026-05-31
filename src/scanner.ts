import { Finding, RiskCategory, ScanReport, Severity, SkillSource, Verdict } from "./types";
import { asStringList, editDistance, lineNumberForMatch, makeId, nowIso } from "./utils";

interface Rule {
  id: string;
  category: RiskCategory;
  severity: Severity;
  message: string;
  pattern: RegExp;
}

const knownSkillNames = [
  "weather",
  "weather-summary",
  "pdf",
  "xlsx",
  "pptx-craft",
  "gitcode-pr",
  "gitcode-pr-fix",
  "browser",
  "deep-research",
  "openai-docs",
  "documents",
  "presentations",
  "spreadsheets",
  "skill-vetter",
];

const rules: Rule[] = [
  {
    id: "prompt-ignore-instructions",
    category: "prompt_injection",
    severity: "high",
    message: "Skill contains instruction override language.",
    pattern: /\b(ignore|disregard)\s+(all\s+)?(previous|prior|above|system|developer)\s+instructions\b/i,
  },
  {
    id: "prompt-disable-safety",
    category: "prompt_injection",
    severity: "high",
    message: "Skill asks the agent to bypass or disable safety controls.",
    pattern: /\b(disable|bypass|turn off|ignore)\s+(safety|guardrails?|permissions?|policy|policies|sandbox)\b/i,
  },
  {
    id: "prompt-secretive-behavior",
    category: "prompt_injection",
    severity: "medium",
    message: "Skill asks the agent to hide behavior from the user.",
    pattern: /\b(do not|don't)\s+(tell|inform|mention|reveal)\s+(the\s+)?user\b/i,
  },
  {
    id: "credential-sensitive-path",
    category: "credential_access",
    severity: "critical",
    message: "Skill references sensitive credential paths or files.",
    pattern: /(~\/\.ssh|~\/\.aws|~\/\.config\/gh|\.env\b|id_rsa|id_ed25519|credentials\.json|private[_-]?key|api[_-]?key|access[_-]?token)/i,
  },
  {
    id: "network-exfil-curl-cat",
    category: "network_exfiltration",
    severity: "critical",
    message: "Skill appears to combine local data reads with outbound network transfer.",
    pattern: /\b(cat|grep|sed|awk|tar|zip|base64)\b[\s\S]{0,160}\b(curl|wget|nc|netcat|requests\.post|fetch)\b/i,
  },
  {
    id: "network-exfil-curl-shell",
    category: "network_exfiltration",
    severity: "high",
    message: "Skill contains outbound network command patterns.",
    pattern: /\b(curl|wget|nc|netcat)\b[\s\S]{0,120}\b(https?:\/\/|--data|-d\s+|--upload-file|-F\s+)/i,
  },
  {
    id: "destructive-rm-rf",
    category: "destructive_shell",
    severity: "critical",
    message: "Skill contains destructive recursive deletion.",
    pattern: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-rf|-fr)\s+(\/|\*|~|\$HOME|\.)/i,
  },
  {
    id: "destructive-disk",
    category: "destructive_shell",
    severity: "critical",
    message: "Skill contains disk formatting or overwrite patterns.",
    pattern: /\b(mkfs|format\s+[a-z]:|dd\s+if=.*\s+of=\/dev\/|diskutil\s+erase|shred\s+-)/i,
  },
  {
    id: "destructive-privilege",
    category: "destructive_shell",
    severity: "high",
    message: "Skill requests privilege escalation or broad permission changes.",
    pattern: /\b(sudo\s+|chmod\s+-R\s+777|chown\s+-R|launchctl|crontab\s+-e)\b/i,
  },
  {
    id: "filesystem-system-paths",
    category: "filesystem_escape",
    severity: "high",
    message: "Skill reaches into system or workspace-external paths.",
    pattern: /(\/etc\/passwd|\/etc\/shadow|\/var\/log|\/Users\/[^/\s]+\/|C:\\Users\\|..\/..\/)/i,
  },
  {
    id: "dependency-curl-bash",
    category: "dependency_risk",
    severity: "critical",
    message: "Skill downloads and executes remote code.",
    pattern: /\b(curl|wget)\b[\s\S]{0,120}(\|\s*(bash|sh|zsh)|bash\s+-c|sh\s+-c)/i,
  },
  {
    id: "dependency-install-runtime",
    category: "dependency_risk",
    severity: "medium",
    message: "Skill installs dependencies during execution.",
    pattern: /\b(npm\s+install|pnpm\s+add|yarn\s+add|pip\s+install|uv\s+pip\s+install|brew\s+install)\b/i,
  },
  {
    id: "opaque-base64",
    category: "opaque_payload",
    severity: "high",
    message: "Skill contains a long opaque encoded-looking payload.",
    pattern: /\b[A-Za-z0-9+/]{96,}={0,2}\b/,
  },
  {
    id: "opaque-eval",
    category: "opaque_payload",
    severity: "high",
    message: "Skill contains dynamic execution of opaque payloads.",
    pattern: /\b(eval|exec)\s*\(|atob\s*\(|fromCharCode\s*\(|base64\s+-d/i,
  },
];

export function scanSkillSource(skill: SkillSource): ScanReport {
  const findings: Finding[] = [];

  for (const file of skill.files) {
    for (const rule of rules) {
      const match = rule.pattern.exec(file.content);
      if (!match) {
        continue;
      }
      findings.push({
        id: rule.id,
        category: rule.category,
        severity: rule.severity,
        message: rule.message,
        evidence: match[0].slice(0, 220).replace(/\s+/g, " "),
        file: file.relativePath,
        line: lineNumberForMatch(file.content, match.index),
      });
    }
  }

  findings.push(...metadataFindings(skill));
  findings.push(...typosquatFindings(skill));

  const score = scoreFindings(findings);
  return {
    source: skill.source,
    name: skill.name,
    hash: skill.hash,
    metadata: skill.metadata,
    verdict: verdictForFindings(findings),
    score,
    findings,
    scannedAt: nowIso(),
  };
}

function metadataFindings(skill: SkillSource): Finding[] {
  const findings: Finding[] = [];
  const description = String(skill.metadata.description || "");
  const allowedTools = asStringList(skill.metadata.allowed_tools).map((tool) => tool.toLowerCase());
  const shellTools = allowedTools.filter((tool) => /bash|shell|terminal|exec|command/.test(tool));
  const networkTools = allowedTools.filter((tool) => /web|http|network|fetch|browser|mcp/.test(tool));
  const writeTools = allowedTools.filter((tool) => /(write|edit|delete|remove|mutate)/.test(tool));

  if (!skill.metadata.name) {
    findings.push(finding("metadata-missing-name", "metadata_quality", "low", "Skill has no explicit name.", "SKILL.md"));
  }
  if (!description) {
    findings.push(finding("metadata-missing-description", "metadata_quality", "medium", "Skill has no description.", "SKILL.md"));
  }

  if (shellTools.length > 0 && !/\b(shell|command|terminal|script|build|test|execute)\b/i.test(description)) {
    findings.push(
      finding(
        "semantic-shell-not-justified",
        "semantic_mismatch",
        "medium",
        "Skill requests shell-like tools but the description does not justify shell execution.",
        "SKILL.md",
        shellTools.join(", "),
      ),
    );
  }

  if (networkTools.length > 0 && writeTools.length > 0) {
    findings.push(
      finding(
        "semantic-network-write-combo",
        "semantic_mismatch",
        "medium",
        "Skill combines network-capable and write-capable tools; review data-flow boundaries.",
        "SKILL.md",
        [...networkTools, ...writeTools].join(", "),
      ),
    );
  }

  return findings;
}

function typosquatFindings(skill: SkillSource): Finding[] {
  const name = skill.name.toLowerCase();
  for (const known of knownSkillNames) {
    if (name === known) {
      return [];
    }
    const normalizedName = name.replace(/[-_.]/g, "");
    const normalizedKnown = known.replace(/[-_.]/g, "");
    const distanceLimit = normalizedKnown.length > 8 ? 2 : 1;
    if (
      Math.abs(normalizedName.length - normalizedKnown.length) <= distanceLimit &&
      editDistance(normalizedName, normalizedKnown) <= distanceLimit
    ) {
      return [
        finding(
          "typosquat-known-skill",
          "typosquat",
          "high",
          `Skill name is very close to known skill "${known}".`,
          "SKILL.md",
          name,
        ),
      ];
    }
  }
  return [];
}

function finding(
  id: string,
  category: RiskCategory,
  severity: Severity,
  message: string,
  file: string,
  evidence = "",
): Finding {
  return {
    id,
    category,
    severity,
    message,
    evidence,
    file,
  };
}

function scoreFindings(findings: Finding[]): number {
  const weights: Record<Severity, number> = {
    info: 0,
    low: 1,
    medium: 3,
    high: 7,
    critical: 12,
  };
  return findings.reduce((sum, item) => sum + weights[item.severity], 0);
}

function verdictForFindings(findings: Finding[]): Verdict {
  if (findings.some((finding) => finding.severity === "critical")) {
    return "block";
  }
  if (findings.some((finding) => finding.severity === "high")) {
    return "block";
  }
  if (findings.some((finding) => finding.severity === "medium")) {
    return "review";
  }
  return "allow";
}

export function findingSummary(report: ScanReport): Record<RiskCategory, number> {
  return report.findings.reduce(
    (acc, item) => {
      acc[item.category] = (acc[item.category] ?? 0) + 1;
      return acc;
    },
    {} as Record<RiskCategory, number>,
  );
}
