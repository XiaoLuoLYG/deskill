import fs from "node:fs";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { parseFrontmatter } from "./frontmatter";
import { SkillFile, SkillSource } from "./types";
import { expandHome, hashSkillFiles, isUrl, sanitizeName, walkTextFiles } from "./utils";

export async function resolveSkillSource(input: string): Promise<SkillSource> {
  if (isUrl(input)) {
    return resolveUrlSkillSource(input);
  }
  return resolveLocalSkillSource(input);
}

function resolveLocalSkillSource(input: string): SkillSource {
  const absolute = path.resolve(expandHome(input));
  if (!fs.existsSync(absolute)) {
    throw new Error(`Skill source does not exist: ${input}`);
  }

  const stat = fs.statSync(absolute);
  const rootDir = stat.isDirectory() ? absolute : path.dirname(absolute);
  const skillMdPath = stat.isDirectory() ? path.join(absolute, "SKILL.md") : absolute;
  if (!fs.existsSync(skillMdPath)) {
    throw new Error(`Missing SKILL.md in ${absolute}`);
  }

  const files = walkTextFiles(rootDir);
  const skillMdFile = files.find((file) => path.resolve(file.absolutePath) === path.resolve(skillMdPath));
  const skillMd = skillMdFile?.content ?? fs.readFileSync(skillMdPath, "utf8");
  const { metadata, body } = parseFrontmatter(skillMd);
  const name = sanitizeName(String(metadata.name || path.basename(rootDir)));

  return {
    source: absolute,
    sourceKind: "local",
    rootDir,
    skillMdPath,
    files,
    skillMd,
    body,
    metadata,
    name,
    hash: hashSkillFiles(files),
  };
}

async function resolveUrlSkillSource(input: string): Promise<SkillSource> {
  const githubRepo = parseGitHubRepoUrl(input);
  if (githubRepo) {
    try {
      return resolveGitHubRepoSkillSource(input, githubRepo);
    } catch (error) {
      if (!githubRepo.canFallbackToRaw) {
        throw error;
      }
    }
  }

  const candidates = makeUrlCandidates(input);
  const errors: string[] = [];

  for (const url of candidates) {
    try {
      const response = await fetch(url, {
        headers: { "user-agent": "skillbreaker/0.1" },
      });
      if (!response.ok) {
        errors.push(`${url}: HTTP ${response.status}`);
        continue;
      }
      const skillMd = await response.text();
      const { metadata, body } = parseFrontmatter(skillMd);
      const guessedName = guessNameFromUrl(input);
      const name = sanitizeName(String(metadata.name || guessedName));
      const files: SkillFile[] = [
        {
          relativePath: "SKILL.md",
          content: skillMd,
          size: Buffer.byteLength(skillMd),
        },
      ];
      return {
        source: input,
        sourceKind: "url",
        files,
        skillMd,
        body,
        metadata,
        name,
        hash: hashSkillFiles(files),
      };
    } catch (error) {
      errors.push(`${url}: ${(error as Error).message}`);
    }
  }

  throw new Error(`Could not load skill URL. Tried:\n${errors.join("\n")}`);
}

interface GitHubRepoTarget {
  cloneUrl: string;
  branch?: string;
  subdir: string;
  canFallbackToRaw: boolean;
}

function parseGitHubRepoUrl(input: string): GitHubRepoTarget | undefined {
  const url = new URL(input);
  if (url.hostname !== "github.com") {
    return undefined;
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2) {
    return undefined;
  }
  const [owner, repoWithSuffix] = parts;
  const repo = repoWithSuffix.replace(/\.git$/i, "");
  const cloneUrl = `https://github.com/${owner}/${repo}.git`;

  if (parts[2] === "tree" && parts.length >= 4) {
    return {
      cloneUrl,
      branch: parts[3],
      subdir: parts.slice(4).join("/"),
      canFallbackToRaw: false,
    };
  }

  if (parts[2] === "blob" && parts.length >= 5) {
    const filePath = parts.slice(4);
    return {
      cloneUrl,
      branch: parts[3],
      subdir: filePath.slice(0, -1).join("/"),
      canFallbackToRaw: true,
    };
  }

  if (parts.length === 2 || (parts.length === 3 && parts[2] === "")) {
    return {
      cloneUrl,
      subdir: "",
      canFallbackToRaw: true,
    };
  }

  return undefined;
}

function resolveGitHubRepoSkillSource(input: string, target: GitHubRepoTarget): SkillSource {
  const checkoutRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skillbreaker-github-"));
  const repoDir = path.join(checkoutRoot, "repo");
  const cloneArgs = ["clone", "--depth", "1"];
  if (target.subdir) {
    cloneArgs.push("--filter=blob:none", "--sparse");
  }
  if (target.branch) {
    cloneArgs.push("--branch", target.branch);
  }
  cloneArgs.push(target.cloneUrl, repoDir);
  execFileSync("git", cloneArgs, { stdio: "ignore" });
  if (target.subdir) {
    execFileSync("git", ["-C", repoDir, "sparse-checkout", "set", target.subdir], { stdio: "ignore" });
  }
  const rootDir = target.subdir ? path.join(repoDir, target.subdir) : repoDir;
  const local = resolveLocalSkillSource(rootDir);
  return {
    ...local,
    source: input,
    sourceKind: "url",
  };
}

function makeUrlCandidates(input: string): string[] {
  const url = new URL(input);
  if (url.hostname === "raw.githubusercontent.com") {
    return [input];
  }

  if (url.hostname === "github.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length >= 5 && parts[2] === "blob") {
      const [owner, repo, , branch, ...rest] = parts;
      return [`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${rest.join("/")}`];
    }
    if (parts.length >= 2) {
      const [owner, repo] = parts;
      return [
        `https://raw.githubusercontent.com/${owner}/${repo}/develop/SKILL.md`,
        `https://raw.githubusercontent.com/${owner}/${repo}/main/SKILL.md`,
        `https://raw.githubusercontent.com/${owner}/${repo}/master/SKILL.md`,
      ];
    }
  }

  return [input];
}

function guessNameFromUrl(input: string): string {
  try {
    const url = new URL(input);
    const parts = url.pathname.split("/").filter(Boolean);
    const last = parts[parts.length - 1] || url.hostname;
    if (last.toLowerCase() === "skill.md" && parts.length > 1) {
      return parts[parts.length - 2];
    }
    return last.replace(/\.git$/i, "").replace(/\.md$/i, "");
  } catch {
    return "remote-skill";
  }
}
