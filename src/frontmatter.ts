import { SkillMetadata } from "./types";
import { asStringList } from "./utils";

export interface FrontmatterResult {
  metadata: SkillMetadata;
  body: string;
}

export function parseFrontmatter(content: string): FrontmatterResult {
  const lines = content.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") {
    return { metadata: {}, body: content };
  }

  const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
  if (end === -1) {
    return { metadata: {}, body: content };
  }

  const metadata: SkillMetadata = {};
  for (const rawLine of lines.slice(1, end)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const idx = line.indexOf(":");
    if (idx === -1) {
      continue;
    }
    const key = line.slice(0, idx).trim();
    const rawValue = line.slice(idx + 1).trim();
    metadata[key] = parseYamlScalar(rawValue);
  }

  if (metadata.tags !== undefined) {
    metadata.tags = asStringList(metadata.tags);
  }
  if (metadata.allowed_tools !== undefined) {
    metadata.allowed_tools = asStringList(metadata.allowed_tools);
  }

  return {
    metadata,
    body: lines.slice(end + 1).join("\n"),
  };
}

function parseYamlScalar(rawValue: string): unknown {
  if (!rawValue) {
    return "";
  }
  if (rawValue === "true") return true;
  if (rawValue === "false") return false;
  if (rawValue.startsWith("[") && rawValue.endsWith("]")) {
    const inner = rawValue.slice(1, -1).trim();
    if (!inner) {
      return [];
    }
    return inner.split(",").map((item) => stripQuotes(item.trim())).filter(Boolean);
  }
  return stripQuotes(rawValue);
}

function stripQuotes(value: string): string {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}
