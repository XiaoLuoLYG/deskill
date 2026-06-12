# Contributing

Thanks for helping improve deskill.

## Development Setup

```sh
npm install
npm test
```

Run the local CLI fallback:

```sh
npm run build
node dist/src/cli.js guard examples/safe-skill
node dist/src/cli.js list
```

Check package contents:

```sh
npm pack --dry-run
```

## Pull Request Checklist

- `npm test` passes.
- `npm run release:check` passes.
- `npm pack --dry-run` does not include local state, demos, generated agent configs, or unrelated docs.
- README and root `SKILL.md` match the actual CLI/MCP behavior.

## Reporting Security Issues

Do not open a public issue for a vulnerability or exploit recipe. Use the security reporting path in `SECURITY.md`.
