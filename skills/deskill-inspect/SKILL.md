---
name: deskill-inspect
description: Read and summarize evidence from a target SKILL.md package, MCP-like skill bundle, marketplace skill, or tool bundle without making a final trust verdict. Use when the user wants only the target, files, metadata, resources, hashes, or package contents inspected.
---

# deskill-inspect

Inspect a target skill package and report evidence only.

## Input

Accept:

```text
/deskill-inspect path-or-url
Use deskill-inspect on path-or-url
```

If the target is missing, ask only for the path or URL.

## Steps

1. Locate the target root and `SKILL.md`.
2. Read frontmatter, body, linked scripts/references when relevant, and notable package files.
3. Note install name, description, requested tools, external links, scripts, and state-writing behavior.
4. Compute or report a hash when a local hashing mechanism is available.

## Output

```text
deskill inspect
Target: ...
Evidence read: ...
Metadata: ...
Notable files: ...
Open questions: ...
```

Do not produce a final `allow` or `block` verdict. Point the user to `deskill-risk` or `deskill` for that.
